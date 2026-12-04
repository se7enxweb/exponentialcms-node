# 14: The revalidation loop

**Shows:** the purpose of the package end to end: an Express app caches each page under the cache tags of its answer
(`ClientResult.cacheTags`), and `exponentialWebhook` purges exactly the pages an event concerns.

```bash
npm run build && npm run examples -- 14
```

In production the cache is a CDN (tag the response with `cacheTagHeaders`, purge with the CDN's API in
`invalidate`), Redis, or your framework's data cache. See [docs/caching.md](../../docs/caching.md).
