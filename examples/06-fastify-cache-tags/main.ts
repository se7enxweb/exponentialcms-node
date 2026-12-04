// Tagging Fastify replies for a CDN, with custom route names and without the exit route.
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { cacheTagHeaders, exponentialFastify } from '@exponentialcms/node/fastify';
import { PAGE, demoClient } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const { client } = demoClient();
const app = Fastify();
await app.register(exponentialFastify, { preview: { client, route: '/draft' }, previewExit: false });
app.get('/*', async (request, reply) => {
  reply.header('Cache-Control', 'public, s-maxage=300');
  const result = await client.execute<{ node: { name: string } | null }>(PAGE, { alias: request.url.slice(1) });
  const outcome = cacheTagHeaders(request, reply, result.cacheTags, 'fastly', { prefix: 'site-' });
  reply.header('X-Outcome', outcome);
  return { name: result.data.node?.name };
});

const base = await app.listen({ port: 0, host: '127.0.0.1' });
try {
  const page = await fetch(`${base}/fitness`);
  show(page.headers.get('surrogate-key'));
  assert.equal(page.headers.get('x-outcome'), 'tagged');
  assert.equal(page.headers.get('surrogate-key'), 'site-ez-all site-c312 site-ct16 site-s1 site-l868 site-pl556 site-p2 site-p556 site-p868');

  const preview = await fetch(`${base}/fitness`, { headers: { Cookie: 'exp_preview=exp1.good' } });
  assert.equal(preview.headers.get('x-outcome'), 'private');
  assert.equal(preview.headers.get('cache-control'), 'private, no-store');
  assert.equal(preview.headers.get('surrogate-key'), null);

  assert.equal((await fetch(`${base}/draft?token=exp1.good`, { redirect: 'manual' })).status, 307);
  // no exit route: the catch-all page answers instead
  assert.equal((await fetch(`${base}/preview/exit`)).headers.get('x-outcome'), 'tagged');
} finally {
  await app.close();
}
