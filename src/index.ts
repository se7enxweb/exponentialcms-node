/**
 * @exponentialcms/node: Node server integration for the Exponential CMS. The root holds the shared pieces (raw bodies,
 * Web Request and Response conversion, cache headers); the adapters are subpaths:
 *
 *   import { exponentialWebhook } from '@exponentialcms/node/express';
 *   import { exponentialFastify } from '@exponentialcms/node/fastify';
 *   import { exponentialWebhook } from '@exponentialcms/node/hono';
 *   import { exponentialWebhook } from '@exponentialcms/node/nestjs';
 */

export {
  DEFAULT_BODY_LIMIT,
  PayloadTooLargeError,
  RawBodyUnavailableError,
  rawBodyOf,
  readRawBody,
  sendWebResponse,
  toWebRequest,
} from './node.js';
export type { IncomingMessageLike, ParsedRequestLike, ReadableRequestLike, ServerResponseLike, WebRequestOptions } from './node.js';
export { cacheHeaderChange, tagHeaderName } from './tags.js';
export type { CacheHeaderChange, CacheHeaderOptions } from './tags.js';
