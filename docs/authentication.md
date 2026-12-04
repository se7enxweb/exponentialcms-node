# Authentication

**What this is.** Which credentials are involved when `@exponentialcms/node` runs in your server: the webhook signing
secret, preview tokens, and the credentials of the `@exponentialcms/client` you query with. **When to use it.**
Setting up secrets, and deciding which client a route may use.

Quick example, the three secrets of a typical server, each from the environment:

```ts
import { apiKey, createClient } from '@exponentialcms/client';
import { exponentialPreview, exponentialWebhook } from '@exponentialcms/node/express';

const publicClient = createClient({ url: 'https://cms.example.com', siteaccess: 'site' }); // anonymous
const buildClient = createClient({ url: 'https://cms.example.com', auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing') });

const webhook = exponentialWebhook({ secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) });
const preview = exponentialPreview({ client: publicClient }); // a preview token is its own permission
void buildClient; void webhook; void preview;
```

## The three kinds of credentials

| Credential | Who holds it | Proves | Used by |
|---|---|---|---|
| webhook signing secret | the site and your server | a webhook request came from the site and was not changed | `exponentialWebhook`, the Fastify plugin's `webhook` |
| preview token (`exp1.…`) | an editor, then a cookie in the editor's browser | the bearer may read one version of one object | `exponentialPreview`, then your page via `preview(token:)` |
| client credentials (anonymous, API key, OAuth token) | your server (or a visitor) | who GraphQL requests run as | `@exponentialcms/client`; see its authentication guide |

This package never creates credentials and stores none except the preview token in the editor's own cookie.

## The webhook signing secret

- Made by the site when you add the end point (`./console exp:graphql:webhooks --add=... --apply` or Setup >
  GraphQL), shown **once**, kept in the site's secret store.
- Put it in your server's secret store (environment variable, Docker/Kubernetes secret, a vault) and pass it as
  `secret`. An empty secret throws when the handler is built.
- Every request is checked: HMAC-SHA-256 of `<timestamp>.<raw body>`, compared in constant time, with a timestamp
  at most `toleranceSeconds` (300) from now. Without the raw bytes no check can pass, which is why every adapter
  insists on them ([node-primitives.md](node-primitives.md#raw-bodies)).
- **Rotating**: set a new secret on the site (Setup > Secrets), then deploy it to your server. Deliveries signed with
  the old secret between the two steps are answered 401 and retried by the site later (for hours), so nothing is
  lost if you deploy within that time.
- One secret per end point: if two front ends receive webhooks, give each its own end point and secret.

## Preview tokens

- An editor (or an admin tool) creates one with the mutation `createPreviewToken(id, version, language, ttl)`
  (`@exponentialcms/write` has a typed call). It is signed by the site and valid `PreviewTokenTtl` seconds (3600 by
  default).
- The preview route checks it with the site using **the client you pass**. `preview(token:)` needs no sign-in, so
  pass an anonymous client: the token is the permission.
- The route keeps the token in an `HttpOnly` cookie (`exp_preview`) for `maxAgeSeconds` (600). Pages read it from the
  cookie and query `preview(token:)` with it.
- A token is refused once expired, when changed, or after the site's secret key was rotated: the route answers 401,
  and a page query returns an error, so show "this preview has expired".

## Client credentials in routes

| Route | Client to use |
|---|---|
| public pages | anonymous, or a server key whose owner reads exactly what visitors may |
| preview check and draft pages | anonymous (the token carries the permission) |
| pages for signed-in visitors | the visitor's OAuth token (`client.with({ auth: bearerToken(token) })`), per request |
| builds, sitemaps, search indexes | an API key with `graphql:read` |

Never use an editor's key to render public pages: every visitor would see what the editor may see, drafts and hidden
content included.

## What the adapters never do

- read `Authorization` headers of incoming requests (your own auth middleware decides who may reach your routes);
- put a secret, a token or a key into a log line (the NestJS `logger` receives a fixed message and the error);
- forward incoming credentials to the site.
