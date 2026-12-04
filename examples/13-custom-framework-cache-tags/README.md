# 13: Cache tags for a framework of your own

**Shows:** `applyNodeCacheTags`, `HeaderTarget`, `CacheTagOptions` (`previewCookie`), `hasPreviewCookie`,
`tagHeaderName`.

```bash
npm run build && npm run examples -- 13
```

Every `cacheTagHeaders()` of the adapters is a few lines around `applyNodeCacheTags`. For Koa, Polka, a Lambda
response or anything else, give it a `HeaderTarget` (get, set, remove by name), the response object as `key` (the
overflow memory is per object), the status, and whether the request has the preview cookie.
