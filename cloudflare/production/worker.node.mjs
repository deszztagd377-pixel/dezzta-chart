import test from 'node:test';
import assert from 'node:assert/strict';
import { handleProductionIngress } from './worker.mjs';

const env = { PRODUCTION_INGRESS_ENABLED: 'true', BACKEND_ORIGIN: 'https://backend.example.test' };
const request = (path, init = {}) => new Request(`https://edge.example.test${path}`, init);
const ticketRequest = (init = {}) => request('/v1/auth/websocket-ticket', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', ...init,
});

test('disabled ingress never contacts the origin', async () => {
  const response = await handleProductionIngress(ticketRequest(), { PRODUCTION_INGRESS_ENABLED: 'false' }, async () => {
    throw new Error('origin must not be called');
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'production_ingress_disabled' });
});

test('unknown routes and invalid methods are rejected before forwarding', async () => {
  for (const req of [request('/health'), request('/v1/auth/session'), request('/ws/market-data'), request('/v1/auth/websocket-ticket')]) {
    const response = await handleProductionIngress(req, env, async () => { throw new Error('origin must not be called'); });
    assert.equal(response.status, 404);
  }
});

test('backend origin must be a bare HTTPS origin', async () => {
  for (const BACKEND_ORIGIN of ['http://backend.test', 'https://u:p@backend.test', 'https://backend.test/path', 'https://backend.test?q=1', 'invalid']) {
    const response = await handleProductionIngress(ticketRequest(), { ...env, BACKEND_ORIGIN }, async () => {
      throw new Error('origin must not be called');
    });
    assert.equal(response.status, 503);
  }
});

test('ticket request forwards Firebase and Origin headers, strips cookies, and disables caching', async () => {
  let forwarded;
  const response = await handleProductionIngress(request('/v1/auth/websocket-ticket?trace=1', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer firebase-id-token',
      Origin: 'https://app.example.test',
      Cookie: 'session=not-forwarded',
    },
    body: JSON.stringify({ series: { seriesKey: 'canonical-series' } }),
  }), env, async (upstream) => {
    forwarded = upstream;
    return new Response(JSON.stringify({ ticket: 'short-lived' }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public,max-age=60',
        'Set-Cookie': 'x=y',
        'Server': 'private-origin',
        'X-Debug-Trace': 'internal-trace',
        'Access-Control-Allow-Origin': 'https://app.example.test',
        'Vary': 'Origin',
      },
    });
  });
  assert.equal(forwarded.url, 'https://backend.example.test/v1/auth/websocket-ticket?trace=1');
  assert.equal(forwarded.headers.get('Authorization'), 'Bearer firebase-id-token');
  assert.equal(forwarded.headers.get('Origin'), 'https://app.example.test');
  assert.equal(forwarded.headers.get('Cookie'), null);
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  assert.equal(response.headers.get('Set-Cookie'), null);
  assert.equal(response.headers.get('Server'), null);
  assert.equal(response.headers.get('X-Debug-Trace'), null);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://app.example.test');
  assert.equal(response.headers.get('Vary'), 'Origin');
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(await response.json(), { ticket: 'short-lived' });
});

test('ticket body limit is enforced during streaming without Content-Length', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(12 * 1024));
      controller.enqueue(new Uint8Array(12 * 1024));
      controller.close();
    },
  });
  const req = new Request('https://edge.example.test/v1/auth/websocket-ticket', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: stream, duplex: 'half',
  });
  const response = await handleProductionIngress(req, env, async () => { throw new Error('origin must not be called'); });
  assert.equal(response.status, 413);
});

test('ticket route rejects non-JSON bodies and oversized declared lengths', async () => {
  const wrongType = await handleProductionIngress(ticketRequest({ headers: { 'Content-Type': 'text/plain' } }), env, async () => {
    throw new Error('origin must not be called');
  });
  assert.equal(wrongType.status, 415);
  const oversized = await handleProductionIngress(ticketRequest({ headers: { 'Content-Type': 'application/json', 'Content-Length': '17000' } }), env, async () => {
    throw new Error('origin must not be called');
  });
  assert.equal(oversized.status, 413);
});

test('WebSocket 101 handshake passes through unchanged to the client', async () => {
  let forwarded;
  const socket = { marker: 'origin-owned-socket' };
  const originResponse = { status: 101, webSocket: socket, headers: new Headers() };
  const response = await handleProductionIngress(request('/ws/market-data?seriesKey=canonical', {
    method: 'GET', headers: { Upgrade: 'websocket', Origin: 'https://app.example.test', Cookie: 'session=must-not-forward' },
  }), env, async (upstream) => { forwarded = upstream; return originResponse; });
  assert.equal(forwarded.url, 'https://backend.example.test/ws/market-data?seriesKey=canonical');
  assert.equal(forwarded.headers.get('Upgrade'), 'websocket');
  assert.equal(forwarded.headers.get('Origin'), 'https://app.example.test');
  assert.equal(forwarded.headers.get('Cookie'), null);
  assert.equal(response, originResponse);
});

