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

/**
 * What the Express handlers read of a request (an Express 4 or 5 request fits).
 *
 * @example
 * ```ts
 * import type { Request } from 'express';
 * import type { ExpressRequestLike } from '@exponentialcms/node/express';
 *
 * declare const req: Request;
 * const like: ExpressRequestLike = req;
 * ```
 */
export type ExpressRequestLike = ParsedRequestLike;

/**
 * What the Express handlers write to (an Express 4 or 5 response fits): a Node response with `getHeader`,
 * `removeHeader`, and `req` for the request's cookies.
 *
 * @example
 * ```ts
 * import type { Response } from 'express';
 * import type { ExpressResponseLike } from '@exponentialcms/node/express';
 *
 * declare const res: Response;
 * const like: ExpressResponseLike = res;
 * ```
 */
export interface ExpressResponseLike extends ServerResponseLike {
  getHeader(name: string): unknown;
  removeHeader(name: string): unknown;
  /** The request of the response (Express sets it). */
  req?: { headers: Record<string, string | string[] | undefined> } | undefined;
}

/**
 * Express's `next` function: the handlers pass errors they cannot answer themselves to it.
 *
 * @example
 * ```ts
 * import type { NextLike } from '@exponentialcms/node/express';
 *
 * const next: NextLike = (error) => {
 *   if (error) console.error('passed to the error middleware', error);
 * };
 * ```
 */
export type NextLike = (error?: unknown) => void;

/**
 * An Express handler, `(req, res, next) => Promise<void>`, as every Express function of this package returns it.
 * Express 5 awaits it; on Express 4 errors go to `next` explicitly.
 *
 * @example
 * ```ts
 * import express from 'express';
 * import { exponentialPreviewExit, type ExpressHandler } from '@exponentialcms/node/express';
 *
 * const exit: ExpressHandler = exponentialPreviewExit();
 * express().get('/api/preview/exit', exit);
 * ```
 */
export type ExpressHandler = (req: ExpressRequestLike, res: ExpressResponseLike, next?: NextLike) => Promise<void>;

/**
 * The options of the Express {@link exponentialWebhook}: every option of `createWebhookReceiver()` of
 * `@exponentialcms/client` (`secret`, `invalidate`, `tagPrefix`, `onEvent`, `toleranceSeconds`,
 * `rememberDeliveries`), every {@link WebRequestOptions}, and `limitBytes` (default 1 MiB; 413 beyond).
 *
 * @example
 * ```ts
 * import type { ExpressWebhookOptions } from '@exponentialcms/node/express';
 *
 * const options: ExpressWebhookOptions = {
 *   secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
 *   invalidate: (tags) => cdn.purgeTags(tags),
 *   limitBytes: 64 * 1024,
 *   baseUrl: 'https://www.example.com',
 * };
 * ```
 */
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
 * The Express `POST` route of Exponential's webhooks. It takes the raw bytes a parser kept (`express.raw()`, a verify
 * callback's `req.rawBody`) or reads the stream itself, verifies the signature over exactly those bytes, and hands the
 * cache tags of the event to `invalidate`. Answers: 204 handled, 200 duplicate, 401 bad signature, 400 not an event,
 * 405 (with `Allow: POST`) for another method, 413 above `limitBytes`, 500 with the reason when `express.json()` parsed
 * the body before without keeping its bytes. An error of `invalidate` goes to `next(error)`.
 *
 * @param options - See {@link ExpressWebhookOptions}.
 * @throws TypeError at once for an empty secret or an invalid `limitBytes`.
 *
 * @example
 * ```ts
 * import express from 'express';
 * import { exponentialWebhook } from '@exponentialcms/node/express';
 *
 * const app = express();
 * // before express.json(): the signature is computed over the raw bytes
 * app.post('/api/revalidate', exponentialWebhook({
 *   secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
 *   invalidate: (tags) => cdn.purgeTags(tags),
 * }));
 * app.use(express.json());
 * ```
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
 * The Express `GET` route of draft previews: `/api/preview?token=<preview token>&to=/path`. It checks the token with
 * the site, keeps it in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` on https: `secure: true`, Express's
 * `trust proxy`, or `baseUrl`), and redirects (307) to a path of this site only. 400 without a token, 401 for a
 * refused token, 503 when the site cannot be asked; every answer is `no-store`.
 *
 * @param options - `PreviewHandlerOptions` of the client (`client`, `maxAgeSeconds`, `cookieName`, `secure`, `path`)
 * and {@link WebRequestOptions}.
 *
 * @example
 * ```ts
 * import express from 'express';
 * import { exponentialPreview } from '@exponentialcms/node/express';
 *
 * const app = express();
 * app.set('trust proxy', 1); // behind one proxy that ends TLS: req.protocol is https
 * app.get('/api/preview', exponentialPreview({ client }));
 * ```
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
 * The Express `GET` route that ends a preview: drops the cookie and redirects (307) to `?to=`, a path of this site
 * only.
 *
 * @param options - `cookieName` and `path` as given to {@link exponentialPreview}, and {@link WebRequestOptions}.
 *
 * @example
 * ```ts
 * import express from 'express';
 * import { exponentialPreviewExit } from '@exponentialcms/node/express';
 *
 * express().get('/api/preview/exit', exponentialPreviewExit());
 * ```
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
 * Tags an Express response with the purge tags of the answers the page shows, in the header of your CDN. Call it once
 * per query (tags are joined), after setting `Cache-Control` and the status. With the preview cookie on the request
 * (`res.req`) the response is made private; private, cookie-setting and non-2xx responses get no tags; tags that do not
 * fit one header give `no-store` (or `overflowCacheControl`).
 *
 * @param res - The Express response.
 * @param tags - `ClientResult.cacheTags` of one query.
 * @param cdn - Default `exponential`.
 * @param options - See {@link CacheTagOptions}.
 * @returns `tagged`, `private`, `skipped` or `overflow`.
 *
 * @example
 * ```ts
 * import express from 'express';
 * import { cacheTagHeaders } from '@exponentialcms/node/express';
 *
 * const app = express();
 * app.get('/{*splat}', async (req, res) => {
 *   res.set('Cache-Control', 'public, s-maxage=300');
 *   const result = await client.execute(PAGE, { alias: req.path.slice(1) });
 *   cacheTagHeaders(res, result.cacheTags, 'cloudflare');
 *   res.send(render(result.data));
 * });
 * ```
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
