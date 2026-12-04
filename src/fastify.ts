/**
 * Fastify (4 and 5): a plugin with the webhook route and the draft preview routes, in an encapsulated context of their
 * own. Inside it, every body is kept raw (a content-type parser with parseAs: 'buffer'), so the signature of a webhook
 * is checked over the bytes that were signed; the parsers of the rest of the app are not touched.
 *
 *   import Fastify from 'fastify';
 *   import { exponentialFastify } from '@exponentialcms/node/fastify';
 *
 *   const app = Fastify();
 *   await app.register(exponentialFastify, {
 *     prefix: '/api',
 *     webhook: { secret: process.env.EXPONENTIAL_WEBHOOK_SECRET!, invalidate: (tags) => cdn.purgeTags(tags) },
 *     preview: { client },
 *   }); // POST /api/revalidate, GET /api/preview, GET /api/preview/exit
 *
 * The types are structural: nothing of Fastify is imported.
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
import { DEFAULT_BODY_LIMIT, toWebRequest, type IncomingMessageLike, type WebRequestOptions } from './node.js';
import { cacheHeaderChange, tagHeaderName, type CacheHeaderOptions } from './tags.js';

/** What the plugin reads of a Fastify request. */
export interface FastifyRequestLike {
  raw: IncomingMessageLike;
  body?: unknown;
  /** http or https (honors Fastify's trustProxy). */
  protocol?: string;
  headers: Record<string, string | string[] | undefined>;
}

/** What the plugin calls on a Fastify reply. */
export interface FastifyReplyLike {
  code(status: number): FastifyReplyLike;
  header(name: string, value: string | string[]): FastifyReplyLike;
  removeHeader?(name: string): FastifyReplyLike;
  getHeader?(name: string): unknown;
  send(payload?: string): FastifyReplyLike;
}

export type FastifyRouteHandlerLike = (request: FastifyRequestLike, reply: FastifyReplyLike) => Promise<FastifyReplyLike>;

export type ContentTypeParserLike = (request: unknown, body: unknown, done: (error: Error | null, body?: unknown) => void) => void;

/** What the plugin calls on the (encapsulated) Fastify instance. */
export interface FastifyInstanceLike {
  removeAllContentTypeParsers(): unknown;
  addContentTypeParser(type: string, options: { parseAs: 'buffer'; bodyLimit?: number }, parser: ContentTypeParserLike): unknown;
  route(options: { method: string | string[]; url: string; handler: FastifyRouteHandlerLike; bodyLimit?: number }): unknown;
}

export interface ExponentialFastifyOptions extends WebRequestOptions {
  /** The webhook route (POST, default /revalidate). */
  webhook?: WebhookReceiverOptions & { route?: string };
  /** The preview route (GET, default /preview) and, unless previewExit is false, its exit route (/preview/exit). */
  preview?: PreviewHandlerOptions & { route?: string };
  /** The exit route of previews (GET, default /preview/exit); false: none. */
  previewExit?: false | { route?: string; cookieName?: string; path?: string };
  /** The largest body of the webhook route (default 1 MB); Fastify answers 413 beyond it. */
  bodyLimit?: number;
  /** Fastify's own prefix option of register(). */
  prefix?: string;
}

async function send(reply: FastifyReplyLike, response: Response): Promise<FastifyReplyLike> {
  reply.code(response.status);
  const cookies = response.headers.getSetCookie();
  response.headers.forEach((value, name) => {
    if (name.toLowerCase() !== 'set-cookie') reply.header(name, value);
  });
  if (cookies.length > 0) reply.header('set-cookie', cookies);
  const text = response.body ? await response.text() : '';
  return text === '' ? reply.send() : reply.send(text);
}

function routePath(path: string | undefined, fallback: string): string {
  const out = path ?? fallback;
  if (!out.startsWith('/')) {
    throw new TypeError(`a route is a path that starts with /: ${out}`);
  }
  return out;
}

/**
 * The plugin: register it with app.register(exponentialFastify, options). Each route is added only when its options
 * are given. The webhook route reads the body raw and answers 405 to anything but POST, 401 to a bad signature and
 * 204 once `invalidate` has run.
 */
export async function exponentialFastify(instance: FastifyInstanceLike, options: ExponentialFastifyOptions): Promise<void> {
  const limit = options.bodyLimit ?? DEFAULT_BODY_LIMIT;
  const web = (request: FastifyRequestLike, body: Uint8Array | string | null) =>
    toWebRequest(request.raw, body, { ...options, ...(options.protocol || !request.protocol ? {} : { protocol: request.protocol }) });
  instance.removeAllContentTypeParsers();
  instance.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: limit }, (_request, body, done) => done(null, body));
  if (options.webhook) {
    const receive = createWebhookReceiver(options.webhook);
    instance.route({
      method: 'POST',
      url: routePath(options.webhook.route, '/revalidate'),
      bodyLimit: limit,
      handler: async (request, reply) => {
        const body = request.body instanceof Uint8Array || typeof request.body === 'string' ? request.body : new Uint8Array(0);
        return send(reply, webhookResponse(await receive(web(request, body))));
      },
    });
  }
  if (options.preview) {
    const handle = createPreviewHandler(options.preview);
    instance.route({
      method: 'GET',
      url: routePath(options.preview.route, '/preview'),
      handler: async (request, reply) => send(reply, await handle(web(request, null))),
    });
  }
  if (options.previewExit !== false && (options.preview || options.previewExit)) {
    const exit = options.previewExit ?? {};
    const exitOptions: { cookieName?: string; path?: string } = {};
    const cookieName = exit.cookieName ?? options.preview?.cookieName;
    if (cookieName !== undefined) exitOptions.cookieName = cookieName;
    const cookiePath = exit.path ?? options.preview?.path;
    if (cookiePath !== undefined) exitOptions.path = cookiePath;
    const handle = createPreviewExitHandler(exitOptions);
    instance.route({
      method: 'GET',
      url: routePath(exit.route, '/preview/exit'),
      handler: async (request, reply) => send(reply, handle(web(request, null))),
    });
  }
}

/**
 * Tags a Fastify reply with the purge tags of the answers the page shows, in the header of your CDN (joined with tags
 * set before). With the preview cookie, the reply gets `Cache-Control: private, no-store` and no tag header.
 *
 *   app.get('/*', async (request, reply) => {
 *     const result = await client.execute(PAGE, { alias: request.url });
 *     cacheTagHeaders(request, reply, result.cacheTags, 'fastly');
 *     return render(result.data);
 *   });
 */
export function cacheTagHeaders(
  request: { headers: Record<string, string | string[] | undefined> },
  reply: FastifyReplyLike,
  tags: Iterable<string>,
  cdn: CdnName = 'exponential',
  options: Omit<CacheHeaderOptions, 'existing' | 'cacheControl'> = {},
): Record<string, string> {
  const read = (header: string): string | undefined => {
    const value = reply.getHeader?.(header);
    return Array.isArray(value) ? value.join(',') : typeof value === 'string' ? value : undefined;
  };
  const cookie = request.headers['cookie'];
  const change = cacheHeaderChange(tags, cdn, {
    ...options,
    cookieHeader: options.cookieHeader ?? (Array.isArray(cookie) ? cookie.join('; ') : cookie),
    existing: read(tagHeaderName(cdn)),
    cacheControl: read('Cache-Control'),
  });
  for (const header of change.remove) reply.removeHeader?.(header);
  for (const [header, value] of Object.entries(change.set)) reply.header(header, value);
  return change.set;
}
