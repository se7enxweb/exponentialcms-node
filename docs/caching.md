# Caching, CDN headers and private drafts

**What this is.** How to cache the pages your Node server renders from Exponential, in a CDN or in your own cache,
and purge exactly the pages a change concerns: cache tags, `cacheTagHeaders`, the webhook purge, and the rules that
keep drafts and personal pages out of shared caches. **When to use it.** Any server that renders Exponential content
for more than a handful of visitors.

Quick example, with Express and Cloudflare:

```ts
import express from 'express';
import { cacheTagHeaders, exponentialWebhook } from '@exponentialcms/node/express';

const app = express();
app.post('/api/revalidate', exponentialWebhook({ secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) }));
app.get('/{*splat}', async (req, res) => {
  res.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=60');
  const result = await client.execute(PAGE, { alias: req.path.slice(1) });
  cacheTagHeaders(res, result.cacheTags, 'cloudflare');
  res.send(render(result.data));
});
```

## The loop

```text
1. a visitor asks for /fitness        -> your server queries Exponential, gets data + cacheTags
2. your server answers                -> Cache-Control: public, s-maxage=...  Cache-Tag: ez-all,c312,l868,pl556,...
3. the CDN keeps the page under its tags
4. an editor publishes object 312     -> Exponential sends a webhook to /api/revalidate
5. exponentialWebhook verifies it      -> invalidate(['c312', 'l868', 'pl556', 'l556', 'p556', 'dq'])
6. you call the CDN's purge-by-tag API -> only the pages showing 312, its location, a list below its parent or a
                                          search answer are dropped
```

## Cache tags

Every answer of a query names the purge tags of what it shows (`ClientResult.cacheTags`):

| Tag | Named for |
|---|---|
| `ez-all` | every answer |
| `c<object>` | a content object of the answer |
| `ct<class>`, `s<section>` | its class, its section |
| `l<node>` | the location it was reached by |
| `pl<node>` | the parent of a location; also a list below that location |
| `p<node>` | each node of the path (subtree) |
| `dq` | a search: anything can change what it finds |

An event purges what Exponential's own purge tags name: `c<objectId>`, `l<node>` for its nodes, `pl<parent>`,
`l<parent>` and `p<parent>` for each parent (both parents of a move), `p<node>` for every node of its paths when the
event names them (lists deeper than the children), and `dq` (search answers) for every kind that changes content; or
`ez-all` for a `clear`. An event that names no ids purges `ez-all`, to be safe. A `ping` purges nothing.

## `cacheTagHeaders` in each adapter

| Adapter | Call |
|---|---|
| Express | `cacheTagHeaders(res, tags, cdn?, options?)` |
| Fastify | `cacheTagHeaders(request, reply, tags, cdn?, options?)` |
| Hono | `cacheTagHeaders(c, tags, cdn?, options?)` |
| NestJS | `cacheTagHeaders(req, res, tags, cdn?, options?)` |
| anything else | `applyNodeCacheTags(key, target, tags, cdn, { status, preview, ...options })` |

Rules, the same everywhere:

1. **Set the status and `Cache-Control` first**, then call it. It reads both.
2. **Call it once per query** of the page; tags are merged into one header.
3. **It never makes an answer more public than it is**:

| The answer | Outcome | What it does |
|---|---|---|
| the request carries the preview cookie | `private` | `Cache-Control: private, no-store`, removes every tag header and CDN cache header, adds `Vary: Cookie` |
| it sets a cookie (`Set-Cookie`) | `private` | as above |
| `Cache-Control` already `private` or `no-store` | `private` | removes tag and CDN cache headers |
| status not 2xx | `skipped` | nothing |
| the tags do not fit one header (16 000 characters) | `overflow` | removes tags and CDN cache headers, sets `overflowCacheControl` (default `no-store`); later calls on the same response stay `overflow` |
| otherwise | `tagged` | the CDN's tag header holds the merged tags |

The CDN cache headers it removes when an answer must not be shared: `CDN-Cache-Control`,
`Cloudflare-CDN-Cache-Control`, `Vercel-CDN-Cache-Control`, `Netlify-CDN-Cache-Control`, `Surrogate-Control`,
`Edge-Control`, `X-Accel-Expires`.

## Purging the CDN

`invalidate` receives the tags; call your CDN's API there and **throw** when the purge failed, so the site retries the
delivery:

```ts
import { exponentialWebhook } from '@exponentialcms/node/express';

const webhook = exponentialWebhook({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: async (tags) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${process.env['CF_ZONE'] ?? ''}/purge_cache`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env['CF_TOKEN'] ?? ''}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tags }),
    });
    if (!response.ok) throw new Error(`Cloudflare purge failed: ${response.status}`);
  },
});
```

| CDN | Purge API | Note |
|---|---|---|
| Cloudflare | `POST /zones/:zone/purge_cache` with `{ "tags": [...] }` | a call takes a limited number of tags: split long lists |
| Fastly | `POST /service/:id/purge` with `Surrogate-Key: a b c` | batch purge takes a limited number of keys per call |
| Netlify | `POST /api/v1/purge` with `{ "cache_tags": [...] }` | |
| Akamai | Fast Purge API, `tag` endpoint | tags at most 128 characters |
| Varnish with xkey | a `PURGE` request with `xkey: a b c` | use `cdn: 'exponential'` and map the header in VCL |

These are the vendors' APIs, not part of this package; check their current documentation for limits and plans.

## Several sites in one CDN zone

Prefix the tags (`prefix: 'blog-'` in `cacheTagHeaders`) and use the same prefix in the webhook (`tagPrefix: 'blog-'`).
Without a prefix, `c312` of one site would purge `c312` of another.

## Your own cache instead of a CDN

`invalidate` can purge anything keyed by tags: Redis sets per tag, an in-process map (example 14), your framework's
data cache. Keep the tags with each entry, and delete every entry that has any of the purged tags.

## Drafts and personal pages

- A page rendered with a preview token must never be shared: `cacheTagHeaders` makes every request with the preview
  cookie private. If you name the cookie differently, pass `previewCookie` (and `cookieName` to the preview routes).
- A page for a signed-in visitor: set `Cache-Control: private` yourself; `cacheTagHeaders` then leaves it untagged.
- A response that sets any cookie is made private: a CDN must not hand one visitor's cookie to another.

## What a purge does not catch

- pages that show content found by a search (`dq`): purge `dq` too on every event, or give such pages a short
  lifetime;
- content reached through relations the event does not name: give those pages a lifetime you can live with;
- a missed webhook (your server was down for longer than the site retries): always set a finite `s-maxage`.

## Checklist

- [ ] `Cache-Control` with a finite `s-maxage` on every cacheable page
- [ ] `cacheTagHeaders` after every query of a page
- [ ] the webhook end point with `--events=publish,update,move,hide,reveal,trash,delete,clear`
- [ ] `invalidate` throws when the purge failed
- [ ] the same prefix on both sides
- [ ] previews tested: a page with the cookie has `private, no-store` and no tag header
