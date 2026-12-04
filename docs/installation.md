# Installation

**What this is.** How to add `@exponentialcms/node` to a project with each package manager, which framework versions
it works with, and how the subpath imports resolve. **When to use it.** Setting up a project.

Quick example:

```bash
npm install @exponentialcms/client @exponentialcms/node
```

## Package managers

`@exponentialcms/client` is a **peer dependency**: install it yourself, next to this package, so your app and this
package share one copy.

| Tool | Command |
|---|---|
| npm | `npm install @exponentialcms/client @exponentialcms/node` |
| pnpm | `pnpm add @exponentialcms/client @exponentialcms/node` |
| Yarn | `yarn add @exponentialcms/client @exponentialcms/node` |
| Bun | `bun add @exponentialcms/client @exponentialcms/node` |
| Deno | `deno add npm:@exponentialcms/client npm:@exponentialcms/node` |

No framework is a dependency: the adapters use structural types and import nothing of Express, Fastify, Hono or
NestJS. You install your framework as usual.

### Before the first npm release

Until 1.0.0 is on the npm registry, install both from GitHub (each builds itself on install through `prepare`):

```bash
npm install github:se7enxweb/exponentialcms-client github:se7enxweb/exponentialcms-node
```

Pin commits for reproducible builds: `github:se7enxweb/exponentialcms-node#<commit>`.

## Subpath imports

| Import | Holds |
|---|---|
| `@exponentialcms/node` | the shared helpers: `readRawBody`, `rawBodyOf`, `toWebRequest`, `sendWebResponse`, `applyNodeCacheTags` ... |
| `@exponentialcms/node/express` | Express handlers |
| `@exponentialcms/node/fastify` | the Fastify plugin |
| `@exponentialcms/node/hono` | Hono handlers |
| `@exponentialcms/node/nestjs` | NestJS helpers |

Each resolves to an ESM build (`import`) and a CommonJS build (`require`), both typed. For TypeScript, use
`moduleResolution` `node16`, `nodenext` or `bundler`; with the old `node` (`node10`) resolution the `typesVersions`
field still maps the subpaths to their types.

```ts
import { exponentialWebhook } from '@exponentialcms/node/express';
```

```js
const { exponentialFastify } = require('@exponentialcms/node/fastify');
```

The package is `sideEffects: false`: a subpath you do not import is not in your bundle.

## Compatibility

| | Versions | Tested in CI |
|---|---|---|
| Node.js | 20, 22, 24 | yes, every push |
| Express | 5 (5.3) | yes: tests and examples run real Express 5 servers |
| Express | 4 | no: the handlers use only what Express 4 and 5 share (`req`, `res`, `next`); type-checked against `@types/express` 5 |
| Fastify | 5 (5.12) | yes: examples register the plugin in a real Fastify 5 app |
| Fastify | 4 | no: the plugin uses only APIs Fastify 4 has (`addContentTypeParser` with `parseAs`, `removeAllContentTypeParsers`, `route`) |
| Hono | 4 (4.13) | yes |
| NestJS | 10, 11 (Express and Fastify platforms) | no NestJS in CI; examples run the helpers on the real Express and Fastify objects Nest's platforms pass |
| Bun, Deno | current | no; the Hono adapter needs only Web APIs, the others `node:http`-compatible objects |
| `@exponentialcms/client` | 1.x | yes (pinned commit in development) |

## TypeScript settings

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true
  }
}
```

`DOM` in `lib` provides the `Request`, `Response` and `Headers` types the root helpers use (Node 20+ has them at
run time).

## Checking the installation

```bash
node --input-type=module -e "import('@exponentialcms/node').then(m => console.log(m.DEFAULT_BODY_LIMIT))"
# 1048576
```
