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
  PayloadTooLargeError,
  RawBodyUnavailableError,
  rawBodyOf,
  sendWebResponse,
  toWebRequest,
  type ParsedRequestLike,
  type ServerResponseLike,
  type WebRequestOptions,
} from './node.js';
import { cacheHeaderChange, tagHeaderName, type CacheHeaderOptions } from './tags.js';

/** What the helpers read of the request of @Req() (an Express request, or a Fastify request with .raw). */
export type NestRequestLike = ParsedRequestLike;

/** The reply of the Fastify platform. */
export interface NestFastifyReplyLike {
  code(status: number): unknown;
  header(name: string, value: string | string[]): unknown;
  removeHeader?(name: string): unknown;
  getHeader?(name: string): unknown;
  send(payload?: string): unknown;
}

/** The response of @Res(): an Express response (a Node ServerResponse) or a Fastify reply. */
export type NestResponseLike = (ServerResponseLike & { getHeader?(name: string): unknown; removeHeader?(name: string): unknown }) | NestFastifyReplyLike;

export type NestHandler = (req: NestRequestLike, res: NestResponseLike) => Promise<void>;

export interface NestWebhookOptions extends WebhookReceiverOptions, WebRequestOptions {
  /** The largest body read (default 1 MB); a larger one answers 413. */
  limitBytes?: number;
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

function plain(status: number, text: string): Response {
  return new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/**
 * The webhook route of a controller: checks the signature over req.rawBody (start Nest with { rawBody: true }) and
 * hands the cache tags of the event to `invalidate`. Without the raw body it answers 500 with the reason instead of
 * verifying a serialized copy of the parsed JSON. An error of `invalidate` answers 500 and is thrown on, so Nest
 * logs it.
 *
 *   @Post('revalidate')
 *   revalidate(@Req() req: RawBodyRequest<Request>, @Res() res: Response) { return this.webhook(req, res); }
 */
export function exponentialWebhook(options: NestWebhookOptions): NestHandler {
  const receive = createWebhookReceiver(options);
  return async (req, res) => {
    if ((req.method ?? 'GET').toUpperCase() !== 'POST') {
      return send(res, webhookResponse({ status: 405, reason: 'POST only' }));
    }
    let body: Uint8Array | string;
    try {
      body = await rawBodyOf(req, options.limitBytes);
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
      await send(res, plain(500, 'the event could not be handled'));
      throw error;
    }
    return send(res, response);
  };
}

/**
 * The preview route of a controller: /api/preview?token=<preview token>&to=/path. It checks the token with the site,
 * keeps it in an HttpOnly cookie and redirects to a path of this site only.
 *
 *   @Get('preview') open(@Req() req: Request, @Res() res: Response) { return this.preview(req, res); }
 */
export function exponentialPreview(options: PreviewHandlerOptions & WebRequestOptions): NestHandler {
  const handle = createPreviewHandler(options);
  return async (req, res) => send(res, await handle(toWebRequest(req, null, options)));
}

/**
 * The route that ends a preview: drops the cookie and redirects to a path of this site.
 *
 *   @Get('preview/exit') exit(@Req() req: Request, @Res() res: Response) { return this.previewExit(req, res); }
 */
export function exponentialPreviewExit(options: { cookieName?: string; path?: string } & WebRequestOptions = {}): NestHandler {
  const handle = createPreviewExitHandler(options);
  return async (req, res) => send(res, handle(toWebRequest(req, null, options)));
}

/**
 * Tags the response of a controller with the purge tags of the answers it shows, in the header of your CDN (joined
 * with tags set before). With the preview cookie on the request, the response gets `Cache-Control: private,
 * no-store` and no tag header. Works with @Res({ passthrough: true }) too.
 *
 *   @Get('*') async page(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
 *     const result = await client.execute(PAGE, { alias: req.path });
 *     cacheTagHeaders(req, res, result.cacheTags, 'cloudflare');
 *     return result.data;
 *   }
 */
export function cacheTagHeaders(
  req: { headers: Record<string, string | string[] | undefined> },
  res: NestResponseLike,
  tags: Iterable<string>,
  cdn: CdnName = 'exponential',
  options: Omit<CacheHeaderOptions, 'existing' | 'cacheControl'> = {},
): Record<string, string> {
  const read = (header: string): string | undefined => {
    const value = res.getHeader?.(header);
    return Array.isArray(value) ? value.join(',') : typeof value === 'string' ? value : undefined;
  };
  const cookie = req.headers['cookie'];
  const change = cacheHeaderChange(tags, cdn, {
    ...options,
    cookieHeader: options.cookieHeader ?? (Array.isArray(cookie) ? cookie.join('; ') : cookie),
    existing: read(tagHeaderName(cdn)),
    cacheControl: read('Cache-Control'),
  });
  for (const header of change.remove) res.removeHeader?.(header);
  for (const [header, value] of Object.entries(change.set)) {
    if (isFastify(res)) res.header(header, value);
    else res.setHeader(header, value);
  }
  return change.set;
}
