# Changelog

## 1.0.0 (not released yet)

- Added: the shared Node pieces `readRawBody()` (1 MB limit, 413 beyond), `rawBodyOf()` (raw bodies kept by NestJS or
  a body parser; 500 for a body that was parsed without them), `toWebRequest()`, `sendWebResponse()`, `checkLimit()`
  and `applyNodeCacheTags()` (the cache rules of the client on Node responses).
- Added: `@exponentialcms/node/express`: `exponentialWebhook()`, `exponentialPreview()`, `exponentialPreviewExit()`
  and `cacheTagHeaders()`.
- Added: `@exponentialcms/node/fastify`: the `exponentialFastify` plugin (webhook and preview routes in an
  encapsulated context with a raw-body parser) and `cacheTagHeaders()`.
- Added: `@exponentialcms/node/hono` and `@exponentialcms/node/nestjs`: the webhook, preview and preview exit handlers
  and `cacheTagHeaders()`.
- Updated: built on the shared helpers of the client (`applyCacheTags`, `makePrivate`, the receiver's
  `maxBodyBytes`): previews drop every CDN cache header and add `Vary: Cookie`; tags that do not fit give `no-store`
  instead of a public max-age (`overflowCacheControl` to opt in); Hono tags `c.res.headers` and joins calls; preview
  helpers take `secure` and `baseUrl`; `toWebRequest` keeps the query of an absolute-form target and answers 405 to
  CONNECT and TRACE; byte limits are checked when a handler is built; the NestJS webhook logs an error of `invalidate`
  instead of throwing it after the answer.
