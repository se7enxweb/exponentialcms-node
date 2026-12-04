/**
 * The cache headers of a page from the purge tags of the answers it shows, for the Node response objects of Express,
 * Fastify and NestJS. The rules are those of applyCacheTags() and makePrivate() of @exponentialcms/client; this file
 * only carries them over to objects that are not a Web Headers (setHeader/getHeader/removeHeader).
 */

import {
  CDN_CACHE_CONTROL_HEADERS,
  CDN_TAG_HEADERS,
  PREVIEW_COOKIE,
  applyCacheTags,
  cdnCacheTagHeaders,
  makePrivate,
  readCookie,
  type CdnName,
} from '@exponentialcms/client';

/**
 * The options of every `cacheTagHeaders()` of the adapters and of {@link applyNodeCacheTags}.
 *
 * @example
 * ```ts
 * import type { CacheTagOptions } from '@exponentialcms/node';
 *
 * const options: CacheTagOptions = {
 *   prefix: 'blog-',                         // several sites in one CDN zone
 *   previewCookie: '__Host-exp_preview',     // the preview cookie's name, when you changed it
 *   overflowCacheControl: 'public, max-age=60',
 * };
 * ```
 */
export interface CacheTagOptions {
  /** Put in front of every tag (several sites in one CDN zone; letters, digits, _ . and - only). */
  prefix?: string;
  /** The preview cookie (default exp_preview): with it, the answer is made private. */
  previewCookie?: string;
  /** The Cookie header of the request, when the adapter cannot read it from the response. */
  cookieHeader?: string | null | undefined;
  /**
   * Cache-Control of an answer whose tags do not fit into one header (default no-store: nothing caches a page that a
   * purge could not reach). Give e.g. 'public, max-age=60' only if a minute of stale content is acceptable.
   */
  overflowCacheControl?: string;
}

/**
 * A response whose headers are read and written one by one (a Node response, a Fastify reply), as
 * {@link applyNodeCacheTags} needs it.
 *
 * @example
 * ```ts
 * import type { ServerResponse } from 'node:http';
 * import type { HeaderTarget } from '@exponentialcms/node';
 *
 * function targetOf(res: ServerResponse): HeaderTarget {
 *   return { get: (n) => res.getHeader(n), set: (n, v) => void res.setHeader(n, v), remove: (n) => res.removeHeader(n) };
 * }
 * ```
 */
export interface HeaderTarget {
  get(name: string): unknown;
  set(name: string, value: string): void;
  remove(name: string): void;
}

/** The headers the cache rules read or change. */
const RELEVANT = ['Cache-Control', 'Vary', 'Set-Cookie', ...CDN_CACHE_CONTROL_HEADERS, ...CDN_TAG_HEADERS];

/** Responses whose tags overflowed: they stay untagged for the rest of the answer. */
const overflowed = new WeakMap<object, string>();

/**
 * The name of the tag header of a CDN: `Cache-Tag` (cloudflare), `Surrogate-Key` (fastly), `Netlify-Cache-Tag`,
 * `Edge-Cache-Tag` (akamai), `X-Exponential-Cache-Tags` (exponential).
 *
 * @param cdn - The CDN.
 *
 * @example
 * ```ts
 * import { tagHeaderName } from '@exponentialcms/node';
 *
 * tagHeaderName('fastly');     // 'Surrogate-Key'
 * tagHeaderName('cloudflare'); // 'Cache-Tag'
 * ```
 */
export function tagHeaderName(cdn: CdnName): string {
  return Object.keys(cdnCacheTagHeaders(['ez-all'], cdn))[0] ?? 'X-Exponential-Cache-Tags';
}

/**
 * True when a `Cookie` header carries the preview cookie (default `exp_preview`). Every `cacheTagHeaders()` uses it
 * to make preview answers private.
 *
 * @param cookieHeader - The `Cookie` header.
 * @param previewCookie - The cookie's name.
 *
 * @example
 * ```ts
 * import { hasPreviewCookie } from '@exponentialcms/node';
 *
 * hasPreviewCookie('theme=dark; exp_preview=exp1.abc'); // true
 * hasPreviewCookie('theme=dark');                        // false
 * ```
 */
