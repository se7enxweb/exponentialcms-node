/**
 * Fastify (4 and 5): a plugin with the webhook route and the draft preview routes, in an encapsulated context of their
 * own. Inside it, every body is kept raw (a content-type parser with parseAs: 'buffer'), so the signature of a webhook
 * is checked over the bytes that were signed; the parsers of the rest of the app are not touched. Register the plugin
 * as it is: wrapped in fastify-plugin it would lose its own context and remove the JSON parser of the whole app.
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
import { MethodNotAllowedError, checkLimit, toWebRequest, type IncomingMessageLike, type WebRequestOptions } from './node.js';
import { applyNodeCacheTags, hasPreviewCookie, type CacheTagOptions } from './tags.js';

/**
 * What the Fastify plugin reads of a request: `raw` (the Node request), `body`, `protocol` (honors Fastify's
 * `trustProxy`) and `headers`.
 *
 * @example
 * ```ts
 * import type { FastifyRequest } from 'fastify';
 * import type { FastifyRequestLike } from '@exponentialcms/node/fastify';
 *
 * declare const request: FastifyRequest;
 * const like: FastifyRequestLike = request;
 * ```
 */
export interface FastifyRequestLike {
  raw: IncomingMessageLike;
  body?: unknown;
  /** http or https (honors Fastify's trustProxy). */
  protocol?: string;
  headers: Record<string, string | string[] | undefined>;
}

/**
 * What the plugin calls on a Fastify reply: `code`, `header`, `removeHeader`, `getHeader`, `send`, `statusCode`.
 *
 * @example
 * ```ts
 * import type { FastifyReply } from 'fastify';
 * import type { FastifyReplyLike } from '@exponentialcms/node/fastify';
 *
 * declare const reply: FastifyReply;
 * const like: FastifyReplyLike = reply;
 * ```
 */
export interface FastifyReplyLike {
  code(status: number): FastifyReplyLike;
  header(name: string, value: string | string[]): FastifyReplyLike;
  removeHeader(name: string): FastifyReplyLike;
  getHeader(name: string): unknown;
  send(payload?: string): FastifyReplyLike;
  statusCode?: number;
}

/**
 * A route handler of the plugin: `(request, reply) => Promise<reply>`.
 *
 * @example
 * ```ts
 * import type { FastifyRouteHandlerLike } from '@exponentialcms/node/fastify';
 *
 * const ok: FastifyRouteHandlerLike = async (_request, reply) => reply.code(204).send();
 * ```
 */
export type FastifyRouteHandlerLike = (request: FastifyRequestLike, reply: FastifyReplyLike) => Promise<FastifyReplyLike>;

/**
 * The content-type parser the plugin registers in its own context: it hands every body on as the raw buffer.
 *
 * @example
 * ```ts
 * import type { ContentTypeParserLike } from '@exponentialcms/node/fastify';
 *
 * const keepRaw: ContentTypeParserLike = (_request, body, done) => done(null, body);
 * ```
 */
export type ContentTypeParserLike = (request: unknown, body: unknown, done: (error: Error | null, body?: unknown) => void) => void;

/**
 * What the plugin calls on its encapsulated Fastify instance: `removeAllContentTypeParsers`,
 * `addContentTypeParser`, `route`.
 *
 * @example
 * ```ts
 * import Fastify from 'fastify';
 * import type { FastifyInstanceLike } from '@exponentialcms/node/fastify';
 *
 * const app = Fastify();
 * const like: FastifyInstanceLike = app;
 * ```
 */
export interface FastifyInstanceLike {
  removeAllContentTypeParsers(): unknown;
  addContentTypeParser(type: string, options: { parseAs: 'buffer'; bodyLimit?: number }, parser: ContentTypeParserLike): unknown;
  route(options: { method: string | string[]; url: string; handler: FastifyRouteHandlerLike; bodyLimit?: number }): unknown;
}

/**
 * The options of {@link exponentialFastify}: which routes to add (`webhook`, `preview`, `previewExit`, each with its
 * own `route`), `bodyLimit` (default 1 MiB) of the webhook route, Fastify's own `prefix`, and
 * {@link WebRequestOptions} for every route.
 *
 * @example
 * ```ts
 * import type { ExponentialFastifyOptions } from '@exponentialcms/node/fastify';
 *
 * const options: ExponentialFastifyOptions = {
 *   prefix: '/api',
 *   bodyLimit: 64 * 1024,
 *   webhook: { secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags), route: '/revalidate' },
 *   preview: { client, route: '/preview', secure: true },
 *   previewExit: { route: '/preview/exit' },
 * };
 * ```
 */
