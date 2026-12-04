/**
 * A mock Exponential site for the examples: a fetch function that answers like /api/graphql and
 * /api/graphql/subscribe of a real installation (the same headers, status codes and error shapes), from handlers you
 * give it. It is part of the examples, not of the package: copy it into your own tests, or replace `fetch: site.fetch`
 * by nothing to talk to a real site.
 *
 *   const site = mockSite({ operations: { About: () => ({ node: { name: 'About us' } }) } });
 *   const client = createClient({ url: 'https://demo.example.com', fetch: site.fetch });
 */
import type { FetchLike } from '@exponentialcms/client';

/** What the mock read from one request. */
export interface MockRequest {
  url: URL;
  method: string;
  headers: Headers;
  /** The query text (absent for a persisted query sent by id). */
  query: string | undefined;
  variables: Record<string, unknown> | undefined;
  operationName: string | undefined;
  /** The id of a persisted query (`?id=` or `{ "id": ... }`). */
  id: string | undefined;
  /** The files of a multipart request, by their variable path (`variables.file`). */
  files: Map<string, Blob>;
}

/** The answer of a handler: GraphQL data, errors, or a raw HTTP answer. */
export interface MockReply {
  data?: unknown;
  errors?: { message: string; path?: (string | number)[]; extensions?: Record<string, unknown> }[];
  status?: number;
  headers?: Record<string, string>;
  /** A raw body instead of JSON (an HTML error page of a proxy, for example). */
  text?: string;
  /** Server-Sent Events for /api/graphql/subscribe: each entry is one event's lines. */
  events?: { id?: string; event?: string; data?: unknown }[];
  /** Cache tags of the answer (header X-Exponential-Cache-Tags). */
  cacheTags?: string[];
  /** Throw instead of answering: a network failure. */
  fail?: Error;
}

export type MockHandler = (request: MockRequest) => MockReply | Promise<MockReply>;

export interface MockSiteOptions {
  /** Handlers by operation name (the name after query/mutation/subscription) or persisted query id. */
  operations?: Record<string, MockHandler>;
  /** Called when no operation matches (default: a VALIDATION error, as the server answers an unknown field). */
  fallback?: MockHandler;
  /** The schema hash every answer carries (header X-GraphQL-Schema). */
  schemaHash?: string;
}

export interface MockSite {
  fetch: FetchLike;
  /** Every request the mock received, in order. */
  requests: MockRequest[];
}

let counter = 0;

function operationNameOf(query: string | undefined): string | undefined {
  return query ? /\b(?:query|mutation|subscription)\s+([_A-Za-z][_0-9A-Za-z]*)/.exec(query)?.[1] : undefined;
}

/** Creates a mock site. */
export function mockSite(options: MockSiteOptions = {}): MockSite {
  const requests: MockRequest[] = [];
  const schemaHash = options.schemaHash ?? '50c68965a5da';
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    let body: Record<string, unknown> = {};
    const files = new Map<string, Blob>();
    if (init.method === 'GET') {
      for (const [key, value] of url.searchParams) {
        body[key] = key === 'variables' ? JSON.parse(value) : value;
      }
    } else if (init.body instanceof FormData) {
      body = JSON.parse(String(init.body.get('operations'))) as Record<string, unknown>;
      const map = JSON.parse(String(init.body.get('map'))) as Record<string, string[]>;
      for (const [key, paths] of Object.entries(map)) {
        const file = init.body.get(key);
        if (file instanceof Blob && paths[0]) files.set(paths[0], file);
      }
    } else if (typeof init.body === 'string') {
      body = JSON.parse(init.body) as Record<string, unknown>;
    }
    const query = typeof body['query'] === 'string' ? body['query'] : undefined;
    const request: MockRequest = {
      url,
      method: init.method ?? 'GET',
      headers,
      query,
      variables: body['variables'] as Record<string, unknown> | undefined,
      operationName: (body['operationName'] as string | undefined) ?? operationNameOf(query),
      id: typeof body['id'] === 'string' ? body['id'] : undefined,
      files,
    };
    requests.push(request);
    const key = request.id ?? request.operationName ?? '';
    const handler =
      options.operations?.[key] ??
      options.fallback ??
      (() => ({ errors: [{ message: `Cannot query operation "${key}" on the mock site.`, extensions: { code: 'VALIDATION' } }] }));
    // a real fetch rejects when its signal aborts (a timeout of the client, your own AbortController): so does the mock
    const signal = init.signal;
    const reply = await new Promise<MockReply>((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException('The operation was aborted.', 'AbortError'));
      signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')), { once: true });
      Promise.resolve(handler(request)).then(resolve, reject);
    });
    if (reply.fail) throw reply.fail;
    const requestId = (++counter).toString(16).padStart(16, '0');
    const out = new Headers({ 'X-Request-Id': requestId, 'X-GraphQL-Schema': schemaHash, ...(reply.headers ?? {}) });
    if (reply.cacheTags) out.set('X-Exponential-Cache-Tags', reply.cacheTags.join(' '));
    if (reply.events) {
      out.set('Content-Type', 'text/event-stream');
      const text = reply.events
        .map((e) => [e.id ? `id: ${e.id}` : '', `event: ${e.event ?? 'next'}`, e.data === undefined ? '' : `data: ${JSON.stringify(e.data)}`].filter(Boolean).join('\n') + '\n\n')
        .join('');
      return new Response(': subscribed\n\n' + text, { status: reply.status ?? 200, headers: out });
    }
    if (reply.text !== undefined) {
      return new Response(reply.text, { status: reply.status ?? 200, headers: out });
    }
    out.set('Content-Type', 'application/graphql-response+json');
    const payload: Record<string, unknown> = {};
    if (reply.errors) payload['errors'] = reply.errors.map((e) => ({ ...e, extensions: { requestId, ...(e.extensions ?? {}) } }));
    payload['data'] = reply.data ?? null;
    payload['extensions'] = { requestId, schemaHash };
    return new Response(JSON.stringify(payload), { status: reply.status ?? 200, headers: out });
  };
  return { fetch, requests };
}

/** The demo content most examples read: a home page with three children, as the Fit & Healthy demo has them. */
export const demo = {
  home: { id: 58, name: 'Fit & Healthy', urlAlias: '', url: '/' },
  children: [
    { id: 312, name: 'Ten minutes of mobility', urlAlias: 'fitness/ten-minutes-of-mobility', url: '/fitness/ten-minutes-of-mobility' },
    { id: 313, name: 'Breakfast that lasts', urlAlias: 'healthy-eating/breakfast-that-lasts', url: '/healthy-eating/breakfast-that-lasts' },
    { id: 314, name: 'Green lentil soup', urlAlias: 'recipes/green-lentil-soup', url: '/recipes/green-lentil-soup' },
  ],
  cacheTags: ['ez-all', 'c58', 'ct1', 's1', 'l60', 'pl2', 'p2', 'p60'],
};

/** Prints unless the examples runner asked for quiet output. */
export function show(...values: unknown[]): void {
  if (process.env['EXAMPLES_QUIET'] !== '1') console.log(...values);
}
