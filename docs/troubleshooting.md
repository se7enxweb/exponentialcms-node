# Troubleshooting

**What this is.** Symptoms, causes and fixes for the webhook, preview and cache-header routes of
`@exponentialcms/node`. **When to use it.** A route answers something you did not expect.

Quick example, the fastest diagnosis of a webhook route: send a test event from the site and read both logs.

```bash
./console exp:graphql:webhooks --test=front --apply     # on the site: a ping, now
./console exp:graphql:webhooks --log --limit=5          # on the site: the last attempts with status and error
```

## Webhook route

| Symptom | Cause | Fix |
|---|---|---|
| 500 "the request body was parsed before the webhook route ..." | `express.json()` (or another parser) ran first and kept no bytes | mount the route before the parser, or use `express.raw({ type: 'application/json' })` on it |
| 500 "the raw body is not available: create the app with ... rawBody: true" | NestJS without `rawBody: true` | `NestFactory.create(AppModule, { rawBody: true })` |
| 500 "the request body was read before the webhook handler" (Hono) | a middleware read the body | remove body reading from middleware of that route |
| 401 `bad_signature` on every delivery | wrong secret; or a proxy/middleware changed the body (decompression, re-encoding, `express.text()` with odd bytes) | copy the secret again; pass the raw bytes untouched |
| 401 `stale_timestamp` | the server's clock is off by more than 5 minutes | NTP |
| 401 `missing` | a proxy strips `X-Exponential-*` headers | let them through |
| 400 `no event (Payload=event is needed)` | the end point sends the answer of a persisted query (`Payload=query`) | `Payload=event` for this route |
| 413 | the body is over `limitBytes` / `bodyLimit` | raise the limit (webhook bodies are small: look for a proxy adding to it) |
| 404 | the path differs: Fastify's `prefix` + `route`, Express mount path, or `GET` instead of `POST` | compare with the site's `URL=` |
| 204 but the page stays stale | the purge failed silently; the page was tagged with another prefix; the CDN caches by URL not tag | make `invalidate` throw on failure; same `prefix`/`tagPrefix`; check the page's tag header |
| the site gives up after 8 attempts | your route answered non-2xx for hours | fix the cause; resend from the site's failed list |
| duplicate purges | at-least-once delivery; several instances each with their own memory | harmless for purges; for other side effects, de-duplicate on `event.id` in shared storage |
| `TypeError: limitBytes is a positive integer number of bytes` at start-up | `limitBytes: '64kb'` or `0` | a number of bytes |

## Fastify

| Symptom | Cause | Fix |
|---|---|---|
| JSON bodies of other routes arrive as Buffers | the plugin was wrapped in `fastify-plugin` | register `exponentialFastify` as it is |
| `TypeError: a route is a path that starts with /` | `route: 'revalidate'` | `route: '/revalidate'` |
| the exit route is missing | `previewExit: false`, or no `preview` and no `previewExit` | give `preview` or `previewExit: {}` |

## Previews

| Symptom | Cause | Fix |
|---|---|---|
| 401 for a fresh token | the site refuses it: wrong site or siteaccess in the client, the site's secret key rotated, the token edited | use a client of the same site; create a new token |
| 503 | the client could not reach the site | check `url`; the client's error is not shown, so try a query from the server |
| the cookie lacks `Secure` behind HTTPS | the app sees `http` from the proxy | Express `trust proxy`, Fastify `trustProxy`, `trustProxy: true`, or `baseUrl` |
| redirected to `/` instead of `to` | `to` was not a path of this site (`https://...`, `//...`, backslashes) | pass a path: `to=/news` |
| the draft is shown from the CDN to everyone | the page did not go through `cacheTagHeaders`, or the cookie name differs | call `cacheTagHeaders` on every page; pass `previewCookie` when you renamed the cookie |

## Cache headers

| Symptom | Cause | Fix |
|---|---|---|
| no tag header | status not 2xx, `Cache-Control` private, a `Set-Cookie`, the preview cookie, or overflow | check the returned outcome (`tagged`, `private`, `skipped`, `overflow`) |
| `Cache-Control: no-store` appeared | overflow: more than 16 000 characters of tags | narrow the page's queries, or set `overflowCacheControl` |
| tags of only the last query | the headers were replaced after the call (`res.set('Cache-Tag', ...)` of your own) | let `cacheTagHeaders` own the tag header |
| Hono response has no tags | `c.header()` called after `cacheTagHeaders`, or a new `Response` returned instead of `c.json()`/`c.html()` | set headers first, return through the context |

## Getting help

Collect the package versions (`@exponentialcms/node`, `@exponentialcms/client`, your framework), the status and body
of the answer, the site's delivery log line, and how the route is mounted.
