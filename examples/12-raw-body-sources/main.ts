// rawBodyOf: where the raw body of a request can be, and what happens when it is gone.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { PayloadTooLargeError, RawBodyUnavailableError, rawBodyOf, type ParsedRequestLike } from '@exponentialcms/node';
import { show } from '../_mock/site.js';

const text = '{"data":{"contentEvent":{"event":"publish"}}}';
const bytes = new TextEncoder().encode(text);

// 1. NestJS with rawBody: true, or a verify callback: req.rawBody
assert.equal(await rawBodyOf({ headers: {}, rawBody: bytes }), bytes);
// 2. express.raw(): the bytes in req.body
assert.equal(await rawBodyOf({ headers: {}, body: bytes }), bytes);
// 3. express.text(): the text in req.body
assert.equal(await rawBodyOf({ headers: {}, body: text }), text);
// 4. nothing parsed it: the stream itself
const stream = Object.assign(Readable.from([bytes]), { headers: {} }) as unknown as ParsedRequestLike;
const read = await rawBodyOf(stream);
assert.equal(new TextDecoder().decode(read as Uint8Array), text);
// 5. express.json() consumed the stream and kept only the object
await assert.rejects(rawBodyOf({ headers: {}, body: JSON.parse(text), _body: true }), RawBodyUnavailableError);
// 6. over the limit, whichever source
await assert.rejects(rawBodyOf({ headers: {}, rawBody: bytes }, 10), PayloadTooLargeError);

try {
  await rawBodyOf({ headers: {}, body: {}, readableEnded: true });
} catch (error) {
  assert.ok(error instanceof RawBodyUnavailableError);
  show(error.status, error.message);
}
