/**
 * The shared Node pieces of every server adapter of this package: reading a request body raw (a webhook signature is
 * computed over the exact bytes, so a body parsed as JSON and serialized again never verifies), turning a Node request
 * into a Web Request for the handlers of @exponentialcms/client, and writing a Web Response back to a Node response.
 *
 * The types are structural: an IncomingMessage and a ServerResponse of node:http fit, and so do the request and
 * response objects of Express, Fastify (request.raw, reply.raw) and NestJS. Nothing of a framework is imported.
 */

/**
 * What the helpers read of a Node request: a `node:http` `IncomingMessage`, an Express request, a NestJS request, or
 * the `raw` of a Fastify request all fit. The type is structural; nothing of a framework is imported.
 *
 * @example
 * ```ts
 * import { toWebRequest, type IncomingMessageLike } from '@exponentialcms/node';
 *
 * const req: IncomingMessageLike = { method: 'GET', url: '/api/preview?token=t', headers: { host: 'www.example.com' } };
 * toWebRequest(req).url; // 'http://www.example.com/api/preview?token=t'
 * ```
 */
export interface IncomingMessageLike {
  method?: string | undefined;
  url?: string | undefined;
  /** Express keeps the full path here when a router is mounted below a prefix. */
  originalUrl?: string | undefined;
  /** http or https as the framework computed it (Express and Fastify honor their trust-proxy setting). */
  protocol?: string | undefined;
  headers: Record<string, string | string[] | undefined>;
  /** The socket: a TLS socket (encrypted) means https. */
  socket?: unknown;
}

/**
 * A request whose body can be read as a stream (a `node:http` `IncomingMessage`): what {@link readRawBody} takes.
 *
 * @example
 * ```ts
 * import { createServer } from 'node:http';
 * import { readRawBody, type ReadableRequestLike } from '@exponentialcms/node';
 *
 * createServer(async (req, res) => {
 *   const readable: ReadableRequestLike = req;
 *   const body = await readRawBody(readable);
 *   res.end(`${body.byteLength} bytes`);
 * });
 * ```
 */
export interface ReadableRequestLike extends IncomingMessageLike, AsyncIterable<Uint8Array | string> {}

/**
 * What the helpers write to: a `node:http` `ServerResponse` or an Express response (`statusCode`, `setHeader`, `end`,
 * `headersSent`).
 *
 * @example
 * ```ts
 * import { sendWebResponse, type ServerResponseLike } from '@exponentialcms/node';
 *
 * async function answer(res: ServerResponseLike): Promise<void> {
 *   await sendWebResponse(res, new Response('ok', { headers: { 'Content-Type': 'text/plain' } }));
 * }
 * ```
 */
export interface ServerResponseLike {
  statusCode: number;
  setHeader(name: string, value: string | string[]): unknown;
  end(chunk?: Uint8Array): unknown;
  headersSent?: boolean;
}

/**
 * How {@link toWebRequest} finds the origin of the Web Request: `baseUrl` (the origin visitors see), or the `Host`
 * header with the protocol of `protocol`, the framework, `X-Forwarded-Proto` (only with `trustProxy`) or the socket.
 * Every adapter accepts these options. The origin decides the `Secure` flag of the preview cookie.
 *
 * @example
 * ```ts
 * import type { WebRequestOptions } from '@exponentialcms/node';
 *
 * // behind a proxy that ends TLS and passes any Host header: name the origin
 * const behindProxy: WebRequestOptions = { baseUrl: 'https://www.example.com' };
 * // behind a proxy you control that sets X-Forwarded-Proto
 * const trusted: WebRequestOptions = { trustProxy: true };
 * ```
 */
export interface WebRequestOptions {
  /**
   * The origin of the site as the visitor sees it (https://www.example.com). Without it, the origin is read from the
   * request (Host header, and the protocol of the framework or the socket).
   */
  baseUrl?: string;
  /** Read the protocol from X-Forwarded-Proto (only behind a proxy you control). Default false. */
  trustProxy?: boolean;
  /** The protocol, when the framework knows it better than the socket (http or https). */
  protocol?: string;
}

/**
 * A request body above the limit (`status` 413, `limitBytes`). Thrown by {@link readRawBody} and {@link rawBodyOf};
 * the adapters answer 413 themselves.
 *
 * @example
 * ```ts
 * import { createServer } from 'node:http';
 * import { PayloadTooLargeError, readRawBody } from '@exponentialcms/node';
 *
 * createServer(async (req, res) => {
 *   try {
 *     await readRawBody(req, 64 * 1024);
 *     res.end('ok');
 *   } catch (error) {
 *     res.statusCode = error instanceof PayloadTooLargeError ? error.status : 500;
 *     res.end();
 *   }
 * });
 * ```
 */
