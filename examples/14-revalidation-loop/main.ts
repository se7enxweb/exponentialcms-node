// The whole loop on Express: pages cached by their cache tags, a webhook purging exactly the changed ones.
import assert from 'node:assert/strict';
import express from 'express';
import { createClient } from '@exponentialcms/client';
import { exponentialWebhook } from '@exponentialcms/node/express';
import { SECRET, delivery, listenExpress } from '../_mock/helpers.js';
import { mockSite, show } from '../_mock/site.js';

let title = 'Ten minutes of mobility';
const site = mockSite({
  operations: {
    Page: (r) =>
      r.variables?.['alias'] === 'fitness'
        ? { data: { node: { name: title } }, cacheTags: ['ez-all', 'c312', 'l868', 'pl556'] }
        : { data: { node: { name: 'About us' } }, cacheTags: ['ez-all', 'c58', 'l60', 'pl2'] },
  },
});
const client = createClient({ url: 'https://cms.example.com', fetch: site.fetch });

// an in-process page cache keyed by path, tagged with the answer's cache tags
const pages = new Map<string, { html: string; tags: string[] }>();

const app = express();
app.post('/api/revalidate', exponentialWebhook({
  secret: SECRET,
  invalidate: (tags) => {
    for (const [path, page] of pages) if (page.tags.some((t) => tags.includes(t))) pages.delete(path);
  },
}));
app.get('/{*splat}', async (req, res) => {
  const hit = pages.get(req.path);
  if (hit) return void res.set('X-Cache', 'HIT').send(hit.html);
  const result = await client.execute<{ node: { name: string } | null }>('query Page($alias: String) { node(urlAlias: $alias) { name } }', { alias: req.path.slice(1) });
  const html = `<h1>${result.data.node?.name ?? ''}</h1>`;
  pages.set(req.path, { html, tags: result.cacheTags });
  res.set('X-Cache', 'MISS').send(html);
});

const server = await listenExpress(app);
try {
  const get = async (path: string) => {
    const r = await fetch(`${server.base}${path}`);
    return `${r.headers.get('x-cache') ?? ''} ${await r.text()}`;
  };
  assert.equal(await get('/fitness'), 'MISS <h1>Ten minutes of mobility</h1>');
  assert.equal(await get('/about'), 'MISS <h1>About us</h1>');
  assert.equal(await get('/fitness'), 'HIT <h1>Ten minutes of mobility</h1>');

  title = 'Twelve minutes of mobility'; // an editor publishes
  const d = await delivery({ event: 'update', objectId: 312, nodeIds: [868], parentNodeIds: [556] });
  assert.equal((await fetch(`${server.base}/api/revalidate`, { method: 'POST', body: d.body, headers: d.headers })).status, 204);

  const fresh = await get('/fitness');
  show(fresh);
  assert.equal(fresh, 'MISS <h1>Twelve minutes of mobility</h1>');
  assert.equal(await get('/about'), 'HIT <h1>About us</h1>'); // untouched
} finally {
  await server.close();
}
