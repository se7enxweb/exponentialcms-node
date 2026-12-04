# Express (deep dive)

**What this is.** Everything about `@exponentialcms/node/express`: the webhook route and its raw body, previews,
cache headers, error handling, Express 4 and 5, proxies and mounting. **When to use it.** You serve pages with
Express.

Quick example:

```ts
import express from 'express';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/express';

const app = express();
app.post('/api/revalidate', exponentialWebhook({ secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) }));
app.get('/api/preview', exponentialPreview({ client }));
app.get('/api/preview/exit', exponentialPreviewExit());
app.use(express.json());
app.get('/{*splat}', async (req, res) => {
  res.set('Cache-Control', 'public, s-maxage=600');
  const result = await client.execute(PAGE, { alias: req.path.slice(1) });
  cacheTagHeaders(res, result.cacheTags, 'cloudflare');
  res.send(render(result.data));
});
```

## Exports

| Export | Kind | What |
|---|---|---|
| `exponentialWebhook(options)` | handler factory | the webhook `POST` route |
| `exponentialPreview(options)` | handler factory | the preview `GET` route |
| `exponentialPreviewExit(options?)` | handler factory | ends a preview |
| `cacheTagHeaders(res, tags, cdn?, options?)` | function | tags a response, or makes it private |
| `ExpressHandler`, `ExpressRequestLike`, `ExpressResponseLike`, `NextLike`, `ExpressWebhookOptions` | types | structural; Express's own objects fit |

Handlers are `async (req, res, next) => void`. Express 5 awaits them; on Express 4 they pass errors to `next`
themselves, so both work.

## The webhook route

### Where the raw body comes from

`exponentialWebhook` uses `rawBodyOf(req, limitBytes)`, which looks in this order:

1. `req.rawBody` (a `verify` callback of a body parser, or a framework that keeps it);
2. `req.body` when it is bytes (`express.raw()`) or text (`express.text()`);
3. the request stream, when nothing read it yet;
4. otherwise: **500** with "mount the webhook route before express.json(), use express.raw(...) on it, or start
   NestJS with { rawBody: true }".

| Set-up | Works |
|---|---|
| route before `app.use(express.json())` | yes (stream) |
| `app.post(path, express.raw({ type: 'application/json' }), webhook)` | yes (bytes) |
| `app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf } }))` | yes (`rawBody`) |
| `app.use(express.json())` before the route | **no**: 500 |
| a global `express.urlencoded()` | yes for JSON deliveries (it skips other content types) |

### Answers

204 handled; 200 duplicate; 400 not an event; 401 `missing`, `stale_timestamp`, `bad_signature`; 405 with
`Allow: POST` when another method reaches the handler; 413 over `limitBytes`; 500 for a consumed body. An error of
`invalidate` or `onEvent` goes to `next(error)`: your error middleware decides the answer (Express's default is 500),
and the site retries.

### Routers and mount paths

The handler works in a `Router` at any mount path. The Web Request's URL is built from `req.originalUrl`, so it is the
full path whatever the mount point.

```ts
import express from 'express';
import { exponentialWebhook } from '@exponentialcms/node/express';

const hooks = express.Router();
hooks.post('/exponential', exponentialWebhook({ secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) }));
express().use('/hooks', hooks); // POST /hooks/exponential
```

## Previews

```ts
import express from 'express';
import { exponentialPreview, exponentialPreviewExit } from '@exponentialcms/node/express';

const app = express();
app.set('trust proxy', 1);
app.get('/api/preview', exponentialPreview({ client, maxAgeSeconds: 900 }));
app.get('/api/preview/exit', exponentialPreviewExit());
```

- The `Secure` flag follows `req.protocol`, which Express computes with its `trust proxy` setting. Behind a proxy that
  ends TLS, set `trust proxy`, or `secure: true`, or `baseUrl`.
- `HEAD` is answered like `GET` (Express routes `HEAD` to `GET` handlers).
- On a page, read the token with `previewTokenFromRequest(toWebRequest(req))` (client and root helper), query
  `preview(token:)`, and let `cacheTagHeaders` make the page private.

## Cache headers

`cacheTagHeaders(res, tags, cdn, options)` reads `res.req` for the request's cookies (Express sets it). Set the
status and `Cache-Control` before calling it:

```ts
import express from 'express';
import { cacheTagHeaders } from '@exponentialcms/node/express';

express().get('/news', async (_req, res) => {
  res.status(200).set('Cache-Control', 'public, s-maxage=600');
  const page = await client.execute(PAGE, { alias: 'news' });
  const menu = await client.execute(PAGE, { alias: '' });
  cacheTagHeaders(res, page.cacheTags, 'fastly');
  cacheTagHeaders(res, menu.cacheTags, 'fastly'); // merged into one Surrogate-Key
  res.send(render(page.data));
});
```

Returns `tagged`, `private`, `skipped` or `overflow` (see [caching.md](caching.md)). If your app calls `res.cookie()`
on a page, the page becomes private: the CDN must not keep a response that sets a cookie.

## Express 4 notes

- Route patterns differ (`*` in 4, `{*splat}` in 5); the handlers do not care.
- Express 4 does not await handlers; the handlers here catch their own errors and call `next`, so nothing is lost.

## Limits and edge cases

- `limitBytes` is checked when the handler is built: `exponentialWebhook({ limitBytes: 0 })` throws at start-up.
- A body that `express.raw()` kept is held to `limitBytes` too (and `express.raw`'s own `limit`, default 100 KB,
  applies first).
- `sendWebResponse` throws if something already sent the response; the handler then calls `next(error)`.
- `TRACE` and `CONNECT` are answered 405.
