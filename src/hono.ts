/**
 * Hono (on Node, Bun, Deno or Workers): handlers on the Web Request of the context (c.req.raw).
 *
 *   import { Hono } from 'hono';
 *   import { exponentialWebhook, exponentialPreview, exponentialPreviewExit } from '@exponentialcms/node/hono';
 *
 *   const app = new Hono();
 *   app.post('/api/revalidate', exponentialWebhook({ secret: env.EXPONENTIAL_WEBHOOK_SECRET,
 *                                                    invalidate: (tags) => cdn.purgeTags(tags) }));
 *   app.get('/api/preview', exponentialPreview({ client }));
 *   app.get('/api/preview/exit', exponentialPreviewExit());
 *
 * The types are structural: nothing of Hono is imported.
 */

import {
  applyCacheTags,
  createPreviewExitHandler,
  createPreviewHandler,
  createWebhookReceiver,
  makePrivate,
  webhookResponse,
  type CdnName,
  type PreviewHandlerOptions,
  type WebhookReceiverOptions,
} from '@exponentialcms/client';
import { checkLimit } from './node.js';
import { hasPreviewCookie, type CacheTagOptions } from './tags.js';

/**
 * What the Hono handlers read of a context: `c.req.raw`, the Web Request.
 *
 * @example
 * ```ts
 * import type { HonoContextLike } from '@exponentialcms/node/hono';
 *
 * const context: HonoContextLike = { req: { raw: new Request('https://www.example.com/api/preview?token=t') } };
 * ```
 */
export interface HonoContextLike {
  req: { raw: Request };
}

/**
 * What `cacheTagHeaders()` uses of a Hono context: the request and `c.res`, the response headers so far.
 *
 * @example
 * ```ts
 * import type { Context } from 'hono';
 * import type { HonoHeaderContextLike } from '@exponentialcms/node/hono';
 *
 * declare const c: Context;
 * const like: HonoHeaderContextLike = c;
 * ```
 */
export interface HonoHeaderContextLike extends HonoContextLike {
  res: Response;
}

/**
 * A Hono handler, `(c) => Promise<Response>`, as every Hono function of this package returns it.
 *
 * @example
 * ```ts
 * import { Hono } from 'hono';
 * import { exponentialPreviewExit, type HonoHandler } from '@exponentialcms/node/hono';
 *
 * const exit: HonoHandler = exponentialPreviewExit();
 * new Hono().get('/api/preview/exit', exit);
 * ```
 */
export type HonoHandler = (c: HonoContextLike) => Promise<Response>;

/**
 * The options of the Hono {@link exponentialWebhook}: every option of `createWebhookReceiver()` of
 * `@exponentialcms/client`, and `limitBytes` (default 1 MiB; 413 beyond).
 *
 * @example
 * ```ts
 * import type { HonoWebhookOptions } from '@exponentialcms/node/hono';
 *
 * const options: HonoWebhookOptions = { secret: 'from-env', invalidate: (tags) => cdn.purgeTags(tags), limitBytes: 64 * 1024 };
 * ```
 */
export interface HonoWebhookOptions extends WebhookReceiverOptions {
  /** The largest body read (default 1 MB, a positive integer); a larger one answers 413. */
  limitBytes?: number;
}

/**
 * Options of the Hono preview handlers besides the client's: `baseUrl`, the origin visitors see, when a proxy rewrites
 * the address the app sees (it decides the redirect's origin and the `Secure` flag).
 *
 * @example
 * ```ts
 * import { Hono } from 'hono';
 * import { exponentialPreview } from '@exponentialcms/node/hono';
 *
 * new Hono().get('/api/preview', exponentialPreview({ client, baseUrl: 'https://www.example.com' }));
 * ```
 */
export interface HonoPreviewOptions {
  /** The origin of the site as visitors see it (behind a proxy that rewrites the address the app sees). */
  baseUrl?: string;
}

