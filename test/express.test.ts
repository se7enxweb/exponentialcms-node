import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '../src/express.js';
import { SECRET, previewClient, signed, withServer } from './helpers.js';

test('the webhook reads the raw body, checks the signature and invalidates', async () => {
  const dropped: string[][] = [];
  const handler = exponentialWebhook({ secret: SECRET, invalidate: (tags) => void dropped.push(tags), limitBytes: 2048 });
  await withServer(handler, async (base) => {
    const ok = await signed();
    assert.equal((await fetch(`${base}/api/revalidate`, { method: 'POST', body: ok.body, headers: ok.headers })).status, 204);
    assert.deepEqual(dropped, [['c7', 'l9', 'dq']]);
    const forged = await signed(undefined, 'another-secret');
    assert.equal((await fetch(`${base}/api/revalidate`, { method: 'POST', body: forged.body, headers: forged.headers })).status, 401);
    // the same bytes with other whitespace are another body: the signature does not match
    const reformatted = JSON.stringify(JSON.parse(ok.body), null, 2);
    assert.equal((await fetch(`${base}/api/revalidate`, { method: 'POST', body: reformatted, headers: ok.headers })).status, 401);
    assert.equal((await fetch(`${base}/api/revalidate`)).status, 405);
    const big = await fetch(`${base}/api/revalidate`, { method: 'POST', body: 'x'.repeat(4096), headers: ok.headers });
    assert.equal(big.status, 413);
  });
  assert.equal(dropped.length, 1);
});

test('a body parsed by express.json() without its raw bytes answers 500; express.raw() and verify bodies work', async () => {
  const dropped: string[] = [];
  const handler = exponentialWebhook({ secret: SECRET, invalidate: (tags) => void dropped.push(...tags) });
  const ok = await signed();
  const parsed = await signed();
  await withServer(
    async (req, res) => {
      const r = req as IncomingMessage & { body?: unknown; _body?: boolean; rawBody?: unknown };
      // what express.json() leaves: the stream consumed, an object in req.body
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks);
      if (req.url === '/json') {
        r.body = JSON.parse(raw.toString('utf8'));
        r._body = true;
      } else if (req.url === '/raw') {
        r.body = raw;
      } else {
        r.body = JSON.parse(raw.toString('utf8'));
        r.rawBody = raw;
      }
      await handler(r, res);
    },
    async (base) => {
      const json = await fetch(`${base}/json`, { method: 'POST', body: parsed.body, headers: parsed.headers });
      assert.equal(json.status, 500);
      assert.match(await json.text(), /express\.json\(\)/);
      const raw = await fetch(`${base}/raw`, { method: 'POST', body: ok.body, headers: ok.headers });
      assert.equal(raw.status, 204, await raw.text());
      const again = await signed({ id: '2', time: 't', event: 'clear' });
      assert.equal((await fetch(`${base}/verify`, { method: 'POST', body: again.body, headers: again.headers })).status, 204);
    },
  );
  assert.deepEqual(dropped, ['c7', 'l9', 'dq', 'ez-all']);
});

test('an error of invalidate goes to next(), or answers 500 without next', async () => {
  const boom = new Error('cdn down');
  const handler = exponentialWebhook({ secret: SECRET, invalidate: () => { throw boom; } });
  const errors: unknown[] = [];
  await withServer(
    async (req, res) => {
      if (req.url === '/next') {
        await handler(req, res, (error) => {
          errors.push(error);
          res.statusCode = 502;
          res.end();
        });
      } else {
        await handler(req, res);
      }
    },
    async (base) => {
      const a = await signed();
      assert.equal((await fetch(`${base}/next`, { method: 'POST', body: a.body, headers: a.headers })).status, 502);
      const b = await signed({ id: '3', time: 't', event: 'clear' });
      assert.equal((await fetch(`${base}/plain`, { method: 'POST', body: b.body, headers: b.headers })).status, 500);
    },
  );
  assert.deepEqual(errors, [boom]);
});

