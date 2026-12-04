# Exponential background: what this package talks to

**What this is.** Everything about the Exponential server that `@exponentialcms/node` depends on, in one page: the GraphQL end
point, keys and policies, siteaccesses, the content model, datatypes, cache tags, the event journal and webhooks.
**When to read it.** Before your first real request, and whenever an answer from the server surprises you. This page
is repeated in every `@exponentialcms/*` package on purpose, so each package's documentation stands on its own.

Quick example, the shortest request that proves a site answers (no SDK needed):

```bash
curl -s https://www.example.com/api/graphql \
     -H 'Content-Type: application/json' \
     -d '{"query": "{ siteaccess { name languages schemaHash } }"}'
```

```json
{"data":{"siteaccess":{"name":"site","languages":["eng-US"],"schemaHash":"50c68965a5da"}},"extensions":{"requestId":"40b27114794d909f","schemaHash":"50c68965a5da"}}
```

If this answers `404` with `DISABLED`, the API is off in that siteaccess: see [Switching the API on](#switching-the-api-on).

## Contents

- [Exponential in one paragraph](#exponential-in-one-paragraph)
- [The GraphQL end point](#the-graphql-end-point)
- [Switching the API on](#switching-the-api-on)
- [Siteaccesses](#siteaccesses)
- [Signing in: anonymous, keys, tokens](#signing-in-anonymous-keys-tokens)
- [Policies: what a user may read and change](#policies-what-a-user-may-read-and-change)
- [The content model](#the-content-model)
- [Datatypes and their GraphQL types](#datatypes-and-their-graphql-types)
- [Naming styles](#naming-styles)
- [Lists and pagination](#lists-and-pagination)
- [Languages](#languages)
- [Mutations](#mutations)
- [Persisted queries](#persisted-queries)
- [Cache tags](#cache-tags)
- [The event journal](#the-event-journal)
- [Webhooks](#webhooks)
- [Subscriptions](#subscriptions)
- [Limits](#limits)
- [Error codes](#error-codes)
- [CORS for browsers on another host](#cors-for-browsers-on-another-host)
- [The request shield](#the-request-shield)
- [Server settings that matter to a client](#server-settings-that-matter-to-a-client)

## Exponential in one paragraph

Exponential is a maintained PHP content management system (the line that started as eZ Publish). Editors work in its
administration; the content lives in a database as **content objects** of **content classes**, placed in a tree of
**locations** (nodes). One installation can serve several sites and languages through **siteaccesses**. Since
version 6.0 the kernel has a **GraphQL API** at `/api/graphql`, built from the content classes of each siteaccess,
with mutations, persisted queries, cache tags, webhooks and subscriptions. The `@exponentialcms/*` TypeScript
packages are clients of that API.

## The GraphQL end point

| | |
|---|---|
| Address | `https://<host>/api/graphql` (`/api/graphql/` is the same end point) |
| Subscriptions | `https://<host>/api/graphql/subscribe` (Server-Sent Events; WebSocket on Velocity) |
| Methods | `POST` with `application/json` (the usual way), `POST` with `application/graphql`, a form `POST`, or `GET` with `query`, `variables`, `operationName` in the address |
| Answer | JSON in UTF-8: `data`, `errors` (when there are any), `extensions` (`requestId`, `schemaHash`) |
| Longest query | 100 000 bytes (`MaxQueryLength`) |

| Status | When | Body |
|---|---|---|
| 200 | the query ran, errors of the query included | `data`, `errors`, `extensions` |
| 400 | the request cannot be read (not JSON, `variables` not an object) | `errors` with `BAD_USER_INPUT` |
| 404 | the API is switched off in this siteaccess | `errors` with `DISABLED` |
| 429 | over a rate limit, or a subscription limit, or the request shield's budget | `errors` with `RATE_LIMITED` or `SUBSCRIPTION_LIMIT`, header `Retry-After` |
| 503 | the GraphQL library is not installed on the server | `errors` with `INTERNAL` |

Headers of every answer that a client reads:

| Header | Meaning |
|---|---|
| `X-Request-Id` | 16 hexadecimal digits, new for every request, repeated in every error: quote it when you report a problem |
| `X-GraphQL-Schema` | the schema hash (12 hexadecimal digits); it changes when a class, an attribute or the naming changes |
| `X-Exponential-Cache-Tags` | the purge tags of what the answer shows (see [Cache tags](#cache-tags)) |
| `X-GraphQL-Cache` | `HIT`, `MISS` or `BYPASS`: the server's response cache (persisted queries) |
| `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` | the rate limit of the caller |
| `ETag` | a matching `If-None-Match` gets `304 Not Modified` |
| `Cache-Control` | `private, no-store` for ad-hoc answers; `public, max-age=0, must-revalidate` for a cached anonymous persisted answer |

## Switching the API on

The API is off until an administrator switches it on, per siteaccess. One command does it; without `--apply` it only
shows what it would change:

```bash
./console exp:graphql:enable --siteaccess=site --origin=https://www.example.com --key-for=frontend
./console exp:graphql:enable --siteaccess=site --origin=https://www.example.com --key-for=frontend --apply
./console exp:graphql:status --siteaccess=site
```

It checks that the schema builds, sets `Enabled=enabled` and `SiteAccessList[]=site` in
`settings/override/graphql.ini.append.php`, allows the browser origin (CORS), makes a personal API key with the scope
`graphql:read` for the user `frontend` (shown once), and clears the INI cache. Setup > GraphQL in the administration
has the same switches. For a read-only public siteaccess add `MutationsEnabled=disabled`.

## Siteaccesses

A **siteaccess** is one configuration of the installation: a site, a language variant, the administration. It decides
the root node of the content tree, the languages, the addresses in answers, and whether the API answers at all.

A request reaches a siteaccess by its host, its path, or the header `X-Siteaccess`. A client that talks to one host
serving several siteaccesses names the one it wants with `X-Siteaccess` (the `siteaccess` option of
`@exponentialcms/client`). A CORS preflight (`OPTIONS`) carries no custom header, so the siteaccess of the host
answers it: give the API a host per siteaccess, or give the API host's siteaccess the CORS settings of every front
end.

```graphql
{ siteaccess { name languages rootNodeId schemaHash } currentUser { id anonymous signedInBy } }
```

## Signing in: anonymous, keys, tokens

| The request carries | It runs as | `currentUser.signedInBy` |
|---|---|---|
| nothing | the anonymous user of the siteaccess | `anonymous` |
| `Authorization: Bearer <OAuth token>` | the user the token was issued to | `token` |
| `Authorization: Bearer expk_...` (a personal API key) | the owner of the key | `apikey` |
| the session cookie, at the playground's session end point | the signed-in user of the browser | `session` |
| `./console exp:graphql:query --as=<login>` | that user | `console` |

- **Anonymous is a real user.** It reads what the role *Anonymous* allows in that siteaccess, limited by
  `RateLimitAnonymous` per IP address. This is the normal path for public pages, in a browser or on a server.
- **Personal API keys** (`expk_<id>_<secret>`) are made on My account > API access, shown once, and carry
  **scopes**: `graphql:read` for queries, `graphql:write` (with `graphql:read`) for mutations. A key reads with its
  owner's policies. A key can be limited to some siteaccesses. **Never put a personal key into code that runs in a
  browser**: anybody can read it there.
- **Public read keys** (`exp:graphql:keys --create --public --scope=graphql:read --key-siteaccess=site`) are the one
  kind of key a page may carry: read-only scope, named siteaccesses, an owner whose roles only read, and a rate limit
  of their own (`RateLimitPublicKey`).
- **OAuth tokens** come from the REST interface's OAuth flow, for visitors who sign in to a front end with their own
  account.
- Credentials go in the `Authorization` header only. A key in the address is refused. A wrong or expired credential is
  refused (`401`); it never falls back to anonymous.

## Policies: what a user may read and change

Every request runs as a user, and every content object, location and relation is read through that user's
**policies** (the roles assigned to the user or its groups, possibly limited by subtree, section, class or state):

- Content the user may not read is `null` in a single field and left out of lists and relation lists, exactly as the
  site's own templates leave it out. `totalCount` counts what the user may read.
- A mutation checks the policy it needs on the content it changes: `content/create` below the parent,
  `content/edit` of the object, `content/remove`, `content/hide`, `section/assign`, `state/assign` and so on. Content
  the user may not read answers `NOT_FOUND`; content the user may read but not change answers `FORBIDDEN`.
- Classes and fields outside the schema cannot be read by anybody: `ExcludedClassList[]` keeps user accounts and
  settings classes out by default, `HiddenFieldList[]` and `HiddenDatatypeList[]` hide fields and datatypes (logins,
  e-mail addresses and password hashes are never in the schema).

## The content model

| Term | What it is | In GraphQL |
|---|---|---|
| **content class** | the definition of a kind of content (`ng_article`, `folder`, `image`): its attributes and their datatypes | one object type per class, implementing the interface `Content` |
| **content object** | one piece of content, of one class, with an id and a remote id | a value of that type: `id`, `remoteId`, `name`, `classIdentifier` ... |
| **attribute** / **field** | one field of a class (`title`, `body`, `image`), of one datatype | one field of the type |
| **version** | every edit makes a new version; one is published, others are drafts or archived | `content(id:, version:)`, `preview(token:)` |
| **translation** | the fields of a version in one language (`eng-US`, `ger-DE`) | `language`, `languages`, `mainLanguage` |
| **location** (**node**) | a place of the object in the content tree; an object can have several, one is the main location | `Location`: `id`, `parentId`, `depth`, `pathString`, `hidden`, `urlAlias`, `url` |
| **URL alias** | the readable address of a location (`about/company`) | `node(urlAlias:)`, `urlAlias`, `url` |
| **remote id** | a stable external id of an object or a location, for imports and links | `node(remoteId:)`, `content(remoteId:)` |
| **section** | a group of content for policies and design (`Standard`, `Media`) | `sectionId` |
| **object state** | a state in a group (`review/approved`), for workflows and policies | `setObjectStates` mutation |

The interface `Content` has the fields every content has: `id`, `remoteId`, `name`, `classIdentifier`, `className`,
`published`, `modified` (ISO 8601), `language`, `languages`, `mainLanguage`, `ownerId`, `ownerName`, `sectionId`,
`url`, `urlAlias`, `location`, `mainLocation`, `locations`, `parent` and `children`. The type of a class adds one field
per attribute. Read the fields of a class with an inline fragment:

```graphql
{
  node(urlAlias: "fitness/ten-minutes-of-mobility") {
    name
    ... on ng_article { title intro { html } image { alt variations(aliases: ["medium"]) { url width height } } }
  }
}
```

Root queries: `node`, `content`, `children`, `search`, `tag`/`tags` (with eztags), `layout` (with Exponential
Layouts), `preview`, `currentUser`, `siteaccess`, `translations` and, where introspection is allowed,
`contentClasses` (the class definitions for code generators).

## Datatypes and their GraphQL types

| Datatype | GraphQL type |
|---|---|
| `ezstring`, `eztext`, `ezemail`, `ezisbn`, `ezidentifier` | `String` |
| `ezinteger` / `ezfloat` / `ezboolean` | `Int` / `Float` / `Boolean` |
| `ezdate` / `ezdatetime` / `eztime` | `String`: `2026-10-29` / ISO 8601 / `13:45:00` |
| `ezxmltext` | `RichText`: `html`, `text`, `xml`, `excerpt(length:)` |
| `ezimage` | `Image`: `url(alias:)`, `width`, `height`, `mimeType`, `alt`, `variations(aliases:)` |
| `ezbinaryfile`, `ezmedia` | `BinaryFile`: `fileName`, `mimeType`, `size`, `url` |
| `ezprice` | `Price`: `price`, `incVat`, `exVat`, `vatPercent` |
| `ezurl` | `Link`: `url`, `text` |
| `ezselection` | `[SelectionOption!]!`: `id`, `name` |
| `ezcountry` | `[Country!]!`: `code`, `name` |
| `ezkeyword` | `[String!]!` |
| `ezauthor` | `[Author!]!`: `name` |
| `ezmatrix` | `Matrix`: `columns`, `rows` |
| `ezobjectrelation` / `ezobjectrelationlist` | `Content` / `[Content!]!` |
| `ezgmaplocation` | `GeoLocation`: `latitude`, `longitude`, `address` |
| `ezsrrating` | `Rating`: `average`, `count` |
| `xrowmetadata` | `Metadata`: `title`, `description`, `keywords`, `priority`, `change`, `sitemapUse`, `canonicalUrl` |
| `ngenhancedlink` | `EnhancedLink`: `type`, `url`, `label`, `target`, `suffix`, `rel`, `content` |
| `eztags` | `[Tag!]!` |
| every other datatype | `String`: the datatype's text form (`mapped: false` in `contentClasses`) |

When **writing** a field (mutations), every datatype takes the **string format** of the CSV import and
`fromString()`: a text line as it is, an integer as digits, a date as a Unix time, a selection as option names
separated by `|`, a relation list as object ids separated by `-`. Rich text also takes `format: TEXT` or
`format: HTML`. Files are never values: they are sent as multipart uploads.

## Naming styles

`graphql.ini [GraphQLSettings] NamingStyle` decides the names of types and fields:

| Style | Class `ng_article`, attribute `short_title` |
|---|---|
| `identifier` (default) | type `ng_article`, field `short_title` |
| `pascal` | type `NgArticle`, field `shortTitle` |
| `map` | as `identifier`, with `[GraphQLNaming] TypeNames[]` and `FieldNames[]` overrides |

In every style an attribute named like a field of `Content` gets the suffix `_field` (`name` becomes `name_field`), a
class named like a schema type gets the suffix `Content` (`image` becomes `ImageContent` in `pascal`), and clashes
get `_2`, `_3`. Choose the style before clients depend on it: queries name the types and fields.

## Lists and pagination

`children` (of the root, of a content, of a location) and `search` take `classes`, `sortField`, `sortOrder`, `depth`,
and either `limit`/`offset` or `first`/`after` (cursors; they win when both are given). Without either a list returns
`DefaultListLimit` items (25); more than `MaxListLimit` (100) is lowered to it. `totalCount` costs one count query and
runs only when asked for. A cursor stays valid while the list does not change; a cursor the API did not give is
refused with `BAD_USER_INPUT`.

## Languages

Content is read in the first language of the siteaccess that the object has. The argument `language` on `node`,
`content`, `children` and `search` asks for another; when the object has no such translation, the siteaccess's choice
is used and `language` in the answer says which one was read. `translations { code name }` lists the languages of the
installation. Error **messages** follow the `Accept-Language` header; the error **codes** never change with the
language.

## Mutations

Mutations are on together with the API (`MutationsEnabled=enabled`); a read-only siteaccess switches them off. They
are `POST` only, refused for anonymous requests (unless `AnonymousMutations=enabled`), need `graphql:write` on a key,
check the user's policies, run the kernel's own operations (so workflows run, and an approval workflow answers
`PENDING`), and are recorded in the audit log.

| Mutation | Does |
|---|---|
| `createContent(parentId, classIdentifier, fields, language, remoteId, publish)` | creates and publishes content (or leaves a draft) |
| `updateContent(id, fields, language, publish)` | writes the given fields into a new version |
| `translateContent(id, language, fields, publish)` | adds a translation |
| `publishDraft(id, version)` | publishes a draft |
| `deleteContent(id \| nodeId, trash)` | removes a location or an object, to the trash by default |
| `moveContent(nodeId, newParentId)`, `addLocation(id, parentId)` | moves a location, adds one |
| `hideContent(nodeId)`, `revealContent(nodeId)` | hides or reveals a subtree |
| `assignSection(nodeId, sectionId, scope)`, `setObjectStates(id, states)` | sections and object states |
| `restoreContent(id, parentId)` | restores from the trash |
| `uploadImage(...)`, `uploadFromUrl(...)` | creates an image from an uploaded file or an allowed `https` address |
| `createPreviewToken(id, version, language, ttl)` | a short-lived token to read a draft with `preview(token:)` |

Each answers a `ContentPayload`: `status` (`PUBLISHED`, `DRAFT`, `PENDING`, `CANCELLED`, `DONE`, `TRASHED`,
`DELETED`), `contentId`, `nodeId`, `version`, `content`.

## Persisted queries

A persisted query is stored on the server (`./console exp:graphql:persist <dir> --apply`, or shipped in a directory
of `PersistedQueryDirectoryList[]`) and called by its name or SHA-256: `GET /api/graphql?id=articles`. Only persisted
queries are kept in the server's response cache, and an anonymous `GET` of one is answered before the CMS even
starts (about 1 ms). `PersistedQueriesOnly=anonymous` makes anonymous visitors unable to run anything else. Apollo's
automatic persisted queries (`extensions.persistedQuery.sha256Hash`) work too.

## Cache tags

Every answer of a query names the purge tags of what it shows, in `X-Exponential-Cache-Tags` (on by default,
`CacheTags=enabled`), with the names of Exponential's HTTP cache:

| Tag | Named for |
|---|---|
| `ez-all` | every answer |
| `c<object>` | a content object of the answer |
| `ct<class>` | its class |
| `s<section>` | its section |
| `l<node>` | the location it was reached by |
| `pl<node>` | its parent; also a list below that location (`children`) |
| `p<node>` | every node of its path (the subtree tags); also lists with `depth` above 1 |
| `dq` | a `search` or the content of a tag: what it finds can change with any content |

```http
X-Exponential-Cache-Tags: ez-all c58 ct16 s1 l60 pl2 p2 p60 pl60 c312 l868 pl556 p556 p868
```

An answer with more than 500 tags names `ez-all` only; a mutation names none. A client tags its own cache with them
and purges by the events of webhooks and subscriptions: an event names the object (`c<objectId>`), its nodes
(`l<nodeId>`) and their parents (`pl<parentNodeId>`).

## The event journal

Wherever content changes (the administration, a mutation, a console command, a cronjob, an import), the kernel writes
one JSON line per event to the **event journal** (`var/<site>/graphql/events/`), after the transaction:

| Kind | When | SDK name |
|---|---|---|
| `publish` | the first version of an object is published | `content.published` |
| `update` | a later version is published | `content.published` |
| `trash` | an object goes to the trash | `node.deleted` |
| `delete` | an object is removed for good | `node.deleted` |
| `move` | a location moves to another parent | `node.moved` |
| `hide` / `reveal` | a location is hidden / revealed | `node.hidden` / `node.revealed` |
| `mutation` | a GraphQL mutation succeeded | `content.mutated` |
| `clear` | the content caches were cleared as a whole | `cache.cleared` |
| `ping` | a webhook test | `webhook.ping` |

An event carries `id`, `event`, `time`, `objectId`, `remoteId`, `version`, `classIdentifier`, `name`, `language`,
`languages`, `nodeIds`, `mainNodeId`, `parentNodeIds`, `oldParentNodeId`, `newParentNodeId`, `mutation`,
`migration` and, for kinds of packages (`shop.order.paid`, always with a dot), `data`. The journal is written only
while the API is on and somebody listens; it keeps the newest `JournalKeep` (3) files of `JournalMaxBytes` (5 MB).

## Webhooks

A webhook is a signed `POST` the installation sends to a URL for each event an end point wants:

```bash
./console exp:graphql:webhooks --add=front --url=https://front.example.com/api/revalidate \
    --events=publish,update,move,hide,reveal,trash,delete,clear --apply
./console exp:graphql:webhooks --test=front --apply    # a ping, now
./console exp:graphql:webhooks --log --limit=50        # the delivery log
```

| Header | |
|---|---|
| `X-Exponential-Webhook` | the end point's name |
| `X-Exponential-Event` | the kind (`publish`, `shop.order.paid` ...) |
| `X-Exponential-Event-Id` | the event's id, the same for every end point |
| `X-Exponential-Delivery` | the delivery's id, the same over its retries: de-duplicate by it |
| `X-Exponential-Timestamp` | epoch seconds |
| `X-Exponential-Signature` | `sha256=<hex>`: HMAC-SHA-256 of `<timestamp>.<body>` with the end point's secret |

The body (`Payload=event`) is `{"data":{"contentEvent":{...}},"extensions":{"schema":"exp-graphql-webhook/1",
"webhook":"front","delivery":"...","attempt":1}}`. Delivery is **at least once**: a non-2xx answer or a timeout is
retried after 30 s, doubling up to an hour, at most 8 times. Redirects are not followed. The signing secret is shown
once and kept in the server's secret store. A receiver must verify the signature over the raw body, refuse a
timestamp more than 300 seconds away, and de-duplicate by the delivery id.

## Subscriptions

`subscription { ... }` sent to `/api/graphql/subscribe` opens a Server-Sent Events stream (graphql-sse, distinct
connections; a WebSocket with `graphql-transport-ws` on Velocity). Fields: `contentEvents(events:, classes:,
parentId:, subtreeId:)`, `contentPublished`, `contentUpdated`, `contentDeleted`, `contentMoved`, `contentHidden`.
Every event is checked against the subscriber's policies when it happens. Anonymous subscriptions are off by default.
A stream ends after `SubscriptionMaxDuration` (280 s); a client reconnects with `Last-Event-ID` and gets what it
missed while the journal still has it. A comment (`: heartbeat`) comes every 15 s.

## Limits

| Setting | Default | What happens past it |
|---|---|---|
| `MaxDepth` | 12 | `DEPTH_LIMIT` |
| `MaxComplexity` | 1000 (each field 1, a list counts its `limit`/`first` times its fields) | `COMPLEXITY_LIMIT` |
| `DefaultListLimit` / `MaxListLimit` | 25 / 100 | a larger page is lowered |
| `MaxQueryLength` | 100 000 bytes | `BAD_USER_INPUT` |
| `RateLimit` (signed in, per key) | 600 per 60 s | `429`, `RATE_LIMITED`, `Retry-After` |
| `RateLimitAnonymous` (per IP) | 120 per 60 s | as above |
| `RateLimitPublicKey` | 3000 per 60 s | as above |
| `MaxSubscriptions` / per user / per address | 200 / 5 / 10 | `429`, `SUBSCRIPTION_LIMIT` |
| `MaxUploadSize` | 32 MiB | the file is refused |
| `PreviewTokenTtl` | 3600 s | the token is refused (`FORBIDDEN`) |

## Error codes

Errors follow the GraphQL specification with `extensions.code` and `extensions.requestId`. **The codes are a stable
contract**: once released, a code keeps its name and meaning; new codes are only added.

| Code | Meaning |
|---|---|
| `PARSE` | not valid GraphQL syntax |
| `VALIDATION` | does not fit the schema (unknown field, wrong argument type) |
| `BAD_USER_INPUT` | a wrong argument, a foreign cursor, an unknown image alias, an unreadable request |
| `DEPTH_LIMIT` / `COMPLEXITY_LIMIT` | over `MaxDepth` / `MaxComplexity` |
| `INTROSPECTION_DISABLED` | the request may not read the schema |
| `DISABLED` | the API is off in this siteaccess (404), or a mutation where mutations are off |
| `FORBIDDEN` | a mutation the request may not send, a change the policies do not allow, a bad preview token |
| `NOT_FOUND` | a mutation on content that is not there or not readable |
| `INTERNAL` | an error of the server's code (details only in its log) |
| `PERSISTED_QUERY_NOT_FOUND` / `_NOT_SUPPORTED` / `_REQUIRED` | persisted query problems |
| `RATE_LIMITED` | over the rate limit (429) |
| `SUBSCRIPTION_LIMIT` | too many open subscriptions (429) |

## CORS for browsers on another host

A browser on another origin may call the API only when the siteaccess allows it, in
`settings/siteaccess/<siteaccess>/rest.ini.append.php`:

```ini
[CorsSettings]
Cors=enabled
AllowedOrigins[]
AllowedOrigins[]=https://www.example.com
ExposedHeaders[]
ExposedHeaders[]=X-Exponential-Cache-Tags
ExposedHeaders[]=X-GraphQL-Schema
ExposedHeaders[]=X-GraphQL-Cache
ExposedHeaders[]=X-Request-Id
ExposedHeaders[]=ETag
ExposedHeaders[]=X-RateLimit-Limit
ExposedHeaders[]=X-RateLimit-Remaining
ExposedHeaders[]=X-RateLimit-Reset
ExposedHeaders[]=Retry-After
```

Without `ExposedHeaders[]`, a script in a browser sees none of these headers: cache tags, schema hash and request id
come back empty. Origins are exact; never `*` with credentials.

## The request shield

Many installations run the **request shield**, which can answer suspicious traffic with a browser check (a `429` with
the header `Request-Shield-Challenge`). A program cannot pass that check. Exempt the API from it
(`challenge-exempt /api/**`) or send a key that the shield's rules trust. `@exponentialcms/client` reports the check
as `ExponentialShieldChallengeError` and never retries it.

## Server settings that matter to a client

All in `graphql.ini [GraphQLSettings]` unless noted; per siteaccess in `settings/siteaccess/<name>/`, or for all in
`settings/override/`. Clear the INI cache after a change (`php bin/php/ezcache.php --clear-tag=ini`).

| Setting | Default | |
|---|---|---|
| `Enabled`, `SiteAccessList[]` | disabled | which siteaccesses answer |
| `MutationsEnabled` | enabled | `disabled` makes a siteaccess read-only |
| `AnonymousMutations` | disabled | mutations without credentials |
| `Introspection` | `signed-in` | who may read the schema (`enabled`, `disabled`) |
| `NamingStyle` | `identifier` | `pascal`, `map` |
| `PersistedQueries`, `PersistedQueriesOnly` | enabled, disabled | `anonymous` or `enabled` to allow only persisted queries |
| `ResponseCache`, `ResponseCacheTtl` | enabled, 86400 | the server's cache of persisted answers |
| `CacheTags` | enabled | `X-Exponential-Cache-Tags` |
| `Subscriptions`, `AnonymousSubscriptions` | enabled, disabled | |
| `ClassList[]`, `ExcludedClassList[]`, `HiddenFieldList[]`, `HiddenDatatypeList[]` | | what the schema shows |
| `rest.ini [CorsSettings]` | off | browser origins and exposed headers |

The full server documentation is `doc/eng-us/features/6.0/graphql.md` in the
[Exponential repository](https://github.com/se7enxweb/exponential).
