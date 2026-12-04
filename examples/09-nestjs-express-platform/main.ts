// The NestJS helpers on the Express platform. Nest hands a controller the Express request and response of @Req() and
// @Res(); with NestFactory.create(AppModule, { rawBody: true }) it keeps the bytes in req.rawBody. This example builds
// exactly those objects with Express (express.json with a verify callback, as Nest does) and calls the helpers the
// way the controller methods do.
import assert from 'node:assert/strict';
import express from 'express';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/nestjs';
import { PAGE, SECRET, delivery, demoClient, listenExpress } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const { client } = demoClient();
const purged: string[][] = [];
const logged: string[] = [];

// what the controller holds (see docs/nestjs.md for the decorated class)
const controller = {
  webhook: exponentialWebhook({ secret: SECRET, invalidate: (tags) => void purged.push(tags), logger: { error: (message) => void logged.push(message) } }),
  failing: exponentialWebhook({ secret: SECRET, invalidate: () => Promise.reject(new Error('CDN down')), logger: { error: (message) => void logged.push(message) } }),
  preview: exponentialPreview({ client }),
  previewExit: exponentialPreviewExit(),
};

const app = express();
// rawBody: true of Nest = the JSON body parser keeps the bytes
app.use(express.json({ verify: (req, _res, buf) => void ((req as typeof req & { rawBody?: Buffer }).rawBody = buf) }));
app.post('/api/revalidate', (req, res) => controller.webhook(req, res));
app.post('/api/failing', (req, res) => controller.failing(req, res));
app.get('/api/preview', (req, res) => controller.preview(req, res));
app.get('/api/preview/exit', (req, res) => controller.previewExit(req, res));
// @Res({ passthrough: true }): the method tags the response and returns data
app.get('/{*splat}', async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=300');
  const result = await client.execute(PAGE, { alias: req.path.slice(1) });
  cacheTagHeaders(req, res, result.cacheTags, 'cloudflare');
  res.json(result.data);
});

const server = await listenExpress(app);
try {
  const d = await delivery();
  assert.equal((await fetch(`${server.base}/api/revalidate`, { method: 'POST', body: d.body, headers: d.headers })).status, 204);
  assert.equal(purged.length, 1);

  // an error of invalidate: 500, logged, nothing thrown at Nest
  const e = await delivery();
  const failing = await fetch(`${server.base}/api/failing`, { method: 'POST', body: e.body, headers: e.headers });
  assert.equal(failing.status, 500);
  assert.deepEqual(logged, ['the Exponential webhook could not be handled']);

  assert.equal((await fetch(`${server.base}/api/preview?token=exp1.good`, { redirect: 'manual' })).status, 307);
  assert.equal((await fetch(`${server.base}/api/preview/exit`, { redirect: 'manual' })).status, 307);

  const page = await fetch(`${server.base}/fitness`);
  show(page.headers.get('cache-tag'));
  assert.match(page.headers.get('cache-tag') ?? '', /^ez-all,c312/);
} finally {
  await server.close();
}
