# Changelog

## 1.0.3 (2026-12-10)

- Updated: Published from GitHub Actions with npm provenance: the package page on npmjs.com links the commit
  and the workflow run that built this version. The code is the same as in 1.0.2.

## 1.0.2 (2026-12-09)

The first release on npm. The GitHub tag v1.0.0 marks an earlier state of this work and was never published
to npm; everything since the start of the package is listed here.

- Updated: The examples and the caching guides expect the purge tags Exponential sends with an event: besides
  `c<object>`, `l<node>`, `pl<parent>` and `l<parent>`, also `p<parent>` (lists deeper than the children) and `dq`
  (search answers), as the client's `tagsForEvent()` returns them.
- Updated: The development pin of @exponentialcms/client follows its main branch (378605d): a content event now
  also purges the tag `dq` (the client's `tagsForEvent()`), and the tests and docs/testing.md expect it.
- Updated: The license expression is `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`, in that order everywhere.
  LICENSING.md explains the choice, the texts are in the root (LICENSE-*) and in LICENSES/ with REUSE.toml, so
  GitHub and npm both detect the licenses.
- Added: CONTRIBUTING.md, and the release workflow: a tag `v<version>` on main publishes the package to npm with
  provenance after the release gates (metadata, license, docs, npm pack contents, publint, Are the types wrong?).
- Updated: documentation: a guide per topic (getting started, installation, configuration, authentication, errors
  and retries, caching, SSR/SSG/edge, languages, testing, security, performance, troubleshooting, FAQ, upgrading,
  maintainers, glossary), a deep dive per framework and for the shared helpers, an API reference of every subpath
  generated from TSDoc with an example for every export, and 14 runnable examples on real Express 5, Fastify 5 and
  Hono servers; CI type-checks every code block of the documentation and runs the examples.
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
- Updated: the README follows the shared standard of the SDK: install with peers, an API reference section, configuration, errors and security sections, a runtime table that says what CI really runs (Express 4, Fastify 4, NestJS itself and Hono on Bun, Deno or Workers are not tested in CI), related packages, and where to render content (the renderer packages).
- Updated: CI runs the release gates as blocking checks.

