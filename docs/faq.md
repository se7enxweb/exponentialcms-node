# FAQ

**What this is.** Short answers to the questions people ask about `@exponentialcms/node`. **When to use it.** Before
opening an issue.

Quick example: *can I use the handlers without a framework?* Yes, with the root helpers:

```ts
import { createServer } from 'node:http';
import { createWebhookReceiver, webhookResponse } from '@exponentialcms/client';
import { readRawBody, sendWebResponse, toWebRequest } from '@exponentialcms/node';

const receive = createWebhookReceiver({ secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me', invalidate: (tags) => cdn.purgeTags(tags) });
createServer(async (req, res) => {
  await sendWebResponse(res, webhookResponse(await receive(toWebRequest(req, await readRawBody(req)))));
}).listen(8080);
```

**Why one package for four frameworks?**
The hard parts (raw bodies with limits, Node request to Web Request, cache rules on Node responses) are the same for
all; they live once in the root and are tested once. Each adapter is a small file that imports nothing of its
framework, and a subpath you do not import costs nothing.

**Do I need to install Express, Fastify, Hono or NestJS for this package?**
No. Install only the framework you use.

**Why must the webhook route come before `express.json()`?**
The signature covers the exact bytes the site sent. `express.json()` consumes them and keeps an object; serializing it
again gives other bytes. The route refuses (500 with the reason) rather than pretending to verify.

**Can I use `express.text()` on the webhook route?**
It works for valid UTF-8, which the site sends, but `express.raw()` is the safe choice.

**Why does the Fastify plugin say "not wrapped in fastify-plugin"?**
Its raw-body parser must stay inside its own encapsulated context. Wrapped, the parser would replace the JSON parser of
your whole app.

**Does the NestJS adapter need `@nestjs/*` packages?**
No; it works with the objects Nest passes. Your Nest app needs `rawBody: true` for the webhook.

**Can the webhook route run on several instances?**
Yes. Each instance verifies independently. Duplicate detection is per instance, which is fine for purges.

**Does the package call my CDN?**
No. You call it in `invalidate`.

**What does `invalidate` receive for a `ping`?**
Nothing: a ping has no tags, so `invalidate` is not called (`onEvent` is).

**Can I change the cookie name of previews?**
Yes: `cookieName` on both preview routes and `previewCookie` in `cacheTagHeaders`.

**Why is my preview page not cached at all?**
By design: a page with the preview cookie is `private, no-store`.

**Is Express 4 supported?**
Yes; the handlers use only what Express 4 and 5 share. CI runs Express 5.

**Is it free?**
MIT, GNU LGPL v2.1 or later, or GNU GPL v2.0 or later, at your choice (see [LICENSING.md](../LICENSING.md)).
