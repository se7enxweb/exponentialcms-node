# NestJS (deep dive)

**What this is.** Everything about `@exponentialcms/node/nestjs`: helpers a controller calls with the request and
response of `@Req()` and `@Res()`, on Nest's Express and Fastify platforms, with the raw body Nest keeps.
**When to use it.** Your server is a NestJS application.

Quick example, a controller with every route:

```ts
import { Controller, Get, Post, Req, Res, type RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { exponentialPreview, exponentialPreviewExit, exponentialWebhook } from '@exponentialcms/node/nestjs';

@Controller('api')
export class ExponentialController {
  private readonly webhook = exponentialWebhook({
    secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
    invalidate: (tags) => cdn.purgeTags(tags),
  });
  private readonly preview = exponentialPreview({ client });
  private readonly previewExit = exponentialPreviewExit();

  @Post('revalidate')
  revalidate(@Req() req: RawBodyRequest<Request>, @Res() res: Response): Promise<void> {
    return this.webhook(req, res);
  }

  @Get('preview')
  open(@Req() req: Request, @Res() res: Response): Promise<void> {
    return this.preview(req, res);
  }

  @Get('preview/exit')
  exit(@Req() req: Request, @Res() res: Response): Promise<void> {
    return this.previewExit(req, res);
  }
}
```

and in `main.ts`:

```ts
import { NestFactory } from '@nestjs/core';

declare class AppModule {}
const app = await NestFactory.create(AppModule, { rawBody: true }); // keeps req.rawBody for the webhook
await app.listen(3000);
```

## Exports

| Export | Kind | What |
|---|---|---|
| `exponentialWebhook(options)` | helper factory | the webhook route's body |
| `exponentialPreview(options)` | helper factory | the preview route's body |
| `exponentialPreviewExit(options?)` | helper factory | ends a preview |
| `cacheTagHeaders(req, res, tags, cdn?, options?)` | function | tags a response (Express or Fastify), or makes it private |
| `NestHandler`, `NestRequestLike`, `NestResponseLike`, `NestFastifyReplyLike`, `NestWebhookOptions` | types | structural |

Nothing of NestJS is imported. A helper is a function `(req, res) => Promise<void>` that writes the whole answer, so
the controller method uses `@Res()` without `passthrough` and returns the helper's promise.

## The raw body

Nest keeps the raw bytes in `req.rawBody` when the app is created with `{ rawBody: true }`; its body parser still
parses JSON for every other route. Without it, the webhook helper answers **500** "the raw body is not available:
create the app with NestFactory.create(AppModule, { rawBody: true })".

## Errors

| Failure | Answer |
|---|---|
| another method | 405 `POST only` |
| no raw body | 500 with the reason |
| over `limitBytes` | 413 |
| `invalidate` / `onEvent` throws | 500 `the event could not be handled`, logged with `logger` (default `console.error`); nothing thrown at Nest afterwards |
| `TRACE` / `CONNECT` on preview routes | 405 |

Use Nest's logger:

```ts
import { Logger } from '@nestjs/common';
import { exponentialWebhook } from '@exponentialcms/node/nestjs';

const webhook = exponentialWebhook({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => cdn.purgeTags(tags),
  logger: new Logger('ExponentialWebhook'),
});
```

## Cache headers

```ts
import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { cacheTagHeaders } from '@exponentialcms/node/nestjs';

@Controller()
export class PagesController {
  @Get('*')
  async page(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<unknown> {
    res.setHeader('Cache-Control', 'public, s-maxage=600');
    const result = await client.execute(PAGE, { alias: req.path.slice(1) });
    cacheTagHeaders(req, res, result.cacheTags, 'cloudflare');
    return result.data;
  }
}
```

`cacheTagHeaders` works with `passthrough` (Nest writes the body; the helper only set headers).

## The Fastify platform

On `@nestjs/platform-fastify`, `@Req()` is a Fastify request and `@Res()` a Fastify reply. The helpers detect the
reply by its `code()` and `send()` methods and answer through it; `rawBody: true` keeps the bytes on
`request.rawBody` the same way. The same controller works with `FastifyRequest` and `FastifyReply` types:

```ts
import { Controller, Post, Req, Res, type RawBodyRequest } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { exponentialWebhook } from '@exponentialcms/node/nestjs';

@Controller('api')
export class FastifyRevalidateController {
  private readonly webhook = exponentialWebhook({ secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) });

  @Post('revalidate')
  revalidate(@Req() req: RawBodyRequest<FastifyRequest>, @Res() res: FastifyReply): Promise<void> {
    return this.webhook(req, res);
  }
}
```

## As a provider

Wrap the helpers in an injectable service if several controllers or modules need them, so the delivery memory and
the purge function are shared:

```ts
import { Injectable } from '@nestjs/common';
import { exponentialWebhook, type NestHandler } from '@exponentialcms/node/nestjs';

@Injectable()
export class ExponentialWebhookService {
  readonly handle: NestHandler = exponentialWebhook({
    secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
    invalidate: (tags) => cdn.purgeTags(tags),
  });
}
```

## About the examples

The examples (09, 10) run the helpers on real Express and Fastify objects, as Nest's two platforms pass them, without
NestJS itself (it is not a dependency of this repository). The NestJS code on this page is type-checked against stub
declarations of the NestJS names it uses (`scripts/doc-stubs.d.ts`).
