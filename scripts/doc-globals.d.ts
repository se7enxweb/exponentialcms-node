// Ambient names the documentation's code blocks may use without setting them up first (scripts/check-doc-blocks.mjs
// type-checks every block with this file). Each stands for something your own application has.
import type { ExponentialClient, TypedDocument } from '@exponentialcms/client';

declare global {
  /** A client of your site, as `createClient({ url, siteaccess })` of @exponentialcms/client makes it. */
  const client: ExponentialClient;
  /** The Web Request a route received. */
  const request: Request;
  /** A page query of your application: the content at a URL alias. */
  const PAGE: TypedDocument<{ node: { name: string } | null }, { alias: string }>;
  /** Your CDN's purge API (Cloudflare, Fastly ...), or your own cache. */
  const cdn: { purgeTags(tags: string[]): Promise<void> };
  /** Renders a page of your application to HTML. */
  function render(data: unknown): string;
}

export {};
