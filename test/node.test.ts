import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import {
  DEFAULT_BODY_LIMIT,
  PayloadTooLargeError,
  RawBodyUnavailableError,
  cacheHeaderChange,
  rawBodyOf,
  readRawBody,
  sendWebResponse,
  tagHeaderName,
  toWebRequest,
} from '../src/index.js';
import { withServer } from './helpers.js';

/** Sends a body in chunks without Content-Length (chunked), so only the streaming limit can stop it. */
function chunked(base: string, chunks: string[]): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(`${base}/x`, { method: 'POST', headers: { 'Transfer-Encoding': 'chunked' } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on('error', reject);
    for (const c of chunks) req.write(c);
    req.end();
  });
}

test('readRawBody reads the exact bytes and stops at the limit (declared or streamed)', async () => {
  const seen: Uint8Array[] = [];
  await withServer(
    async (req, res) => {
      try {
        const body = await readRawBody(req, 10);
        seen.push(body);
        res.end('ok');
      } catch (error) {
        res.statusCode = error instanceof PayloadTooLargeError ? error.status : 500;
        res.end(String(error));
      }
    },
    async (base) => {
      const ok = await fetch(`${base}/x`, { method: 'POST', body: new Uint8Array([0xff, 0x00, 0x41]) });
      assert.equal(ok.status, 200);
      assert.deepEqual([...(seen[0] ?? [])], [0xff, 0x00, 0x41], 'bytes, not text');
      const declared = await fetch(`${base}/x`, { method: 'POST', body: 'x'.repeat(11) });
      assert.equal(declared.status, 413);
      const streamed = await chunked(base, ['12345', '67890', 'abc']);
      assert.equal(streamed.status, 413);
    },
  );
  assert.equal(DEFAULT_BODY_LIMIT, 1_048_576);
  await assert.rejects(readRawBody({ headers: {}, async *[Symbol.asyncIterator]() { yield ''; } }, -1), TypeError);
  const text = await readRawBody({ headers: {}, async *[Symbol.asyncIterator]() { yield 'ä'; yield new Uint8Array([33]); } });
  assert.equal(new TextDecoder().decode(text), 'ä!');
});

test('rawBodyOf takes a kept raw body, refuses a parsed one, and reads the stream otherwise', async () => {
  const bytes = new Uint8Array([1, 2]);
  assert.equal(await rawBodyOf({ headers: {}, rawBody: bytes, body: { a: 1 } }), bytes, 'NestJS rawBody first');
  assert.equal(await rawBodyOf({ headers: {}, body: bytes }), bytes, 'express.raw()');
  assert.equal(await rawBodyOf({ headers: {}, body: '{"a":1}' }), '{"a":1}', 'express.text()');
  await assert.rejects(rawBodyOf({ headers: {}, body: { a: 1 }, _body: true }), RawBodyUnavailableError);
  await assert.rejects(rawBodyOf({ headers: {}, body: {}, readableEnded: true }), RawBodyUnavailableError);
  await assert.rejects(rawBodyOf({ headers: {}, body: { a: 1 } }), RawBodyUnavailableError, 'no stream to read');
  await assert.rejects(rawBodyOf({ headers: {}, rawBody: 'x'.repeat(5) }, 4), PayloadTooLargeError);
  const streamed = await rawBodyOf({ headers: {}, body: {}, async *[Symbol.asyncIterator]() { yield 'raw'; } });
  assert.equal(new TextDecoder().decode(streamed as Uint8Array), 'raw', 'an empty body that no parser consumed is read');
});