test('WebSocket upstream client rejections preserve status but sanitize origin details', async () => {
  const response = await handleProductionIngress(request('/ws/market-data', {
    method: 'GET',
    headers: { Upgrade: 'websocket', Origin: 'https://app.example.test' },
  }), env, async () => new Response('private authentication diagnostics', {
    status: 401,
    headers: { 'Set-Cookie': 'internal=session', Server: 'private-origin' },
  }));
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'upstream_websocket_rejected' });
  assert.equal(response.headers.get('Set-Cookie'), null);
  assert.equal(response.headers.get('Server'), null);
});

test('WebSocket upstream server errors map to a sanitized 502 response', async () => {
  const response = await handleProductionIngress(request('/ws/market-data', {
    method: 'GET',
    headers: { Upgrade: 'websocket', Origin: 'https://app.example.test' },
  }), env, async () => new Response('private stack trace', {
    status: 503,
    headers: { 'Set-Cookie': 'internal=session', Server: 'private-origin' },
  }));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: 'upstream_websocket_rejected' });
  assert.equal(response.headers.get('Set-Cookie'), null);
  assert.equal(response.headers.get('Server'), null);
});

test('redirects are rejected and origin transport details are not exposed', async () => {
  const redirect = await handleProductionIngress(ticketRequest(), env, async (upstream) => {
    assert.equal(upstream.redirect, 'manual');
    return new Response(null, { status: 307, headers: { Location: 'https://elsewhere.example.test/' } });
  });
  assert.equal(redirect.status, 502);
  assert.deepEqual(await redirect.json(), { error: 'upstream_redirect_not_permitted' });
  const unavailable = await handleProductionIngress(ticketRequest(), env, async () => { throw new Error('private detail'); });
  assert.equal(unavailable.status, 502);
  assert.deepEqual(await unavailable.json(), { error: 'upstream_http_unavailable' });
});

test('ticket OPTIONS preflight forwards only the intended route and preserves CORS request headers', async () => {
  let forwarded;
  const response = await handleProductionIngress(request('/v1/auth/websocket-ticket?preflight=1', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://app.example.test',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
      Cookie: 'must-not-forward=yes',
    },
  }), env, async (upstream) => {
    forwarded = upstream;
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': 'https://app.example.test',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'authorization,content-type',
      },
    });
  });
  assert.equal(forwarded.method, 'OPTIONS');
  assert.equal(forwarded.url, 'https://backend.example.test/v1/auth/websocket-ticket?preflight=1');
  assert.equal(forwarded.headers.get('Origin'), 'https://app.example.test');
  assert.equal(forwarded.headers.get('Access-Control-Request-Method'), 'POST');
  assert.equal(forwarded.headers.get('Cookie'), null);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS');
});

test('ticket endpoint rejects malformed and oversized Content-Length before contacting origin', async () => {
  for (const contentLength of ['not-a-number', '17000']) {
    const response = await handleProductionIngress(ticketRequest({
      headers: { 'Content-Type': 'application/json', 'Content-Length': contentLength },
    }), env, async () => { throw new Error('origin must not be called'); });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: 'ticket_request_too_large' });
  }
});

test('exact ticket body limit is forwarded while one byte above is rejected', async () => {
  let forwardedBytes = 0;
  const atLimit = await handleProductionIngress(request('/v1/auth/websocket-ticket', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'x'.repeat(16 * 1024),
  }), env, async (upstream) => {
    forwardedBytes = (await upstream.arrayBuffer()).byteLength;
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  assert.equal(atLimit.status, 200);
  assert.equal(forwardedBytes, 16 * 1024);

  const aboveLimit = await handleProductionIngress(request('/v1/auth/websocket-ticket', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'x'.repeat((16 * 1024) + 1),
  }), env, async () => { throw new Error('origin must not be called'); });
  assert.equal(aboveLimit.status, 413);
});

test('WebSocket route requires GET plus an Upgrade header before contacting origin', async () => {
  const invalidRequests = [
    request('/ws/market-data', { method: 'POST', headers: { Upgrade: 'websocket' } }),
    request('/ws/market-data', { method: 'GET' }),
    request('/ws/market-data', { method: 'GET', headers: { Upgrade: 'h2c' } }),
  ];
  for (const req of invalidRequests) {
    const response = await handleProductionIngress(req, env, async () => {
      throw new Error('origin must not be called');
    });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'route_not_found' });
  }
});

test('WebSocket upgrade is not reported as successful without an origin WebSocket object', async () => {
  const response = await handleProductionIngress(request('/ws/market-data', {
    method: 'GET', headers: { Upgrade: 'websocket' },
  }), env, async () => ({ status: 101, webSocket: null }));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: 'upstream_websocket_upgrade_not_confirmed' });
});

test('WebSocket upstream transport exceptions are sanitized', async () => {
  const response = await handleProductionIngress(request('/ws/market-data', {
    method: 'GET', headers: { Upgrade: 'websocket' },
  }), env, async () => { throw new Error('private transport detail'); });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: 'upstream_websocket_unavailable' });
});

