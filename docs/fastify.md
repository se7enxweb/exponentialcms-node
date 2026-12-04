# Fastify (deep dive)

**What this is.** Everything about `@exponentialcms/node/fastify`: the plugin, its encapsulated raw-body context, its
routes and options, cache headers on replies, and Fastify 4 and 5. **When to use it.** You serve pages with Fastify.

Quick example:

```ts
import Fastify from 'fastify';
import { exponentialFastify } from '@exponentialcms/node/fastify';

const app = Fastify();
await app.register(exponentialFastify, {
  prefix: '/api',
  webhook: { secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) },
  preview: { client },
}); // POST /api/revalidate, GET /api/preview, GET /api/preview/exit
```

## Exports

| Export | Kind | What |
|---|---|---|
| `exponentialFastify` | plugin | adds the webhook, preview and exit routes in its own context |
| `cacheTagHeaders(request, reply, tags, cdn?, options?)` | function | tags a reply, or makes it private |
| `ExponentialFastifyOptions`, `FastifyInstanceLike`, `FastifyRequestLike`, `FastifyReplyLike`, `FastifyRouteHandlerLike`, `ContentTypeParserLike` | types | structural |

## How the plugin works

1. It checks `bodyLimit` (a positive integer).
2. Inside its encapsulated context it removes every content-type parser and adds one for `*` with
   `parseAs: 'buffer'`: every body of **its** routes arrives as the raw `Buffer`.
3. It adds the routes whose options you gave.

Because Fastify encapsulates plugins, the parsers of your app outside the plugin are untouched: `request.body` of your
own routes is still parsed JSON.

**Never wrap it in `fastify-plugin`.** `fastify-plugin` removes encapsulation; the raw parser would then replace the
JSON parser of the whole app.

## Routes

| Option | Route | Methods |
|---|---|---|
| `webhook` | `<prefix>` + `webhook.route` (default `/revalidate`) | `POST` |
| `preview` | `<prefix>` + `preview.route` (default `/preview`) | `GET`, `HEAD` |
| `preview` (and not `previewExit: false`), or `previewExit: {...}` | `<prefix>` + `previewExit.route` (default `/preview/exit`) | `GET`, `HEAD` |

A route that does not start with `/` throws `TypeError` at registration. Other methods on these paths get Fastify's
404.

## Options

See [configuration.md](configuration.md#fastify-plugin-options-exponentialfastifyoptions). Notes:

- `bodyLimit` applies to the route and to the raw parser; a larger body gets Fastify's 413 (or the receiver's 413 for
  a body that passed Fastify's check but not the receiver's).
- `baseUrl`, `trustProxy`, `protocol` on the plugin apply to every route; `preview` may override them for the preview
  route. Without them, the protocol comes from `request.protocol`, which honors Fastify's own `trustProxy`.
- The exit route takes `cookieName` and `path` from `previewExit`, else from `preview`.

## Errors

The routes answer 204/200/400/401/413 (webhook) and 307/400/401/503 (preview) themselves. `TRACE`/`CONNECT` cannot
reach them (only `GET`, `HEAD`, `POST` are routed). An error of `invalidate` is thrown to Fastify: its error handler
answers (500 by default) and the site retries.

```ts
import Fastify from 'fastify';

const app = Fastify();
app.setErrorHandler((error, _request, reply) => {
  app.log.error(error);
  return reply.code(503).send('try again later'); // the site retries any non-2xx
});
```

## Cache headers on replies

```ts
import Fastify from 'fastify';
import { cacheTagHeaders } from '@exponentialcms/node/fastify';

const app = Fastify();
app.get('/*', async (request, reply) => {
  reply.header('Cache-Control', 'public, s-maxage=600');
  const result = await client.execute(PAGE, { alias: request.url.slice(1) });
  cacheTagHeaders(request, reply, result.cacheTags, 'fastly', { prefix: 'site-' });
  return render(result.data);
});
```

It reads the `Cookie` header of `request` for the preview cookie and `reply.statusCode` for the status. Set the status
(`reply.code()`) and `Cache-Control` first.

## Fastify 4 and 5

The plugin uses `removeAllContentTypeParsers`, `addContentTypeParser(type, { parseAs: 'buffer', bodyLimit }, fn)` and
`route`, which both majors have. CI runs Fastify 5.

## Edge cases

- `app.inject()` works for tests; pass `payload` as the exact string you signed.
- The plugin keeps the delivery memory per registration; registering it twice (two prefixes) gives two memories.
- An empty webhook body arrives as zero bytes and answers 401 (no valid signature).