export interface ExponentialFastifyOptions extends WebRequestOptions {
  /** The webhook route (POST, default /revalidate). */
  webhook?: WebhookReceiverOptions & { route?: string };
  /**
   * The preview route (GET, default /preview) and, unless previewExit is false, its exit route (/preview/exit).
   * `secure` forces the Secure flag of the cookie; `baseUrl` (here or on the plugin) gives the origin behind a proxy.
   */
  preview?: PreviewHandlerOptions & WebRequestOptions & { route?: string };
  /** The exit route of previews (GET, default /preview/exit); false: none. */
  previewExit?: false | { route?: string; cookieName?: string; path?: string };
  /** The largest body of the webhook route (default 1 MB, a positive integer); 413 beyond it. */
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
 * The Fastify plugin (Fastify 4 and 5). Register it as it is, never wrapped in `fastify-plugin`: it runs in an
 * encapsulated context of its own whose content-type parser keeps every body raw (`parseAs: 'buffer'`, limited to
 * `bodyLimit`), so the JSON parser of the rest of the app is untouched. Each route is added only when its options are
 * given: `POST <prefix>/revalidate` (`webhook`), `GET|HEAD <prefix>/preview` (`preview`) and
 * `GET|HEAD <prefix>/preview/exit` (with `preview`, unless `previewExit: false`).
 *
 * @param instance - The encapsulated instance Fastify passes.
 * @param options - See {@link ExponentialFastifyOptions}.
 * @throws TypeError for an invalid `bodyLimit` or a route that does not start with `/`.
 *
 * @example
 * ```ts
 * import Fastify from 'fastify';
 * import { exponentialFastify } from '@exponentialcms/node/fastify';
 *
 * const app = Fastify();
 * await app.register(exponentialFastify, {
 *   prefix: '/api',
 *   webhook: { secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) },
 *   preview: { client },
 * }); // POST /api/revalidate, GET /api/preview, GET /api/preview/exit
 * ```
 */
export async function exponentialFastify(instance: FastifyInstanceLike, options: ExponentialFastifyOptions): Promise<void> {
  const limit = checkLimit(options.bodyLimit, 'bodyLimit');
  const web = (request: FastifyRequestLike, body: Uint8Array | string | null, extra: WebRequestOptions = {}) => {
    const webOptions: WebRequestOptions = { ...options, ...extra };
    if (webOptions.protocol === undefined && request.protocol) webOptions.protocol = request.protocol;
    return toWebRequest(request.raw, body, webOptions);
  };
  const guarded = (handler: FastifyRouteHandlerLike, allow: string): FastifyRouteHandlerLike => async (request, reply) => {
    try {
      return await handler(request, reply);
    } catch (error) {
      if (error instanceof MethodNotAllowedError) {
        return send(reply, new Response(error.message, { status: 405, headers: { Allow: allow, 'Cache-Control': 'no-store' } }));
      }
      throw error;
    }
  };
  instance.removeAllContentTypeParsers();
  instance.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: limit }, (_request, body, done) => done(null, body));
  if (options.webhook) {
    const receive = createWebhookReceiver({ ...options.webhook, maxBodyBytes: limit });
    instance.route({
      method: 'POST',
      url: routePath(options.webhook.route, '/revalidate'),
      bodyLimit: limit,
      handler: guarded(async (request, reply) => {
        const body = request.body instanceof Uint8Array || typeof request.body === 'string' ? request.body : new Uint8Array(0);
        return send(reply, webhookResponse(await receive(web(request, body))));
      }, 'POST'),
    });
  }
  if (options.preview) {
    const { route, baseUrl, trustProxy, protocol, ...previewOptions } = options.preview;
    const extra: WebRequestOptions = {};
    if (baseUrl !== undefined) extra.baseUrl = baseUrl;
    if (trustProxy !== undefined) extra.trustProxy = trustProxy;
    if (protocol !== undefined) extra.protocol = protocol;
    const handle = createPreviewHandler(previewOptions);
    instance.route({
      method: ['GET', 'HEAD'],
      url: routePath(route, '/preview'),
      handler: guarded(async (request, reply) => send(reply, await handle(web(request, null, extra))), 'GET, HEAD'),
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
    const extra: WebRequestOptions = {};
    if (options.preview?.baseUrl !== undefined) extra.baseUrl = options.preview.baseUrl;
    instance.route({
      method: ['GET', 'HEAD'],
      url: routePath(exit.route, '/preview/exit'),
      handler: guarded(async (request, reply) => send(reply, handle(web(request, null, extra))), 'GET, HEAD'),
    });
  }
}

/**
 * Tags a Fastify reply with the purge tags of the answers the page shows, in the header of your CDN. Call it once per
 * query (tags are joined), after setting `Cache-Control` and the status. With the preview cookie on the request the
 * reply is made private; private, cookie-setting and non-2xx replies get no tags; tags that do not fit one header give
 * `no-store` (or `overflowCacheControl`).
 *
 * @param request - The request (its `Cookie` header).
 * @param reply - The reply.
 * @param tags - `ClientResult.cacheTags` of one query.
 * @param cdn - Default `exponential`.
 * @param options - See {@link CacheTagOptions}.
 *
 * @example
 * ```ts
 * import Fastify from 'fastify';
 * import { cacheTagHeaders } from '@exponentialcms/node/fastify';
 *
 * const app = Fastify();
 * app.get('/*', async (request, reply) => {
 *   reply.header('Cache-Control', 'public, s-maxage=300');
 *   const result = await client.execute(PAGE, { alias: request.url.slice(1) });
 *   cacheTagHeaders(request, reply, result.cacheTags, 'fastly');
 *   return render(result.data);
 * });
 * ```
 */
export function cacheTagHeaders(
  request: { headers: Record<string, string | string[] | undefined> },
  reply: FastifyReplyLike,
  tags: Iterable<string>,
  cdn: CdnName = 'exponential',
  options: CacheTagOptions = {},
): 'tagged' | 'private' | 'skipped' | 'overflow' {
  const cookie = request.headers['cookie'];
  const cookieHeader = options.cookieHeader ?? (Array.isArray(cookie) ? cookie.join('; ') : cookie);
  return applyNodeCacheTags(
    reply,
    { get: (n) => reply.getHeader(n), set: (n, v) => void reply.header(n, v), remove: (n) => void reply.removeHeader(n) },
    tags,
    cdn,
    { ...options, status: reply.statusCode ?? 200, preview: hasPreviewCookie(cookieHeader, options.previewCookie) },
  );
}
