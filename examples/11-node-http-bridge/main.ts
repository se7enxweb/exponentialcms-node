// The root helpers on plain node:http: raw bodies with a limit, Web Requests with the right origin, Web Responses back.
import assert from 'node:assert/strict';
import { createWebhookReceiver, webhookResponse } from '@exponentialcms/client';
import {
  DEFAULT_BODY_LIMIT,
  MethodNotAllowedError,
  PayloadTooLargeError,
  checkLimit,
  readRawBody,
  sendWebResponse,
  toWebRequest,
} from '@exponentialcms/node';
import { SECRET, delivery, listen } from '../_mock/helpers.js';
import { show } from '../_mock/site.js';

const receive = createWebhookReceiver({ secret: SECRET, invalidate: () => undefined });
const limit = checkLimit(16 * 1024); // a positive integer, checked at start-up

const server = await listen(async (req, res) => {
  try {
    if (req.url === '/hook') {
      const body = await readRawBody(req, limit);
      return await sendWebResponse(res, webhookResponse(await receive(toWebRequest(req, body))));
    }
    if (req.url === '/origin') {
      // the origin as visitors see it, three ways
      const fromHost = toWebRequest(req).url;
      const trusted = toWebRequest(req, null, { trustProxy: true }).url;
      const named = toWebRequest(req, null, { baseUrl: 'https://www.example.com' }).url;
      return await sendWebResponse(res, Response.json({ fromHost, trusted, named }));
    }
    if (req.url === '/cookies') {
      const headers = new Headers();
      headers.append('Set-Cookie', 'a=1; Path=/');
      headers.append('Set-Cookie', 'b=2; Path=/');
      return await sendWebResponse(res, new Response('two cookies', { headers }));
    }
    toWebRequest(req); // TRACE ends up here
    res.end('ok');
  } catch (error) {
    if (error instanceof PayloadTooLargeError || error instanceof MethodNotAllowedError) {
      res.statusCode = error.status;
      return res.end(error.message);
    }
    throw error;
  }
});
try {
  const d = await delivery();
  assert.equal((await fetch(`${server.base}/hook`, { method: 'POST', body: d.body, headers: d.headers })).status, 204);
  const big = await fetch(`${server.base}/hook`, { method: 'POST', body: 'x'.repeat(32 * 1024) });
  assert.equal(big.status, 413);

  const origin = (await (await fetch(`${server.base}/origin`, { headers: { 'X-Forwarded-Proto': 'https' } })).json()) as Record<string, string>;
  show(origin);
  assert.equal(origin['fromHost'], `${server.base}/origin`); // X-Forwarded-Proto ignored without trustProxy
  assert.equal(origin['trusted'], `${server.base.replace('http:', 'https:')}/origin`);
  assert.equal(origin['named'], 'https://www.example.com/origin');

  const cookies = await fetch(`${server.base}/cookies`);
  assert.deepEqual(cookies.headers.getSetCookie(), ['a=1; Path=/', 'b=2; Path=/']);

  // toWebRequest on its own: TRACE is refused, a //host path stays a path of this origin
  assert.throws(() => toWebRequest({ method: 'TRACE', url: '/', headers: {} }), MethodNotAllowedError);
  assert.equal(toWebRequest({ method: 'GET', url: '//evil.example/x', headers: { host: 'www.example.com' } }).url, 'http://www.example.com//evil.example/x');
  assert.equal(toWebRequest({ method: 'GET', url: '/', headers: { host: 'bad host!' } }).url, 'http://localhost/');
  assert.equal(DEFAULT_BODY_LIMIT, 1_048_576);
  assert.throws(() => checkLimit(0, 'bodyLimit'), /bodyLimit is a positive integer/);
} finally {
  await server.close();
}
