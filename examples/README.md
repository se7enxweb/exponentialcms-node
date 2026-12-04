# Examples

**What this is.** Runnable programs covering every export of `@exponentialcms/node`, on real Express 5, Fastify 5 and
Hono servers listening on free local ports, against the mock site of [`_mock/`](_mock/). Each asserts what it does and
runs in CI. **When to use it.** Copy the one closest to your app.

Quick example, run them all:

```bash
npm ci && npm run build && npm run examples
```

Run one by number: `npm run examples -- 07`.

| # | Example | Shows |
|---|---|---|
| 01 | [quickstart-express](01-quickstart-express/) | webhook, previews and tagged pages in one Express app |
| 02 | [express-webhook-raw-bodies](02-express-webhook-raw-bodies/) | every raw-body set-up, duplicates, 401/413/500, errors to `next` |
| 03 | [express-preview](03-express-preview/) | previews, `trust proxy` and `Secure`, private draft pages |
| 04 | [express-cache-tags](04-express-cache-tags/) | `cacheTagHeaders` outcomes: tagged, private, skipped, overflow |
| 05 | [fastify-plugin](05-fastify-plugin/) | `exponentialFastify` with prefix and limits; the app's JSON parser untouched |
| 06 | [fastify-cache-tags](06-fastify-cache-tags/) | `cacheTagHeaders` on replies, custom routes, `previewExit: false` |
| 07 | [hono-handlers](07-hono-handlers/) | Hono handlers on `node:http`, 405, 500 for a read body, `baseUrl` |
| 08 | [hono-cache-tags](08-hono-cache-tags/) | `cacheTagHeaders` on `c.res`, `app.request()` |
| 09 | [nestjs-express-platform](09-nestjs-express-platform/) | NestJS helpers with Express objects and `rawBody`, `logger` |
| 10 | [nestjs-fastify-platform](10-nestjs-fastify-platform/) | NestJS helpers with a Fastify request and reply |
| 11 | [node-http-bridge](11-node-http-bridge/) | `readRawBody`, `toWebRequest`, `sendWebResponse`, limits and errors |
| 12 | [raw-body-sources](12-raw-body-sources/) | `rawBodyOf` and every place a raw body can be |
| 13 | [custom-framework-cache-tags](13-custom-framework-cache-tags/) | `applyNodeCacheTags`, `HeaderTarget`, `tagHeaderName`, `hasPreviewCookie` |
| 14 | [revalidation-loop](14-revalidation-loop/) | the whole loop: tagged page cache, exact purge by webhook |

## The mock

- [`_mock/site.ts`](_mock/site.ts): a fetch function answering like `/api/graphql` of a real site.
- [`_mock/helpers.ts`](_mock/helpers.ts): `delivery()` signs a webhook body, `demoClient()` is a client of the mock
  (preview token `exp1.good` is valid), `listen()` and `listenExpress()` start servers on free ports.

To try an example against a real site, replace `demoClient()` by `createClient({ url, siteaccess })` and `SECRET` by
your end point's secret; the assertions then follow your content.

## NestJS

NestJS is not installed in this repository: examples 09 and 10 run the NestJS helpers on the real Express and Fastify
objects Nest's platforms hand a controller. The decorated controllers are in [docs/nestjs.md](../docs/nestjs.md).
