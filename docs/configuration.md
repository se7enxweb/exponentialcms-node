# Configuration reference

**What this is.** Every option of every function of `@exponentialcms/node`, with its type, default and an example:
the webhook options of each adapter, the preview options, the Fastify plugin's options, the Web Request options, the
cache-tag options, and the byte limits. **When to use it.** Whenever you set an option and want to know exactly what it
does.

Quick example, an Express webhook route with every option set:

```ts
import { exponentialWebhook } from '@exponentialcms/node/express';

exponentialWebhook({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', // required
  invalidate: (tags, event) => cdn.purgeTags(tags),               // required
  tagPrefix: 'blog-',
  onEvent: (event, info) => console.log(info.name, event.objectId),
  toleranceSeconds: 300,
  rememberDeliveries: 1000,
  limitBytes: 64 * 1024,
  baseUrl: 'https://www.example.com',
  trustProxy: false,
  protocol: 'https',
});
```

## Webhook options

Shared by Express `exponentialWebhook` (`ExpressWebhookOptions`), Hono `exponentialWebhook` (`HonoWebhookOptions`),
NestJS `exponentialWebhook` (`NestWebhookOptions`) and the `webhook` option of the Fastify plugin. They are the
options of `createWebhookReceiver()` of `@exponentialcms/client`, plus the adapter's own.

| Option | Type | Default | Adapters | Description |
|---|---|---|---|---|
| `secret` | `string` | (required) | all | The end point's signing secret. An empty one throws `TypeError` when the handler is built. |
| `invalidate` | `(tags: string[], event: ContentEvent) => void \| Promise<void>` | (required) | all | Purges the tags. Called once per new delivery that has tags (every event but `ping`; an event naming nothing purges `ez-all`). |
| `tagPrefix` | `string` | `''` | all | Put in front of every tag; match the `prefix` you tag pages with. |
| `onEvent` | `(event, { name, tags, delivery }) => void \| Promise<void>` | none | all | Called after `invalidate` (also for `ping`). |
| `toleranceSeconds` | `number` | `300` | all | How far the timestamp may be from now (the replay window). |
| `rememberDeliveries` | `number` | `1000` | all | Delivery ids remembered (per handler, in memory) to answer a repeat with 200. `0`: none. |
| `maxBodyBytes` | `number` | set by the adapter | none (overridden) | The adapters set it from `limitBytes` / `bodyLimit`; a value you pass is replaced. |
| `limitBytes` | `number` | `1048576` | Express, Hono, NestJS | The largest body; 413 beyond. A positive integer, checked when the handler is built. |
| `bodyLimit` | `number` | `1048576` | Fastify (plugin option) | As `limitBytes`, for the plugin's webhook route and its raw parser. |
| `route` | `string` | `/revalidate` | Fastify (`webhook.route`) | The path, below the plugin's `prefix`; must start with `/`. |
| `logger` | `{ error(message, error?) }` | `console.error` | NestJS | Where an error of `invalidate` is logged after the 500 was sent. Nest's `Logger` fits. |
| `baseUrl`, `trustProxy`, `protocol` | see [Web Request options](#web-request-options) | | Express, NestJS, Fastify (plugin) | How the Web Request's origin is found. Not used for verification. |

What happens to an error of `invalidate` (or `onEvent`):

| Adapter | Answer | Then |
|---|---|---|
| Express | none by the handler | `next(error)`: your error middleware answers (Express's default: 500) |
| Fastify | Fastify's error handler | 500 by default |
| Hono | Hono's error handler (`app.onError`) | 500 by default |
| NestJS | 500 `the event could not be handled` | logged with `logger`; nothing is thrown at Nest |

Any non-2xx answer makes Exponential retry the delivery later; a failed delivery is not remembered, so the retry is
processed.

## Preview options

`exponentialPreview` of every adapter and the `preview` option of the Fastify plugin take the options of
`createPreviewHandler()` of `@exponentialcms/client`, plus the adapter's Web Request options:

| Option | Type | Default | Description |
|---|---|---|---|
| `client` | `Pick<ExponentialClient, 'request'>` | (required) | Checks the token with `preview(token:)`; needs no credentials. |
| `maxAgeSeconds` | `number` | `600` | The cookie's lifetime (at least 1; the token's own expiry still applies). |
| `cookieName` | `string` | `exp_preview` | Letters, digits, `_`, `-`. Use `__Host-exp_preview` on a shared parent domain (and the same name in `previewCookie` of `cacheTagHeaders`). |
| `secure` | `boolean` | `true` when the Web Request's origin is `https:` | Forces the `Secure` flag. |
| `path` | `string` | `/` | The cookie's `Path`. |
| `baseUrl` | `string` | none | Express, NestJS, Fastify, Hono: the origin visitors see. |
| `trustProxy`, `protocol` | | | Express, NestJS, Fastify: see below. Hono reads the protocol from its Web Request. |
| `route` | `string` | `/preview` | Fastify only. |

`exponentialPreviewExit` takes `cookieName` and `path` (use the same as for the preview) and the Web Request options;
the Fastify plugin's `previewExit` takes `{ route?, cookieName?, path? }` (default route `/preview/exit`, and the
cookie name and path of `preview` when not given) or `false` for no exit route.

