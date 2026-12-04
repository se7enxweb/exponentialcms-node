// applyNodeCacheTags for a framework of your own: any response whose headers you can get, set and remove.
import assert from 'node:assert/strict';
import { applyNodeCacheTags, hasPreviewCookie, tagHeaderName, type CacheTagOptions, type HeaderTarget } from '@exponentialcms/node';
import { show } from '../_mock/site.js';

// a response object of an imaginary framework
class MiniResponse {
  status = 200;
  readonly headers = new Map<string, string>();
}
const target = (res: MiniResponse): HeaderTarget => ({
  get: (name) => res.headers.get(name.toLowerCase()),
  set: (name, value) => void res.headers.set(name.toLowerCase(), value),
  remove: (name) => void res.headers.delete(name.toLowerCase()),
});
function tag(res: MiniResponse, cookieHeader: string | undefined, tags: string[], options: CacheTagOptions = {}) {
  return applyNodeCacheTags(res, target(res), tags, 'netlify', { ...options, status: res.status, preview: hasPreviewCookie(cookieHeader, options.previewCookie) });
}

const page = new MiniResponse();
page.headers.set('cache-control', 'public, s-maxage=60');
assert.equal(tag(page, undefined, ['c1', 'l2']), 'tagged');
assert.equal(tag(page, undefined, ['c3']), 'tagged');
show(Object.fromEntries(page.headers));
assert.equal(page.headers.get(tagHeaderName('netlify').toLowerCase()), 'c1,l2,c3');

const preview = new MiniResponse();
preview.headers.set('cache-control', 'public, s-maxage=60');
assert.equal(tag(preview, 'theme=dark; __Host-exp_preview=exp1.good', ['c1'], { previewCookie: '__Host-exp_preview' }), 'private');
assert.equal(preview.headers.get('cache-control'), 'private, no-store');

const huge = new MiniResponse();
huge.headers.set('cache-control', 'public, s-maxage=60');
assert.equal(tag(huge, undefined, Array.from({ length: 4000 }, (_, i) => `c${i}`)), 'overflow');
assert.equal(tag(huge, undefined, ['c1']), 'overflow'); // remembered for this response object
assert.equal(huge.headers.get('cache-control'), 'no-store');

assert.equal(tagHeaderName('cloudflare'), 'Cache-Tag');
assert.equal(tagHeaderName('akamai'), 'Edge-Cache-Tag');
assert.equal(hasPreviewCookie('exp_preview=x'), true);
