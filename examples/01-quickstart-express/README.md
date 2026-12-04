# 01: Quick start with Express

One Express 5 app with everything this package does: the webhook route that purges the CDN, the draft preview
routes, and pages tagged with the cache tags of the content they show.

**Shows:** `exponentialWebhook`, `exponentialPreview`, `exponentialPreviewExit`, `cacheTagHeaders` of
`@exponentialcms/node/express`.

```bash
npm run build && npm run examples -- 01
```

The order of the routes matters: the webhook route comes **before** `express.json()`, so its body is still raw when
the signature is checked. See [docs/express.md](../../docs/express.md).

To run it against a real site, replace `demoClient()` with `createClient({ url, siteaccess })` and `SECRET` with the
signing secret of your webhook end point.
