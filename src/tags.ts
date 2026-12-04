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

/** A response whose headers are read and written one by one (a Node response, a Fastify reply). */
export interface HeaderTarget {
  get(name: string): unknown;
  set(name: string, value: string): void;
  remove(name: string): void;
}

/** The headers the cache rules read or change. */
const RELEVANT = ['Cache-Control', 'Vary', 'Set-Cookie', ...CDN_CACHE_CONTROL_HEADERS, ...CDN_TAG_HEADERS];

/** Responses whose tags overflowed: they stay untagged for the rest of the answer. */
const overflowed = new WeakMap<object, string>();

/** The name of the tag header of a CDN (Cache-Tag, Surrogate-Key, ...). */
export function tagHeaderName(cdn: CdnName): string {
  return Object.keys(cdnCacheTagHeaders(['ez-all'], cdn))[0] ?? 'X-Exponential-Cache-Tags';
}

/** True when the Cookie header carries the preview cookie. */
export function hasPreviewCookie(cookieHeader: string | null | undefined, previewCookie = PREVIEW_COOKIE): boolean {
  return readCookie(cookieHeader, previewCookie) !== undefined;
}

/**
 * Applies the cache rules to a response that is not a Web Headers object: a preview is made private (makePrivate),
 * otherwise the tags are merged with applyCacheTags (private answers and answers with Set-Cookie stay untagged,
 * non-2xx answers are skipped, an overflow sets overflowCacheControl and is remembered for this response). `key` is
 * the response object. Returns what applyCacheTags returned.
 *
 *   applyNodeCacheTags(res, target, result.cacheTags, 'cloudflare', { status: res.statusCode, preview: false });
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