export class PayloadTooLargeError extends RangeError {
  readonly status = 413;
  constructor(readonly limitBytes: number) {
    super(`the request body is larger than ${limitBytes} bytes`);
    this.name = 'PayloadTooLargeError';
  }
}

/**
 * The body was parsed by a body parser before this route (`express.json()`, Nest without `rawBody: true`) and its raw
 * bytes were not kept (`status` 500). A serialized copy of parsed JSON is not the body that was signed, so the
 * webhook cannot be verified; the message says how to fix the set-up.
 *
 * @example
 * ```ts
 * import type { IncomingMessage } from 'node:http';
 * import { RawBodyUnavailableError, rawBodyOf } from '@exponentialcms/node';
 *
 * declare const req: IncomingMessage & { body?: unknown; _body?: boolean };
 * try {
 *   await rawBodyOf(req);
 * } catch (error) {
 *   if (error instanceof RawBodyUnavailableError) console.error(error.message); // mount the route before express.json() ...
 * }
 * ```
 */
export class RawBodyUnavailableError extends Error {
  readonly status = 500;
  constructor(message: string) {
    super(message);
    this.name = 'RawBodyUnavailableError';
  }
}

/**
 * The method cannot become a Web Request (`CONNECT`, `TRACE`, `TRACK`): `status` 405, `method`. Thrown by
 * {@link toWebRequest}; the adapters answer 405 with an `Allow` header.
 *
 * @example
 * ```ts
 * import { MethodNotAllowedError, toWebRequest } from '@exponentialcms/node';
 *
 * try {
 *   toWebRequest({ method: 'TRACE', url: '/', headers: { host: 'www.example.com' } });
 * } catch (error) {
 *   if (error instanceof MethodNotAllowedError) console.log(error.status, error.method); // 405 'TRACE'
 * }
 * ```
 */
export class MethodNotAllowedError extends Error {
  readonly status = 405;
  constructor(readonly method: string) {
    super(`the method ${method} is not allowed`);
    this.name = 'MethodNotAllowedError';
  }
}

/**
 * The default limit of a webhook body: 1 048 576 bytes (1 MiB). Exponential's webhook bodies are a few hundred bytes.
 *
 * @example
 * ```ts
 * import { DEFAULT_BODY_LIMIT, readRawBody } from '@exponentialcms/node';
 * import type { IncomingMessage } from 'node:http';
 *
 * declare const req: IncomingMessage;
 * await readRawBody(req, DEFAULT_BODY_LIMIT / 4); // 256 KiB
 * ```
 */
export const DEFAULT_BODY_LIMIT = 1_048_576;

/**
 * Checks a byte limit option when a handler is built: a positive integer, or `undefined` for the default
 * (1 MiB). `NaN`, `0`, negatives and fractions throw `TypeError`, so a typo fails at start-up, not on the first request.
 *
 * @param value - The option's value.
 * @param name - The option's name, for the message (default `limitBytes`).
 * @returns The limit.
 *
 * @example
 * ```ts
 * import { checkLimit } from '@exponentialcms/node';
 *
 * checkLimit(undefined);            // 1048576
 * checkLimit(65_536);               // 65536
 * // checkLimit(0, 'bodyLimit');    // TypeError: bodyLimit is a positive integer number of bytes
 * ```
 */
export function checkLimit(value: number | undefined, name = 'limitBytes'): number {
  const out = value ?? DEFAULT_BODY_LIMIT;
  if (!Number.isInteger(out) || out < 1) {
    throw new TypeError(`${name} is a positive integer number of bytes`);
  }
  return out;
}

const FORBIDDEN_METHODS = new Set(['CONNECT', 'TRACE', 'TRACK']);

const HOST = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/;

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Reads the body of a request stream as raw bytes, at most `limitBytes` (default 1 MiB). A declared
 * `Content-Length` above the limit throws {@link PayloadTooLargeError} before reading; a stream that passes the limit
 * throws as soon as it does, without reading the rest. String chunks are encoded as UTF-8.
 *
 * @param req - The request stream.
 * @param limitBytes - A positive integer.
 *
 * @example
 * ```ts
 * import { createServer } from 'node:http';
 * import { readRawBody, toWebRequest } from '@exponentialcms/node';
 *
 * createServer(async (req, res) => {
 *   const body = await readRawBody(req);   // Uint8Array
 *   const request = toWebRequest(req, body);
 *   res.end(`${request.method} with ${body.byteLength} bytes`);
 * });
 * ```
 */
