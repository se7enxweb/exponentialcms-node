# Changelog

## 1.0.0 (not released yet)

- Added: the shared Node pieces `readRawBody()` (1 MB limit, 413 beyond), `rawBodyOf()` (raw bodies kept by NestJS or
  a body parser; 500 for a body that was parsed without them), `toWebRequest()`, `sendWebResponse()` and
  `cacheHeaderChange()`.
- Added: `@exponentialcms/node/express`: `exponentialWebhook()`, `exponentialPreview()`, `exponentialPreviewExit()`
  and `cacheTagHeaders()`.
- Added: `@exponentialcms/node/fastify`: the `exponentialFastify` plugin (webhook and preview routes in an
  encapsulated context with a raw-body parser) and `cacheTagHeaders()`.
- Added: `@exponentialcms/node/hono` and `@exponentialcms/node/nestjs`: the webhook, preview and preview exit handlers
  and `cacheTagHeaders()`.
