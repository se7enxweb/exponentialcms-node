# Errors and retries

**What this is.** Every error and status code `@exponentialcms/node` produces, which errors are thrown and which are
answered, how each framework sees them, and how retries work (the site retries webhooks; this package retries
nothing). **When to use it.** Writing error handling, reading a log, or a status code you did not expect.

Quick example, catching the typed errors of the root helpers:

```ts
import { createServer } from 'node:http';
import { MethodNotAllowedError, PayloadTooLargeError, RawBodyUnavailableError, rawBodyOf } from '@exponentialcms/node';

createServer(async (req, res) => {
  try {
    const body = await rawBodyOf(req, 64 * 1024);
    res.end(`${typeof body === 'string' ? body.length : body.byteLength} bytes`);
  } catch (error) {
    if (error instanceof PayloadTooLargeError || error instanceof RawBodyUnavailableError || error instanceof MethodNotAllowedError) {
      res.statusCode = error.status; // 413, 500, 405
      res.end(error.message);
    } else {
      throw error;
    }
  }
});
```

## Errors of the root helpers

| Error | `status` | Extra field | Thrown by | Meaning |
|---|---|---|---|---|
| `PayloadTooLargeError` (a `RangeError`) | 413 | `limitBytes` | `readRawBody`, `rawBodyOf` | the body is larger than the limit (declared or read) |
| `RawBodyUnavailableError` | 500 | | `rawBodyOf` | a body parser consumed the body without keeping its bytes |
| `MethodNotAllowedError` | 405 | `method` | `toWebRequest` | `CONNECT`, `TRACE` or `TRACK` |
| `TypeError` | | | `checkLimit` and every handler factory | a byte limit that is not a positive integer; an empty webhook secret; an invalid cookie name, path or route |
| `Error` ("already sent") | | | `sendWebResponse` | the Node response was sent before |

`TypeError`s are thrown when a handler is **built** (at start-up), never per request: a typo fails the deploy, not a
visitor.

## Answers of the webhook route

| Status | Body | When | The site then |
|---|---|---|---|
| 204 | none | verified, new delivery, `invalidate` done | marks it delivered |
| 200 | `duplicate` | a delivery id this handler handled before | marks it delivered |
| 400 | `not JSON` / `no event (Payload=event is needed)` | the body is not an event | retries (fix the end point's `Payload`) |
| 401 | `missing` / `stale_timestamp` / `bad_signature` | the check failed | retries |
| 405 | `POST only` (`Allow: POST`) | another method reached the handler (mounted with `app.all()` or `app.use()`; a route registered with `app.post()` or the Fastify plugin's `POST` route answers 404 to other methods before the handler runs) | |
| 413 | the limit | the body is over `limitBytes` / `bodyLimit` | retries, fails again: raise the limit |
| 500 | the reason | the raw body is not available (a parser ran first) | retries: fix the route order |
| 500 / your error handler | | `invalidate` or `onEvent` threw | retries later; the delivery is not remembered |

Every 4xx/5xx makes the site retry: after 30 s, doubling up to an hour, 8 attempts in all; then the delivery is kept
as failed on the site (`./console exp:graphql:webhooks` lists them).

## Answers of the preview routes

| Status | When |
|---|---|
| 307 | entered (cookie set) or left (cookie dropped) |
| 400 | no token, or not well-formed |
| 401 | the site refused the token |
| 405 | another method than `GET`/`HEAD` (with `Allow: GET, HEAD`), or `TRACE`/`CONNECT` |
| 503 | the site could not be asked (network, 5xx, rate limit, timeout of the client) |

All are `Cache-Control: no-store`.

## How each framework sees a failure

| Failure | Express | Fastify | Hono | NestJS |
|---|---|---|---|---|
| `invalidate` throws | `next(error)` | thrown to Fastify (500) | thrown to `app.onError` (500) | 500 answered, logged |
| `TRACE` | 405 answered | 405 answered | Hono routes decide | 405 answered |
| an unexpected error | `next(error)`, or 500 without `next` | thrown | thrown | thrown to Nest's exception filter |

## Retries

This package retries nothing. The site retries webhooks. The `@exponentialcms/client` you pass retries queries
(network errors, timeouts, 502/503/504, short rate limits); the preview route's check therefore already rides out a
short failure before answering 503.

Make `invalidate` idempotent: purging the same tags twice is harmless, and at-least-once delivery means it can
happen (duplicates across several server instances are not caught by the in-memory memory).

## Logging

Log status, the event id (`event.id`), the delivery id, and the tags. Never log the body wholesale in production
(it holds content names), and never the signature or the secret.

```ts
import { exponentialWebhook } from '@exponentialcms/node/express';

exponentialWebhook({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => cdn.purgeTags(tags),
  onEvent: (event, info) => console.log(JSON.stringify({ kind: event.event, id: event.id, delivery: info.delivery, tags: info.tags.length })),
});
```
