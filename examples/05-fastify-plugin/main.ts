// The Fastify plugin: webhook and preview routes in a context of their own, with raw bodies only there.
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { exponentialFastify } from '@exponentialcms/node/fastify';
import { SECRET, delivery, demoClient } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const { client } = demoClient();
const purged: string[][] = [];

const app = Fastify();
await app.register(exponentialFastify, {
  prefix: '/api',
  bodyLimit: 64 * 1024,
  webhook: { secret: SECRET, invalidate: (tags) => void purged.push(tags) },
  preview: { client, secure: true },
}); // POST /api/revalidate, GET /api/preview, GET /api/preview/exit
// the rest of the app keeps Fastify's JSON parser: the plugin changed only its own context
app.post('/echo', async (request) => ({ youSent: request.body }));

const base = await app.listen({ port: 0, host: '127.0.0.1' });
try {
  const d = await delivery({ event: 'move', objectId: 312, nodeIds: [868], oldParentNodeId: 556, newParentNodeId: 557 });
  const hook = await fetch(`${base}/api/revalidate`, { method: 'POST', body: d.body, headers: d.headers });
  assert.equal(hook.status, 204);
  assert.deepEqual(purged[0], ['c312', 'l868', 'pl556', 'l556', 'p556', 'pl557', 'l557', 'p557', 'dq']);

  const forged = await delivery({}, { secret: 'wrong' });
  assert.equal((await fetch(`${base}/api/revalidate`, { method: 'POST', body: forged.body, headers: forged.headers })).status, 401);
  const big = await fetch(`${base}/api/revalidate`, { method: 'POST', body: 'x'.repeat(100_000), headers: d.headers });
  assert.equal(big.status, 413);

  const enter = await fetch(`${base}/api/preview?token=exp1.good&to=/news`, { redirect: 'manual' });
  assert.equal(enter.status, 307);
  assert.match(enter.headers.get('set-cookie') ?? '', /HttpOnly; SameSite=Lax; Max-Age=600; Secure/);
  const exit = await fetch(`${base}/api/preview/exit`, { redirect: 'manual' });
  assert.match(exit.headers.get('set-cookie') ?? '', /Max-Age=0/);

  const echo = await fetch(`${base}/echo`, { method: 'POST', body: '{"a":1}', headers: { 'Content-Type': 'application/json' } });
  show(await echo.clone().text());
  assert.deepEqual(await echo.json(), { youSent: { a: 1 } });
} finally {
  await app.close();
}
