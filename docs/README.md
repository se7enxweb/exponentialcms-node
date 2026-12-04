# Documentation of @exponentialcms/node

**What this is.** The map of every page about `@exponentialcms/node`, the Node server integration of Exponential for
Express, Fastify, Hono and NestJS, with reading paths for each kind of reader. **When to use it.** Start here.

Quick example:

```ts
import express from 'express';
import { exponentialWebhook } from '@exponentialcms/node/express';

express().post('/api/revalidate', exponentialWebhook({ secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) }));
```

## Start here

| You are | Read, in this order |
|---|---|
| **new to Exponential or this package** | [getting-started.md](getting-started.md), [exponential-background.md](exponential-background.md), [example 01](../examples/01-quickstart-express/), [glossary.md](glossary.md) |
| **a framework developer** | your framework's page ([express.md](express.md), [fastify.md](fastify.md), [hono.md](hono.md), [nestjs.md](nestjs.md)), then [caching.md](caching.md), [configuration.md](configuration.md), [testing.md](testing.md) |
| **operations** | [security.md](security.md), [performance.md](performance.md), [troubleshooting.md](troubleshooting.md), [errors-and-retries.md](errors-and-retries.md), [authentication.md](authentication.md) |
| **a maintainer** | [maintainers.md](maintainers.md), [node-primitives.md](node-primitives.md), [api-reference.md](api-reference.md), [upgrading.md](upgrading.md) |

## All pages

### Guides

| Page | Covers |
|---|---|
| [getting-started.md](getting-started.md) | the first hour |
| [installation.md](installation.md) | package managers, subpaths, compatibility |
| [configuration.md](configuration.md) | every option with type, default, example |
| [authentication.md](authentication.md) | webhook secrets, preview tokens, client credentials |
| [errors-and-retries.md](errors-and-retries.md) | every error and status, per framework |
| [caching.md](caching.md) | cache tags, CDN headers, purges, private drafts |
| [rendering-ssr-ssg-edge.md](rendering-ssr-ssg-edge.md) | SSR, static builds, edge, serverless |
| [i18n.md](i18n.md) | languages and siteaccesses |
| [testing.md](testing.md) | the mock, signed deliveries, real servers |
| [security.md](security.md) | guarantees and your part |
| [performance.md](performance.md) | costs, long lifetimes, webhook bursts |

### Deep dives

| Page | Covers |
|---|---|
| [express.md](express.md) | Express 4 and 5 |
| [fastify.md](fastify.md) | the Fastify plugin |
| [hono.md](hono.md) | Hono on every runtime |
| [nestjs.md](nestjs.md) | NestJS, Express and Fastify platforms |
| [node-primitives.md](node-primitives.md) | the shared helpers, writing an adapter |
| [guide.md](guide.md) | the patterns of all four on one page |

### Reference

| Page | Covers |
|---|---|
| [api-reference.md](api-reference.md) | every export of every subpath, generated |
| [exponential-background.md](exponential-background.md) | the server: end point, keys, siteaccesses, content model, datatypes, cache tags, events, webhooks |
| [glossary.md](glossary.md) | terms |
| [troubleshooting.md](troubleshooting.md), [faq.md](faq.md) | help |
| [upgrading.md](upgrading.md), [maintainers.md](maintainers.md) | policy and development |

## Conventions

Every TypeScript block is compiled in CI against the built package. Short blocks use ambient names declared in
`scripts/doc-globals.d.ts`: `client` (an `ExponentialClient`), `request`, `PAGE` (a page query), `cdn` (your purge
API) and `render`.
