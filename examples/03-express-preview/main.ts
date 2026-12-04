// Draft previews in Express: enter with a token, see the draft privately, leave; Secure cookies behind a proxy.
import assert from 'node:assert/strict';
import express from 'express';
import { previewTokenFromRequest } from '@exponentialcms/client';
import { toWebRequest } from '@exponentialcms/node';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit } from '@exponentialcms/node/express';
import { demoClient, listenExpress } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const { client } = demoClient();
const app = express();
app.set('trust proxy', 'loopback'); // the proxy in front ends TLS and sets X-Forwarded-Proto
app.get('/api/preview', exponentialPreview({ client, maxAgeSeconds: 900 }));
app.get('/api/preview/exit', exponentialPreviewExit());
app.get('/{*splat}', async (req, res) => {
  res.set('Cache-Control', 'public, s-maxage=300');
  const token = previewTokenFromRequest(toWebRequest(req));
  const result = token
    ? await client.execute<{ preview: { name: string } | null }>('query Draft($token: String!) { preview(token: $token) { name } }', { token })
    : await client.execute<{ node: { name: string } | null }>('query Page($alias: String) { node(urlAlias: $alias) { name } }', { alias: req.path.slice(1) });
  cacheTagHeaders(res, result.cacheTags, 'fastly'); // with the preview cookie: private, no tags
  res.send(JSON.stringify(result.data));
});

const server = await listenExpress(app);
try {
  const enter = await fetch(`${server.base}/api/preview?token=exp1.good&to=/news`, { redirect: 'manual', headers: { 'X-Forwarded-Proto': 'https' } });
  const cookie = enter.headers.get('set-cookie') ?? '';
  show(enter.status, enter.headers.get('location'), cookie);
  assert.equal(enter.status, 307);
  assert.match(cookie, /^exp_preview=exp1\.good; Path=\/; HttpOnly; SameSite=Lax; Max-Age=900; Secure$/);
  assert.equal(enter.headers.get('cache-control'), 'no-store');

  const draft = await fetch(`${server.base}/news`, { headers: { Cookie: 'exp_preview=exp1.good' } });
  assert.equal(await draft.text(), '{"preview":{"name":"Draft of the page"}}');
  assert.equal(draft.headers.get('cache-control'), 'private, no-store');
  assert.equal(draft.headers.get('surrogate-key'), null);

  const published = await fetch(`${server.base}/news`);
  assert.match(published.headers.get('surrogate-key') ?? '', /c312/);

  assert.equal((await fetch(`${server.base}/api/preview?token=exp1.forged`, { redirect: 'manual' })).status, 401);
  assert.equal((await fetch(`${server.base}/api/preview`, { redirect: 'manual' })).status, 400);
  const offsite = await fetch(`${server.base}/api/preview?token=exp1.good&to=//evil.example`, { redirect: 'manual' });
  assert.equal(offsite.headers.get('location'), '/');

  const exit = await fetch(`${server.base}/api/preview/exit?to=/news`, { redirect: 'manual' });
  assert.match(exit.headers.get('set-cookie') ?? '', /Max-Age=0/);
} finally {
  await server.close();
}
