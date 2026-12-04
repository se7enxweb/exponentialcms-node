# 04: Cache tags on Express responses

**Shows:** `cacheTagHeaders(res, tags, cdn, options)` of `@exponentialcms/node/express`, with `prefix` and
`overflowCacheControl`, and its four outcomes.

```bash
npm run build && npm run examples -- 04
```

| Response | Outcome | Headers |
|---|---|---|
| 2xx, public `Cache-Control` | `tagged` | the CDN's tag header, joined over calls |
| request with the preview cookie | `private` | `private, no-store`, no tags, no CDN cache headers, `Vary: Cookie` |
| sets a cookie (`Set-Cookie`) | `private` | as above |
| `private` or `no-store` already | `private` | tags and CDN cache headers removed |
| not 2xx | `skipped` | unchanged |
| tags over 16 000 characters | `overflow` | no tags, no CDN cache headers, `overflowCacheControl` (default `no-store`) |

Call it **after** setting the status and `Cache-Control`.
