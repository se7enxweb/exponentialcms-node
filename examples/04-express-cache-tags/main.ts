// cacheTagHeaders on Express responses: one CDN header for every query of a page, and every case where it refuses.
import assert from 'node:assert/strict';
import express from 'express';
import { cacheTagHeaders } from '@exponentialcms/node/express';
import { listenExpress } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const outcomes: string[] = [];
const app = express();
app.get('/page', (_req, res) => {
  res.set('Cache-Control', 'public, s-maxage=600');
  outcomes.push(cacheTagHeaders(res, ['ez-all', 'c58', 'l60'], 'cloudflare')); // the page's query
  outcomes.push(cacheTagHeaders(res, ['ez-all', 'c2', 'l2', 'pl2'], 'cloudflare')); // the menu's query: joined
  res.send('page');
});
app.get('/prefixed', (_req, res) => {
  res.set('Cache-Control', 'public, s-maxage=600');
  cacheTagHeaders(res, ['c58'], 'fastly', { prefix: 'blog-' });
  res.send('prefixed');
});
app.get('/sets-cookie', (_req, res) => {
  res.set('Cache-Control', 'public, s-maxage=600').cookie('cart', '1');
  outcomes.push(cacheTagHeaders(res, ['c58'], 'cloudflare'));
  res.send('private');
});
app.get('/missing', (_req, res) => {
  res.status(404).set('Cache-Control', 'public, max-age=60');
  outcomes.push(cacheTagHeaders(res, ['c58'], 'cloudflare'));
  res.send('not found');
});
app.get('/huge', (_req, res) => {
  res.set('Cache-Control', 'public, s-maxage=600').set('CDN-Cache-Control', 'max-age=600');
  outcomes.push(cacheTagHeaders(res, Array.from({ length: 4000 }, (_, i) => `c${i}`), 'cloudflare', { overflowCacheControl: 'public, max-age=30' }));
  res.send('too many tags');
});

const server = await listenExpress(app);
try {
  const page = await fetch(`${server.base}/page`);
  show(page.headers.get('cache-tag'));
  assert.equal(page.headers.get('cache-tag'), 'ez-all,c58,l60,c2,l2,pl2');

  assert.equal((await fetch(`${server.base}/prefixed`)).headers.get('surrogate-key'), 'blog-c58');

  const cookie = await fetch(`${server.base}/sets-cookie`);
  assert.equal(cookie.headers.get('cache-control'), 'private, no-store');
  assert.equal(cookie.headers.get('cache-tag'), null);
  assert.match(cookie.headers.get('vary') ?? '', /Cookie/);

  const missing = await fetch(`${server.base}/missing`);
  assert.equal(missing.headers.get('cache-tag'), null);

  const preview = await fetch(`${server.base}/page`, { headers: { Cookie: 'exp_preview=exp1.good' } });
  assert.equal(preview.headers.get('cache-control'), 'private, no-store');
  assert.equal(preview.headers.get('cache-tag'), null);

  const huge = await fetch(`${server.base}/huge`);
  assert.equal(huge.headers.get('cache-control'), 'public, max-age=30');
  assert.equal(huge.headers.get('cdn-cache-control'), null);
  assert.equal(huge.headers.get('cache-tag'), null);

  assert.deepEqual(outcomes, ['tagged', 'tagged', 'private', 'skipped', 'private', 'private', 'overflow']);
} finally {
  await server.close();
}
