# 09: NestJS on the Express platform

**Shows:** `exponentialWebhook` (with `logger`), `exponentialPreview`, `exponentialPreviewExit` and `cacheTagHeaders`
of `@exponentialcms/node/nestjs`, called with the Express request and response a Nest controller receives.

```bash
npm run build && npm run examples -- 09
```

NestJS itself is not installed in this repository (the helpers import nothing of it). The example builds the objects
Nest's Express platform hands `@Req()` and `@Res()`: an Express request whose `rawBody` holds the bytes, as
`NestFactory.create(AppModule, { rawBody: true })` keeps them. The decorated controller is in
[docs/nestjs.md](../../docs/nestjs.md); its methods call the helpers exactly as this example does.
