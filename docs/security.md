# Security

**What this is.** The security properties of `@exponentialcms/node`, what each adapter guarantees, and what remains
your job. **When to use it.** Before going to production, and in reviews of server code that receives webhooks,
handles previews or sets cache headers.

Quick example, the safe order of an Express app:

```ts
import express from 'express';
import { exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/express';

const app = express();
app.set('trust proxy', 1);                                           // exactly the proxies you run
app.post('/api/revalidate', exponentialWebhook({                     // 1. raw body, before any parser
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => cdn.purgeTags(tags),
  limitBytes: 64 * 1024,                                             // 2. small limit
}));
app.get('/api/preview', exponentialPreview({ client }));             // 3. token checked with the site
app.get('/api/preview/exit', exponentialPreviewExit());
app.use(express.json({ limit: '100kb' }));                           // 4. parsers after
```

## Guarantees

| Threat | What the package does |
|---|---|
| forged webhooks | HMAC-SHA-256 over the **exact received bytes**, constant-time comparison (via `@exponentialcms/client`) |
| replayed webhooks | timestamps more than 300 s away are refused; repeated delivery ids answer 200 without acting |
| verifying a re-serialized body | refused: a body a parser consumed without keeping its bytes answers 500 with the reason, never "verified" |
| oversized bodies | a declared `Content-Length` over the limit is refused before reading; a stream is cut off as soon as it passes the limit; the same limit holds for bodies a parser kept |
| wrong limits in config | limits are checked when the handler is built; a typo fails at start-up |
| open redirects in previews | the redirect target is a path of this site only (`safeRedirectPath`) |
| `//evil.example` request paths | `toWebRequest` concatenates paths to the origin; it never resolves them to another host |
| forged `Host` headers | only a well-formed host is used (else `localhost`); `baseUrl` replaces it entirely |
| spoofed `X-Forwarded-Proto` | ignored unless `trustProxy` |
| drafts in a CDN | preview requests get `private, no-store`, no tag header, no CDN cache header, `Vary: Cookie` |
| a cookie in a shared cache | any response with `Set-Cookie` is made private before tagging |
| `TRACE` / `CONNECT` | answered 405, never turned into a Web Request |
| merged `Set-Cookie` headers | each cookie is written as its own header; the cache rules never rewrite `Set-Cookie` |
| secrets in logs | no adapter logs bodies, signatures or secrets; NestJS logs a fixed message and the error |
| Fastify parser leaks | the plugin's raw parser lives in its own encapsulated context; the app's JSON parser is untouched |

## Your part

### Route order and parsers

- **Express**: mount the webhook route before `express.json()`, or give it `express.raw({ type: 'application/json' })`.
  Avoid `express.text()` for webhooks: decoding and re-encoding can change bytes.
- **NestJS**: create the app with `{ rawBody: true }`.
- **Hono**: do not read the body in a middleware of the webhook route.
- **Fastify**: register `exponentialFastify` as it is, never wrapped in `fastify-plugin`.

### Proxies and TLS

The `Secure` flag of the preview cookie follows the origin of the Web Request. Behind a TLS-terminating proxy, make
the origin `https`: Express `trust proxy`, Fastify `trustProxy`, `trustProxy: true` in the options, or `baseUrl`.
Trust exactly the proxies you run; a trusted `X-Forwarded-Proto` from the open internet lets anyone choose it.

### Preview cookies on shared domains

On a domain whose sibling subdomains you do not control, name the cookie `__Host-exp_preview` (`cookieName` in the
preview routes, `previewCookie` in `cacheTagHeaders`): browsers then refuse it unless `Secure`, `Path=/` and without
`Domain`, so a sibling cannot plant one.

### `invalidate`

- It runs with the signed event; still treat the ids as data (they are numbers in a known format, but do not build
  shell commands or SQL from them without escaping).
- Throw on failure, so the site retries.
- Keep it fast; a slow purge holds the site's cronjob.

### Secrets

The webhook secret lives in a secret store, never in the repository or a client bundle. Rotate it through the site's
Setup > Secrets and your deployment.

### Rendering content

This package does not render content. Escape names and titles; treat rich text HTML as editor-controlled and sanitize
it if editors are not fully trusted (`@exponentialcms/richtext`).

## Reporting a vulnerability

Report privately to the maintainers (the repository's security policy on GitHub, or info@se7enx.com), not in a
public issue.