export async function readRawBody(req: ReadableRequestLike, limitBytes: number = DEFAULT_BODY_LIMIT): Promise<Uint8Array> {
  checkLimit(limitBytes);
  const length = firstHeader(req.headers['content-length']);
  const declared = length !== undefined && /^\s*\d+\s*$/.test(length) ? Number(length) : Number.NaN;
  if (Number.isFinite(declared) && declared > limitBytes) {
    throw new PayloadTooLargeError(limitBytes);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  const encoder = new TextEncoder();
  for await (const chunk of req) {
    const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
    total += bytes.byteLength;
    if (total > limitBytes) {
      // leaving the loop ends the iteration, and node:http destroys the stream: the rest is never read
      throw new PayloadTooLargeError(limitBytes);
    }
    chunks.push(bytes);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * What {@link rawBodyOf} reads of a request that may have passed a body parser: `rawBody` (NestJS with
 * `rawBody: true`, or a parser's `verify` callback), `body` (bytes of `express.raw()`, text of `express.text()`),
 * `_body` and `readableEnded` (a consumed stream), and the stream itself.
 *
 * @example
 * ```ts
 * import { rawBodyOf, type ParsedRequestLike } from '@exponentialcms/node';
 *
 * const kept: ParsedRequestLike = { headers: {}, rawBody: new TextEncoder().encode('{"a":1}') };
 * await rawBodyOf(kept); // the kept bytes
 * ```
 */
export interface ParsedRequestLike extends IncomingMessageLike {
  /** The raw body kept by NestJS (rawBody: true) or by a verify callback of a body parser. */
  rawBody?: unknown;
  /** The body as a body parser left it: raw bytes (express.raw) or text (express.text) are used as they are. */
  body?: unknown;
  /** Set by Express's body parsers when they consumed the stream. */
  _body?: unknown;
  /** True once the stream was read to its end. */
  readableEnded?: boolean;
  [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | string>;
}

/**
 * The raw body of a request, wherever it is: `req.rawBody` (NestJS with `rawBody: true`), a body a parser kept raw
 * (`express.raw()` bytes, `express.text()` text), or else the stream itself (read up to `limitBytes`). A body that was
 * parsed as JSON without keeping its bytes throws {@link RawBodyUnavailableError}; a body above the limit throws
 * {@link PayloadTooLargeError}.
 *
 * @param req - The request.
 * @param limitBytes - A positive integer (default 1 MiB).
 *
 * @example
 * ```ts
 * import express from 'express';
 * import { rawBodyOf } from '@exponentialcms/node';
 *
 * const app = express();
 * app.post('/hook', express.raw({ type: '*' + '/' + '*' }), async (req, res) => {
 *   const body = await rawBodyOf(req); // the Buffer express.raw() kept
 *   res.send(`${typeof body === 'string' ? body.length : body.byteLength} bytes`);
 * });
 * ```
 */
export async function rawBodyOf(req: ParsedRequestLike, limitBytes: number = DEFAULT_BODY_LIMIT): Promise<Uint8Array | string> {
  checkLimit(limitBytes);
  for (const candidate of [req.rawBody, req.body]) {
    if (candidate instanceof Uint8Array || typeof candidate === 'string') {
      const size = typeof candidate === 'string' ? new TextEncoder().encode(candidate).byteLength : candidate.byteLength;
      if (size > limitBytes) {
        throw new PayloadTooLargeError(limitBytes);
      }
      return candidate;
    }
  }
  if (req._body === true || req.readableEnded === true || typeof req[Symbol.asyncIterator] !== 'function') {
    throw new RawBodyUnavailableError(
      'the request body was parsed before the webhook route and its raw bytes were not kept; mount the webhook route ' +
        'before express.json(), use express.raw({ type: "*/*" }) on it, or start NestJS with { rawBody: true }',
    );
  }
  return readRawBody(req as ReadableRequestLike, limitBytes);
}

/**
 * A Web Request of a Node request, for the handlers of `@exponentialcms/client`. Pass the raw body for a `POST`; a
 * `GET` or `HEAD` never carries one. The origin is `options.baseUrl`, or the `Host` header (only a well-formed host,
 * else `localhost`) with the protocol of `options.protocol`, the framework, `X-Forwarded-Proto` (with `trustProxy`)
 * or the socket. A path is concatenated, never resolved, so `//evil.example/x` stays a path of this origin; an
 * absolute-form target keeps only its path and query. Headers a Web Request cannot carry are left out.
 *
 * @param req - The Node request.
 * @param rawBody - The raw body (bytes or text), or `null`.
 * @param options - See {@link WebRequestOptions}.
 * @throws MethodNotAllowedError for `CONNECT`, `TRACE`, `TRACK`.
 *
 * @example
 * ```ts
 * import { createServer } from 'node:http';
 * import { createPreviewHandler } from '@exponentialcms/client';
 * import { sendWebResponse, toWebRequest } from '@exponentialcms/node';
 *
 * const preview = createPreviewHandler({ client });
 * createServer(async (req, res) => {
 *   await sendWebResponse(res, await preview(toWebRequest(req, null, { baseUrl: 'https://www.example.com' })));
 * });
 * ```
 */
export function toWebRequest(req: IncomingMessageLike, rawBody?: Uint8Array | string | null, options: WebRequestOptions = {}): Request {
  const method = (req.method ?? 'GET').toUpperCase();
  if (FORBIDDEN_METHODS.has(method)) {
    throw new MethodNotAllowedError(method);
  }
  let origin: string;
  if (options.baseUrl) {
    origin = new URL(options.baseUrl).origin;
  } else {
    const forwarded = options.trustProxy ? firstHeader(req.headers['x-forwarded-proto'])?.split(',')[0]?.trim().toLowerCase() : undefined;
    const declared = (options.protocol ?? req.protocol)?.replace(/:$/, '').toLowerCase();
    const protocol =
      forwarded === 'https' || forwarded === 'http'
        ? forwarded
        : declared === 'https' || declared === 'http'
          ? declared
          : (req.socket as { encrypted?: unknown } | null | undefined)?.encrypted === true
            ? 'https'
            : 'http';
    const host = firstHeader(req.headers['host']) ?? '';
    origin = `${protocol}://${HOST.test(host) ? host : 'localhost'}`;
  }
  const rawPath = req.originalUrl ?? req.url ?? '/';
  let path = '/';
  if (rawPath.startsWith('/')) {
    // concatenated, never resolved: a request line of //evil.example/x stays a path of this origin
    path = rawPath;
  } else if (/^https?:\/\//i.test(rawPath)) {
    // the absolute form of a request target (GET http://host/path?q HTTP/1.1, sent to proxies): its path and query
    try {
      const target = new URL(rawPath);
      path = target.pathname + target.search;
    } catch {
      path = '/';
    }
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || name.startsWith(':')) continue;
    for (const one of Array.isArray(value) ? value : [value]) {
      try {
        headers.append(name, one);
      } catch {
        // a header a Web Request cannot carry is left out
      }
    }
  }
  const init: RequestInit = { method, headers };
  if (method !== 'GET' && method !== 'HEAD' && rawBody !== undefined && rawBody !== null) {
    init.body = rawBody as BodyInit;
  }
  return new Request(origin + path, init);
}

/**
 * Writes a Web Response to a Node response: the status, every header (each `Set-Cookie` on its own), and the body.
 * Throws when the response was already sent (`headersSent`).
 *
 * @param res - The Node response.
 * @param response - The Web Response.
 *
 * @example
 * ```ts
 * import { createServer } from 'node:http';
 * import { sendWebResponse } from '@exponentialcms/node';
 *
 * createServer(async (_req, res) => {
 *   const headers = new Headers({ 'Content-Type': 'text/plain' });
 *   headers.append('Set-Cookie', 'a=1; Path=/');
 *   headers.append('Set-Cookie', 'b=2; Path=/');
 *   await sendWebResponse(res, new Response('two cookies', { headers }));
 * });
 * ```
 */
export async function sendWebResponse(res: ServerResponseLike, response: Response): Promise<void> {
  if (res.headersSent) {
    throw new Error('the response was already sent: sendWebResponse cannot write it again');
  }
  res.statusCode = response.status;
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  response.headers.forEach((value, name) => {
    if (name.toLowerCase() !== 'set-cookie') {
      res.setHeader(name, value);
    }
  });
  if (cookies.length > 0) {
    res.setHeader('Set-Cookie', cookies);
  } else if (response.headers.has('set-cookie')) {
    res.setHeader('Set-Cookie', response.headers.get('set-cookie') ?? '');
  }
  const body = response.body ? new Uint8Array(await response.arrayBuffer()) : undefined;
  res.end(body && body.byteLength > 0 ? body : undefined);
}
