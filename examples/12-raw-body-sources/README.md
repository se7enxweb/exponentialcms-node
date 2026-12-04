# 12: Where the raw body is

**Shows:** `rawBodyOf`, `ParsedRequestLike`, `RawBodyUnavailableError`, `PayloadTooLargeError`.

```bash
npm run build && npm run examples -- 12
```

| Where | Set by | `rawBodyOf` |
|---|---|---|
| `req.rawBody` (bytes or text) | NestJS `rawBody: true`, a body parser's `verify` callback | returns it |
| `req.body` as bytes | `express.raw()` | returns it |
| `req.body` as text | `express.text()` | returns it (valid UTF-8 only round-trips) |
| the stream | nothing read the body yet | reads it, up to the limit |
| gone (`_body`, `readableEnded`, no stream) | `express.json()` without keeping bytes | throws `RawBodyUnavailableError` (500) |

Every source is held to the same limit (`PayloadTooLargeError`, 413).
