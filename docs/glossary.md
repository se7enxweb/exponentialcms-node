# Glossary

**What this is.** The terms these documents use, each with one meaning. The same glossary is in every
`@exponentialcms/*` package, so a word means the same thing in all of them. **When to use it.** Whenever a word in
another page could mean two things.

Quick example of the terms in one sentence: *an anonymous **query** in the **siteaccess** `site` reads the **content
object** at the **location** with the **URL alias** `about`, and the answer's **cache tags** (`c58 l60`) let a
**webhook** purge it when an editor **publishes** a new **version**.*

| Term | Meaning |
|---|---|
| **adapter** | one subpath of `@exponentialcms/node` for one framework: `/express`, `/fastify`, `/hono`, `/nestjs` |
| **body parser** | framework middleware that reads and decodes a request body (`express.json()`); it consumes the raw bytes |
| **encapsulated context** | Fastify's scope of a plugin: parsers and routes registered inside it do not leak to the app |
| **raw body** | the request body as the exact bytes received, before any parsing; what a webhook signature covers |
| **structural type** | a TypeScript type that matches by shape (`IncomingMessageLike`), so no framework has to be imported |
| **trust proxy** | believing `X-Forwarded-*` headers from a proxy you control; decides `https` and so the `Secure` cookie flag |
| **Web Request / Response** | the standard `Request`/`Response` of `fetch`, which the handlers of `@exponentialcms/client` take and return |
| **alias (image)** | a named size of an image (`small`, `medium`, `large`), made by the server from the original; `variations(aliases:)` asks for several |
| **allowPartial** | a request option of `@exponentialcms/client`: return data together with errors instead of throwing |
| **anonymous** | the user a request without credentials runs as; reads what the role *Anonymous* allows |
| **API key** (personal) | `expk_<id>_<secret>`, made on My account > API access, with scopes; for servers and build steps, never browsers |
| **at least once** | the delivery promise of webhooks: an event may arrive twice; de-duplicate by `X-Exponential-Delivery` |
| **attribute** | a field of a content class (`title`, `image`); "field" in GraphQL terms |
| **cache state** | `X-GraphQL-Cache`: `HIT`, `MISS` or `BYPASS` of the server's response cache |
| **cache tag** | a purge name of something an answer shows (`c312`, `l868`, `pl556`, `ez-all`), sent in `X-Exponential-Cache-Tags` |
| **CDN tag header** | the header a CDN purges by: `Cache-Tag` (Cloudflare), `Surrogate-Key` (Fastly), `Netlify-Cache-Tag`, `Edge-Cache-Tag` (Akamai) |
| **class identifier** | the machine name of a content class (`ng_article`, `folder`) |
| **client** | an `ExponentialClient`: one site and siteaccess, with its credentials and options |
| **codegen** | `@exponentialcms/codegen`: generates TypeScript types from the classes of a siteaccess |
| **content class** | the definition of a kind of content: its attributes and their datatypes; one GraphQL type each |
| **content object** | one piece of content of one class, with an `id` and a `remoteId` |
| **ContentEvent** | one event of the journal as webhooks and subscriptions deliver it |
| **cursor** | an opaque position in a list (`first`/`after` pagination) |
| **datatype** | the kind of value of an attribute (`ezstring`, `ezimage`, `ezxmltext` ...) |
| **delivery** | one webhook request for one event to one end point; keeps its id over retries |
| **draft** | an unpublished version |
| **edge runtime** | a JavaScript runtime close to the visitor without Node APIs: Cloudflare Workers, Vercel and Netlify edge functions, Deno Deploy |
| **end point** | `/api/graphql` of a site (and `/api/graphql/subscribe` for subscriptions); also a configured webhook receiver |
| **event journal** | the server's log of content changes that feeds webhooks and subscriptions |
| **event kind** | the `event` of a ContentEvent: `publish`, `update`, `trash`, `delete`, `move`, `hide`, `reveal`, `mutation`, `clear`, `ping`, or a package kind with a dot |
| **FieldInput** | the input of a field in a mutation: `identifier`, `value` (string format) or `upload`, optional `format` |
| **introspection** | reading the schema; allowed for signed-in requests by default |
| **language code** | an Exponential locale such as `eng-US`, `ger-DE`, `fre-FR` |
| **location** / **node** | a place of a content object in the tree; has a `nodeId`, a parent and a URL alias |
| **main location** | the one location of an object that is its primary place |
| **middleware** | hooks of the client around each request: `onRequest`, `onResponse`, `onError` |
| **mock** | a fetch function that answers like the server, for tests and the examples (`examples/_mock`) |
| **mutation** | a GraphQL operation that changes content; `POST` only, never retried by default |
| **naming style** | how the schema names types and fields: `identifier`, `pascal` or `map` |
| **OAuth token** | a bearer token issued to a user by the REST interface's OAuth flow |
| **package kind** | an event kind declared by a package (`shop.order.paid`), always with a dot |
| **persisted query** | a query stored on the server and called by name or SHA-256 |
| **policy** | a right of a role (`content/read`, `content/edit` ...), possibly limited |
| **preview token** | a short-lived signed token to read one draft version (`createPreviewToken`, `preview(token:)`) |
| **public read key** | the one key a browser may carry: read-only, named siteaccesses, own rate limit |
| **publish** | make a version the current one; emits `publish` (first) or `update` (later) |
| **remote id** | a stable external id of an object or location |
| **request id** | `X-Request-Id`, 16 hexadecimal digits, the key to the server's logs |
| **request shield** | a server-side guard that may answer with a browser check (`Request-Shield-Challenge`) |
| **response cache** | the server's cache of persisted query answers |
| **revalidation** | purging cached answers when content changes |
| **rich text** | an `ezxmltext` field; `RichText` in GraphQL (`html`, `text`, `xml`) |
| **schema hash** | `X-GraphQL-Schema`, 12 hexadecimal digits; changes when classes or naming change |
| **scope** | what a key may do: `graphql:read`, `graphql:write`, REST scopes |
| **section** | a group of content for policies and design |
| **siteaccess** | one configuration of the installation (a site, a language, the administration); chosen by host, path or `X-Siteaccess` |
| **SSE** | Server-Sent Events, `text/event-stream`; how subscriptions are delivered |
| **SSG** / **SSR** | static site generation (pages built ahead of time) / server-side rendering (pages built per request) |
| **string format** | the text form of a field value for writing (the CSV import format) |
| **subscription** | a GraphQL operation that streams events |
| **TypedDocument** | a query string that carries its answer and variable types (`gql<Data, Variables>`) |
| **URL alias** | the readable path of a location (`about/company`) |
| **version** | one edit of a content object; numbered from 1 |
| **webhook** | a signed `POST` from the server to a URL for each event |
