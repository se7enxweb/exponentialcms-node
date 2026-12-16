// Hono handlers on a real Node server (node:http + the root helpers of this package as the bridge).
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { readRawBody, sendWebResponse, toWebRequest } from '@exponentialcms/node';
import { exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/hono';
import { SECRET, delivery, demoClient, listen } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const { client } = demoClient();
const purged: string[][] = [];
const app = new Hono();
app.post('/api/revalidate', exponentialWebhook({ secret: SECRET, invalidate: (tags) => void purged.push(tags), limitBytes: 4096 }));
app.get('/api/revalidate', exponentialWebhook({ secret: SECRET, invalidate: () => undefined })); // shows the 405
// a middleware that reads the body first: the webhook handler refuses (500), since the bytes are gone
app.use('/api/parsed', async (c, next) => {
  await c.req.json();
  await next();
});
app.post('/api/parsed', exponentialWebhook({ secret: SECRET, invalidate: () => undefined }));
app.get('/api/preview', exponentialPreview({ client, baseUrl: 'https://www.example.com' }));
app.get('/api/preview/exit', exponentialPreviewExit({ baseUrl: 'https://www.example.com' }));

// Hono on node:http: the Web Request of each Node request, the Response written back
const server = await listen(async (req, res) => {
  const body = req.method === 'GET' || req.method === 'HEAD' ? null : await readRawBody(req, 1_048_576);
  await sendWebResponse(res, await app.fetch(toWebRequest(req, body)));
});
try {
  const d = await delivery();
  assert.equal((await fetch(`${server.base}/api/revalidate`, { method: 'POST', body: d.body, headers: d.headers })).status, 204);
  assert.deepEqual(purged, [['c312', 'l868', 'pl556', 'l556', 'p556', 'dq']]);

  const wrongMethod = await fetch(`${server.base}/api/revalidate`);
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get('allow'), 'POST');

  const again = await delivery();
  const parsed = await fetch(`${server.base}/api/parsed`, { method: 'POST', body: again.body, headers: again.headers });
  show(parsed.status, await parsed.text());
  assert.equal(parsed.status, 500);

  const enter = await fetch(`${server.base}/api/preview?token=exp1.good&to=/news`, { redirect: 'manual' });
  assert.equal(enter.status, 307);
  // baseUrl is https: the cookie is Secure although this server speaks http
  assert.match(enter.headers.get('set-cookie') ?? '', /; Secure$/);
  const exit = await fetch(`${server.base}/api/preview/exit?to=/news`, { redirect: 'manual' });
  assert.equal(exit.headers.get('location'), '/news');
} finally {
  await server.close();
}
