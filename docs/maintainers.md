# Maintainer guide

**What this is.** How `@exponentialcms/node` is built, tested, documented and released: architecture, the build, CI,
how to add a framework, a route or an option, how it follows the client and the server, and the release checklist.
**When to use it.** Before your first pull request and before every release.

Quick example, the full local check CI runs:

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build && npm run check:cjs && npm run docs:check && npm run examples && npm pack --dry-run
```

## Architecture

```text
src/
  index.ts     the root entry: re-exports node.ts and tags.ts
  node.ts      raw bodies, toWebRequest, sendWebResponse, limits, the three errors
  tags.ts      applyNodeCacheTags, hasPreviewCookie, tagHeaderName (client cache rules on Node responses)
  express.ts   @exponentialcms/node/express
  fastify.ts   @exponentialcms/node/fastify
  hono.ts      @exponentialcms/node/hono
  nestjs.ts    @exponentialcms/node/nestjs
test/          node:test suites per file; types.test.ts checks the structural types against real framework types
examples/      runnable examples on real Express 5, Fastify 5 and Hono servers; _mock/ holds the mock site and helpers
scripts/       build, CommonJS check, tests, docs and examples tooling
docs/          these pages; api-reference.md is generated
```

Design rules:

- **Nothing of a framework is imported** by `src/`. Types are structural (`ExpressRequestLike` ...);
  `test/types.test.ts` proves the real types fit. Frameworks are dev dependencies for tests and examples only.
- **The client does the protocol.** Signatures, the receiver, previews and cache rules are
  `@exponentialcms/client`'s; this package only moves bytes and headers between Node and Web objects. A rule changes in
  the client, not here.
- **Raw bytes or nothing.** No code path verifies a re-serialized body.
- **Fail at start-up.** Options are validated when a handler is built.
- **Never more public.** Cache helpers may only make answers more private.

## Build

| Script | Does |
|---|---|
| `npm run build` | ESM (`tsconfig.esm.json`) and CommonJS (`tsconfig.cjs.json`) builds of every entry into `dist/` |
| `npm run check:cjs` | `require()`s every entry by the package's own name (after the build) |
| `npm run typecheck`, `npm run lint`, `npm test` | as usual; tests run against `node:http` servers |
| `npm run docs:api` | regenerates `docs/api-reference.md` from the TSDoc of every entry of `exports` |
| `npm run docs:check` | fails on a stale reference or an export without TSDoc or `@example`; type-checks every code block of the README, docs and example READMEs against the built package |
| `npm run examples` | compiles and runs every example |

Run builds niced on shared hosts: `nice -n 15 npm run build`.

## CI

`.github/workflows/ci.yml`, job `check` on Node 20, 22 and 24, on pushes to `main`, pull requests and manual runs:
`npm ci`, lint, typecheck, test, build, `check:cjs`, `docs:check`, `examples`, `npm pack --dry-run`.

## Documentation rules

- Every export of every entry has a TSDoc summary and an `@example` with a ` ```ts ` block. In examples, a line
  starting with a decorator (`@Controller`) and any `@Req()` inside a line must be written `\@` (TypeScript's JSDoc
  parser would take it for a tag); the generator unescapes it.
- `docs/api-reference.md` is generated; never edit it by hand.
- Code blocks may use the ambient names of `scripts/doc-globals.d.ts` (`client`, `request`, `PAGE`, `cdn`,
  `render`); NestJS names come from the stubs in `scripts/doc-stubs.d.ts`.
- Every page opens with **What this is / When to use it** and a quick example; terms follow
  [glossary.md](glossary.md); the product is "Exponential".
- A feature gets: TSDoc, a row in [configuration.md](configuration.md), a section in its framework page, an
  example with assertions, and a `CHANGELOG.md` line.

## Adding a framework

1. `src/<framework>.ts`: structural types of what you read and write; handlers built from `createWebhookReceiver`,
   `createPreviewHandler`, `createPreviewExitHandler` and `webhookResponse` of the client, `rawBodyOf`/`toWebRequest`/
   `sendWebResponse` (Node frameworks) or the Web Request directly (Web frameworks); `cacheTagHeaders` built on
   `applyNodeCacheTags` (Node responses) or `applyCacheTags` (Web `Headers`).
2. Add `./<framework>` to `exports` (both conditions, with types) and to `typesVersions`.
3. A test file on a real server; a structural-type test against the framework's real types if it ships them.
4. Docs: a deep-dive page, rows in the tables of [installation.md](installation.md), [configuration.md](configuration.md),
   [errors-and-retries.md](errors-and-retries.md) and [caching.md](caching.md); examples.

## Adding a route or an option

Routes come from the client's handlers. A new handler in `@exponentialcms/client` (for example a new preview
variant) gets one wrapper per adapter here, in the same release, with the same option names.

## Following the client and the server

- `@exponentialcms/client` is a peer (`^1.0.0`) and a dev dependency pinned to a commit. Raise the commit when the
  client changes a rule this package relies on, and run the full check.
- The server's webhook format, headers and event kinds are the client's concern. This package has no generated code
  and nothing to regenerate from a schema; when the server's GraphQL schema changes, nothing here changes. Update the
  shared [exponential-background.md](exponential-background.md) in every `@exponentialcms/*` package.

## Release checklist

Releases are made by a maintainer by hand. **A published version is permanent**: never moved, replaced or withdrawn,
on npm or as a tag; a mistake is fixed by the next version.

1. Choose the version by [upgrading.md](upgrading.md); check existing ones first:
   `git fetch --tags && git tag -l 'v*' --sort=version:refname | tail -5`, `npm view @exponentialcms/node versions`.
2. Replace the dev dependency's GitHub commit of `@exponentialcms/client` by the released range, and set the peer range.
3. Update `version` and the `CHANGELOG.md` heading in one commit.
4. On a clean checkout: `npm ci` and the full check; CI green on `main`.
5. `npm pack` and inspect: `dist/` with every entry, `src/`, `docs/`, `README.md`, `LICENSE`, `CHANGELOG.md`.
6. Tag `v<version>`, push the tag, publish with the maintainers' credentials, create the GitHub release.
7. Never re-tag or re-publish.
