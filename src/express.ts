/**
 * Express (4 and 5): the webhook route, the draft preview routes and the cache tags of a page.
 *
 *   import express from 'express';
 *   import { exponentialWebhook, exponentialPreview, exponentialPreviewExit } from '@exponentialcms/node/express';
 *
 *   const app = express();
 *   // before express.json(), or the raw body is gone
 *   app.post('/api/revalidate', exponentialWebhook({ secret: process.env.EXPONENTIAL_WEBHOOK_SECRET!,
 *                                                    invalidate: (tags) => cdn.purgeTags(tags) }));
 *   app.get('/api/preview', exponentialPreview({ client }));
 *   app.get('/api/preview/exit', exponentialPreviewExit());
 *   app.use(express.json());
 *
 * The types are structural: nothing of Express is imported.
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

/** What the handlers read of an Express request. */
export type ExpressRequestLike = ParsedRequestLike;

/** What the handlers write to of an Express response. */
export interface ExpressResponseLike extends ServerResponseLike {
  getHeader(name: string): unknown;
  removeHeader(name: string): unknown;
  /** The request of the response (Express sets it). */
  req?: { headers: Record<string, string | string[] | undefined> } | undefined;
}

export type NextLike = (error?: unknown) => void;

/** An Express handler: (req, res, next). */
export type ExpressHandler = (req: ExpressRequestLike, res: ExpressResponseLike, next?: NextLike) => Promise<void>;

export interface ExpressWebhookOptions extends WebhookReceiverOptions, WebRequestOptions {
  /** The largest body read (default 1 MB, a positive integer); a larger one answers 413. */
  limitBytes?: number;
}

function plain(res: ServerResponseLike, status: number, text: string, extra: Record<string, string> = {}): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [name, value] of Object.entries(extra)) res.setHeader(name, value);
  res.end(new TextEncoder().encode(text));
}

function fail(res: ServerResponseLike, next: NextLike | undefined, error: unknown, allow: string): void {
  if (error instanceof MethodNotAllowedError && !res.headersSent) {
    plain(res, 405, error.message, { Allow: allow });
  } else if (next) {
    next(error);
  } else if (!res.headersSent) {
    plain(res, 500, 'the request could not be handled');
  }
}

/**
 * The POST route of Exponential's webhooks. It reads the body raw (or takes the raw bytes a parser kept:
 * express.raw(), or a verify callback's req.rawBody), checks the signature over those exact bytes and hands the cache
 * tags of the event to `invalidate`. A body that express.json() already parsed, without its raw bytes, answers 500
 * with the reason instead of verifying a serialized copy. A body above `limitBytes` answers 413. An error of
 * `invalidate` goes to next(error).
 *
 *   app.post('/api/revalidate', exponentialWebhook({ secret, invalidate: (tags) => cdn.purgeTags(tags) }));
 */
export function exponentialWebhook(options: ExpressWebhookOptions): ExpressHandler {
  const limit = checkLimit(options.limitBytes);
  const receive = createWebhookReceiver({ ...options, maxBodyBytes: limit });
  return async (req, res, next) => {
    try {
      if ((req.method ?? 'GET').toUpperCase() !== 'POST') {
        return plain(res, 405, 'POST only', { Allow: 'POST' });
      }
      let body: Uint8Array | string;
      try {
        body = await rawBodyOf(req, limit);
      } catch (error) {
        if (error instanceof PayloadTooLargeError || error instanceof RawBodyUnavailableError) {
          return plain(res, error.status, error.message);
        }
        throw error;
      }
      await sendWebResponse(res, webhookResponse(await receive(toWebRequest(req, body, options))));
    } catch (error) {
      fail(res, next, error, 'POST');
    }
  };
}

/**
 * The GET route of draft previews: /api/preview?token=<preview token>&to=/path. It checks the token with the site,
 * keeps it in an HttpOnly cookie (Secure on https: `secure`, Express's trust proxy, or `baseUrl`) and redirects to a
 * path of this site only; every answer is no-store.
 *
 *   app.get('/api/preview', exponentialPreview({ client }));
 */
export function exponentialPreview(options: PreviewHandlerOptions & WebRequestOptions): ExpressHandler {
  const handle = createPreviewHandler(options);
  return async (req, res, next) => {
    try {
      await sendWebResponse(res, await handle(toWebRequest(req, null, options)));
    } catch (error) {
      fail(res, next, error, 'GET, HEAD');
    }
  };
}

/**
 * The GET route that ends a preview: drops the cookie and redirects to a path of this site.
 *
 *   app.get('/api/preview/exit', exponentialPreviewExit());
 */
export function exponentialPreviewExit(options: { cookieName?: string; path?: string } & WebRequestOptions = {}): ExpressHandler {
  const handle = createPreviewExitHandler(options);
  return async (req, res, next) => {
    try {
      await sendWebResponse(res, handle(toWebRequest(req, null, options)));
    } catch (error) {
      fail(res, next, error, 'GET, HEAD');
    }
  };
}

/**
 * Tags an Express response with the purge tags of the answers the page shows, in the header of your CDN; call it
 * once per query (the tags are joined), after setting Cache-Control. With the preview cookie on the request (res.req)
 * the response is made private (private, no-store, no tag or CDN cache header, Vary: Cookie). A private response, a
 * response that sets a cookie and a non-2xx response get no tags; tags that do not fit into one header give
 * `no-store` (or `overflowCacheControl`). Returns what was done.
 *
 *   const result = await client.execute(PAGE, { alias });
 *   cacheTagHeaders(res, result.cacheTags, 'cloudflare');
 *   res.render('page', result.data);
 */
export function cacheTagHeaders(
  res: ExpressResponseLike,
  tags: Iterable<string>,
  cdn: CdnName = 'exponential',
  options: CacheTagOptions = {},
): 'tagged' | 'private' | 'skipped' | 'overflow' {
  const cookie = res.req?.headers['cookie'];
  const cookieHeader = options.cookieHeader ?? (Array.isArray(cookie) ? cookie.join('; ') : cookie);
  return applyNodeCacheTags(
    res,
    { get: (n) => res.getHeader(n), set: (n, v) => void res.setHeader(n, v), remove: (n) => void res.removeHeader(n) },
    tags,
    cdn,
    { ...options, status: res.statusCode, preview: hasPreviewCookie(cookieHeader, options.previewCookie) },
  );
}