function plain(status: number, text: string): Response {
  return new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function rebase(request: Request, baseUrl: string | undefined): Request {
  if (!baseUrl) return request;
  const url = new URL(request.url);
  return new Request(new URL(url.pathname + url.search, new URL(baseUrl).origin).href, { method: request.method, headers: request.headers });
}

/**
 * The Hono `POST` handler of Exponential's webhooks, on any runtime Hono runs on (Node, Bun, Deno, Workers). It
 * verifies the signature over the raw bytes of `c.req.raw` and hands the cache tags of the event to `invalidate`. A body
 * a middleware already read (`c.req.json()`) answers 500 with the reason; a body above `limitBytes` (declared or
 * streamed) answers 413; another method answers 405 with `Allow: POST`. An error of `invalidate` is thrown to Hono's
 * error handler.
 *
 * @param options - See {@link HonoWebhookOptions}.
 *
 * @example
 * ```ts
 * import { Hono } from 'hono';
 * import { exponentialWebhook } from '@exponentialcms/node/hono';
 *
 * const app = new Hono();
 * app.post('/api/revalidate', exponentialWebhook({
 *   secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
 *   invalidate: (tags) => cdn.purgeTags(tags),
 * }));
 * ```
 */
export function exponentialWebhook(options: HonoWebhookOptions): HonoHandler {
  const limit = checkLimit(options.limitBytes);
  const receive = createWebhookReceiver({ ...options, maxBodyBytes: limit });
  return async (c) => {
    const request = c.req.raw;
    if (request.method === 'POST' && request.bodyUsed) {
      return plain(500, 'the request body was read before the webhook handler; do not parse it in a middleware of this route');
    }
    const response = webhookResponse(await receive(request));
    if (response.status === 405) response.headers.set('Allow', 'POST');
    return response;
  };
}

/**
 * The Hono `GET` handler of draft previews: checks the token with the site, keeps it in an `HttpOnly` cookie
 * (`Secure` on https, or `secure: true`) and redirects to a path of this site only; every answer is `no-store`.
 *
 * @param options - `PreviewHandlerOptions` of the client and {@link HonoPreviewOptions}.
 *
 * @example
 * ```ts
 * import { Hono } from 'hono';
 * import { exponentialPreview } from '@exponentialcms/node/hono';
 *
 * new Hono().get('/api/preview', exponentialPreview({ client, secure: true }));
 * ```
 */
export function exponentialPreview(options: PreviewHandlerOptions & HonoPreviewOptions): HonoHandler {
  const { baseUrl, ...rest } = options;
  const handle = createPreviewHandler(rest);
  return (c) => handle(rebase(c.req.raw, baseUrl));
}

/**
 * The Hono `GET` handler that ends a preview: drops the cookie and redirects to a path of this site.
 *
 * @param options - `cookieName`, `path` and {@link HonoPreviewOptions}.
 *
 * @example
 * ```ts
 * import { Hono } from 'hono';
 * import { exponentialPreviewExit } from '@exponentialcms/node/hono';
 *
 * new Hono().get('/api/preview/exit', exponentialPreviewExit());
 * ```
 */
export function exponentialPreviewExit(options: { cookieName?: string; path?: string } & HonoPreviewOptions = {}): HonoHandler {
  const { baseUrl, ...rest } = options;
  const handle = createPreviewExitHandler(rest);
  return async (c) => handle(rebase(c.req.raw, baseUrl));
}

/**
 * Tags the response of a Hono context (`c.res.headers`, which Hono carries into the response the route returns) with
 * the purge tags of the answers the page shows. Call it once per query (tags are joined), after setting
 * `Cache-Control` (`c.header()`). With the preview cookie the response is made private; private, cookie-setting and
 * non-2xx responses get no tags; tags that do not fit one header give `no-store` (or `overflowCacheControl`).
 *
 * @param c - The context.
 * @param tags - `ClientResult.cacheTags` of one query.
 * @param cdn - Default `exponential`.
 * @param options - See {@link CacheTagOptions}.
 *
 * @example
 * ```ts
 * import { Hono } from 'hono';
 * import { cacheTagHeaders } from '@exponentialcms/node/hono';
 *
 * const app = new Hono();
 * app.get('/*', async (c) => {
 *   c.header('Cache-Control', 'public, s-maxage=300');
 *   const result = await client.execute(PAGE, { alias: c.req.path.slice(1) });
 *   cacheTagHeaders(c, result.cacheTags, 'cloudflare');
 *   return c.html(render(result.data));
 * });
 * ```
 */
export function cacheTagHeaders(
  c: HonoHeaderContextLike,
  tags: Iterable<string>,
  cdn: CdnName = 'exponential',
  options: CacheTagOptions = {},
): 'tagged' | 'private' | 'skipped' | 'overflow' {
  const headers = c.res.headers;
  if (hasPreviewCookie(options.cookieHeader ?? c.req.raw.headers.get('Cookie'), options.previewCookie)) {
    makePrivate(headers);
    return 'private';
  }
  const applyOptions: { cdn: CdnName; prefix?: string; status: number; overflowCacheControl?: string } = { cdn, status: c.res.status };
  if (options.prefix !== undefined) applyOptions.prefix = options.prefix;
  if (options.overflowCacheControl !== undefined) applyOptions.overflowCacheControl = options.overflowCacheControl;
  return applyCacheTags(headers, tags, applyOptions);
}
