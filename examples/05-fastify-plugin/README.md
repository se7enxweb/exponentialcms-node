# 05: The Fastify plugin

**Shows:** `exponentialFastify` registered with `prefix`, `bodyLimit`, `webhook` and `preview` (the exit route comes
with it); the app's own JSON parser untouched outside the plugin.

```bash
npm run build && npm run examples -- 05
```

| Route | Added when | Answers |
|---|---|---|
| `POST <prefix>/revalidate` | `webhook` is given | 204, 200 duplicate, 400, 401, 413 (`bodyLimit`) |
| `GET`/`HEAD <prefix>/preview` | `preview` is given | 307, 400, 401, 503 |
| `GET`/`HEAD <prefix>/preview/exit` | `preview` is given, unless `previewExit: false` | 307 |

Register the plugin **as it is**. Wrapped in `fastify-plugin` it would leave its encapsulated context and its raw
body parser would replace the JSON parser of the whole app. See [docs/fastify.md](../../docs/fastify.md).
