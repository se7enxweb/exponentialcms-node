import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '../src/hono.js';
import { SECRET, previewClient, signed } from './helpers.js';

test('a Hono app: webhook, preview and exit on c.req.raw', async () => {
  const dropped: string[] = [];
  const app = new Hono();
  app.post('/api/revalidate', exponentialWebhook({ secret: SECRET, invalidate: (tags) => void dropped.push(...tags), limitBytes: 1024 }));
  app.get('/api/revalidate', exponentialWebhook({ secret: SECRET, invalidate: () => undefined }));
  app.post('/api/parsed', async (c, next) => {
    await c.req.raw.clone().text();
    await c.req.raw.text();
    return next();
  }, exponentialWebhook({ secret: SECRET, invalidate: () => undefined }));
  app.get('/api/preview', exponentialPreview({ client: previewClient }));
  app.get('/api/preview/exit', exponentialPreviewExit());

  const ok = await signed();
  assert.equal((await app.request('/api/revalidate', { method: 'POST', body: ok.body, headers: ok.headers })).status, 204);
  assert.deepEqual(dropped, ['c7', 'l9', 'dq']);
  const forged = await signed(undefined, 'x');
  assert.equal((await app.request('/api/revalidate', { method: 'POST', body: forged.body, headers: forged.headers })).status, 401);
  assert.equal((await app.request('/api/revalidate')).status, 405);
  assert.equal((await app.request('/api/revalidate', { method: 'POST', body: 'x'.repeat(2000), headers: ok.headers })).status, 413);
  const streamed = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < 5; i++) controller.enqueue(new Uint8Array(300));
      controller.close();
    },
  });
  const chunked = await app.request(new Request('http://localhost/api/revalidate', { method: 'POST', body: streamed, duplex: 'half' } as RequestInit));
  assert.equal(chunked.status, 413, 'a streamed body without Content-Length is stopped too');
  const used = await app.request('/api/parsed', { method: 'POST', body: ok.body, headers: ok.headers });
  assert.equal(used.status, 500);

  const preview = await app.request('https://www.example.com/api/preview?token=good&to=/a');
  assert.equal(preview.status, 307);
  assert.equal(preview.headers.get('location'), '/a');
  assert.match(preview.headers.get('set-cookie') ?? '', /HttpOnly; SameSite=Lax; Max-Age=600; Secure$/);
  assert.equal((await app.request('/api/preview?token=bad')).status, 401);
  const exit = await app.request('/api/preview/exit?to=//evil.example');
  assert.equal(exit.headers.get('location'), '/');
});

test('cacheTagHeaders on a Hono context: joins tags on c.res, previews private, overflow no-store', async () => {
  const app = new Hono();
  app.get('/page', (c) => {
    c.header('Cache-Control', 'public, max-age=60');
    c.header('CDN-Cache-Control', 'max-age=3600');
    cacheTagHeaders(c, ['ez-all', 'c1'], 'cloudflare');
    cacheTagHeaders(c, ['c2'], 'cloudflare');
    return c.text('page');
  });
  app.get('/many', (c) => {
    cacheTagHeaders(c, Array.from({ length: 3000 }, (_, i) => `c${i}`), 'cloudflare');
    cacheTagHeaders(c, ['c1'], 'cloudflare');
    return c.text('page');
  });
  app.get('/opt-in', (c) => {
    cacheTagHeaders(c, Array.from({ length: 3000 }, (_, i) => `c${i}`), 'cloudflare', { overflowCacheControl: 'public, max-age=30' });
    return c.text('page');
  });
  const page = await app.request('/page');
  assert.equal(page.headers.get('cache-tag'), 'ez-all,c1,c2', 'the second call joins the tags of the first');
  assert.equal(page.headers.get('cdn-cache-control'), 'max-age=3600');
  const preview = await app.request('/page', { headers: { Cookie: 'exp_preview=t' } });
  assert.equal(preview.headers.get('cache-tag'), null);
  assert.equal(preview.headers.get('cache-control'), 'private, no-store');
  assert.equal(preview.headers.get('cdn-cache-control'), null, 'no CDN cache header on a draft');
  assert.match(preview.headers.get('vary') ?? '', /Cookie/);
  const many = await app.request('/many');
  assert.equal(many.headers.get('cache-tag'), null);
  assert.equal(many.headers.get('cache-control'), 'no-store');
  assert.equal((await app.request('/opt-in')).headers.get('cache-control'), 'public, max-age=30');
});

test('Hono: preview with secure and baseUrl, 405 with Allow, limits checked at build time', async () => {
  const app = new Hono();
  app.get('/api/preview', exponentialPreview({ client: previewClient, secure: true, baseUrl: 'https://www.example.com' }));
  app.get('/api/preview/exit', exponentialPreviewExit({ baseUrl: 'https://www.example.com' }));
  app.get('/api/revalidate', exponentialWebhook({ secret: SECRET, invalidate: () => undefined }));
  const preview = await app.request('http://internal:8080/api/preview?token=good&to=/a');
  assert.match(preview.headers.get('set-cookie') ?? '', /; Secure$/, 'secure on an http address');
  assert.equal(preview.headers.get('location'), '/a');
  assert.equal((await app.request('http://internal:8080/api/preview/exit')).status, 307);
  const get = await app.request('/api/revalidate');
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('allow'), 'POST');
  for (const bad of [Number.NaN, -5, 0]) {
    assert.throws(() => exponentialWebhook({ secret: SECRET, invalidate: () => undefined, limitBytes: bad }), TypeError);
  }
});