test('preview: an HttpOnly cookie and a redirect to a path of this site only; exit drops the cookie', async () => {
  const preview = exponentialPreview({ client: previewClient });
  const exit = exponentialPreviewExit();
  await withServer(
    (req, res) => (req.url?.startsWith('/api/preview/exit') ? exit(req, res) : preview(req, res)),
    async (base) => {
      const ok = await fetch(`${base}/api/preview?token=good&to=/news/a`, { redirect: 'manual' });
      assert.equal(ok.status, 307);
      assert.equal(ok.headers.get('location'), '/news/a');
      assert.match(ok.headers.get('set-cookie') ?? '', /^exp_preview=good; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600$/);
      assert.equal(ok.headers.get('cache-control'), 'no-store');
      const evil = await fetch(`${base}/api/preview?token=good&to=//evil.example/x`, { redirect: 'manual' });
      assert.equal(evil.headers.get('location'), '/');
      assert.equal((await fetch(`${base}/api/preview?token=bad`, { redirect: 'manual' })).status, 401);
      assert.equal((await fetch(`${base}/api/preview`, { redirect: 'manual' })).status, 400);
      const out = await fetch(`${base}/api/preview/exit?to=https://evil.example/`, { redirect: 'manual' });
      assert.equal(out.status, 307);
      assert.equal(out.headers.get('location'), '/');
      assert.match(out.headers.get('set-cookie') ?? '', /Max-Age=0/);
    },
  );
});

test('preview behind TLS: the Secure flag follows req.protocol (Express trust proxy)', async () => {
  const preview = exponentialPreview({ client: previewClient });
  await withServer(
    (req, res) => preview(Object.assign(req, { protocol: 'https' }), res),
    async (base) => {
      const ok = await fetch(`${base}/api/preview?token=good`, { redirect: 'manual' });
      assert.match(ok.headers.get('set-cookie') ?? '', /; Secure$/);
    },
  );
});

test('cacheTagHeaders joins tags, keeps previews private and respects private responses', async () => {
  const run = async (cookie: string | undefined, fn: (res: ServerResponse) => void): Promise<Response> => {
    let response: Response | undefined;
    await withServer(
      (_req, res) => {
        fn(res);
        res.end('page');
      },
      async (base) => {
        response = await fetch(base, { headers: cookie ? { Cookie: cookie } : {} });
      },
    );
    return response as Response;
  };
  const tagged = await run(undefined, (res) => {
    cacheTagHeaders(res, ['ez-all', 'c1'], 'cloudflare');
    assert.equal(cacheTagHeaders(res, ['c2'], 'cloudflare'), 'tagged');
  });
  assert.equal(tagged.headers.get('cache-tag'), 'ez-all,c1,c2');
  const preview = await run('exp_preview=abc', (res) => {
    res.setHeader('Cache-Tag', 'old');
    res.setHeader('CDN-Cache-Control', 'max-age=600');
    res.setHeader('Vercel-CDN-Cache-Control', 'max-age=600');
    assert.equal(cacheTagHeaders(res, ['c1'], 'cloudflare'), 'private');
  });
  assert.equal(preview.headers.get('cache-tag'), null);
  assert.equal(preview.headers.get('cache-control'), 'private, no-store');
  assert.equal(preview.headers.get('cdn-cache-control'), null);
  assert.equal(preview.headers.get('vercel-cdn-cache-control'), null);
  assert.match(preview.headers.get('vary') ?? '', /Cookie/);
  const overflow = await run(undefined, (res) => {
    res.setHeader('Cache-Control', 'public, max-age=600');
    assert.equal(cacheTagHeaders(res, Array.from({ length: 3000 }, (_, i) => `c${i}`), 'cloudflare'), 'overflow');
    assert.equal(cacheTagHeaders(res, ['c1'], 'cloudflare'), 'overflow');
  });
  assert.equal(overflow.headers.get('cache-control'), 'no-store');
  assert.equal(overflow.headers.get('cache-tag'), null);
  const missing = await run(undefined, (res) => {
    res.statusCode = 404;
    assert.equal(cacheTagHeaders(res, ['c1'], 'cloudflare'), 'skipped');
  });
  assert.equal(missing.headers.get('cache-tag'), null);
  const already = await run(undefined, (res) => {
    res.setHeader('Cache-Control', 'no-store');
    cacheTagHeaders(res, ['c1'], 'fastly');
  });
  assert.equal(already.headers.get('surrogate-key'), null);
});
