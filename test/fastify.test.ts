import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cacheTagHeaders,
  exponentialFastify,
  type ContentTypeParserLike,
  type FastifyInstanceLike,
  type FastifyReplyLike,
  type FastifyRequestLike,
  type FastifyRouteHandlerLike,
} from '../src/fastify.js';
import { SECRET, previewClient, signed } from './helpers.js';

/** A tiny fake of an encapsulated Fastify instance: it records parsers and routes and runs a request through them. */
function fakeFastify() {
  const routes = new Map<string, { handler: FastifyRouteHandlerLike; bodyLimit?: number | undefined }>();
  const parsers: { type: string; options: { parseAs: 'buffer'; bodyLimit?: number }; parser: ContentTypeParserLike }[] = [];
  let removed = 0;
  const instance: FastifyInstanceLike = {
    removeAllContentTypeParsers: () => void removed++,
    addContentTypeParser: (type, options, parser) => void parsers.push({ type, options, parser }),
    route: (o) => {
      for (const method of Array.isArray(o.method) ? o.method : [o.method]) routes.set(`${method} ${o.url}`, { handler: o.handler, bodyLimit: o.bodyLimit });
    },
  };
  async function inject(method: string, url: string, headers: Record<string, string> = {}, body?: string) {
    const route = routes.get(`${method} ${url.split('?')[0]}`);
    if (!route) return { status: 404, headers: {} as Record<string, string | string[]>, body: '' };
    // the parser of the plugin turns the body into a Buffer, as Fastify does with parseAs: 'buffer'
    let parsed: unknown;
    if (body !== undefined) {
      const parser = parsers[0];
      assert.ok(parser);
      parser.parser({}, Buffer.from(body), (error, value) => {
        assert.equal(error, null);
        parsed = value;
      });
    }
    const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const request: FastifyRequestLike = { raw: { method, url, headers: { host: 'www.example.com', ...lower } }, body: parsed, headers: lower };
    const out = { status: 200, headers: {} as Record<string, string | string[]>, body: '' };
    const reply: FastifyReplyLike = {
      code: (s) => ((out.status = s), reply),
      header: (n, v) => ((out.headers[n.toLowerCase()] = v), reply),
      removeHeader: (n) => (Reflect.deleteProperty(out.headers, n.toLowerCase()), reply),
      getHeader: (n) => out.headers[n.toLowerCase()],
      send: (p) => ((out.body = p ?? ''), reply),
    };
    await route.handler(request, reply);
    return out;
  }
  return { instance, inject, routes, parsers, removed: () => removed };
}

test('the plugin keeps bodies raw in its own context and registers the routes', async () => {
  const dropped: string[] = [];
  const fake = fakeFastify();
  await exponentialFastify(fake.instance, {
    webhook: { secret: SECRET, invalidate: (tags) => void dropped.push(...tags) },
    preview: { client: previewClient },
    bodyLimit: 4096,
  });
  assert.equal(fake.removed(), 1, 'the JSON parser of this context is removed');
  assert.equal(fake.parsers[0]?.type, '*');
  assert.deepEqual(fake.parsers[0]?.options, { parseAs: 'buffer', bodyLimit: 4096 });
  assert.deepEqual([...fake.routes.keys()].sort(), ['GET /preview', 'GET /preview/exit', 'HEAD /preview', 'HEAD /preview/exit', 'POST /revalidate']);
  assert.equal(fake.routes.get('POST /revalidate')?.bodyLimit, 4096);

  const ok = await signed();
  assert.equal((await fake.inject('POST', '/revalidate', ok.headers, ok.body)).status, 204);
  assert.deepEqual(dropped, ['c7', 'l9', 'dq']);
  const forged = await signed(undefined, 'other');
  assert.equal((await fake.inject('POST', '/revalidate', forged.headers, forged.body)).status, 401);
  assert.equal((await fake.inject('POST', '/revalidate', ok.headers)).status, 401, 'no body: nothing verifies');

  const preview = await fake.inject('GET', '/preview?token=good&to=//evil.example');
  assert.equal(preview.status, 307);
  assert.equal(preview.headers['location'], '/');
  assert.deepEqual(preview.headers['set-cookie'], ['exp_preview=good; Path=/; HttpOnly; SameSite=Lax; Max-Age=600']);
  assert.equal((await fake.inject('GET', '/preview?token=nope')).status, 401);
  const exit = await fake.inject('GET', '/preview/exit?to=/a');
  assert.equal(exit.headers['location'], '/a');
});

