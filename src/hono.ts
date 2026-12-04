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

/** What the handlers read of a Hono Context. */
export interface HonoContextLike {
  req: { raw: Request };
}

/** What cacheTagHeaders() uses of a Hono Context: the response headers so far (c.res). */
export interface HonoHeaderContextLike extends HonoContextLike {
  res: Response;
}

export type HonoHandler = (c: HonoContextLike) => Promise<Response>;

export interface HonoWebhookOptions extends WebhookReceiverOptions {
  /** The largest body read (default 1 MB, a positive integer); a larger one answers 413. */
  limitBytes?: number;
}

/** Options of the preview handlers on Hono. */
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
 * The POST handler of Exponential's webhooks: checks the signature over the raw bytes of c.req.raw and hands the cache
 * tags of the event to `invalidate`. A body that a middleware read before (c.req.json()) answers 500 with the reason;
 * a body above `limitBytes` (declared or streamed) answers 413.
 *
 *   app.post('/api/revalidate', exponentialWebhook({ secret, invalidate: (tags) => cdn.purgeTags(tags) }));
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
 * The GET handler of draft previews: /api/preview?token=<preview token>&to=/path. It checks the token with the site,
 * keeps it in an HttpOnly cookie (Secure on https, or with `secure: true`) and redirects to a path of this site only;
 * every answer is no-store.
 *
 *   app.get('/api/preview', exponentialPreview({ client, secure: true }));
 */
export function exponentialPreview(options: PreviewHandlerOptions & HonoPreviewOptions): HonoHandler {
  const { baseUrl, ...rest } = options;
  const handle = createPreviewHandler(rest);
  return (c) => handle(rebase(c.req.raw, baseUrl));
}

/**
 * The GET handler that ends a preview: drops the cookie and redirects to a path of this site.
 *
 *   app.get('/api/preview/exit', exponentialPreviewExit());
 */
export function exponentialPreviewExit(options: { cookieName?: string; path?: string } & HonoPreviewOptions = {}): HonoHandler {
  const { baseUrl, ...rest } = options;
  const handle = createPreviewExitHandler(rest);
  return async (c) => handle(rebase(c.req.raw, baseUrl));
}

/**
 * Tags the response of the context (c.res.headers, which Hono carries into the response the route returns) with the
 * purge tags of the answers the page shows, in the header of your CDN; call it once per query (tags are joined), after
 * setting Cache-Control. With the preview cookie the response is made private (makePrivate); private, cookie-setting
 * and non-2xx responses get no tags; tags that do not fit into one header give `no-store` (or
 * `overflowCacheControl`).
 *
 *   app.get('/*', async (c) => {
 *     const result = await client.execute(PAGE, { alias: c.req.path });
 *     cacheTagHeaders(c, result.cacheTags, 'cloudflare');
 *     return c.html(render(result.data));
 *   });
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
