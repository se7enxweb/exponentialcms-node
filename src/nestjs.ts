/**
 * NestJS (Express or Fastify platform): helpers for a controller that takes the request and the response itself
 * (@Req(), @Res()). The webhook needs the raw body, which Nest keeps in req.rawBody when the app is created with
 * `NestFactory.create(AppModule, { rawBody: true })`.
 *
 *   @Controller('api')
 *   export class ExponentialController {
 *     private readonly webhook = exponentialWebhook({ secret: process.env.EXPONENTIAL_WEBHOOK_SECRET!,
 *                                                     invalidate: (tags) => this.cdn.purgeTags(tags) });
 *     private readonly preview = exponentialPreview({ client });
 *     @Post('revalidate') revalidate(@Req() req: RawBodyRequest<Request>, @Res() res: Response) { return this.webhook(req, res); }
 *     @Get('preview') open(@Req() req: Request, @Res() res: Response) { return this.preview(req, res); }
 *   }
 *
 * The types are structural: nothing of NestJS is imported.
 */

import {
  createPreviewExitHandler,
  createPreviewHandler,
  createWebhookReceiver,
  webhookResponse,
  type CdnName,
  type PreviewHandlerOptions,
  type WebhookReceiverOptions,
} from '@exponentialcms/client';
import {
  MethodNotAllowedError,
  PayloadTooLargeError,
  RawBodyUnavailableError,
  checkLimit,
  rawBodyOf,
  sendWebResponse,
  toWebRequest,
  type ParsedRequestLike,
  type ServerResponseLike,
  type WebRequestOptions,
} from './node.js';
import { applyNodeCacheTags, hasPreviewCookie, type CacheTagOptions } from './tags.js';

/**
 * What the NestJS helpers read of the request of `\@Req()`: an Express request (with `rawBody` when Nest was
 * created with `rawBody: true`), or the Node request of the Fastify platform.
 *
 * @example
 * ```ts
 * import type { Request } from 'express';
 * import type { NestRequestLike } from '@exponentialcms/node/nestjs';
 *
 * declare const req: Request & { rawBody?: Buffer };
 * const like: NestRequestLike = req;
 * ```
 */
export type NestRequestLike = ParsedRequestLike;

/**
 * The reply of Nest's Fastify platform, as the helpers use it.
 *
 * @example
 * ```ts
 * import type { FastifyReply } from 'fastify';
 * import type { NestFastifyReplyLike } from '@exponentialcms/node/nestjs';
 *
 * declare const reply: FastifyReply;
 * const like: NestFastifyReplyLike = reply;
 * ```
 */
export interface NestFastifyReplyLike {
  code(status: number): unknown;
  header(name: string, value: string | string[]): unknown;
  removeHeader(name: string): unknown;
  getHeader(name: string): unknown;
  send(payload?: string): unknown;
  statusCode?: number;
}

/**
 * The response of `\@Res()`: an Express response (Express platform) or a Fastify reply (Fastify platform). The helpers
 * tell them apart by `code()` and `send()`.
 *
 * @example
 * ```ts
 * import type { Response } from 'express';
 * import type { NestResponseLike } from '@exponentialcms/node/nestjs';
 *
 * declare const res: Response;
 * const like: NestResponseLike = res;
 * ```
 */
export type NestResponseLike = (ServerResponseLike & { getHeader(name: string): unknown; removeHeader(name: string): unknown }) | NestFastifyReplyLike;

/**
 * A helper bound to a controller method: `(req, res) => Promise<void>`. It writes the whole answer, so the method
 * uses `\@Res()` (not `passthrough`).
 *
 * @example
 * ```ts
 * import { exponentialPreviewExit, type NestHandler } from '@exponentialcms/node/nestjs';
 *
 * const exit: NestHandler = exponentialPreviewExit();
 * ```
 */
export type NestHandler = (req: NestRequestLike, res: NestResponseLike) => Promise<void>;

