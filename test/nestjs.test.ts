import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook, type NestFastifyReplyLike } from '../src/nestjs.js';
import { SECRET, previewClient, signed } from './helpers.js';

/** An Express-platform response (a ServerResponse-like). */
function expressRes() {
  const out = { status: 0, headers: {} as Record<string, string | string[]>, body: '' };
  const res = {
    statusCode: 200,
    setHeader(name: string, value: string | string[]) {
      out.headers[name.toLowerCase()] = value;
    },
    getHeader(name: string) {
      return out.headers[name.toLowerCase()];
    },
    removeHeader(name: string) {
      Reflect.deleteProperty(out.headers, name.toLowerCase());
    },
    end(chunk?: Uint8Array) {
      out.status = this.statusCode;
      out.body = chunk ? new TextDecoder().decode(chunk) : '';
    },
  };
  return { res, out };
}

/** A Fastify-platform reply. */
function fastifyReply() {
  const out = { status: 200, headers: {} as Record<string, string | string[]>, body: '' as string | undefined };
  const reply: NestFastifyReplyLike = {
    code: (s) => void (out.status = s),
    header: (n, v) => void (out.headers[n.toLowerCase()] = v),
    send: (p) => void (out.body = p),
    getHeader: (n) => out.headers[n.toLowerCase()],
    removeHeader: (n) => void Reflect.deleteProperty(out.headers, n.toLowerCase()),
  };
  return { reply, out };
}

test('the webhook verifies req.rawBody (rawBody: true) on both platforms', async () => {
  const dropped: string[] = [];
  const webhook = exponentialWebhook({ secret: SECRET, invalidate: (tags) => void dropped.push(...tags) });
  const ok = await signed();
  const headers = Object.fromEntries(Object.entries(ok.headers).map(([k, v]) => [k.toLowerCase(), v]));
  const e = expressRes();
  await webhook({ method: 'POST', url: '/api/revalidate', headers, body: JSON.parse(ok.body), _body: true, rawBody: Buffer.from(ok.body) }, e.res);
  assert.equal(e.out.status, 204);
  const f = fastifyReply();
  const again = await signed({ id: '2', time: 't', event: 'clear' });
  const headers2 = Object.fromEntries(Object.entries(again.headers).map(([k, v]) => [k.toLowerCase(), v]));
  await webhook({ method: 'POST', url: '/api/revalidate', headers: headers2, body: JSON.parse(again.body), rawBody: Buffer.from(again.body) }, f.reply);
  assert.equal(f.out.status, 204);
  assert.deepEqual(dropped, ['c7', 'l9', 'dq', 'ez-all']);
});

test('without the raw body, the webhook answers 500 and names rawBody: true', async () => {
  const webhook = exponentialWebhook({ secret: SECRET, invalidate: () => undefined });
  const ok = await signed();
  const e = expressRes();
  await webhook({ method: 'POST', headers: {}, body: JSON.parse(ok.body), _body: true }, e.res);
  assert.equal(e.out.status, 500);
  assert.match(e.out.body, /rawBody: true/);
  const big = expressRes();
  await exponentialWebhook({ secret: SECRET, invalidate: () => undefined, limitBytes: 3 })({ method: 'POST', headers: {}, rawBody: 'abcd' }, big.res);
  assert.equal(big.out.status, 413);
  const get = expressRes();
  await webhook({ method: 'GET', headers: {} }, get.res);
  assert.equal(get.out.status, 405);
});

test('an error of invalidate answers 500 and is logged, not thrown after the answer', async () => {
  const logged: unknown[] = [];
  const webhook = exponentialWebhook({
    secret: SECRET,
    invalidate: () => Promise.reject(new Error('cdn down')),
    logger: { error: (_message, error) => void logged.push(error) },
  });
  const ok = await signed();
  const headers = Object.fromEntries(Object.entries(ok.headers).map(([k, v]) => [k.toLowerCase(), v]));
  const e = expressRes();
  await webhook({ method: 'POST', headers, rawBody: ok.body }, e.res);
  assert.equal(e.out.status, 500);
  assert.match(String(logged[0]), /cdn down/);
  assert.throws(() => exponentialWebhook({ secret: SECRET, invalidate: () => undefined, limitBytes: -1 }), TypeError);
});

test('TRACE on a preview route answers 405 with Allow', async () => {
  const e = expressRes();
  await exponentialPreview({ client: previewClient })({ method: 'TRACE', url: '/api/preview', headers: {} }, e.res);
  assert.equal(e.out.status, 405);
  assert.equal(e.out.headers['allow'], 'GET, HEAD');
});

test('preview and exit write to an Express response and to a Fastify reply', async () => {
  const preview = exponentialPreview({ client: previewClient });
  const e = expressRes();
  await preview({ method: 'GET', url: '/api/preview?token=good&to=/x', headers: { host: 'www.example.com' }, protocol: 'https' }, e.res);
  assert.equal(e.out.status, 307);
  assert.equal(e.out.headers['location'], '/x');
  assert.match(String(e.out.headers['set-cookie']), /HttpOnly; SameSite=Lax; Max-Age=600; Secure/);
  const f = fastifyReply();
  await exponentialPreviewExit()({ method: 'GET', url: '/api/preview/exit?to=/\\evil', headers: {} }, f.reply);
  assert.equal(f.out.status, 307);
  assert.equal(f.out.headers['location'], '/');
  assert.deepEqual(f.out.headers['set-cookie'], ['exp_preview=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0']);
});

test('cacheTagHeaders for a controller', () => {
  const e = expressRes();
  cacheTagHeaders({ headers: {} }, e.res, ['ez-all', 'c1'], 'akamai');
  cacheTagHeaders({ headers: {} }, e.res, ['c2'], 'akamai');
  assert.equal(e.out.headers['edge-cache-tag'], 'ez-all,c1,c2');
  const f = fastifyReply();
  cacheTagHeaders({ headers: { cookie: 'exp_preview=t' } }, f.reply, ['c1'], 'akamai');
  assert.equal(f.out.headers['cache-control'], 'private, no-store');
  assert.equal(f.out.headers['edge-cache-tag'], undefined);
});
