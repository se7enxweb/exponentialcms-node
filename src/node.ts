/**
 * The shared Node pieces of every server adapter of this package: reading a request body raw (a webhook signature is
 * computed over the exact bytes, so a body parsed as JSON and serialized again never verifies), turning a Node request
 * into a Web Request for the handlers of @exponentialcms/client, and writing a Web Response back to a Node response.
 *
 * The types are structural: an IncomingMessage and a ServerResponse of node:http fit, and so do the request and
 * response objects of Express, Fastify (request.raw, reply.raw) and NestJS. Nothing of a framework is imported.
 */

/** What the helpers read of a Node request (node:http IncomingMessage, an Express or NestJS request). */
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

/** A request whose body can be read as a stream (node:http IncomingMessage). */
export interface ReadableRequestLike extends IncomingMessageLike, AsyncIterable<Uint8Array | string> {}

/** What the helpers write to (node:http ServerResponse, an Express response). */
export interface ServerResponseLike {
  statusCode: number;
  setHeader(name: string, value: string | string[]): unknown;
  end(chunk?: Uint8Array): unknown;
  headersSent?: boolean;
}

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

/** A body above the limit: answer 413. */
export class PayloadTooLargeError extends RangeError {
  readonly status = 413;
  constructor(readonly limitBytes: number) {
    super(`the request body is larger than ${limitBytes} bytes`);
    this.name = 'PayloadTooLargeError';
  }
}

/** The body was parsed by a body parser before this route, and its raw bytes were not kept: answer 500. */
export class RawBodyUnavailableError extends Error {
  readonly status = 500;
  constructor(message: string) {
    super(message);
    this.name = 'RawBodyUnavailableError';
  }
}

/** The method of the request cannot become a Web Request (CONNECT, TRACE, TRACK): answer 405. */
export class MethodNotAllowedError extends Error {
  readonly status = 405;
  constructor(readonly method: string) {
    super(`the method ${method} is not allowed`);
    this.name = 'MethodNotAllowedError';
  }
}

/** The default limit of a webhook body: 1 MB. */
export const DEFAULT_BODY_LIMIT = 1_048_576;

/**
 * Checks a byte limit option when a handler is built (a positive integer; NaN, 0, negatives and fractions throw), so a
 * typo fails at start-up and not on the first request.
 *
 *   const limit = checkLimit(options.limitBytes, 'limitBytes');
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
 * Reads the body of a request as raw bytes, up to `limitBytes` (default 1 MB); beyond it, throws
 * PayloadTooLargeError (status 413) without reading the rest.
 *
 *   const body = await readRawBody(req);            // Uint8Array
 *   const request = toWebRequest(req, body);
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

/** What rawBodyOf() reads of a request that may have passed a body parser (Express, NestJS). */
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
 * The raw body of a request, wherever it is: `req.rawBody` (NestJS with rawBody: true), a body that a parser kept raw
 * (express.raw(): bytes, express.text(): text), or else the stream itself (read up to `limitBytes`). A body that was
 * parsed as JSON without keeping its bytes throws RawBodyUnavailableError: a serialized copy of a parsed object is
 * not the body that was signed.
 *
 *   const body = await rawBodyOf(req);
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
 * A Web Request of a Node request, for the handlers of @exponentialcms/client. Give the raw body (readRawBody,
 * rawBodyOf) for a POST; a GET or HEAD never carries one. CONNECT, TRACE and TRACK throw MethodNotAllowedError (405).
 * Without baseUrl, the Host header is trusted (only a well-formed host is used): behind a proxy that passes any Host,
 * give baseUrl.
 *
 *   const request = toWebRequest(req, await readRawBody(req), { baseUrl: 'https://www.example.com' });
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
 * Writes a Web Response to a Node response: status, headers (every Set-Cookie on its own) and body. Throws when the
 * response was sent already (headersSent).
 *
 *   await sendWebResponse(res, await handler(toWebRequest(req)));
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
