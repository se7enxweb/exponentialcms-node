/**
 * @exponentialcms/node: Node server integration for the Exponential CMS. The root holds the shared pieces (raw bodies,
 * Web Request and Response conversion, cache headers on Node responses); the adapters are subpaths:
 *
 *   import { exponentialWebhook } from '@exponentialcms/node/express';
 *   import { exponentialFastify } from '@exponentialcms/node/fastify';
 *   import { exponentialWebhook } from '@exponentialcms/node/hono';
 *   import { exponentialWebhook } from '@exponentialcms/node/nestjs';
 */

export {
  DEFAULT_BODY_LIMIT,
  MethodNotAllowedError,
  PayloadTooLargeError,
  RawBodyUnavailableError,
  checkLimit,
  rawBodyOf,
  readRawBody,
  sendWebResponse,
  toWebRequest,
} from './node.js';
export type { IncomingMessageLike, ParsedRequestLike, ReadableRequestLike, ServerResponseLike, WebRequestOptions } from './node.js';
export { applyNodeCacheTags, hasPreviewCookie, tagHeaderName } from './tags.js';
export type { CacheTagOptions, HeaderTarget } from './tags.js';
