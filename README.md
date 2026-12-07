# @exponentialcms/node

[![CI](https://github.com/se7enxweb/exponentialcms-node/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-node/actions/workflows/ci.yml) [![License: MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later](https://img.shields.io/badge/license-MIT%20OR%20LGPL--2.1--or--later%20OR%20GPL--2.0--or--later-blue)](LICENSING.md)

Node server integration for [Exponential](https://github.com/se7enxweb/exponential), the maintained PHP CMS, for
developers of Node web servers that serve Exponential content: the webhook route that purges cached pages when content changes, draft previews for editors, and CDN cache tags on every
page, for **Express**, **Fastify**, **Hono** and **NestJS**. TypeScript, ESM and CommonJS, Node 20+, no runtime
dependencies (`@exponentialcms/client` is a peer); no framework is imported, the types are structural.

## Install

```bash
npm i @exponentialcms/node @exponentialcms/client
```

> Not on npm yet: until the first release, install from GitHub instead:
> `npm i github:se7enxweb/exponentialcms-node github:se7enxweb/exponentialcms-client`.

Peer dependency: `@exponentialcms/client` ^1.0.0. Bring your own framework: Express 4 or 5, Fastify 4 or 5, Hono 4,
or NestJS 10 or 11 (none is imported, the types are structural). Exponential 6.0 or later with the GraphQL API and
webhooks set up. More: [docs/installation.md](docs/installation.md).

> New here? The [5-minute Hello World](https://github.com/se7enxweb/create-exponentialcms/blob/main/docs/getting-started.md) runs Exponential 6 in a container and puts a typed query on a page.

## Quick start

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

## API reference

Every export of every subpath with its full TSDoc and a type-checked example: [docs/api-reference.md](docs/api-reference.md).

| Import | For |
|---|---|
| `@exponentialcms/node` | the shared helpers (raw bodies, Web Request/Response conversion, cache rules) |
| `@exponentialcms/node/express` | Express 4 and 5 handlers |
| `@exponentialcms/node/fastify` | the Fastify 4 and 5 plugin |
| `@exponentialcms/node/hono` | Hono handlers (Node, Bun, Deno, Workers) |
| `@exponentialcms/node/nestjs` | NestJS helpers (Express and Fastify platforms) |

Main exports: `exponentialWebhook`, `exponentialPreview`, `exponentialPreviewExit` and `cacheTagHeaders` per
framework subpath (Fastify: the `exponentialFastify` plugin); from the root `readRawBody`, `rawBodyOf`,
`toWebRequest`, `sendWebResponse`, `applyNodeCacheTags` and the error classes below.

### Rendering content

This package is server plumbing, not a renderer: webhooks, previews and cache tags around the pages you render. Render
rich text with `toHtml()` of [@exponentialcms/richtext](https://github.com/se7enxweb/exponentialcms-richtext)
(escaped HTML, unsafe link addresses dropped) in any template engine, or with `RichText` and `ExpImage` of
[@exponentialcms/react](https://github.com/se7enxweb/exponentialcms-react) when the server renders React.

## Configuration

The options in short; every option per framework: [docs/configuration.md](docs/configuration.md).

| Option | Of | Type | Default |
|---|---|---|---|
| `secret` | webhook | `string` | (required, non-empty) |
| `invalidate` | webhook | `(tags, event) => void \| Promise<void>` | (required) |
| `tagPrefix` | webhook | `string` | `''` |
| `onEvent` | webhook | `(event, { name, tags, delivery }) => void \| Promise<void>` | none |
| `toleranceSeconds` | webhook | `number` | `300` |
| `rememberDeliveries` | webhook | `number` | `1000` |
| `limitBytes` / `bodyLimit` (Fastify) | webhook | `number` | `1048576` |
| `client` | preview | `Pick<ExponentialClient, 'request'>` | (required) |
| `maxAgeSeconds` | preview | `number` | `600` |
| `cookieName` | preview, exit | `string` | `exp_preview` |
| `secure` | preview | `boolean` | `true` for an `https:` origin |
| `path` | preview, exit | `string` | `/` |
| `route` | Fastify routes | `string` | `/revalidate`, `/preview`, `/preview/exit` |
| `baseUrl`, `trustProxy`, `protocol` | Web Request | `string`, `boolean`, `string` | none, `false`, the framework's |
| `cdn` | cache tags | `'exponential' \| 'cloudflare' \| 'fastly' \| 'netlify' \| 'akamai'` | `exponential` |
| `prefix`, `previewCookie`, `overflowCacheControl` | cache tags | `string` | `''`, `exp_preview`, `no-store` |

## Errors

More, with every status of the webhook and preview routes: [docs/errors-and-retries.md](docs/errors-and-retries.md).

| Error | `status` | Thrown by | When |
|---|---|---|---|
| `PayloadTooLargeError` (a `RangeError`) | 413 | `readRawBody`, `rawBodyOf` | the body is larger than the limit |
| `RawBodyUnavailableError` | 500 | `rawBodyOf` | a body parser consumed the body without keeping its bytes |
| `MethodNotAllowedError` | 405 | `toWebRequest` | `CONNECT`, `TRACE` or `TRACK` |
| `TypeError` | | every handler factory, `checkLimit` | a byte limit that is not a positive integer, an empty webhook secret, an invalid cookie name, path or route |
| `Error` ("already sent") | | `sendWebResponse` | the Node response was sent before |

The routes answer failures as HTTP statuses instead of throwing: 401 for a bad signature, 413 for a large body, 400 for
a bad preview token, 503 when the site cannot be asked.

## Runtime compatibility

| Runtime | Supported | Tested in CI |
|---|---|---|
| Node.js 20, 22, 24 | yes | yes |
| Express 5 | yes | yes (real servers) |
| Express 4 | yes | not tested in CI: the handlers use only the request and response API Express 4 and 5 share |
| Fastify 5 | yes | yes (real servers) |
| Fastify 4 | yes | not tested in CI: the plugin uses only the API Fastify 4 and 5 share |
| Hono 4 on Node.js | yes | yes |
| Hono 4 on Bun, Deno, Cloudflare Workers (`/hono` subpath) | expected | not tested in CI: the Hono handlers use only the Web Request and Response, no Node API |
| NestJS 10, 11 on Express or Fastify | yes | not tested in CI as NestJS itself: the helpers are tested on the objects both platforms pass |
| ESM and CommonJS | both, typed | yes |
| Exponential | 6.0 or later with webhooks set up | through the client's contract tests |

## Security

- **The webhook secret stays on the server** (an environment variable such as `EXPONENTIAL_WEBHOOK_SECRET`); the
  signature is HMAC-SHA-256 over the exact bytes received, checked in constant time, with a replay window and
  duplicate deliveries dropped. A body a parser consumed is refused, never verified as a copy.
- **API keys** (`expk_...`) belong in the server's `createClient`, never in a page; the preview route needs none.
- **Previews**: the token is checked with the site, kept in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` on
  `https:`), and the redirect stays within the site. Pages with the preview cookie are made private and never tagged.
- **Proxies**: `X-Forwarded-*` headers are read only with `trustProxy`; set `baseUrl` behind a proxy that passes any
  `Host`.

More: [docs/security.md](docs/security.md).

## Related packages

- [@exponentialcms/client](https://github.com/se7enxweb/exponentialcms-client): the GraphQL client, preview checks and cache tags of queries.
- [@exponentialcms/richtext](https://github.com/se7enxweb/exponentialcms-richtext): rich text as escaped HTML, Markdown or text.
- [@exponentialcms/react](https://github.com/se7enxweb/exponentialcms-react): rich text and images for React server rendering.
- [@exponentialcms/next](https://github.com/se7enxweb/exponentialcms-next): the same webhooks and previews for Next.js.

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

Exponential itself: [doc.exponential.earth](https://doc.exponential.earth/) and
[github.com/se7enxweb/exponential](https://github.com/se7enxweb/exponential).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The checks CI runs:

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
