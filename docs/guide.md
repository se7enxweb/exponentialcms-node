# Guide: Exponential with Express, Fastify, Hono and NestJS

## Setup

One client per site and siteaccess, in a module of its own:

```ts
import { createClient, apiKey } from '@exponentialcms/client';
export const client = createClient({ url: process.env.EXPONENTIAL_URL!, siteaccess: 'site' });
```

A client with an API key (`auth: apiKey(process.env.EXPONENTIAL_API_KEY!)`) stays in server code. Pages that are
cached by a CDN should be rendered with an anonymous client: an answer that depended on a signed-in user would be
cached as public.

## Revalidation via webhooks

In the admin of Exponential, add a webhook end point with `Payload=event` that points to your route
(`https://www.example.com/api/revalidate`) and copy its signing secret into `EXPONENTIAL_WEBHOOK_SECRET`. Every
content change then sends a signed POST. The route:

1. reads the body raw, at most 1 MB (413 beyond);
2. checks `X-Exponential-Signature` and `X-Exponential-Timestamp` (401 for a forged or stale event);
3. drops a delivery it has seen (`X-Exponential-Delivery`; delivery is at least once);
4. calls `invalidate(tags, event)` with the purge tags of the event (`c<object>`, `l<node>`, `pl<parent>`, or
   `ez-all` for a whole cache clear) and answers 204.

`invalidate` is where your cache goes: a CDN purge by tag (Cloudflare, Fastly, Akamai, Netlify), or your own tag
index. An error thrown there is not swallowed: Express gets it through `next(error)`; NestJS answers 500 and logs it
(`logger`, default `console.error`) without throwing after the answer; the sender retries the delivery.

### Express: the order of middleware

`express.json()` reads the stream and keeps only the parsed object. Mount the webhook route before it:

```ts
app.post('/api/revalidate', exponentialWebhook({ secret, invalidate }));
app.use(express.json());
```

If the order cannot change, keep the raw bytes for that route (`express.raw({ type: '*/*' })`; not `express.text()`,
which decodes them) or with a verify
callback (`express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } })`). Without either, the route answers
500 with a message that says so, never a verification of a serialized copy.

### Fastify: encapsulation

`app.register(exponentialFastify, options)` gives the plugin its own context. Inside it, the plugin removes the
content-type parsers and adds one that keeps any body as a Buffer (`parseAs: 'buffer'`, `bodyLimit`). Routes of your
app outside the plugin keep Fastify's JSON parser. Route names: `webhook.route` (default `/revalidate`),
`preview.route` (`/preview`), `previewExit.route` (`/preview/exit`, or `previewExit: false`); `prefix` puts them
below a path. Register it as it is: wrapped in `fastify-plugin` it would lose its own context and change the parsers
of the whole app. `preview.secure` and `preview.baseUrl` (or the plugin's `baseUrl`) set the `Secure` flag and the
origin behind a proxy.

### Hono

The handlers take `c.req.raw`. A middleware that read the body before (`await c.req.json()`) leaves nothing raw to
verify; the handler then answers 500. The size limit is checked by `Content-Length` and while reading a streamed
body.

### NestJS

`NestFactory.create(AppModule, { rawBody: true })` makes Nest keep `req.rawBody` next to the parsed body. The
helpers take `@Req()` and `@Res()` and write the answer themselves, on the Express platform (a Node response) and on
the Fastify platform (a reply). Without `rawBody: true` the webhook answers 500 and names the option.

## Draft previews

An editor opens `/api/preview?token=<preview token>&to=/news/a`. The route checks the token with the site
(`preview(token:)`), keeps it in an `HttpOnly; SameSite=Lax` cookie `exp_preview` for 10 minutes and redirects to
`/news/a`. Anything that is not a path of this site (`//evil.example`, `https://...`, `/\evil`) redirects to `/`.
Preview tokens come from the mutation `createPreviewToken` (`@exponentialcms/write`). `/api/preview/exit` drops the
cookie.

A page reads the token with `previewTokenFromRequest(toWebRequest(req))` (from `@exponentialcms/client`) and asks for
the draft:

```ts
const token = previewTokenFromRequest(toWebRequest(req));
const data = token
  ? await client.request('query ($token: String!) { preview(token: $token) { name } }', { token })
  : await client.request(PAGE, { alias });
```

Options: `maxAgeSeconds`, `cookieName`, `path` (the cookie's Path), `secure`. Behind a proxy that ends TLS, tell the
framework (`app.set('trust proxy', 1)` in Express, `trustProxy: true` in Fastify) so the cookie gets `Secure`, or
pass `protocol: 'https'` or `baseUrl`.

## Cache tags on pages

Every answer of the API names the purge tags of what it shows (`result.cacheTags` of `client.execute()`). Put them
on the page in the header of your CDN, so the webhook can purge exactly the pages a change touches:

```ts
const result = await client.execute(PAGE, { alias });
cacheTagHeaders(res, result.cacheTags, 'cloudflare'); // Express; fastly: Surrogate-Key, akamai, netlify
```

- Called several times in one request, the tags are joined in one header (Hono: on `c.res.headers`, which Hono
  carries into the response the route returns). Set Cache-Control before, never after.
- `prefix` (`{ prefix: 'site_' }`) separates several sites in one CDN zone; use the same `tagPrefix` in the webhook.
- A request with the preview cookie gets `Cache-Control: private, no-store`, no tag header, no CDN cache header
  and `Vary: Cookie` (`makePrivate` of the client).
- A response that is private or no-store gets no tags and loses its CDN cache headers; one that sets a cookie is made
  private; a non-2xx response is not tagged.
- Tags that do not fit into one header (about 16 KB) are not cut, since a purge would miss the page: the response gets
  no tag header, no CDN cache header and `Cache-Control: no-store`, for the rest of that response. Give
  `overflowCacheControl: 'public, max-age=60'` only if a minute of stale content is acceptable.
- Each helper returns what it did: `tagged`, `private`, `skipped` or `overflow`.

## The shared pieces

The root export is what the adapters are built of, for a framework that is not listed:

```ts
import { readRawBody, sendWebResponse, toWebRequest } from '@exponentialcms/node';
import { createWebhookReceiver, webhookResponse } from '@exponentialcms/client';

const receive = createWebhookReceiver({ secret, invalidate });
http.createServer(async (req, res) => {
  const body = await readRawBody(req); // PayloadTooLargeError (status 413) above 1 MB
  await sendWebResponse(res, webhookResponse(await receive(toWebRequest(req, body))));
});
```

## Troubleshooting

- **Every webhook answers 401.** The secret differs, the clock of the server is off by more than 5 minutes
  (`toleranceSeconds`), or something changed the body before the route (a proxy that re-encodes JSON, a body parser).
- **500 "the request body was parsed before the webhook route".** Move the route before `express.json()`, or keep the
  raw bytes as shown above; in NestJS, add `rawBody: true`.
- **413.** The body is larger than the limit; raise `limitBytes` (Express, Hono, NestJS) or `bodyLimit` (Fastify).
- **The preview cookie has no `Secure` flag in production.** The app sees http behind your proxy; see the trust-proxy
  note above.
- **A draft was cached by the CDN.** The page was rendered without `cacheTagHeaders` and with a public Cache-Control;
  call it (or set `private, no-store` yourself) whenever the preview cookie is present.
