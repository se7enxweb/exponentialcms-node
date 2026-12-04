// Every way an Express webhook route can get its raw body, and every answer it gives.
import assert from 'node:assert/strict';
import express from 'express';
import { exponentialWebhook } from '@exponentialcms/node/express';
import { SECRET, delivery, listenExpress } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const purged: string[][] = [];
const hook = exponentialWebhook({ secret: SECRET, invalidate: (tags) => void purged.push(tags), limitBytes: 4096 });

const app = express();
// A: no parser before the route: the handler reads the stream itself
app.post('/stream', hook);
// B: express.raw() on the route: the handler takes the Buffer it kept
app.post('/raw', express.raw({ type: 'application/json' }), hook);
// C: express.json() with a verify callback that keeps the bytes in req.rawBody
app.post(
  '/verify',
  express.json({
    verify: (req, _res, buf) => {
      (req as typeof req & { rawBody?: Buffer }).rawBody = buf;
    },
  }),
  hook,
);
// D: express.json() without keeping the bytes: the handler refuses to verify a re-serialized copy (500)
app.post('/parsed', express.json(), hook);
// an error of invalidate() goes to Express's error handler
app.post('/failing', exponentialWebhook({ secret: SECRET, invalidate: () => Promise.reject(new Error('CDN down')) }));
app.use((error: Error, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  void next;
  res.status(502).send(`error handler: ${error.message}`);
});

const server = await listenExpress(app);
const post = async (path: string, body: string, headers: Record<string, string>) =>
  fetch(`${server.base}${path}`, { method: 'POST', body, headers });
try {
  for (const path of ['/stream', '/raw', '/verify']) {
    const d = await delivery();
    assert.equal((await post(path, d.body, d.headers)).status, 204, path);
  }
  assert.equal(purged.length, 3);

  const d = await delivery();
  const parsed = await post('/parsed', d.body, d.headers);
  show(parsed.status, await parsed.text());
  assert.equal(parsed.status, 500);

  // the same delivery again: a duplicate, purged once
  const once = await delivery({}, { deliveryId: 'same-id' });
  assert.equal((await post('/stream', once.body, once.headers)).status, 204);
  assert.equal((await post('/stream', once.body, once.headers)).status, 200);

  // forged, reformatted, too large, wrong method
  const forged = await delivery({}, { secret: 'another-secret' });
  assert.equal((await post('/stream', forged.body, forged.headers)).status, 401);
  const pretty = JSON.stringify(JSON.parse(d.body), null, 2); // other bytes, same JSON: not what was signed
  assert.equal((await post('/stream', pretty, d.headers)).status, 401);
  assert.equal((await post('/stream', 'x'.repeat(8192), d.headers)).status, 413);
  const get = await fetch(`${server.base}/stream`);
  assert.equal(get.status, 404); // Express routes only POST here; the handler itself answers 405 to other methods

  const failing = await post('/failing', d.body, d.headers);
  assert.equal(failing.status, 502);
  assert.equal(await failing.text(), 'error handler: CDN down');
} finally {
  await server.close();
}
