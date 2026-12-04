// cacheTagHeaders on a Hono context: tags joined on c.res, previews private, overflow handled.
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { cacheTagHeaders } from '@exponentialcms/node/hono';
import { PAGE, demoClient } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const { client } = demoClient();
const app = new Hono();
app.get('/many', (c) => {
  c.header('Cache-Control', 'public, s-maxage=300');
  const outcome = cacheTagHeaders(c, Array.from({ length: 4000 }, (_, i) => `c${i}`), 'cloudflare');
  return c.text(outcome);
});
app.get('/*', async (c) => {
  c.header('Cache-Control', 'public, s-maxage=300');
  const result = await client.execute<{ node: { name: string } | null }>(PAGE, { alias: c.req.path.slice(1) });
  const outcome = cacheTagHeaders(c, result.cacheTags, 'cloudflare');
  cacheTagHeaders(c, ['c2', 'l2'], 'cloudflare'); // a second query of the page: joined
  return c.json({ name: result.data.node?.name, outcome });
});

// Hono's own app.request() runs a request in memory: handy in tests
const page = await app.request('/fitness');
show(page.headers.get('cache-tag'));
assert.equal(page.headers.get('cache-tag'), 'ez-all,c312,ct16,s1,l868,pl556,p2,p556,p868,c2,l2');
assert.deepEqual(await page.json(), { name: 'Page fitness', outcome: 'tagged' });

const preview = await app.request('/fitness', { headers: { Cookie: 'exp_preview=exp1.good' } });
assert.equal(preview.headers.get('cache-control'), 'private, no-store');
assert.equal(preview.headers.get('cache-tag'), null);
assert.equal(preview.headers.get('vary'), 'Cookie');

const many = await app.request('/many');
assert.equal(await many.text(), 'overflow');
assert.equal(many.headers.get('cache-control'), 'no-store');
