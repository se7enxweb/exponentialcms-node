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
  createPreviewExitHandler,
  createPreviewHandler,
  createWebhookReceiver,
  webhookResponse,
  type CdnName,
  type PreviewHandlerOptions,
  type WebhookReceiverOptions,
} from '@exponentialcms/client';
import { DEFAULT_BODY_LIMIT } from './node.js';
import { cacheHeaderChange, type CacheHeaderOptions } from './tags.js';

/** What the handlers read of a Hono Context. */
export interface HonoContextLike {
  req: { raw: Request };
}

/** What cacheTagHeaders() calls on a Hono Context. */
export interface HonoHeaderContextLike extends HonoContextLike {
  header(name: string, value: string | undefined): void;
}

export type HonoHandler = (c: HonoContextLike) => Promise<Response>;

export interface HonoWebhookOptions extends WebhookReceiverOptions {
  /** The largest body read (default 1 MB); a larger one answers 413. */
  limitBytes?: number;
}

/** The body of a request up to limit bytes, or null when it is larger (the rest is not read). */
async function readLimited(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function plain(status: number, text: string): Response {
  return new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/**
 * The POST handler of Exponential's webhooks: checks the signature over the raw body of c.req.raw and hands the cache
 * tags of the event to `invalidate`. A body that a middleware read before (c.req.json()) answers 500 with the reason;
 * a body above `limitBytes` (by its Content-Length) answers 413.
 *
 *   app.post('/api/revalidate', exponentialWebhook({ secret, invalidate: (tags) => cdn.purgeTags(tags) }));
 */
export function exponentialWebhook(options: HonoWebhookOptions): HonoHandler {
  const receive = createWebhookReceiver(options);
  const limit = options.limitBytes ?? DEFAULT_BODY_LIMIT;
  return async (c) => {
    const request = c.req.raw;
    if (request.method !== 'POST') {
      return webhookResponse({ status: 405, reason: 'POST only' });
    }
    if (request.bodyUsed) {
      return plain(500, 'the request body was read before the webhook handler; do not parse it in a middleware of this route');
    }
    const declared = Number(request.headers.get('Content-Length'));
    if (Number.isFinite(declared) && declared > limit) {
      return plain(413, `the request body is larger than ${limit} bytes`);
    }
    const body = await readLimited(request, limit);
    if (body === null) {
      return plain(413, `the request body is larger than ${limit} bytes`);
    }
    const copy = new Request(request.url, { method: 'POST', headers: request.headers, body });
    return webhookResponse(await receive(copy));
  };
}

/**
 * The GET handler of draft previews: /api/preview?token=<preview token>&to=/path. It checks the token with the site,
 * keeps it in an HttpOnly cookie and redirects to a path of this site only; every answer is no-store.
 *
 *   app.get('/api/preview', exponentialPreview({ client }));
 */
export function exponentialPreview(options: PreviewHandlerOptions): HonoHandler {
  const handle = createPreviewHandler(options);
  return (c) => handle(c.req.raw);
}

/**
 * The GET handler that ends a preview: drops the cookie and redirects to a path of this site.
 *
 *   app.get('/api/preview/exit', exponentialPreviewExit());
 */
export function exponentialPreviewExit(options: { cookieName?: string; path?: string } = {}): HonoHandler {
  const handle = createPreviewExitHandler(options);
  return async (c) => handle(c.req.raw);
}

/**
 * Sets the tag header of your CDN on the response of the context, from the purge tags of the answers the page shows.
 * Call it once per request with all tags. With the preview cookie, the response gets `Cache-Control: private,
 * no-store` and no tag header; tags that do not fit into one header give a short max-age.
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
  options: Omit<CacheHeaderOptions, 'existing'> = {},
): Record<string, string> {
  const change = cacheHeaderChange(tags, cdn, { ...options, cookieHeader: options.cookieHeader ?? c.req.raw.headers.get('Cookie') });
  for (const header of change.remove) c.header(header, undefined);
  for (const [header, value] of Object.entries(change.set)) c.header(header, value);
  return change.set;
}
