import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { signWebhook } from '@exponentialcms/client';

/** Runs a node:http server with a handler, calls fn with its base URL and closes it. */
export async function withServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
  fn: (base: string) => Promise<void>,
): Promise<void> {
  const server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

export const SECRET = 'test-secret';

/** A signed webhook delivery: body and headers. */
export async function signed(event: Record<string, unknown> = { id: '1', time: 't', event: 'publish', objectId: 7, nodeIds: [9] }, secret = SECRET) {
  const body = JSON.stringify({ data: { contentEvent: event }, extensions: {} });
  const ts = String(Math.floor(Date.now() / 1000));
  return {
    body,
    headers: {
      'Content-Type': 'application/json',
      'X-Exponential-Timestamp': ts,
      'X-Exponential-Signature': await signWebhook(secret, ts, body),
    } as Record<string, string>,
  };
}

/** A client that accepts the preview token "good" only. */
export const previewClient = {
  async request<T>(_document: string, variables?: Record<string, unknown>): Promise<T> {
    return { preview: variables?.['token'] === 'good' ? { id: 1 } : null } as T;
  },
};