/**
 * The options of the NestJS {@link exponentialWebhook}: every option of `createWebhookReceiver()` of
 * `@exponentialcms/client`, every {@link WebRequestOptions}, `limitBytes` (default 1 MiB) and `logger` (where an error
 * of `invalidate` is logged; default `console.error`; Nest's `Logger` fits).
 *
 * @example
 * ```ts
 * import { Logger } from '@nestjs/common';
 * import type { NestWebhookOptions } from '@exponentialcms/node/nestjs';
 *
 * const options: NestWebhookOptions = {
 *   secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
 *   invalidate: (tags) => cdn.purgeTags(tags),
 *   logger: new Logger('ExponentialWebhook'),
 * };
 * ```
 */
export interface NestWebhookOptions extends WebhookReceiverOptions, WebRequestOptions {
  /** The largest body read (default 1 MB, a positive integer); a larger one answers 413. */
  limitBytes?: number;
  /** Where an error of `invalidate` is logged after the 500 was sent (default console.error; Nest's Logger fits). */
  logger?: { error(message: string, error?: unknown): void };
}

function isFastify(res: NestResponseLike): res is NestFastifyReplyLike {
  return typeof (res as NestFastifyReplyLike).code === 'function' && typeof (res as NestFastifyReplyLike).send === 'function';
}

async function send(res: NestResponseLike, response: Response): Promise<void> {
  if (!isFastify(res)) {
    return sendWebResponse(res, response);
  }
  res.code(response.status);
  response.headers.forEach((value, name) => {
    if (name.toLowerCase() !== 'set-cookie') res.header(name, value);
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) res.header('set-cookie', cookies);
  const text = response.body ? await response.text() : '';
  if (text === '') res.send();
  else res.send(text);
}

function plain(status: number, text: string, extra: Record<string, string> = {}): Response {
  return new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });
}

/**
 * The webhook route of a NestJS controller: verifies the signature over `req.rawBody` (create the app with
 * `NestFactory.create(AppModule, { rawBody: true })`) and hands the cache tags of the event to `invalidate`. Without
 * the raw body it answers 500 with the reason; above `limitBytes` 413; another method 405. An error of `invalidate`
 * answers 500 and is logged with `logger`; nothing is thrown at Nest after the answer.
 *
 * @param options - See {@link NestWebhookOptions}.
 *
 * @example
 * ```ts
 * import { Controller, Post, Req, Res, type RawBodyRequest } from '@nestjs/common';
 * import type { Request, Response } from 'express';
 * import { exponentialWebhook } from '@exponentialcms/node/nestjs';
 *
 * \@Controller('api')
 * export class RevalidateController {
 *   private readonly webhook = exponentialWebhook({
 *     secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
 *     invalidate: (tags) => cdn.purgeTags(tags),
 *   });
 *
 *   \@Post('revalidate')
 *   revalidate(\@Req() req: RawBodyRequest<Request>, \@Res() res: Response): Promise<void> {
 *     return this.webhook(req, res);
 *   }
 * }
 * ```
 */
export function exponentialWebhook(options: NestWebhookOptions): NestHandler {
  const limit = checkLimit(options.limitBytes);
  const { logger, ...receiverOptions } = options;
  const receive = createWebhookReceiver({ ...receiverOptions, maxBodyBytes: limit });
  const log = logger ?? { error: (message: string, error?: unknown) => console.error(message, error) };
  return async (req, res) => {
    if ((req.method ?? 'GET').toUpperCase() !== 'POST') {
      return send(res, plain(405, 'POST only', { Allow: 'POST' }));
    }
    let body: Uint8Array | string;
    try {
      body = await rawBodyOf(req, limit);
    } catch (error) {
      if (error instanceof RawBodyUnavailableError) {
        return send(res, plain(500, 'the raw body is not available: create the app with NestFactory.create(AppModule, { rawBody: true })'));
      }
      if (error instanceof PayloadTooLargeError) {
        return send(res, plain(413, error.message));
      }
      throw error;
    }
    let response: Response;
    try {
      response = webhookResponse(await receive(toWebRequest(req, body, options)));
    } catch (error) {
      log.error('the Exponential webhook could not be handled', error);
      response = plain(500, 'the event could not be handled');
    }
    return send(res, response);
  };
}

function guard(handler: NestHandler): NestHandler {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (!(error instanceof MethodNotAllowedError)) throw error;
      await send(res, plain(405, error.message, { Allow: 'GET, HEAD' }));
    }
  };
}

