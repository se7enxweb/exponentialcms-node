# 07: Hono handlers

**Shows:** `exponentialWebhook` (with `limitBytes`, the 405 with `Allow`, the 500 for a body a middleware read),
`exponentialPreview` and `exponentialPreviewExit` with `baseUrl`, of `@exponentialcms/node/hono`. The server is
`node:http` bridged with `readRawBody`, `toWebRequest` and `sendWebResponse` of `@exponentialcms/node`.

```bash
npm run build && npm run examples -- 07
```

The Hono handlers take the Web Request of the context (`c.req.raw`), so they run unchanged wherever Hono runs: Node
(`@hono/node-server`, or the bridge shown here), Bun, Deno, Cloudflare Workers. Do not read the body in a middleware
of the webhook route. See [docs/hono.md](../../docs/hono.md).
