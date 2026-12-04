# 10: NestJS on the Fastify platform

**Shows:** the NestJS helpers with a Fastify request and reply (`NestFastifyReplyLike`): the helpers detect the reply
by its `code()` and `send()` and answer through it. `cacheTagHeaders` with the `akamai` CDN (`Edge-Cache-Tag`).

```bash
npm run build && npm run examples -- 10
```

On the Fastify platform, Nest's `rawBody: true` keeps the bytes on `request.rawBody`; this example does the same with
a content-type parser. See [docs/nestjs.md](../../docs/nestjs.md#the-fastify-platform).
