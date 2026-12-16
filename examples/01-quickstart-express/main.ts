// The 30-second start: one Express app with the webhook route, the preview routes and tagged pages.
import assert from 'node:assert/strict';
import express from 'express';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/express';
import { PAGE, SECRET, delivery, demoClient, listenExpress } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const { client } = demoClient(); // a client of the mock site; in your app: createClient({ url, siteaccess })
const purged: string[][] = [];

const app = express();
// 1. the webhook route, before express.json(): its signature is checked over the raw bytes
app.post('/api/revalidate', exponentialWebhook({ secret: SECRET, invalidate: (tags) => void purged.push(tags) }));
// 2. the preview routes
app.get('/api/preview', exponentialPreview({ client }));
app.get('/api/preview/exit', exponentialPreviewExit());
// 3. everything else may parse JSON
app.use(express.json());
// 4. pages, tagged for the CDN
app.get('/{*splat}', async (req, res) => {
  res.set('Cache-Control', 'public, s-maxage=300');
  const result = await client.execute<{ node: { name: string } | null }>(PAGE, { alias: req.path.slice(1) });
  cacheTagHeaders(res, result.cacheTags, 'cloudflare');
  res.send(`<h1>${result.data.node?.name ?? ''}</h1>`);
});

const server = await listenExpress(app);
try {
  const page = await fetch(`${server.base}/fitness`);
  show(page.status, page.headers.get('cache-tag'), await page.text());
  assert.equal(page.headers.get('cache-tag'), 'ez-all,c312,ct16,s1,l868,pl556,p2,p556,p868');

  const hook = await delivery({ event: 'update', objectId: 312, nodeIds: [868], parentNodeIds: [556] });
  const answer = await fetch(`${server.base}/api/revalidate`, { method: 'POST', body: hook.body, headers: hook.headers });
  assert.equal(answer.status, 204);
  assert.deepEqual(purged, [['c312', 'l868', 'pl556', 'l556', 'p556', 'dq']]);

  const preview = await fetch(`${server.base}/api/preview?token=exp1.good&to=/fitness`, { redirect: 'manual' });
  assert.equal(preview.status, 307);
  assert.equal(preview.headers.get('location'), '/fitness');
} finally {
  await server.close();
}
