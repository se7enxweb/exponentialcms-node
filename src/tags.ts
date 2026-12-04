/**
 * The cache headers of a page from the purge tags of the answers it shows, shared by every adapter of this package.
 */

import { CacheTagOverflowError, PREVIEW_COOKIE, cdnCacheTagHeaders, readCookie, type CdnName } from '@exponentialcms/client';

export interface CacheHeaderOptions {
  /** The Cookie header of the request: with the preview cookie, the page is private and gets no tags. */
  cookieHeader?: string | null | undefined;
  /** The preview cookie (default exp_preview). */
  previewCookie?: string;
  /** Put in front of every tag (several sites in one CDN zone; letters, digits, _ . and - only). */
  prefix?: string;
  /** Tags the response carries already (they are joined with the new ones). */
  existing?: string | null | undefined;
  /** The Cache-Control of the response so far: a private or no-store response gets no tags. */
  cacheControl?: string | null | undefined;
  /** Seconds a page may be cached when its tags do not fit into one header (default 60). */
  fallbackMaxAge?: number;
}

export interface CacheHeaderChange {
  /** Headers to set. */
  set: Record<string, string>;
  /** Headers to remove. */
  remove: string[];
}

/** The name of the tag header of a CDN (Cache-Tag, Surrogate-Key, ...). */
export function tagHeaderName(cdn: CdnName): string {
  return Object.keys(cdnCacheTagHeaders(['ez-all'], cdn))[0] ?? 'X-Exponential-Cache-Tags';
}

/**
 * What to change on a response so a CDN can purge it by the tags of the answers it shows:
 * - a request with the preview cookie: `Cache-Control: private, no-store` and no tag header (a draft never reaches a
 *   shared cache);
 * - a response that is already private or no-store: nothing (it has nothing to purge in a shared cache);
 * - tags that do not fit into one header: no tag header and a short `Cache-Control: public, max-age=60`, since a
 *   purge could not reach the page;
 * - otherwise the tag header of the CDN, joined with the tags it carries already.
 *
 *   const change = cacheHeaderChange(result.cacheTags, 'cloudflare', { cookieHeader: req.headers.cookie });
 */
export function cacheHeaderChange(tags: Iterable<string>, cdn: CdnName = 'exponential', options: CacheHeaderOptions = {}): CacheHeaderChange {
  const name = tagHeaderName(cdn);
  if (readCookie(options.cookieHeader, options.previewCookie ?? PREVIEW_COOKIE) !== undefined) {
    return { set: { 'Cache-Control': 'private, no-store' }, remove: [name] };
  }
  if (/\b(private|no-store)\b/i.test(options.cacheControl ?? '')) {
    return { set: {}, remove: [] };
  }
  const before = (options.existing ?? '').split(/[\s,]+/).filter(Boolean);
  try {
    const added = Object.values(cdnCacheTagHeaders(tags, cdn, options.prefix ?? ''))[0]?.split(/[\s,]+/) ?? [];
    return { set: cdnCacheTagHeaders([...before, ...added], cdn), remove: [] };
  } catch (error) {
    if (!(error instanceof CacheTagOverflowError)) throw error;
    const seconds = Math.max(0, Math.floor(options.fallbackMaxAge ?? 60));
    return { set: { 'Cache-Control': `public, max-age=${seconds}` }, remove: [name] };
  }
}
