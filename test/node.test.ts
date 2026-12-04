import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import {
  DEFAULT_BODY_LIMIT,
  PayloadTooLargeError,
  RawBodyUnavailableError,
  MethodNotAllowedError,
  applyNodeCacheTags,
  checkLimit,
  hasPreviewCookie,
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

test('toWebRequest: the absolute form keeps path and query; CONNECT and TRACE are 405, not a TypeError', () => {
  assert.equal(toWebRequest({ headers: { host: 'www.example.com' }, url: 'http://other.example/a/b?x=1' }).url, 'http://www.example.com/a/b?x=1');
  assert.equal(toWebRequest({ headers: { host: 'www.example.com' }, url: 'HTTPS://other.example' }).url, 'http://www.example.com/');
  for (const method of ['TRACE', 'connect', 'TRACK']) {
    assert.throws(() => toWebRequest({ method, headers: {} }), (error: unknown) => error instanceof MethodNotAllowedError && error.status === 405);
  }
});

test('sendWebResponse refuses a response whose headers were sent', async () => {
  const res = { statusCode: 200, headersSent: true, setHeader: () => undefined, end: () => undefined };
  await assert.rejects(sendWebResponse(res, new Response('x')), /already sent/);
});

test('checkLimit validates byte limits when a handler is built', async () => {
  assert.equal(checkLimit(undefined), 1_048_576);
  assert.equal(checkLimit(10), 10);
  for (const bad of [Number.NaN, -1, 0, 1.5, Number.POSITIVE_INFINITY]) {
    assert.throws(() => checkLimit(bad, 'limitBytes'), TypeError, String(bad));
  }
  await assert.rejects(readRawBody({ headers: {}, async *[Symbol.asyncIterator]() { yield ''; } }, Number.NaN), TypeError);
});

/** A Node-like response: the headers in a map, as setHeader/getHeader/removeHeader see them. */
function nodeRes(initial: Record<string, string | string[]> = {}) {
  const map = new Map<string, string | string[]>(Object.entries(initial).map(([k, v]) => [k.toLowerCase(), v]));
  const target = {
    get: (n: string) => map.get(n.toLowerCase()),
    set: (n: string, v: string) => void map.set(n.toLowerCase(), v),
    remove: (n: string) => void map.delete(n.toLowerCase()),
  };
  return { map, target };
}

test('applyNodeCacheTags: joined tags, preview, private, Set-Cookie, non-2xx, overflow without public caching', () => {
  assert.equal(tagHeaderName('cloudflare'), 'Cache-Tag');
  assert.equal(tagHeaderName('fastly'), 'Surrogate-Key');
  const a = nodeRes();
  const key = {};
  assert.equal(applyNodeCacheTags(key, a.target, ['ez-all', 'c1'], 'cloudflare'), 'tagged');
  assert.equal(applyNodeCacheTags(key, a.target, ['c2'], 'cloudflare', { prefix: 's_' }), 'tagged');
  assert.equal(a.map.get('cache-tag'), 'ez-all,c1,s_c2');

  const preview = nodeRes({ 'Cache-Control': 'public, max-age=60', 'Cache-Tag': 'c1', 'CDN-Cache-Control': 'max-age=600', 'Surrogate-Control': 'max-age=600', Vary: 'Accept' });
  assert.equal(applyNodeCacheTags({}, preview.target, ['c2'], 'cloudflare', { preview: true }), 'private');
  assert.equal(preview.map.get('cache-control'), 'private, no-store');
  assert.equal(preview.map.has('cache-tag'), false);
  assert.equal(preview.map.has('cdn-cache-control'), false);
  assert.equal(preview.map.has('surrogate-control'), false);
  assert.equal(preview.map.get('vary'), 'Accept, Cookie');

  const priv = nodeRes({ 'Cache-Control': 'private', 'CDN-Cache-Control': 'max-age=600' });
  assert.equal(applyNodeCacheTags({}, priv.target, ['c1'], 'cloudflare'), 'private');
  assert.equal(priv.map.has('cdn-cache-control'), false);

  const cookie = nodeRes({ 'Set-Cookie': ['a=1', 'b=2'], 'Cache-Control': 'public, max-age=60' });
  assert.equal(applyNodeCacheTags({}, cookie.target, ['c1'], 'cloudflare'), 'private');
  assert.equal(cookie.map.get('cache-control'), 'private, no-store');
  assert.deepEqual(cookie.map.get('set-cookie'), ['a=1', 'b=2'], 'the cookies are never rewritten');

  const notFound = nodeRes();
  assert.equal(applyNodeCacheTags({}, notFound.target, ['c1'], 'cloudflare', { status: 404 }), 'skipped');
  assert.equal(notFound.map.has('cache-tag'), false);

  const many = Array.from({ length: 3000 }, (_, i) => `c${i}`);
  const over = nodeRes({ 'Cache-Control': 'public, max-age=600', 'CDN-Cache-Control': 'max-age=600' });
  const overKey = {};
  assert.equal(applyNodeCacheTags(overKey, over.target, many, 'cloudflare'), 'overflow');
  assert.equal(over.map.get('cache-control'), 'no-store', 'never a public fallback by default');
  assert.equal(over.map.has('cdn-cache-control'), false);
  over.target.set('Cache-Control', 'public, max-age=600');
  assert.equal(applyNodeCacheTags(overKey, over.target, ['c1'], 'cloudflare'), 'overflow', 'the overflow is remembered for this response');
  assert.equal(over.map.get('cache-control'), 'no-store');
  assert.equal(over.map.has('cache-tag'), false);
  const optIn = nodeRes();
  applyNodeCacheTags({}, optIn.target, many, 'cloudflare', { overflowCacheControl: 'public, max-age=30' });
  assert.equal(optIn.map.get('cache-control'), 'public, max-age=30');
  assert.equal(hasPreviewCookie('x=1; exp_preview=t'), true);
  assert.equal(hasPreviewCookie('p=t', 'p'), true);
  assert.equal(hasPreviewCookie(undefined), false);
  assert.throws(() => applyNodeCacheTags({}, nodeRes().target, ['c1'], 'cloudflare', { prefix: 'bad prefix' }), TypeError);
});
