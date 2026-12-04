# 08: Cache tags on a Hono context

**Shows:** `cacheTagHeaders(c, tags, cdn, options)` of `@exponentialcms/node/hono`: it writes to `c.res.headers`,
which Hono carries into the response the route returns, so set `Cache-Control` with `c.header()` first and return
`c.json()` / `c.html()` / `c.text()` afterwards.

```bash
npm run build && npm run examples -- 08
```

This example uses `app.request()`, Hono's in-memory request runner, instead of a socket: a good pattern for tests.
