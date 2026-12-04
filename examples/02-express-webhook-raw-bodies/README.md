# 02: Express webhook routes and raw bodies

The signature of a webhook is computed over the exact bytes Exponential sent. This example shows the four ways a body
can reach the Express handler, and every answer the route gives.

**Shows:** `exponentialWebhook` with `limitBytes`, `express.raw()`, a `verify` callback keeping `req.rawBody`, the 500
for a body `express.json()` consumed, duplicates (200), forged and reformatted bodies (401), 413, and errors of
`invalidate` reaching Express's error handler.

```bash
npm run build && npm run examples -- 02
```

| Set-up of the route | Result |
|---|---|
| no body parser before it | the handler reads the stream: works |
| `express.raw({ type: 'application/json' })` | the handler takes the kept Buffer: works |
| `express.json({ verify })` keeping `req.rawBody` | works |
| `express.json()` alone | **500** with the reason: the raw bytes are gone |
| `express.text()` | works when the body is valid UTF-8; prefer `express.raw()` |
