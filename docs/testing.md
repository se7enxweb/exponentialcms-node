# Testing with the mock

**What this is.** How to test routes built with `@exponentialcms/node` without a running Exponential site: signed
deliveries, a mock site for the preview check and pages, real in-process servers, and in-memory requests. **When to
use it.** Unit and integration tests of your server, and CI.

Quick example, a signed delivery against an Express route (no site needed):

```ts
import assert from 'node:assert/strict';
import express from 'express';
import { signWebhook } from '@exponentialcms/client';
import { exponentialWebhook } from '@exponentialcms/node/express';

const purged: string[][] = [];
const app = express();
app.post('/api/revalidate', exponentialWebhook({ secret: 'test-secret', invalidate: (tags) => void purged.push(tags) }));
const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const port = (server.address() as { port: number }).port;

const body = JSON.stringify({ data: { contentEvent: { id: 'e1', event: 'publish', time: 't', objectId: 7, nodeIds: [9] } }, extensions: {} });
const timestamp = String(Math.floor(Date.now() / 1000));
const answer = await fetch(`http://127.0.0.1:${port}/api/revalidate`, {
  method: 'POST',
  body,
  headers: { 'X-Exponential-Timestamp': timestamp, 'X-Exponential-Signature': await signWebhook('test-secret', timestamp, body) },
});
assert.equal(answer.status, 204);
assert.deepEqual(purged, [['c7', 'l9', 'dq']]);
server.close();
```

## What to mock

| Your route uses | Mock it with |
|---|---|
| a webhook route | nothing: sign a body with `signWebhook()` and the test secret |
| a preview route | a client whose `request` answers `{ preview: { id } }` or `{ preview: null }` (any object with `request` fits `PreviewHandlerOptions.client`) |
| pages with `client.execute()` | `createClient({ url, fetch: site.fetch })` with the mock site of [`examples/_mock/site.ts`](../examples/_mock/site.ts) |
| the CDN purge | a function that records the tags |

```ts
import type { PreviewHandlerOptions } from '@exponentialcms/client';

// a client that accepts the token "good" only
const previewClient: PreviewHandlerOptions['client'] = {
  request: async <T,>(_document: string, variables?: Record<string, unknown>): Promise<T> =>
    ({ preview: variables?.['token'] === 'good' ? { id: 1 } : null }) as T,
};
```

## The mock site

[`examples/_mock/site.ts`](../examples/_mock/site.ts) answers like `/api/graphql` of a real site, by operation name,
with the same headers (`X-Exponential-Cache-Tags`, `X-Request-Id`, `X-GraphQL-Schema`), and records every request.
[`examples/_mock/helpers.ts`](../examples/_mock/helpers.ts) adds `delivery()` (a signed webhook body and headers),
`demoClient()` (a client of the mock with a valid preview token `exp1.good` and a `Page` query) and `listen()`. Copy
them into your tests; they are not part of the package.

## Real servers or in-memory requests

| Framework | In-memory | Real socket |
|---|---|---|
| Express | (none built in; use `supertest` if you like) | `app.listen(0)` and `fetch` |
| Fastify | `app.inject({ method, url, payload, headers })` | `app.listen({ port: 0 })` |
| Hono | `app.request(path, init)` | `node:http` + the root helpers, or `@hono/node-server` |
| NestJS | `@nestjs/testing` with `supertest` | `app.listen(0)` |

A real socket tests the raw body path end to end (chunked bodies, `Content-Length`), which is what matters for
webhooks. Close servers after each test (`server.closeAllConnections()` then `close()`).

## What to test

- a signed delivery answers 204 and purges the right tags;
- a wrong secret, an old timestamp and a reformatted body answer 401;
- the same delivery id twice: 204 then 200;
- your JSON body parser is not in front of the webhook route (a test that would get 500 otherwise);
- a body over your limit answers 413;
- a preview with a good token sets the cookie and redirects; a bad one answers 401; `to=//other.host` redirects to `/`;
- a page with the preview cookie is `private, no-store` and has no tag header;
- a 404 page has no tag header;
- `invalidate` failing makes the route answer 5xx (so the site retries).

The [examples](../examples/README.md) do each of these with real Express 5, Fastify 5 and Hono servers.

## Contract tests

The mock cannot tell you that the site really sends what you expect. Once per release, send a test webhook from a
test site (`./console exp:graphql:webhooks --test=<name> --apply`) to a deployed preview of your server and check
the logs.
