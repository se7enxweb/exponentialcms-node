# Guide: the four frameworks side by side

**What this is.** The same three jobs (webhook route, preview routes, tagged pages) in Express, Fastify, Hono and
NestJS on one page, to compare or to port between them. **When to use it.** Choosing a framework, moving an app, or
reviewing that two apps do the same thing.

Quick example, the one line that differs most between frameworks: where the raw body comes from.

```ts
// Express: route before express.json()     Fastify: the plugin's own parser
// Hono: c.req.raw, untouched                NestJS: NestFactory.create(AppModule, { rawBody: true })
import { rawBodyOf } from '@exponentialcms/node';
void rawBodyOf; // the helper behind Express and NestJS
```

## At a glance

| | Express | Fastify | Hono | NestJS |
|---|---|---|---|---|
| import | `@exponentialcms/node/express` | `@exponentialcms/node/fastify` | `@exponentialcms/node/hono` | `@exponentialcms/node/nestjs` |
| webhook | `exponentialWebhook(opts)` handler | plugin option `webhook` | `exponentialWebhook(opts)` handler | `exponentialWebhook(opts)` helper |
| raw body from | stream, `express.raw()`, `req.rawBody` | the plugin's buffer parser | `c.req.raw` | `req.rawBody` (`rawBody: true`) |
| body limit | `limitBytes` | `bodyLimit` | `limitBytes` | `limitBytes` |
| `invalidate` error | `next(error)` | Fastify error handler | `app.onError` | 500, logged |
| previews | `exponentialPreview`, `exponentialPreviewExit` | plugin options `preview`, `previewExit` | same names as Express | same names as Express |
| `Secure` behind a proxy | `app.set('trust proxy', ...)` | `Fastify({ trustProxy })` | `secure: true` or `baseUrl` | the platform's trust proxy, or `baseUrl` |
| cache tags | `cacheTagHeaders(res, tags, cdn)` | `cacheTagHeaders(request, reply, tags, cdn)` | `cacheTagHeaders(c, tags, cdn)` | `cacheTagHeaders(req, res, tags, cdn)` |

## Express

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

## Fastify

```ts
import Fastify from 'fastify';
import { cacheTagHeaders, exponentialFastify } from '@exponentialcms/node/fastify';

const app = Fastify();
await app.register(exponentialFastify, {
  prefix: '/api',
  webhook: { secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) },
  preview: { client },
});
app.get('/*', async (request, reply) => {
  reply.header('Cache-Control', 'public, s-maxage=600');
  const result = await client.execute(PAGE, { alias: request.url.slice(1) });
  cacheTagHeaders(request, reply, result.cacheTags, 'cloudflare');
  return render(result.data);
});
```

## Hono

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

## NestJS

```ts
import { Controller, Get, Post, Req, Res, type RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { cacheTagHeaders, exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/nestjs';

@Controller()
export class SiteController {
  private readonly webhook = exponentialWebhook({ secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) });
  private readonly preview = exponentialPreview({ client });
  private readonly previewExit = exponentialPreviewExit();

  @Post('api/revalidate') revalidate(@Req() req: RawBodyRequest<Request>, @Res() res: Response) { return this.webhook(req, res); }
  @Get('api/preview') open(@Req() req: Request, @Res() res: Response) { return this.preview(req, res); }
  @Get('api/preview/exit') exit(@Req() req: Request, @Res() res: Response) { return this.previewExit(req, res); }

  @Get('*')
  async page(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<unknown> {
    res.setHeader('Cache-Control', 'public, s-maxage=600');
    const result = await client.execute(PAGE, { alias: req.path.slice(1) });
    cacheTagHeaders(req, res, result.cacheTags, 'cloudflare');
    return result.data;
  }
}
```

with `NestFactory.create(AppModule, { rawBody: true })` in `main.ts`.

## Porting checklist

- the webhook route still sees raw bytes (test: a reformatted body answers 401, a correct one 204);
- the same `limitBytes`/`bodyLimit`;
- the error path still answers non-2xx when `invalidate` fails;
- the proxy setting still makes the preview cookie `Secure`;
- pages set `Cache-Control` before `cacheTagHeaders`.
