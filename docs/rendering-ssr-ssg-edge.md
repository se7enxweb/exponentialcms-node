# SSR, SSG and the edge

**What this is.** Where `@exponentialcms/node` fits when pages are rendered per request (SSR), built ahead of time
(SSG), or rendered at the edge, and which adapter to use in each. **When to use it.** Planning an architecture.

Quick example, the SSR shape this package is made for (Fastify):

```ts
import Fastify from 'fastify';
import { cacheTagHeaders, exponentialFastify } from '@exponentialcms/node/fastify';

const app = Fastify();
await app.register(exponentialFastify, { prefix: '/api', webhook: { secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) }, preview: { client } });
app.get('/*', async (request, reply) => {
  reply.header('Cache-Control', 'public, s-maxage=600');
  const result = await client.execute(PAGE, { alias: request.url.slice(1) });
  cacheTagHeaders(request, reply, result.cacheTags, 'fastly');
  return render(result.data);
});
```

## Server-side rendering (the main case)

A Node server renders each page from the GraphQL API, a CDN in front caches it by tags, webhooks purge it. Everything
in this package serves that case:

| Need | Use |
|---|---|
| cache pages in a CDN by what they show | `cacheTagHeaders` |
| purge when content changes | `exponentialWebhook` / the Fastify plugin |
| show drafts to editors without caching them | `exponentialPreview`, `exponentialPreviewExit`, and `cacheTagHeaders` making them private |

Tips:

- one `createClient` per site and siteaccess at module level; per-visitor clients per request;
- pass the request's abort signal to queries where your framework gives one (`c.req.raw.signal` in Hono);
- render 404 for `node: null`, and do not tag 404 answers (the helpers skip non-2xx automatically).

## Static site generation

A static build has no server to receive webhooks. Two ways to keep it fresh:

1. **Rebuild on change**: a small Node service with this package receives the webhook (verified) and calls your
   host's build hook. Never point the site's webhook at the build hook directly: it would be unsigned and anyone could
   trigger builds.

```ts
import express from 'express';
import { exponentialWebhook } from '@exponentialcms/node/express';

express()
  .post('/hooks/exponential', exponentialWebhook({
    secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
    invalidate: async () => {
      const response = await fetch(process.env['BUILD_HOOK_URL'] ?? 'https://build.invalid', { method: 'POST' });
      if (!response.ok) throw new Error(`build hook: ${response.status}`);
    },
  }))
  .listen(8080);
```

2. **Incremental**: if your generator rebuilds single pages, map the tags to pages (keep each page's `cacheTags` from
   build time) and rebuild only those.

## The edge

- **Hono** handlers need only Web APIs: the same `@exponentialcms/node/hono` code runs on Cloudflare Workers, Deno
  Deploy, Bun, Vercel and Netlify edge functions. Secrets come from the platform's environment (`c.env` on Workers).
- The Express, Fastify and NestJS adapters need a Node server (`node:http` objects).
- For a complete edge cache with tag storage and purging on Workers, see `@exponentialcms/edge`.

```ts
import { Hono } from 'hono';
import { exponentialWebhook } from '@exponentialcms/node/hono';

type Env = { Bindings: { EXPONENTIAL_WEBHOOK_SECRET: string } };
const app = new Hono<Env>();
app.post('/api/revalidate', (c) =>
  exponentialWebhook({ secret: c.env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: (tags) => cdn.purgeTags(tags) })(c),
);
export default app;
```

Building the handler per request (as above, to read `c.env`) is cheap, but it resets the duplicate memory each time;
on Workers duplicates are better caught by keying `invalidate` on `event.id` in KV, or accepted (purging twice is
harmless).

## Serverless functions (Lambda, Cloud Functions)

Each invocation may be a fresh process: the in-memory duplicate memory does not survive, and the response must be
complete when the function returns. Use the Hono adapter with a Lambda handler for Hono, or the root helpers if your
platform gives `node:http`-like objects. Keep `invalidate` fast, or hand the tags to a queue.

## Choosing

| Content changes | Visitors | Choose |
|---|---|---|
| rarely | many | SSG + a webhook service that triggers builds |
| often | many | SSR + CDN tags + webhook purges (this package's main case) |
| per visitor | any | SSR, private answers, no CDN caching |
| at the edge already | many | Hono adapter, or `@exponentialcms/edge` |