test('routes are optional and can be renamed; a route must be a path', async () => {
  const fake = fakeFastify();
  await exponentialFastify(fake.instance, {
    webhook: { secret: SECRET, invalidate: () => undefined, route: '/hooks/exp' },
    previewExit: { route: '/leave', cookieName: 'p' },
  });
  assert.deepEqual([...fake.routes.keys()].sort(), ['GET /leave', 'HEAD /leave', 'POST /hooks/exp']);
  const exit = await fake.inject('GET', '/leave');
  assert.match(String(exit.headers['set-cookie']), /^p=;/);
  const none = fakeFastify();
  await exponentialFastify(none.instance, { preview: { client: previewClient }, previewExit: false });
  assert.deepEqual([...none.routes.keys()].sort(), ['GET /preview', 'HEAD /preview']);
  await assert.rejects(exponentialFastify(fakeFastify().instance, { webhook: { secret: 's', invalidate: () => undefined, route: 'x' } }), TypeError);
});

test('cacheTagHeaders on a reply', () => {
  const headers: Record<string, string | string[]> = {};
  const reply: FastifyReplyLike = {
    code: () => reply,
    header: (n, v) => ((headers[n] = v), reply),
    removeHeader: (n) => (Reflect.deleteProperty(headers, n), reply),
    getHeader: (n) => headers[n],
    send: () => reply,
  };
  cacheTagHeaders({ headers: {} }, reply, ['ez-all'], 'netlify');
  cacheTagHeaders({ headers: {} }, reply, ['c5'], 'netlify');
  assert.equal(headers['Netlify-Cache-Tag'], 'ez-all,c5');
  cacheTagHeaders({ headers: { cookie: 'exp_preview=t' } }, reply, ['c6'], 'netlify');
  assert.equal(headers['Netlify-Cache-Tag'], undefined);
  assert.equal(headers['Cache-Control'], 'private, no-store');
});

test('preview options carry secure and baseUrl; bodyLimit is checked when the plugin registers', async () => {
  const fake = fakeFastify();
  await exponentialFastify(fake.instance, { preview: { client: previewClient, secure: true, baseUrl: 'https://www.example.com' } });
  const preview = await fake.inject('GET', '/preview?token=good&to=/a');
  assert.equal(preview.status, 307);
  assert.match(String(preview.headers['set-cookie']), /; Secure$/);
  for (const bad of [Number.NaN, -1, 0, 2.5]) {
    await assert.rejects(exponentialFastify(fakeFastify().instance, { bodyLimit: bad }), TypeError);
  }
});

test('cacheTagHeaders on a reply: preview drops CDN headers, overflow is no-store', () => {
  const headers: Record<string, string | string[]> = { 'CDN-Cache-Control': 'max-age=600' };
  const reply: FastifyReplyLike = {
    code: () => reply,
    header: (n, v) => ((headers[n] = v), reply),
    removeHeader: (n) => (Reflect.deleteProperty(headers, n), reply),
    getHeader: (n) => headers[n],
    send: () => reply,
  };
  assert.equal(cacheTagHeaders({ headers: { cookie: 'exp_preview=t' } }, reply, ['c1'], 'cloudflare'), 'private');
  assert.equal(headers['CDN-Cache-Control'], undefined);
  const other: Record<string, string | string[]> = {};
  const reply2: FastifyReplyLike = {
    code: () => reply2,
    header: (n, v) => ((other[n] = v), reply2),
    removeHeader: (n) => (Reflect.deleteProperty(other, n), reply2),
    getHeader: (n) => other[n],
    send: () => reply2,
    statusCode: 200,
  };
  assert.equal(cacheTagHeaders({ headers: {} }, reply2, Array.from({ length: 3000 }, (_, i) => `c${i}`), 'cloudflare'), 'overflow');
  assert.equal(other['Cache-Control'], 'no-store');
});
