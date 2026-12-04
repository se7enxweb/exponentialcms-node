# Getting started

**What this is.** A guided first hour with `@exponentialcms/node`: from a Node server to a webhook route that purges
your cache when editors publish, draft previews, and pages tagged for a CDN. **When to use it.** You run Express,
Fastify, Hono or NestJS in front of an Exponential site and want pages that are fast *and* never stale.

Quick example, the whole idea with Express:

```ts
import express from 'express';
import { exponentialWebhook } from '@exponentialcms/node/express';

const app = express();
app.post('/api/revalidate', exponentialWebhook({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => cdn.purgeTags(tags), // c312 l868 pl556 ...
}));
app.use(express.json()); // after the webhook route
app.listen(3000);
```

## What the package does

Exponential tells your server when content changes (signed **webhooks**), and every answer of its GraphQL API names
the **cache tags** of what it shows. This package connects the two inside your Node framework:

| Piece | What it does | Where |
|---|---|---|
| webhook route | verifies the signature over the raw body, drops duplicates, hands the event's cache tags to your purge function | every adapter |
| preview routes | let editors see drafts: check a preview token, keep it in a cookie, redirect | every adapter |
| `cacheTagHeaders` | writes the cache tags of a page into your CDN's tag header; makes previews and private pages uncacheable | every adapter |
| the root helpers | raw bodies with a limit, Node request to Web Request, Web Response to Node response | `@exponentialcms/node` |

The GraphQL client itself is `@exponentialcms/client` (a peer dependency). This package never queries on its own,
except the preview route checking a token.

## Before you start

| You need | Check |
|---|---|
| Node.js 20 or later | `node --version` |
| Express 4/5, Fastify 4/5, Hono 4 or NestJS (Express or Fastify platform) | your `package.json` |
| `@exponentialcms/client` 1.x | installed next to this package |
| an Exponential 6 site with the GraphQL API on | `./console exp:graphql:status --siteaccess=<name>` on the site |
| a webhook end point on the site, and its signing secret | `./console exp:graphql:webhooks` on the site |

## Step 1: install

```bash
npm install @exponentialcms/client @exponentialcms/node
```

Other package managers: [installation.md](installation.md).

## Step 2: a client of your site

```ts
// lib/exponential.ts
import { createClient } from '@exponentialcms/client';

export const exponential = createClient({
  url: process.env['EXPONENTIAL_URL'] ?? 'https://cms.example.com',
  siteaccess: process.env['EXPONENTIAL_SITEACCESS'] ?? 'site',
});
```

## Step 3: tag your pages

Render a page with the client, and hand its `cacheTags` to `cacheTagHeaders` **after** setting `Cache-Control`:

```ts
import express from 'express';
import { cacheTagHeaders } from '@exponentialcms/node/express';

const app = express();
app.get('/{*splat}', async (req, res) => {
  res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=60');
  const result = await client.execute(PAGE, { alias: req.path.slice(1) });
  if (!result.data.node) return void res.status(404).send('Not found');
  cacheTagHeaders(res, result.cacheTags, 'cloudflare'); // Cache-Tag: ez-all,c312,l868,...
  res.send(render(result.data));
});
```

Your CDN now knows which content each cached page shows.

## Step 4: the webhook route

On the site, create the end point (a dry run first, then `--apply`, which shows the signing secret once):

```bash
./console exp:graphql:webhooks --add=front --url=https://www.example.com/api/revalidate \
    --events=publish,update,move,hide,reveal,trash,delete,clear --apply
```

In your app, **before** any JSON body parser:

```ts
import express from 'express';
import { exponentialWebhook } from '@exponentialcms/node/express';

const app = express();
app.post('/api/revalidate', exponentialWebhook({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => cdn.purgeTags(tags),
}));
app.use(express.json());
```

Test it from the site: `./console exp:graphql:webhooks --test=front --apply` sends a `ping`; your route answers 204.

## Step 5: previews

```ts
import express from 'express';
import { exponentialPreview, exponentialPreviewExit } from '@exponentialcms/node/express';

const app = express();
app.get('/api/preview', exponentialPreview({ client }));
app.get('/api/preview/exit', exponentialPreviewExit());
```

An editor opens `/api/preview?token=<preview token>&to=/the/page`; the page then finds the token in the cookie and
reads the draft. `cacheTagHeaders` makes such pages private automatically. Details: [express.md](express.md#previews).

## Step 6: the same in your framework

| Framework | Read |
|---|---|
| Express 4 or 5 | [express.md](express.md) |
| Fastify 4 or 5 | [fastify.md](fastify.md) |
| Hono (Node, Bun, Deno, Workers) | [hono.md](hono.md) |
| NestJS (Express or Fastify platform) | [nestjs.md](nestjs.md) |
| anything else on `node:http` | [node-primitives.md](node-primitives.md) |

## Where next

| You want to | Read |
|---|---|
| every option | [configuration.md](configuration.md) |
| understand caching and purging | [caching.md](caching.md) |
| go to production safely | [security.md](security.md), [performance.md](performance.md) |
| test without a site | [testing.md](testing.md) |
| runnable programs | [examples/](../examples/README.md) |
