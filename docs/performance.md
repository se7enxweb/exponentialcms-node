# Performance

**What this is.** What the routes of `@exponentialcms/node` cost, and how to make a Node server in front of
Exponential fast: CDN caching by tags, cheap webhooks, and the limits that matter. **When to use it.** Capacity
planning and slow pages.

Quick example, the configuration that makes most traffic never reach Node or the CMS:

```ts
import express from 'express';
import { cacheTagHeaders } from '@exponentialcms/node/express';

const app = express();
app.get('/{*splat}', async (req, res) => {
  // long CDN lifetime, because purges are exact; a short browser lifetime
  res.set('Cache-Control', 'public, max-age=60, s-maxage=86400, stale-while-revalidate=300');
  const result = await client.persisted<{ node: { name: string } | null }>('page', { alias: req.path.slice(1) });
  cacheTagHeaders(res, result.cacheTags, 'cloudflare');
  res.send(render(result.data));
});
```

## Where the time goes

| Step | Cost | Lever |
|---|---|---|
| a page served by the CDN | none on your side | cache by tags with a long `s-maxage` |
| a page rendered by Node | your render + one or more GraphQL requests | persisted queries (~1 ms when cached on the CMS), one query per page |
| a webhook | reading under 2 KB, one HMAC, your purge call | keep `invalidate` fast; purge by tag, not by URL |
| a preview check | one small GraphQL request | only editors pay it |

The adapters themselves add microseconds: no parsing beyond `JSON.parse` of the webhook body, no dependencies, one
`Headers` object per `cacheTagHeaders` call.

## Long lifetimes are safe with exact purges

Without purges, a CDN lifetime is a trade between freshness and load. With tag purges on every publish, a page is
fresh within seconds of a change however long `s-maxage` is. Keep a finite lifetime (a day) as a safety net for a
missed webhook.

## Webhooks under load

- An import or a migration can produce thousands of events in minutes. Each delivery is one request to your route
  and one `invalidate`. Batch purges if your CDN rate-limits its API: collect tags for a second and purge once.
- Migrations can be configured on the site to send one summary event (`events: summary`) instead of one per change.
- With `Delivery=queue` on the end point, the site sends through its job queue, whose resource setting
  (`MaxConcurrent`) limits how many deliveries go to your route at once.

```ts
import { exponentialWebhook } from '@exponentialcms/node/express';

let pending = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
const webhook = exponentialWebhook({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => {
    tags.forEach((t) => pending.add(t));
    timer ??= setTimeout(() => {
      const batch = [...pending];
      pending = new Set();
      timer = undefined;
      void cdn.purgeTags(batch);
    }, 1000);
  },
});
```

Batching answers 204 before the purge ran; a failed batch is then not retried by the site. Log and alert on it.

## Body limits

A webhook body is a few hundred bytes. The default limit (1 MiB) is generous; 64 KiB is plenty and bounds the memory
a stranger can make you allocate per request.

## Rate limits of the CMS

Anonymous GraphQL requests from your server share one budget per IP address on the CMS (120 per minute by default).
A CDN in front, persisted queries and a server API key keep you well below it; see the client's performance guide.

## Measuring

- your framework's request timing for render time;
- `ClientResult.cacheState` (`HIT`) for the CMS's response cache;
- the CDN's hit ratio, and the count of purge calls per minute;
- the site's delivery log (`./console exp:graphql:webhooks --log`) for webhook latency and failures.