export function hasPreviewCookie(cookieHeader: string | null | undefined, previewCookie = PREVIEW_COOKIE): boolean {
  return readCookie(cookieHeader, previewCookie) !== undefined;
}

/**
 * The cache rules of `applyCacheTags()` and `makePrivate()` of `@exponentialcms/client`, for responses that are not a
 * Web `Headers` object. With `preview: true` the answer is made private (`private, no-store`, no tag or CDN cache
 * header, `Vary: Cookie`); otherwise the tags are merged into the CDN's tag header: private answers and answers that set
 * a cookie stay untagged, non-2xx answers are skipped, an overflow sets `overflowCacheControl` (default `no-store`) and
 * is remembered for that response (`key`). `Set-Cookie` is never rewritten. The adapters' `cacheTagHeaders()` are
 * built on it; use it for a framework of your own.
 *
 * @param key - The response object (identity for the overflow memory).
 * @param target - Reads and writes its headers.
 * @param tags - The cache tags of one query.
 * @param cdn - The CDN.
 * @param options - {@link CacheTagOptions} plus `status` and `preview`.
 * @returns `tagged`, `private`, `skipped` or `overflow`.
 *
 * @example
 * ```ts
 * import { createServer } from 'node:http';
 * import { applyNodeCacheTags, hasPreviewCookie } from '@exponentialcms/node';
 *
 * createServer(async (req, res) => {
 *   res.setHeader('Cache-Control', 'public, s-maxage=300');
 *   const result = await client.execute(PAGE, { alias: req.url ?? '/' });
 *   applyNodeCacheTags(res, { get: (n) => res.getHeader(n), set: (n, v) => void res.setHeader(n, v), remove: (n) => res.removeHeader(n) },
 *     result.cacheTags, 'cloudflare', { status: res.statusCode, preview: hasPreviewCookie(req.headers.cookie) });
 *   res.end(render(result.data));
 * });
 * ```
 */
export function applyNodeCacheTags(
  key: object,
  target: HeaderTarget,
  tags: Iterable<string>,
  cdn: CdnName,
  options: CacheTagOptions & { status?: number; preview?: boolean } = {},
): 'tagged' | 'private' | 'skipped' | 'overflow' {
  const headers = new Headers();
  const before = new Map<string, string>();
  for (const name of RELEVANT) {
    const value = target.get(name);
    if (value === undefined || value === null) continue;
    for (const one of Array.isArray(value) ? value : [value]) headers.append(name, String(one));
    before.set(name.toLowerCase(), headers.get(name) ?? '');
  }
  let result: 'tagged' | 'private' | 'skipped' | 'overflow';
  const earlier = overflowed.get(key);
  if (options.preview) {
    makePrivate(headers);
    result = 'private';
  } else if (earlier !== undefined) {
    for (const name of [...CDN_CACHE_CONTROL_HEADERS, ...CDN_TAG_HEADERS]) headers.delete(name);
    headers.set('Cache-Control', earlier);
    result = 'overflow';
  } else {
    const applyOptions: { cdn: CdnName; prefix?: string; status?: number; overflowCacheControl?: string } = { cdn };
    if (options.prefix !== undefined) applyOptions.prefix = options.prefix;
    if (options.status !== undefined) applyOptions.status = options.status;
    if (options.overflowCacheControl !== undefined) applyOptions.overflowCacheControl = options.overflowCacheControl;
    result = applyCacheTags(headers, tags, applyOptions);
    if (result === 'overflow') overflowed.set(key, headers.get('Cache-Control') ?? 'no-store');
  }
  for (const name of RELEVANT) {
    if (name === 'Set-Cookie') continue; // never rewritten: a joined copy would merge the cookies
    const value = headers.get(name);
    if (value === null) {
      if (before.has(name.toLowerCase())) target.remove(name);
    } else if (before.get(name.toLowerCase()) !== value) {
      target.set(name, value);
    }
  }
  return result;
}
