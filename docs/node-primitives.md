# The shared Node helpers (deep dive)

**What this is.** The root of `@exponentialcms/node`: reading raw bodies with limits, finding the raw body behind a
body parser, turning a Node request into a Web Request, writing a Web Response back, and applying the cache rules to
any response. Every adapter is built on them. **When to use it.** Plain `node:http`, a framework without an adapter
(Koa, Polka, a serverless runtime), or debugging an adapter.

Quick example, any handler of `@exponentialcms/client` on `node:http`:

```ts
import { createServer } from 'node:http';
import { createPreviewHandler } from '@exponentialcms/client';
import { sendWebResponse, toWebRequest } from '@exponentialcms/node';

const preview = createPreviewHandler({ client });
createServer(async (req, res) => {
  await sendWebResponse(res, await preview(toWebRequest(req, null, { baseUrl: 'https://www.example.com' })));
}).listen(8080);
```

## Exports

| Export | What |
|---|---|
| `readRawBody(req, limitBytes?)` | the stream's bytes, at most `limitBytes` |
| `rawBodyOf(req, limitBytes?)` | the raw body wherever it is (kept by a parser, or the stream) |
| `toWebRequest(req, rawBody?, options?)` | a Web Request of a Node request |
| `sendWebResponse(res, response)` | a Web Response written to a Node response |
| `applyNodeCacheTags(key, target, tags, cdn, options?)` | the cache rules on any response |
| `hasPreviewCookie(cookieHeader, name?)`, `tagHeaderName(cdn)` | small helpers of the cache rules |
| `checkLimit(value, name?)`, `DEFAULT_BODY_LIMIT` | byte limits |
| `PayloadTooLargeError`, `RawBodyUnavailableError`, `MethodNotAllowedError` | errors with `status` |
| `IncomingMessageLike`, `ReadableRequestLike`, `ParsedRequestLike`, `ServerResponseLike`, `WebRequestOptions`, `HeaderTarget`, `CacheTagOptions` | structural types |

## Raw bodies

### `readRawBody(req, limitBytes = 1048576)`

Reads an async-iterable request (`IncomingMessage`) to a `Uint8Array`. A declared `Content-Length` above the limit
throws `PayloadTooLargeError` before reading; while reading, the first chunk that passes the limit throws (leaving the
loop ends the iteration, and `node:http` destroys the stream, so the rest is never read). String chunks are UTF-8
encoded.

### `rawBodyOf(req, limitBytes = 1048576)`

| Order | Looks at | Returns |
|---|---|---|
| 1 | `req.rawBody` as bytes or text | it (if within the limit) |
| 2 | `req.body` as bytes or text | it (if within the limit) |
| 3 | `req._body === true`, `req.readableEnded === true`, or no async iterator | throws `RawBodyUnavailableError` |
| 4 | the stream | `readRawBody(req, limitBytes)` |

An object in `req.body` (parsed JSON) is never serialized back: that would not be the signed body.

## `toWebRequest(req, rawBody?, options?)`

| Part | How |
|---|---|
| method | `req.method` upper-cased (default `GET`); `CONNECT`, `TRACE`, `TRACK` throw `MethodNotAllowedError` |
| origin | `options.baseUrl`'s origin; else protocol + `Host` (see [configuration.md](configuration.md#web-request-options)) |
| path | `req.originalUrl ?? req.url`; a path starting with `/` is appended as is (never resolved, so `//evil.example/x` stays a path); an absolute-form target (`http://host/p?q`) keeps only `/p?q`; anything else is `/` |
| headers | every header, repeated values appended; HTTP/2 pseudo-headers (`:path`) and headers a Web Request cannot carry are left out |
| body | `rawBody` for methods other than `GET`/`HEAD`; never for `GET`/`HEAD` |

## `sendWebResponse(res, response)`

Sets `res.statusCode`, every header (each `Set-Cookie` separately, using `Headers.getSetCookie()`), and ends with the
body (none for an empty body). Throws when `res.headersSent` is already true.

## `applyNodeCacheTags(key, target, tags, cdn, options)`

The rules of `applyCacheTags()` and `makePrivate()` of `@exponentialcms/client` for responses that are not a Web
`Headers` object:

1. It copies the relevant headers (`Cache-Control`, `Vary`, `Set-Cookie`, the CDN cache and tag headers) of `target`
   into a `Headers` object.
2. `preview: true`: `makePrivate`. An earlier overflow of the same `key`: stays overflow. Otherwise
   `applyCacheTags(headers, tags, { cdn, prefix, status, overflowCacheControl })`.
3. It writes back only what changed, removes what was removed, and never rewrites `Set-Cookie`.

`key` is the response object: overflows are remembered per object (a `WeakMap`, so nothing leaks). See example 13
for a framework of your own.

## Writing an adapter

1. Read the body with `rawBodyOf` (or `readRawBody`) for the webhook; nothing for previews.
2. Build the Web Request with `toWebRequest(req, body, options)`; pass your framework's protocol (`options.protocol`)
   if it knows better than the socket.
3. Call the client's handler (`createWebhookReceiver` + `webhookResponse`, `createPreviewHandler`,
   `createPreviewExitHandler`).
4. Write the Response with `sendWebResponse`, or with your framework's reply API (copy status, headers with every
   `Set-Cookie`, body).
5. Map `PayloadTooLargeError`, `RawBodyUnavailableError`, `MethodNotAllowedError` to their `status`.
6. For cache headers, give `applyNodeCacheTags` a `HeaderTarget` of your response.