```ts
import { exponentialPreview, exponentialPreviewExit } from '@exponentialcms/node/express';

const preview = exponentialPreview({ client, maxAgeSeconds: 900, cookieName: '__Host-exp_preview', secure: true });
const exit = exponentialPreviewExit({ cookieName: '__Host-exp_preview' });
```

## Fastify plugin options (`ExponentialFastifyOptions`)

| Option | Type | Default | Description |
|---|---|---|---|
| `webhook` | webhook options `& { route?: string }` | none | Adds `POST <prefix><route>` (default `/revalidate`). |
| `preview` | preview options `& { route?: string }` | none | Adds `GET`/`HEAD <prefix><route>` (default `/preview`), and the exit route. |
| `previewExit` | `false \| { route?, cookieName?, path? }` | the exit route at `/preview/exit` when `preview` is given | `false`: no exit route. An object without `preview` adds only the exit route. |
| `bodyLimit` | `number` | `1048576` | The webhook body limit, also the raw parser's limit. |
| `prefix` | `string` | none | Fastify's own `register` option. |
| `baseUrl`, `trustProxy`, `protocol` | | | Web Request options for every route; `preview` may override them for the preview route. |

```ts
import Fastify from 'fastify';
import { exponentialFastify } from '@exponentialcms/node/fastify';

const app = Fastify({ trustProxy: true });
await app.register(exponentialFastify, {
  prefix: '/api',
  bodyLimit: 64 * 1024,
  webhook: { secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags), route: '/hooks/exponential' },
  preview: { client, route: '/draft' },
  previewExit: { route: '/draft/exit' },
});
```

## Web Request options

`WebRequestOptions`, used by `toWebRequest()` and every Express, NestJS and Fastify handler. They decide the
**origin** of the Web Request the client's handlers see, which decides the redirect target's origin and the `Secure`
flag of the preview cookie. They are not used to verify webhooks.

| Option | Type | Default | Description |
|---|---|---|---|
| `baseUrl` | `string` | none | The origin as visitors see it (`https://www.example.com`). Wins over everything else. Give it behind a proxy that passes any `Host`. |
| `trustProxy` | `boolean` | `false` | Read the protocol from `X-Forwarded-Proto` (the first value). Only behind a proxy you control. |
| `protocol` | `string` | the framework's | `http` or `https`, when you know better than the framework and the socket. |

Without `baseUrl`, the origin is `<protocol>://<Host header>`, where protocol is the first of: `X-Forwarded-Proto`
(with `trustProxy`), `protocol`, the framework's `req.protocol` (Express and Fastify honor their own trust-proxy
setting), a TLS socket, else `http`. A malformed `Host` becomes `localhost`.

## Cache-tag options (`CacheTagOptions`)

Every `cacheTagHeaders()` and `applyNodeCacheTags()`.

| Option | Type | Default | Description |
|---|---|---|---|
| `prefix` | `string` | `''` | Put in front of every tag (letters, digits, `_ . -`). |
| `previewCookie` | `string` | `exp_preview` | The preview cookie's name: with it on the request, the answer is made private. |
| `cookieHeader` | `string \| null` | read from the request | The `Cookie` header, when the adapter cannot read it (Express without `res.req`). |
| `overflowCacheControl` | `string` | `no-store` | `Cache-Control` when the tags do not fit one header (16 000 characters). |

The `cdn` argument (`'cloudflare' | 'fastly' | 'netlify' | 'akamai' | 'exponential'`, default `exponential`)
chooses the header:

| `cdn` | Header | Separator |
|---|---|---|
| `cloudflare` | `Cache-Tag` | `,` |
| `fastly` | `Surrogate-Key` | space |
| `netlify` | `Netlify-Cache-Tag` | `,` |
| `akamai` | `Edge-Cache-Tag` | `,` (tags up to 128 characters) |
| `exponential` | `X-Exponential-Cache-Tags` | space |

`applyNodeCacheTags(key, target, tags, cdn, options)` also takes `status` (default 200: only 2xx is tagged) and
`preview` (`true` makes the answer private).

## Byte limits

| Function | Option | Default | Checked |
|---|---|---|---|
| `readRawBody(req, limitBytes)` | argument | `1048576` | each call |
| `rawBodyOf(req, limitBytes)` | argument | `1048576` | each call |
| Express / Hono / NestJS `exponentialWebhook` | `limitBytes` | `1048576` | when built |
| Fastify plugin | `bodyLimit` | `1048576` | when registered |
| `checkLimit(value, name)` | | `1048576` for `undefined` | throws `TypeError` unless a positive integer |

Exponential's webhook bodies are well under 2 KB; a limit of 64 KiB is plenty and limits what a stranger can make
your server read.

## Environment variables

The package reads **no** environment variable. These documents use, by convention:

| Name | Holds |
|---|---|
| `EXPONENTIAL_URL`, `EXPONENTIAL_SITEACCESS` | the site and siteaccess for `createClient` |
| `EXPONENTIAL_WEBHOOK_SECRET` | the webhook end point's signing secret |
