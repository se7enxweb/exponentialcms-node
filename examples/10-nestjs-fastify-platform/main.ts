// The NestJS helpers on the Fastify platform: @Req() is a Fastify request (with rawBody when Nest keeps it), @Res() a
// Fastify reply. This example builds them with Fastify itself and a raw-keeping JSON parser, as Nest's
// { rawBody: true } does, and calls the helpers as controller methods would.
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { cacheTagHeaders, exponentialPreview, exponentialWebhook } from '@exponentialcms/node/nestjs';
import { PAGE, SECRET, delivery, demoClient } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const { client } = demoClient();
const purged: string[][] = [];
const webhook = exponentialWebhook({ secret: SECRET, invalidate: (tags) => void purged.push(tags) });
const preview = exponentialPreview({ client });

const app = Fastify();
// what Nest's Fastify adapter does with rawBody: true: parse JSON, keep the bytes on the request
app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, body, done) => {
  (request as typeof request & { rawBody?: Buffer }).rawBody = body as Buffer;
  try {
    done(null, JSON.parse((body as Buffer).toString('utf8')));
  } catch (error) {
    done(error as Error);
  }
});
app.post('/api/revalidate', (request, reply) => webhook(request, reply));
app.get('/api/preview', (request, reply) => preview(request, reply));
app.get('/*', async (request, reply) => {
  reply.header('Cache-Control', 'public, s-maxage=300');
  const result = await client.execute(PAGE, { alias: request.url.slice(1) });
  cacheTagHeaders(request, reply, result.cacheTags, 'akamai');
  return result.data;
});

const base = await app.listen({ port: 0, host: '127.0.0.1' });
try {
  const d = await delivery();
  assert.equal((await fetch(`${base}/api/revalidate`, { method: 'POST', body: d.body, headers: d.headers })).status, 204);
  assert.deepEqual(purged, [['c312', 'l868', 'pl556', 'l556', 'p556', 'dq']]);
  assert.equal((await fetch(`${base}/api/preview?token=exp1.forged`, { redirect: 'manual' })).status, 401);
  const page = await fetch(`${base}/fitness`);
  show(page.headers.get('edge-cache-tag'));
  assert.match(page.headers.get('edge-cache-tag') ?? '', /c312/);
} finally {
  await app.close();
}
