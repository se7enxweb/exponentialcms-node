# Upgrading and deprecation policy

**What this is.** How `@exponentialcms/node` versions change, what counts as a breaking change, how long deprecated features stay,
and how to upgrade safely. **When to read it.** Before you pin a version range, and before every upgrade.

Quick example, the range most applications should use:

```json
{ "dependencies": { "@exponentialcms/node": "^1.0.0" } }
```

## Versions

`@exponentialcms/node` follows [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`.

| Change | Version | Examples |
|---|---|---|
| a bug fix that keeps every documented behavior | patch (`1.0.1`) | a header parsed more strictly to match the documentation, a type made more precise where it was wrong |
| something new that breaks nothing | minor (`1.1.0`) | a new export, a new optional option, a new error `kind` value documented as possible |
| anything that can break code that followed the documentation | major (`2.0.0`) | a removed export, a renamed option, a changed default, a raised minimum Node version |

A version that is published is **never** changed, replaced or withdrawn. A mistake in a release is corrected by the
next release, and its notes say what was wrong.

## What is the public API

The public API is exactly what `docs/api-reference.md` lists (every export of the package entry point), with the
behavior these documents describe. Not part of it:

- files below `src/` or `dist/` imported by path (`@exponentialcms/node/dist/...`);
- the wording of error **messages** (decide by `kind`, `instanceof` and server `codes`);
- the exact retry delays (they are random by design);
- anything marked *internal* or *experimental* in its TSDoc.

## Deprecation

1. A feature to be removed is marked `@deprecated` in its TSDoc, with what to use instead. The API reference shows it
   and editors strike it through.
2. It stays working for **at least one minor release and at least six months**, whichever is longer.
3. It is removed only in the next **major** version, and the release notes of that version list it under *Removed*.
4. A security fix may change behavior in a patch release when keeping it would leave users exposed. The release notes
   say so plainly.

## Compatibility promises

| | Promise |
|---|---|
| Node.js | every Node.js release line that is in maintenance or active LTS when a minor version is released; dropping one is a major change |
| TypeScript | the two latest TypeScript minor versions at release time; types may use newer syntax only in a major version |
| Exponential server | the GraphQL API of Exponential 6.0 and later; the server's error codes are a stable contract on its side too |
| Module formats | ESM and CommonJS builds, both with types, for the whole 1.x line, at the subpaths `.`, `./express`, `./fastify`, `./hono`, `./nestjs` |
| Frameworks | Express 4 and 5, Fastify 4 and 5, Hono 4, NestJS on its Express and Fastify platforms; dropping a framework major is a major change of this package |
| `@exponentialcms/client` (peer) | `^1.0.0`; raising the peer's minimum is a minor change only when the new minimum is a compatible 1.x |

## How to upgrade

1. Read the `CHANGELOG.md` entries between your version and the new one.
2. Search your code for every `@deprecated` export you use (your editor marks them).
3. Upgrade in a branch, run your type check, your tests against the mock, and once against a test site.
4. For a major version, follow the *Upgrading from* section of its release notes step by step.

```bash
npm install @exponentialcms/node@latest
npx tsc --noEmit
npm test
```

## Long-term maintenance

- Pin a caret range (`^1.2.0`) and let your lock file decide the exact version; update the lock file regularly.
- Regenerate types (`@exponentialcms/codegen`) whenever `schemaHash` changes, not only on SDK upgrades.
- Keep one test that runs against a real test site (never production) to catch server-side changes the mock cannot.
- Subscribe to the repository's releases on GitHub to see security releases the day they come out.
