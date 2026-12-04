# 11: The node:http bridge

**Shows:** `readRawBody`, `toWebRequest` (with `trustProxy` and `baseUrl`), `sendWebResponse` (several `Set-Cookie`
headers), `checkLimit`, `DEFAULT_BODY_LIMIT`, `PayloadTooLargeError`, `MethodNotAllowedError`: the root of
`@exponentialcms/node`, which every adapter is built on.

```bash
npm run build && npm run examples -- 11
```

Use these to run any handler of `@exponentialcms/client` (webhook receiver, preview handlers) on plain `node:http`,
or to write an adapter for a framework this package does not cover. See
[docs/node-primitives.md](../../docs/node-primitives.md).