/**
 * The preview route of a NestJS controller: `/api/preview?token=<preview token>&to=/path`. Checks the token with
 * the site, keeps it in an `HttpOnly` cookie and redirects to a path of this site only.
 *
 * @param options - `PreviewHandlerOptions` of the client and {@link WebRequestOptions}.
 *
 * @example
 * ```ts
 * import { Controller, Get, Req, Res } from '@nestjs/common';
 * import type { Request, Response } from 'express';
 * import { exponentialPreview } from '@exponentialcms/node/nestjs';
 *
 * \@Controller('api')
 * export class PreviewController {
 *   private readonly preview = exponentialPreview({ client });
 *
 *   \@Get('preview')
 *   open(\@Req() req: Request, \@Res() res: Response): Promise<void> {
 *     return this.preview(req, res);
 *   }
 * }
 * ```
 */
export function exponentialPreview(options: PreviewHandlerOptions & WebRequestOptions): NestHandler {
  const handle = createPreviewHandler(options);
  return guard(async (req, res) => send(res, await handle(toWebRequest(req, null, options))));
}

/**
 * The route of a NestJS controller that ends a preview: drops the cookie and redirects to a path of this site.
 *
 * @param options - `cookieName`, `path` and {@link WebRequestOptions}.
 *
 * @example
 * ```ts
 * import { Controller, Get, Req, Res } from '@nestjs/common';
 * import type { Request, Response } from 'express';
 * import { exponentialPreviewExit } from '@exponentialcms/node/nestjs';
 *
 * \@Controller('api')
 * export class PreviewExitController {
 *   private readonly previewExit = exponentialPreviewExit();
 *
 *   \@Get('preview/exit')
 *   exit(\@Req() req: Request, \@Res() res: Response): Promise<void> {
 *     return this.previewExit(req, res);
 *   }
 * }
 * ```
 */
export function exponentialPreviewExit(options: { cookieName?: string; path?: string } & WebRequestOptions = {}): NestHandler {
  const handle = createPreviewExitHandler(options);
  return guard(async (req, res) => send(res, handle(toWebRequest(req, null, options))));
}

/**
 * Tags the response of a NestJS controller (Express response or Fastify reply) with the purge tags of the answers
 * it shows. Call it once per query, after setting `Cache-Control`. With the preview cookie on the request the response
 * is made private; private, cookie-setting and non-2xx responses get no tags; tags that do not fit one header give
 * `no-store` (or `overflowCacheControl`). Works with `\@Res({ passthrough: true })`.
 *
 * @param req - The request (its `Cookie` header).
 * @param res - The response.
 * @param tags - `ClientResult.cacheTags` of one query.
 * @param cdn - Default `exponential`.
 * @param options - See {@link CacheTagOptions}.
 *
 * @example
 * ```ts
 * import { Controller, Get, Req, Res } from '@nestjs/common';
 * import type { Request, Response } from 'express';
 * import { cacheTagHeaders } from '@exponentialcms/node/nestjs';
 *
 * \@Controller()
 * export class PageController {
 *   \@Get('*')
 *   async page(\@Req() req: Request, \@Res({ passthrough: true }) res: Response): Promise<unknown> {
 *     res.setHeader('Cache-Control', 'public, s-maxage=300');
 *     const result = await client.execute(PAGE, { alias: req.path.slice(1) });
 *     cacheTagHeaders(req, res, result.cacheTags, 'cloudflare');
 *     return result.data;
 *   }
 * }
 * ```
 */
export function cacheTagHeaders(
  req: { headers: Record<string, string | string[] | undefined> },
  res: NestResponseLike,
  tags: Iterable<string>,
  cdn: CdnName = 'exponential',
  options: CacheTagOptions = {},
): 'tagged' | 'private' | 'skipped' | 'overflow' {
  const cookie = req.headers['cookie'];
  const cookieHeader = options.cookieHeader ?? (Array.isArray(cookie) ? cookie.join('; ') : cookie);
  return applyNodeCacheTags(
    res,
    {
      get: (n) => res.getHeader(n),
      set: (n, v) => void (isFastify(res) ? res.header(n, v) : res.setHeader(n, v)),
      remove: (n) => void res.removeHeader(n),
    },
    tags,
    cdn,
    { ...options, status: res.statusCode ?? 200, preview: hasPreviewCookie(cookieHeader, options.previewCookie) },
  );
}