test('toWebRequest: origin, path, headers and body', async () => {
  const req = {
    method: 'post',
    url: '/sub/x?y=1',
    originalUrl: '/api/sub/x?y=1',
    headers: { host: 'www.example.com', 'x-forwarded-proto': 'https', cookie: 'a=1', 'set-cookie': ['a', 'b'], ':path': '/h2', 'x-none': undefined },
    socket: { encrypted: false },
  };
  const web = toWebRequest(req, '{"a":1}');
  assert.equal(web.url, 'http://www.example.com/api/sub/x?y=1', 'originalUrl; X-Forwarded-Proto is not trusted by default');
  assert.equal(web.method, 'POST');
  assert.equal(web.headers.get('cookie'), 'a=1');
  assert.equal(await web.text(), '{"a":1}');
  assert.equal(toWebRequest(req, null, { trustProxy: true }).url.startsWith('https://www.example.com/'), true);
  assert.equal(toWebRequest({ ...req, protocol: 'https' }, null).url.startsWith('https://'), true, 'the protocol of the framework');
  assert.equal(toWebRequest({ ...req, socket: { encrypted: true } }, null).url.startsWith('https://'), true);
  assert.equal(toWebRequest(req, null, { baseUrl: 'https://site.example/ignored' }).url, 'https://site.example/api/sub/x?y=1');
  assert.equal(toWebRequest({ headers: { host: 'evil.example/x@' }, url: '//evil.example/a' }).url, 'http://localhost//evil.example/a', 'a bad Host and a // path stay on this origin');
  assert.equal(toWebRequest({ headers: { host: '[::1]:8080' }, url: 'nope' }).url, 'http://[::1]:8080/');
  const get = toWebRequest({ method: 'GET', headers: {} }, 'ignored');
  assert.equal(get.body, null, 'a GET carries no body');
});

test('sendWebResponse writes status, headers, every cookie and the body', async () => {
  const written: { status?: number; headers: Record<string, string | string[]>; body?: Uint8Array | undefined } = { headers: {} };
  const res = {
    statusCode: 0,
    setHeader(name: string, value: string | string[]) {
      written.headers[name.toLowerCase()] = value;
    },
    end(chunk?: Uint8Array) {
      written.body = chunk;
      written.status = this.statusCode;
    },
  };
  const headers = new Headers({ 'Content-Type': 'text/plain' });
  headers.append('Set-Cookie', 'a=1; HttpOnly');
  headers.append('Set-Cookie', 'b=2; HttpOnly');
  await sendWebResponse(res, new Response('hello', { status: 201, headers }));
  assert.equal(written.status, 201);
  assert.deepEqual(written.headers['set-cookie'], ['a=1; HttpOnly', 'b=2; HttpOnly']);
  assert.equal(written.headers['content-type'], 'text/plain');
  assert.equal(new TextDecoder().decode(written.body), 'hello');
  await sendWebResponse(res, new Response(null, { status: 204 }));
  assert.equal(written.status, 204);
  assert.equal(written.body, undefined);
});

test('cacheHeaderChange: tags, joined tags, preview, private responses, overflow', () => {
  assert.equal(tagHeaderName('cloudflare'), 'Cache-Tag');
  assert.equal(tagHeaderName('fastly'), 'Surrogate-Key');
  assert.deepEqual(cacheHeaderChange(['ez-all', 'c1'], 'cloudflare'), { set: { 'Cache-Tag': 'ez-all,c1' }, remove: [] });
  assert.deepEqual(cacheHeaderChange(['c2'], 'fastly', { existing: 'ez-all c1', prefix: 's_' }).set, { 'Surrogate-Key': 'ez-all c1 s_c2' });
  assert.deepEqual(cacheHeaderChange(['c1'], 'cloudflare', { cookieHeader: 'x=1; exp_preview=tok' }), {
    set: { 'Cache-Control': 'private, no-store' },
    remove: ['Cache-Tag'],
  });
  assert.deepEqual(cacheHeaderChange(['c1'], 'cloudflare', { cookieHeader: 'p=tok', previewCookie: 'p' }).set, { 'Cache-Control': 'private, no-store' });
  assert.deepEqual(cacheHeaderChange(['c1'], 'cloudflare', { cacheControl: 'private, max-age=0' }), { set: {}, remove: [] });
  const many = Array.from({ length: 3000 }, (_, i) => `c${i}`);
  assert.deepEqual(cacheHeaderChange(many, 'cloudflare'), { set: { 'Cache-Control': 'public, max-age=60' }, remove: ['Cache-Tag'] });
  assert.deepEqual(cacheHeaderChange(many, 'cloudflare', { fallbackMaxAge: 5 }).set, { 'Cache-Control': 'public, max-age=5' });
  assert.deepEqual(cacheHeaderChange([], 'cloudflare'), { set: {}, remove: [] });
  assert.throws(() => cacheHeaderChange(['c1'], 'cloudflare', { prefix: 'bad prefix' }), TypeError);
});
