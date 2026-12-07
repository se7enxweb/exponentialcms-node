# @exponentialcms/node

[![CI](https://github.com/se7enxweb/exponentialcms-node/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-node/actions/workflows/ci.yml) [![License: MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later](https://img.shields.io/badge/license-MIT%20OR%20LGPL--2.1--or--later%20OR%20GPL--2.0--or--later-blue)](LICENSING.md) ![npm: not published yet](https://img.shields.io/badge/npm-not%20published%20yet-lightgrey)

Node server integration for [Exponential](https://github.com/se7enxweb/exponential), the maintained PHP CMS: the
webhook route that purges cached pages when content changes, draft previews for editors, and CDN cache tags on every
page, for **Express**, **Fastify**, **Hono** and **NestJS**. TypeScript, ESM and CommonJS, Node 20+, no runtime
dependencies (`@exponentialcms/client` is a peer); no framework is imported, the types are structural.

> Status: 1.0.0, not published to npm yet. Install from GitHub until then (see [installation](docs/installation.md)).

> New here? The [5-minute Hello World](https://github.com/se7enxweb/create-exponentialcms/blob/main/docs/getting-started.md) runs Exponential 6 in a container and puts a typed query on a page.

## 30-second quick start

```bash
npm install @exponentialcms/client @exponentialcms/node
```

```ts
import express from 'express';
import { createClient } from '@exponentialcms/client';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/express';

const exponential = createClient({ url: 'https://cms.example.com', siteaccess: 'site' });
const app = express();

// before express.json(): the signature covers the raw bytes
app.post('/api/revalidate', exponentialWebhook({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => cdn.purgeTags(tags),       // c312 l868 pl556 ...
}));
app.get('/api/preview', exponentialPreview({ client: exponential }));
app.get('/api/preview/exit', exponentialPreviewExit());
app.use(express.json());

app.get('/{*splat}', async (req, res) => {
  res.set('Cache-Control', 'public, s-maxage=600');
  const result = await exponential.execute(PAGE, { alias: req.path.slice(1) });
  cacheTagHeaders(res, result.cacheTags, 'cloudflare'); // Cache-Tag: ez-all,c312,l868,...
  res.send(render(result.data));
});
```

`npm run build && npm run examples` runs 14 examples on real Express, Fastify and Hono servers against a mock site.

## Features

- **Webhook routes** that verify Exponential's HMAC-SHA-256 signature over the exact bytes received, refuse stale and
  forged requests, drop duplicate deliveries, limit the body (1 MiB default), and hand the event's cache tags to your
  purge function.
- **Raw bodies done right** in every framework: before or with `express.raw()`, through a body parser's `verify`
  callback, NestJS `rawBody: true`, Fastify in an encapsulated context, Hono's untouched Web Request; a body that a
  parser consumed is refused with the reason, never "verified" as a copy.
- **Draft previews**: a route that checks a preview token with the site, keeps it in an `HttpOnly` cookie and
  redirects only within the site; an exit route.
- **CDN cache tags** on pages for Cloudflare, Fastly, Netlify, Akamai or Exponential's own header, merged over every
  query of a page; previews, cookie-setting and private answers never tagged or publicly cached; tags never cut.
- **Proxies handled**: `baseUrl`, `trustProxy`, the framework's own trust-proxy setting, forged `Host` headers ignored.
- **The bridge** for anything else: `readRawBody`, `rawBodyOf`, `toWebRequest`, `sendWebResponse`,
  `applyNodeCacheTags`.

## Subpaths

| Import | For |
|---|---|
| `@exponentialcms/node` | the shared helpers (raw bodies, Web Request/Response conversion, cache rules) |
| `@exponentialcms/node/express` | Express 4 and 5 handlers |
| `@exponentialcms/node/fastify` | the Fastify 4 and 5 plugin |
| `@exponentialcms/node/hono` | Hono handlers (Node, Bun, Deno, Workers) |
| `@exponentialcms/node/nestjs` | NestJS helpers (Express and Fastify platforms) |

## Compatibility

| | Supported | Tested in CI |
|---|---|---|
| Node.js | 20, 22, 24 | yes |
| Express | 4, 5 | 5 (real servers) |
| Fastify | 4, 5 | 5 (real servers) |
| Hono | 4 | yes |
| NestJS | 10, 11 on Express or Fastify | the helpers on the objects both platforms pass; NestJS itself not installed |
| `@exponentialcms/client` | 1.x (peer) | yes |
| Exponential | 6.0 and later with webhooks set up | through the client's contract tests |

## Documentation

Start at **[docs/README.md](docs/README.md)**: reading paths for beginners, framework developers, operations and
maintainers.

| | |
|---|---|
| [Getting started](docs/getting-started.md) | the first hour |
| [Installation](docs/installation.md) | npm, pnpm, Yarn, Bun, Deno; subpaths; versions |
| [Configuration](docs/configuration.md) | every option |
| [API reference](docs/api-reference.md) | every export, generated from the source |
| [Express](docs/express.md), [Fastify](docs/fastify.md), [Hono](docs/hono.md), [NestJS](docs/nestjs.md), [side by side](docs/guide.md) | framework deep dives |
| [Shared helpers](docs/node-primitives.md) | the bridge, writing an adapter |
| [Caching](docs/caching.md) | tags, CDNs, purges, private drafts |
| [Authentication](docs/authentication.md), [Security](docs/security.md) | secrets, tokens, guarantees |
| [Errors and retries](docs/errors-and-retries.md) | every status and error |
| [SSR, SSG and the edge](docs/rendering-ssr-ssg-edge.md), [Languages](docs/i18n.md), [Performance](docs/performance.md) | |
| [Testing](docs/testing.md) | the mock and real servers |
| [Exponential background](docs/exponential-background.md) | the server this works with |
| [Troubleshooting](docs/troubleshooting.md), [FAQ](docs/faq.md), [Glossary](docs/glossary.md) | help |
| [Upgrading](docs/upgrading.md), [Maintainers](docs/maintainers.md) | policy and development |
| [Examples](examples/README.md) | 14 runnable programs |

## Development

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build && npm run check:cjs && npm run docs:check && npm run examples
```

## License

Available under the MIT License, the GNU Lesser General Public License v2.1 or later, or the GNU General Public
License v2.0 or later, at your choice: `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`.

Copyright (c) 2026 7x (se7enx.com); Copyright (C) Exponential Foundation and 7x. See [LICENSING.md](LICENSING.md)
and the license texts [LICENSE-MIT](LICENSE-MIT), [LICENSE-LGPL-2.1-or-later](LICENSE-LGPL-2.1-or-later) and
[LICENSE-GPL-2.0-or-later](LICENSE-GPL-2.0-or-later).
