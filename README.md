# @exponentialcms/node

Node server integration for the [Exponential CMS](https://github.com/se7enxweb/exponential): the webhook route that
drops cached pages when content changes, draft previews, and the CDN cache tags of a page, for **Express**,
**Fastify**, **Hono** and **NestJS**. TypeScript, ESM and CommonJS, Node 20+, no runtime dependencies
(`@exponentialcms/client` is a peer). The framework types are structural: none of the frameworks is a dependency.

> Status: 1.0.0, not published yet. Peer: `@exponentialcms/client` ^1.0.0.

```sh
npm install @exponentialcms/client @exponentialcms/node
```

## One package, four subpaths

| Import | For |
| --- | --- |
| `@exponentialcms/node` | the shared Node pieces: raw bodies, Web Request and Response conversion, cache headers |
| `@exponentialcms/node/express` | Express 4 and 5 handlers |
| `@exponentialcms/node/fastify` | a Fastify 4 and 5 plugin |
| `@exponentialcms/node/hono` | Hono handlers (Node, Bun, Deno, Workers) |
| `@exponentialcms/node/nestjs` | helpers for a NestJS controller (Express or Fastify platform) |

Why one package and not four: every adapter is the same few lines around the same two hard parts, reading a webhook
body raw (with a size limit) and turning a Node request into the Web Request that the handlers of
`@exponentialcms/client` take. Those parts live once in the root and are tested once. Each adapter is a small file,
nothing of a framework is imported, and a subpath that you do not import costs nothing (`sideEffects: false`).

## Express

```ts
import express from 'express';
import { createClient } from '@exponentialcms/client';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/express';

const client = createClient({ url: 'https://cms.example.com', siteaccess: 'site' });
const app = express();

// before express.json(): the signature is checked over the raw bytes
app.post('/api/revalidate', exponentialWebhook({
  secret: process.env.EXPONENTIAL_WEBHOOK_SECRET!,
  invalidate: (tags) => cdn.purgeTags(tags),
}));
app.get('/api/preview', exponentialPreview({ client }));
app.get('/api/preview/exit', exponentialPreviewExit());
app.use(express.json());

app.get('/*splat', async (req, res) => {
  const result = await client.execute(PAGE, { alias: req.path });
  cacheTagHeaders(res, result.cacheTags, 'cloudflare'); // Cache-Tag: ez-all,c312,l868
  res.render('page', result.data);
});
```

## Fastify

```ts
import Fastify from 'fastify';
import { exponentialFastify } from '@exponentialcms/node/fastify';

const app = Fastify();
await app.register(exponentialFastify, {
  prefix: '/api',
  webhook: { secret: process.env.EXPONENTIAL_WEBHOOK_SECRET!, invalidate: (tags) => cdn.purgeTags(tags) },
  preview: { client },
}); // POST /api/revalidate, GET /api/preview, GET /api/preview/exit
```

The plugin runs in an encapsulated context of its own with a content-type parser that keeps every body raw
(`parseAs: 'buffer'`); the JSON parser of the rest of your app is not touched.

## Hono

```ts
import { Hono } from 'hono';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/hono';

const app = new Hono();
app.post('/api/revalidate', exponentialWebhook({ secret: env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: (tags) => cdn.purgeTags(tags) }));
app.get('/api/preview', exponentialPreview({ client }));
app.get('/api/preview/exit', exponentialPreviewExit());
```

## NestJS

```ts
// main.ts: Nest keeps the raw body in req.rawBody
const app = await NestFactory.create(AppModule, { rawBody: true });

// exponential.controller.ts
import { Controller, Get, Post, Req, Res, type RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/nestjs';

@Controller('api')
export class ExponentialController {
  private readonly webhook = exponentialWebhook({
    secret: process.env.EXPONENTIAL_WEBHOOK_SECRET!,
    invalidate: (tags) => this.cdn.purgeTags(tags),
  });
  private readonly preview = exponentialPreview({ client });
  private readonly previewExit = exponentialPreviewExit();

  constructor(private readonly cdn: CdnService) {}

  @Post('revalidate') revalidate(@Req() req: RawBodyRequest<Request>, @Res() res: Response) { return this.webhook(req, res); }
  @Get('preview') open(@Req() req: Request, @Res() res: Response) { return this.preview(req, res); }
  @Get('preview/exit') exit(@Req() req: Request, @Res() res: Response) { return this.previewExit(req, res); }
}
```

On the Fastify platform the same controller works with `FastifyRequest` and `FastifyReply`.

## API

| Export | What it does |
| --- | --- |
| `readRawBody(req, limitBytes?)` | the body as bytes, at most `limitBytes` (default 1 MB); `PayloadTooLargeError` (413) beyond |
| `rawBodyOf(req, limitBytes?)` | `req.rawBody`, a body a parser kept raw, or the stream; `RawBodyUnavailableError` (500) for a parsed body |
| `toWebRequest(req, rawBody?, options?)` | a Web Request of a Node request (`baseUrl`, `trustProxy`, `protocol`); CONNECT/TRACE throw `MethodNotAllowedError` (405) |
| `sendWebResponse(res, response)` | writes a Web Response to a Node response (every `Set-Cookie` kept; throws when headers were sent) |
| `applyNodeCacheTags(res, target, tags, cdn, options?)` / `hasPreviewCookie()` / `tagHeaderName(cdn)` | the cache rules of `applyCacheTags`/`makePrivate` (client) on Node responses |
| `checkLimit(value, name)` | validates a byte limit when a handler is built (positive integer) |
| `express`: `exponentialWebhook`, `exponentialPreview`, `exponentialPreviewExit`, `cacheTagHeaders(res, tags, cdn)` | Express handlers |
| `fastify`: `exponentialFastify`, `cacheTagHeaders(request, reply, tags, cdn)` | the Fastify plugin |
| `hono`: `exponentialWebhook`, `exponentialPreview`, `exponentialPreviewExit`, `cacheTagHeaders(c, tags, cdn)` | Hono handlers |
| `nestjs`: `exponentialWebhook`, `exponentialPreview`, `exponentialPreviewExit`, `cacheTagHeaders(req, res, tags, cdn)` | NestJS helpers |

The handlers are built on `createWebhookReceiver`, `webhookResponse`, `createPreviewHandler` and
`createPreviewExitHandler` of `@exponentialcms/client`.

## Security notes

- **Webhook bodies are read raw.** A body parsed as JSON and serialized again is not the body that was signed. When
  Express's `express.json()` ran first and no raw bytes were kept, the route answers 500 with the reason instead of
  verifying a copy; NestJS needs `rawBody: true`. Bodies above 1 MB answer 413 (`limitBytes`, `bodyLimit`).
- **Previews**: the token is checked with the site, kept in an `HttpOnly; SameSite=Lax` cookie (`Secure` on https:
  set `trust proxy` in Express, `trustProxy` in Fastify, or `protocol`/`baseUrl` behind a proxy that ends TLS), and
  the redirect goes to a path of this site only (`safeRedirectPath`).
- **Drafts never reach a shared cache**: `cacheTagHeaders` gives a request with the preview cookie
  `Cache-Control: private, no-store`, no tag header, no CDN cache header (`CDN-Cache-Control`, `Surrogate-Control`
  ...) and `Vary: Cookie`. Responses that set a cookie are made private; private and non-2xx responses get no tags.
  Tags that do not fit into one header give `no-store` (opt in to public caching with `overflowCacheControl`).
- **The Host header is trusted.** Without `baseUrl`, `toWebRequest` builds the origin from `Host` (only a well-formed
  host; a malformed one becomes `localhost`) and never resolves a `//host` request path to another origin. The origin
  decides the `Secure` flag of the preview cookie; behind a proxy that passes any `Host`, give `baseUrl`.
- **Raw bodies in Express**: use `express.raw()` (or a verify callback that keeps `req.rawBody`) for the webhook
  route. `express.text()` decodes the bytes, and a decoded body may no longer match the signature.
- **Fastify**: register `exponentialFastify` as it is, never wrapped in `fastify-plugin`; wrapped, it would leave its
  encapsulated context and remove the JSON parser of the whole app.

See [docs/guide.md](docs/guide.md) for the longer how-to.

## License

GNU General Public License v2.0 or (at your option) any later version. Copyright (C) Exponential Foundation and 7x.
