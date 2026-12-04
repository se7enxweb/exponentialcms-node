/**
 * Helpers the examples share: a signed webhook delivery as Exponential sends it, a preview-checking client of the mock
 * site, and listening on a free port. Part of the examples, not of the package.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createClient, signWebhook, type ContentEvent, type ExponentialClient } from '@exponentialcms/client';
import { mockSite, type MockSite } from './site.js';

export const SECRET = 'the-signing-secret-of-the-end-point';

/** The body and headers of one webhook delivery, signed with SECRET (or another secret, to show a refusal). */
export async function delivery(
  event: Partial<ContentEvent> = {},
  options: { secret?: string; deliveryId?: string } = {},
): Promise<{ body: string; headers: Record<string, string> }> {
  const contentEvent: ContentEvent = { id: 'e1', event: 'publish', time: '2026-10-30T09:15:02Z', objectId: 312, nodeIds: [868], parentNodeIds: [556], ...event };
  const deliveryId = options.deliveryId ?? `d-${Math.random().toString(16).slice(2)}`;
  const body = JSON.stringify({
    data: { contentEvent },
    extensions: { schema: 'exp-graphql-webhook/1', webhook: 'front', delivery: deliveryId, attempt: 1 },
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  return {
    body,
    headers: {
      'Content-Type': 'application/json',
      'X-Exponential-Event': contentEvent.event,
      'X-Exponential-Delivery': deliveryId,
      'X-Exponential-Timestamp': timestamp,
      'X-Exponential-Signature': await signWebhook(options.secret ?? SECRET, timestamp, body),
    },
  };
}

/** A client of the mock site that knows one valid preview token ("exp1.good") and two pages. */
export function demoClient(): { client: ExponentialClient; site: MockSite } {
  const site = mockSite({
    operations: {
      ExponentialPreviewCheck: (r) =>
        r.variables?.['token'] === 'exp1.good'
          ? { data: { preview: { id: 59338 } } }
          : { data: { preview: null }, errors: [{ message: 'The preview token is not valid.', extensions: { code: 'FORBIDDEN' } }] },
      Page: (r) => ({
        data: { node: { name: `Page ${String(r.variables?.['alias'] ?? '')}` } },
        cacheTags: ['ez-all', 'c312', 'ct16', 's1', 'l868', 'pl556', 'p2', 'p556', 'p868'],
      }),
      Draft: () => ({ data: { preview: { name: 'Draft of the page' } } }),
    },
  });
  return { client: createClient({ url: 'https://cms.example.com', siteaccess: 'site', fetch: site.fetch }), site };
}

/** The page query the examples render. */
export const PAGE = 'query Page($alias: String) { node(urlAlias: $alias) { name } }';

/** Starts a node:http server on a free port of 127.0.0.1; returns its base URL and a close function. */
export async function listen(handler: (req: IncomingMessage, res: ServerResponse) => unknown): Promise<{ base: string; close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch((error: unknown) => {
      res.statusCode = 500;
      res.end(String(error));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** Express's app.listen on a free port, as listen() returns it. */
export async function listenExpress(app: { listen(port: number, host: string, callback: () => void): Server }): Promise<{ base: string; close: () => Promise<void> }> {
  let server: Server | undefined;
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const s = server as Server;
  const { port } = s.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      s.closeAllConnections();
      await new Promise<void>((resolve) => s.close(() => resolve()));
    },
  };
}
