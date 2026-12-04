# 06: Cache tags on Fastify replies

**Shows:** `cacheTagHeaders(request, reply, tags, cdn, options)` of `@exponentialcms/node/fastify` with a `prefix`, a
preview made private, and the plugin with a custom `route` and `previewExit: false`.

```bash
npm run build && npm run examples -- 06
```

Set `Cache-Control` on the reply before you call `cacheTagHeaders`, and call it once per query of the page. The
outcomes are those of the Express version: see [example 04](../04-express-cache-tags/README.md) and
[docs/caching.md](../../docs/caching.md).
