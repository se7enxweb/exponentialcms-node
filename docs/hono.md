# Hono (deep dive)

**What this is.** Everything about `@exponentialcms/node/hono`: handlers on the Web Request of a Hono context, on any
runtime Hono runs on, with cache headers on `c.res`. **When to use it.** You use Hono on Node, Bun, Deno, Cloudflare
Workers or another edge runtime.

Quick example:

```ts
import { Hono } from 'hono';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/hono';

const app = new Hono();
app.post('/api/revalidate', exponentialWebhook({ secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) }));
app.get('/api/preview', exponentialPreview({ client }));
app.get('/api/preview/exit', exponentialPreviewExit());
app.get('/*', async (c) => {
  c.header('Cache-Control', 'public, s-maxage=600');
  const result = await client.execute(PAGE, { alias: c.req.path.slice(1) });
  cacheTagHeaders(c, result.cacheTags, 'cloudflare');
  return c.html(render(result.data));
});
```

## Exports

| Export | Kind | What |
|---|---|---|
| `exponentialWebhook(options)` | handler factory | the webhook `POST` handler |
| `exponentialPreview(options)` | handler factory | the preview `GET` handler |
| `exponentialPreviewExit(options?)` | handler factory | ends a preview |
| `cacheTagHeaders(c, tags, cdn?, options?)` | function | tags `c.res.headers`, or makes them private |
| `HonoHandler`, `HonoContextLike`, `HonoHeaderContextLike`, `HonoWebhookOptions`, `HonoPreviewOptions` | types | structural |

The handlers use only `c.req.raw` (the Web Request) and return a `Response`; nothing of Node is involved, which is why
they run on every runtime.

## The webhook handler

- Reads the bytes of `c.req.raw` itself, at most `limitBytes` (declared `Content-Length` refused before reading; a
  stream cut off as soon as it passes).
- A body a middleware already read (`await c.req.json()` in `app.use`) leaves `bodyUsed` set: the handler answers
  **500** "the request body was read before the webhook handler", never verifying a copy.
- Another method reaching it answers 405 with `Allow: POST`.
- An error of `invalidate` is thrown to Hono: `app.onError` answers (500 by default) and the site retries.

## Previews

`exponentialPreview({ client, ...options, baseUrl? })`. The `Secure` flag follows the Web Request's URL; on Node
behind a TLS-terminating proxy, the URL is `http:`: pass `secure: true` or `baseUrl` (which also sets the origin of
the redirect).

## Cache headers

`cacheTagHeaders(c, ...)` writes to `c.res.headers`, which Hono carries into the response a handler returns through
the context (`c.json()`, `c.html()`, `c.text()`, `c.body()`). So:

1. set `Cache-Control` with `c.header()` first;
2. call `cacheTagHeaders` once per query;
3. return through the context. A `new Response(...)` you build yourself does not carry `c.res`'s headers.

It reads the `Cookie` header of `c.req.raw` for the preview cookie and `c.res.status` for the status.

## Runtimes

| Runtime | Secrets | Note |
|---|---|---|
| Node (`@hono/node-server`, or `node:http` with the root helpers, see example 07) | `process.env` | everything works |
| Bun, Deno | `Bun.env`, `Deno.env` | everything works |
| Cloudflare Workers | `c.env` bindings | build the handler from `c.env` per request, or once per isolate; the duplicate memory lives as long as the isolate |

```ts
import { Hono } from 'hono';
import { exponentialWebhook } from '@exponentialcms/node/hono';

type Bindings = { EXPONENTIAL_WEBHOOK_SECRET: string };
const app = new Hono<{ Bindings: Bindings }>();
let webhook: ReturnType<typeof exponentialWebhook> | undefined;
app.post('/api/revalidate', (c) => {
  webhook ??= exponentialWebhook({ secret: c.env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: (tags) => cdn.purgeTags(tags) });
  return webhook(c);
});
```

## Testing

`app.request(path, init)` runs a request in memory: sign a body with `signWebhook` and post it (see
[testing.md](testing.md) and examples 07 and 08).
