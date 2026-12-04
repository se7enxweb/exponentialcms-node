/**
 * Compile-time checks: the structural types accept the real objects of node:http and Express (@types/express). The
 * test passes when this file compiles; the runtime part only touches the values.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { IncomingMessageLike, ParsedRequestLike, ReadableRequestLike, ServerResponseLike } from '../src/index.js';
import { exponentialPreview, exponentialWebhook, type ExpressRequestLike, type ExpressResponseLike } from '../src/express.js';
import type { NestRequestLike, NestResponseLike } from '../src/nestjs.js';

type Assignable<T, U> = [T] extends [U] ? true : false;

test('node:http and Express objects fit the structural types', () => {
  const checks: true[] = [
    true as Assignable<IncomingMessage, ReadableRequestLike>,
    true as Assignable<IncomingMessage, IncomingMessageLike>,
    true as Assignable<IncomingMessage, ParsedRequestLike>,
    true as Assignable<ServerResponse, ServerResponseLike>,
    true as Assignable<Request, ExpressRequestLike>,
    true as Assignable<Response, ExpressResponseLike>,
    true as Assignable<Request, NestRequestLike>,
    true as Assignable<Response, NestResponseLike>,
  ];
  const handler: RequestHandler = exponentialWebhook({ secret: 's', invalidate: () => undefined });
  const preview: (req: Request, res: Response, next: NextFunction) => unknown = exponentialPreview({
    client: { request: async <T>() => ({ preview: null }) as T },
  });
  assert.equal(checks.length, 8);
  assert.equal(typeof handler, 'function');
  assert.equal(typeof preview, 'function');
});
