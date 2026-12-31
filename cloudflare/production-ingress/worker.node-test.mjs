import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { validateIngressRequest } from "./worker.mjs";
const ENV = { PRODUCTION_ORIGIN_URL: "https://api-origin.example.net" };
function request(path, { method = "GET", headers = {}, body } = {}) {
  return new Request(`https://dezzta-chart-edge.workers.dev${path}`, { method, headers, body });
}
test("only explicitly exposed API routes and methods are accepted", () => {
  assert.equal(validateIngressRequest(request("/health"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/ready"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/ready?debug=true"), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/health"), {
    ...ENV,
    PRODUCTION_ORIGIN_URL: "https://api-origin.example.net:443",
  }).ok, true, "explicit default HTTPS port is normalized and accepted");
  for (const port of [":80", ":444", ":8443", ":65535"]) {
    assert.equal(validateIngressRequest(request("/health"), {
      ...ENV,
      PRODUCTION_ORIGIN_URL: `https://api-origin.example.net${port}`,
    }).response.status, 503, `non-default HTTPS port ${port} must be rejected`);
  }
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/ohlcv?provider=databento&dataset=GLBX.MDP3&publisher_id=1&instrument_id=42&raw_symbol=ESZ6&timeframe=1m&bucket_policy=UTC_FIXED_V1"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/ohlcv?provider=databento&dataset=GLBX.MDP3&publisher_id=1&instrument_id=42&raw_symbol=ESZ6&timeframe=1m&bucket_policy=UTC_FIXED_V1&seriesKey=chart.ESZ6.1m"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/ohlcv/server"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/spot/upstream"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/ctrader/server"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/market-feeds/off", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/market-feeds/off", { method: "GET" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/owner/market-feeds/off?token=secret", { method: "POST" }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/auth/ctrader-websocket-ticket", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/ctrader/server", { method: "DELETE" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/auth/ctrader-websocket-ticket?token=secret", { method: "POST" }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/ws/ctrader-market-data", { headers: { Upgrade: "websocket" } }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/ws/ctrader-market-data?ticket=secret", { headers: { Upgrade: "websocket" } }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/owner/spot/upstream", { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false, symbols: [] }) }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/spot/upstream", { method: "DELETE" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/owner/spot/upstream?token=secret"), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/owner/ohlcv/server", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/biquote/instruments"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/spot/instruments"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/instruments?root=ES"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/instruments?unexpected=1"), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/auth/spot-websocket-ticket", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/mpofae-websocket-ticket", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/mpofae-websocket-ticket", { method: "GET" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/owner/market-feeds/control", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/market-feeds/control", { method: "GET" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/ws/mpofae-market-data", { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "dezzta.mpofae.v1, dezzta.mpofae-ticket." + "a".repeat(64) } }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/ws/mpofae-market-data?ticket=secret", { headers: { Upgrade: "websocket" } }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/ws/spot-market-data", { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "dezzta.spot.v1, dezzta.spot-ticket." + "a".repeat(64) } }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/ws/spot-market-data?ticket=secret", { headers: { Upgrade: "websocket" } }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/ws/market-data", { headers: { Upgrade: "websocket" } }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/ws/biquote-quotes?canonicalInstrumentId=123e4567-e89b-42d3-a456-426614174000", { headers: { Upgrade: "websocket" } }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/ws/biquote-quotes", { headers: { Upgrade: "websocket" } }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/ws/biquote-quotes?canonicalInstrumentId=bad", { headers: { Upgrade: "websocket" } }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/biquote/instruments", { method: "POST" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/biquote/instruments?debug=true"), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/ws/biquote-quotes?ticket=secret", { headers: { Upgrade: "websocket" } }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/admin"), ENV).response.status, 404);
  assert.equal(validateIngressRequest(request("/health", { method: "POST" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/health?debug=true"), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket?client=android", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket?next=https%3A%2F%2Fevil.example", { method: "POST" }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/ws/market-data?seriesKey=series-a&seriesKey=series-b", {
    headers: { Upgrade: "websocket" },
  }), ENV).response.status, 400);
});
test("Android CORS preflight is exposed and forwarded with its requested method and headers", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async upstream => {
    captured = upstream;
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "https://localhost",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept",
      },
    });
  };
  try {
    const response = await worker.fetch(request("/v1/auth/spot-websocket-ticket", {
      method: "OPTIONS",
      headers: {
        Origin: "https://localhost",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
      },
    }), ENV);
    assert.equal(response.status, 204);
    assert.equal(captured.method, "OPTIONS");
    assert.equal(captured.headers.get("Origin"), "https://localhost");
    assert.equal(captured.headers.get("Access-Control-Request-Method"), "POST");
    assert.equal(captured.headers.get("Access-Control-Request-Headers"), "authorization,content-type");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("WebSocket seriesKey follows the frontend 1..128 character contract before origin forwarding", async () => {
  const ws = (seriesKey) => request(`/ws/market-data?seriesKey=${encodeURIComponent(seriesKey)}`, {
    headers: { Upgrade: "websocket" },
  });
  assert.equal(validateIngressRequest(request("/ws/market-data", {
    headers: { Upgrade: "websocket" },
  }), ENV).ok, true, "seriesKey remains optional");
  assert.equal(validateIngressRequest(ws("a"), ENV).ok, true);
  assert.equal(validateIngressRequest(ws("a".repeat(128)), ENV).ok, true);
  for (const seriesKey of ["", "a".repeat(129), "contains space", "slash/value", "unicode-☃"]) {
    const result = validateIngressRequest(ws(seriesKey), ENV);
    assert.equal(result.ok, false, JSON.stringify(seriesKey));
    assert.equal(result.response.status, 400, JSON.stringify(seriesKey));
    assert.deepEqual(await result.response.json(), { error: "invalid_series_key" });
  }
});

test("OHLCV owner control route is exposed only for GET and POST without query parameters", () => {
  assert.equal(validateIngressRequest(request("/v1/owner/ohlcv/server"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/ohlcv/server", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/ohlcv/server", { method: "DELETE" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/owner/ohlcv/server?ticket=secret"), ENV).response.status, 400);
});

test("owner server control route is exposed only for GET and POST without query parameters", () => {
  assert.equal(validateIngressRequest(request("/v1/owner/websocket/server"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/websocket/server", { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/websocket/server", { method: "DELETE" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/owner/websocket/server?token=secret"), ENV).response.status, 400);
});

test("owner control bearer identity and strict payload are forwarded only in the HTTPS request", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (upstream) => {
    captured = upstream;
    return new Response(JSON.stringify({ schema_version: 1, enabled: false, revision: 2, updatedAtMs: 1000, scope: "shared" }), { status: 200 });
  };
  try {
    const response = await worker.fetch(request("/v1/owner/websocket/server", {
      method: "POST",
      headers: { Authorization: "Bearer firebase-owner-id-token", "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    }), ENV);
    assert.equal(response.status, 200);
    assert.equal(captured.url, "https://api-origin.example.net/v1/owner/websocket/server");
    assert.equal(captured.headers.get("Authorization"), "Bearer firebase-owner-id-token");
    assert.deepEqual(await captured.json(), { enabled: false });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("batched owner market-feed shutdown forwards one authenticated POST with an empty JSON body", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (upstream) => {
    captured = upstream;
    return new Response(JSON.stringify({
      status: "stopped", enabled: false, confirmed: true, providers: [],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const response = await worker.fetch(request("/v1/owner/market-feeds/off", {
      method: "POST",
      headers: {
        Authorization: "Bearer firebase-owner-id-token",
        "Content-Type": "application/json",
      },
      body: "{}",
    }), ENV);
    assert.equal(response.status, 200);
    assert.equal(captured.url, "https://api-origin.example.net/v1/owner/market-feeds/off");
    assert.equal(captured.method, "POST");
    assert.equal(captured.headers.get("Authorization"), "Bearer firebase-owner-id-token");
    assert.deepEqual(await captured.json(), {});
    assert.equal((await response.json()).confirmed, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("owner control POST rejects malformed and oversized declared Content-Length before origin forwarding", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalls = 0;
  globalThis.fetch = async () => { upstreamCalls += 1; return new Response("unexpected", { status: 200 }); };
  try {
    const malformed = await worker.fetch(request("/v1/owner/websocket/server", {
      method: "POST",
      headers: { Authorization: "Bearer owner-token", "Content-Type": "application/json", "Content-Length": "01" },
      body: "{}",
    }), ENV);
    assert.equal(malformed.status, 400);
    assert.deepEqual(await malformed.json(), { error: "invalid_content_length" });

    const oversized = await worker.fetch(request("/v1/owner/websocket/server", {
      method: "POST",
      headers: { Authorization: "Bearer owner-token", "Content-Type": "application/json", "Content-Length": String(16 * 1024 + 1) },
      body: "{}",
    }), ENV);
    assert.equal(oversized.status, 413);
    assert.deepEqual(await oversized.json(), { error: "request_body_too_large" });
    assert.equal(upstreamCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("owner control POST enforces the body cap while streaming chunked input", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalls = 0;
  globalThis.fetch = async () => { upstreamCalls += 1; return new Response("unexpected", { status: 200 }); };
  try {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(16 * 1024));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    });
    const incoming = new Request("https://dezzta-chart-edge.workers.dev/v1/owner/websocket/server", {
      method: "POST",
      headers: { Authorization: "Bearer owner-token", "Content-Type": "application/json" },
      body,
      duplex: "half",
    });
    const response = await worker.fetch(incoming, ENV);
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "request_body_too_large" });
    assert.equal(upstreamCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("WebSocket route requires an actual upgrade and rejects upgrades on HTTP routes", () => {
  assert.equal(validateIngressRequest(request("/ws/market-data"), ENV).response.status, 426);
  assert.equal(validateIngressRequest(request("/health", { headers: { Upgrade: "websocket" } }), ENV).response.status, 400);
});
test("production origin must be HTTPS, DNS-based, public-looking and pathless", () => {
  for (const value of [undefined, "http://api-origin.example.net", "https://user:pass@api-origin.example.net",
    "https://api-origin.example.net/path", "https://localhost", "https://backend.local", "https://10.0.0.4",
    "https://192.168.1.2", "https://172.16.0.5", "https://dezzta-chart-edge.workers.dev", "https://127.0.0.1",
    "https://localhost.", "https://backend.local.", "https://foo.localhost.",
    "https://worker.workers.dev.", "https://metadata.google.internal", "https://nas.lan",
    "https://service.test", "https://service.invalid", "https://service.example",
    "https://service.home.arpa", "https://service.onion", "https://service.alt",
    "https://metadata.google.internal.", "https://nas.lan.", "https://api", "https://api-origin.example.net?x=1"]) {
    assert.equal(validateIngressRequest(request("/health"), { PRODUCTION_ORIGIN_URL: value }).response.status, 503, String(value));
  }
});
test("origin policy rejects URL-canonicalized non-decimal and special-use IP literals", () => {
  // WHATWG URL parsing canonicalizes legacy IPv4 spellings before the
  // hostname policy runs. Keep those forms covered so a future refactor
  // cannot accidentally treat them as ordinary DNS names.
  for (const value of [
    "https://2130706433",
    "https://0177.0.0.1",
    "https://0x7f000001",
    "https://169.254.169.254",
    "https://100.64.0.1",
    "https://[::1]",
    "https://[::ffff:127.0.0.1]",
  ]) {
    const result = validateIngressRequest(request("/health"), { PRODUCTION_ORIGIN_URL: value });
    assert.equal(result.ok, false, value);
    assert.equal(result.response.status, 503, value);
  }
});
test("ingress loop to configured origin is blocked", () => {
  const result = validateIngressRequest(new Request("https://api-origin.example.net/health"), ENV);
  assert.equal(result.response.status, 508);
});
test("query string, authorization and body are preserved; spoofed proxy headers are stripped", async () => {
  const originalFetch = globalThis.fetch; let captured;
  globalThis.fetch = async (upstream) => { captured = upstream; return new Response('{"accepted":true}', { status: 200 }); };
  try {
    const response = await worker.fetch(request("/v1/auth/websocket-ticket?client=android", {
      method: "POST", headers: { Authorization: "Bearer firebase-id-token-placeholder", "Content-Type": "application/json",
        "X-Forwarded-For": "198.51.100.99", Forwarded: "for=198.51.100.99" },
      body: JSON.stringify({ series: "canonical-series-placeholder" }),
    }), ENV);
    assert.equal(response.status, 200);
    assert.equal(captured.url, "https://api-origin.example.net/v1/auth/websocket-ticket?client=android");
    assert.equal(captured.headers.get("Authorization"), "Bearer firebase-id-token-placeholder");
    assert.equal(captured.headers.has("X-Forwarded-For"), false);
    assert.equal(captured.headers.has("Forwarded"), false);
    assert.deepEqual(await captured.json(), { series: "canonical-series-placeholder" });
  } finally { globalThis.fetch = originalFetch; }
});
test("credential-bearing query parameters are rejected before upstream forwarding", () => {
  for (const query of [
    "ticket=opaque", "TOKEN=opaque", "access_token=opaque", "accessToken=opaque",
    "access-token=opaque", "id_token=opaque", "idToken=opaque",
    "authorization=Bearer%20opaque", "bearerToken=opaque", "api_key=opaque",
    "apiKey=opaque", "apikey=opaque", "firebase_token=opaque",
    "firebaseToken=opaque", "firebaseIdToken=opaque", "websocketTicket=opaque",
    "jwt=opaque", "client_secret=opaque", "credential=opaque",
  ]) {
    const result = validateIngressRequest(request(`/ws/market-data?${query}`, {
      headers: { Upgrade: "websocket" },
    }), ENV);
    assert.equal(result.ok, false, query);
    assert.equal(result.response.status, 400, query);
  }
  assert.equal(validateIngressRequest(request("/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m", {
    headers: { Upgrade: "websocket" },
  }), ENV).ok, true);
});

test("BIQUOTE instrument catalog is forwarded with bearer auth through the production ingress", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (upstream) => {
    captured = upstream;
    return Response.json({
      provider: "biquote",
      dataset: "INDICATIVE",
      quoteType: "indicative",
      instruments: [],
    });
  };
  try {
    const response = await worker.fetch(request("/v1/biquote/instruments", {
      headers: { Authorization: "Bearer firebase-id-token" },
    }), ENV);
    assert.equal(response.status, 200);
    assert.equal(captured.url, "https://api-origin.example.net/v1/biquote/instruments");
    assert.equal(captured.headers.get("Authorization"), "Bearer firebase-id-token");
    assert.deepEqual((await response.json()).instruments, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MPOFAE WebSocket route forwards ticket subprotocol and preserves the actual 101 handshake", async () => {
  const originalFetch = globalThis.fetch;
  const socket = {};
  let captured;
  globalThis.fetch = async upstream => { captured = upstream; return { status: 101, webSocket: socket }; };
  try {
    const response = await worker.fetch(request("/ws/mpofae-market-data", {
      headers: { Upgrade: "websocket", Origin: "https://localhost", "Sec-WebSocket-Protocol": "dezzta.mpofae.v1, dezzta.mpofae-ticket." + "a".repeat(64) },
    }), ENV);
    assert.equal(response.status, 101);
    assert.equal(response.webSocket, socket);
    assert.equal(captured.url, "https://api-origin.example.net/ws/mpofae-market-data");
    assert.equal(captured.headers.get("Upgrade"), "websocket");
    assert.equal(captured.headers.get("Origin"), "https://localhost");
    assert.equal(captured.headers.get("Sec-WebSocket-Protocol"), "dezzta.mpofae.v1, dezzta.mpofae-ticket." + "a".repeat(64));
  } finally { globalThis.fetch = originalFetch; }
});

test("BIQUOTE quote WebSocket route forwards and preserves the actual 101 handshake", async () => {
  const originalFetch = globalThis.fetch;
  const socket = {};
  let captured;
  globalThis.fetch = async (upstream) => {
    captured = upstream;
    return { status: 101, webSocket: socket };
  };
  try {
    const response = await worker.fetch(request("/ws/biquote-quotes?canonicalInstrumentId=123e4567-e89b-42d3-a456-426614174000", {
      headers: { Upgrade: "websocket", Authorization: "Bearer short-lived-ticket" },
    }), ENV);
    assert.equal(response.status, 101);
    assert.equal(response.webSocket, socket);
    assert.equal(captured.url, "https://api-origin.example.net/ws/biquote-quotes?canonicalInstrumentId=123e4567-e89b-42d3-a456-426614174000");
    assert.equal(captured.headers.get("Upgrade"), "websocket");
    assert.equal(captured.headers.get("Authorization"), "Bearer short-lived-ticket");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Spot WebSocket ticket subprotocol is forwarded without a credential query string", async () => {
  const originalFetch = globalThis.fetch;
  const socket = {};
  let captured;
  globalThis.fetch = async (upstream) => {
    captured = upstream;
    return { status: 101, webSocket: socket };
  };
  try {
    const response = await worker.fetch(request("/ws/spot-market-data", {
      headers: {
        Upgrade: "websocket",
        "Sec-WebSocket-Protocol": "dezzta.spot.v1, dezzta.spot-ticket." + "a".repeat(64),
      },
    }), ENV);
    assert.equal(response.status, 101);
    assert.equal(response.webSocket, socket);
    assert.equal(captured.url, "https://api-origin.example.net/ws/spot-market-data");
    assert.equal(captured.headers.get("Sec-WebSocket-Protocol"),
      "dezzta.spot.v1, dezzta.spot-ticket." + "a".repeat(64));
  } finally { globalThis.fetch = originalFetch; }
});

test("WebSocket upstream handshake response is passed through without replacing it", async () => {
  const originalFetch = globalThis.fetch;
  const handshake = { status: 101, webSocket: { readyState: 1 }, marker: "origin-handshake" }; let captured;
  globalThis.fetch = async (upstream, options) => { captured = { upstream, options }; return handshake; };
  try {
    const response = await worker.fetch(request("/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m", {
      headers: {
        Upgrade: "websocket",
        Connection: "keep-alive, Upgrade",
        Authorization: "Bearer ticket-placeholder",
        "Sec-WebSocket-Key": "client-generated-key-placeholder",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Extensions": "permessage-deflate",
        "Sec-WebSocket-Protocol": "dezzta.market.v1",
      },
    }), ENV);
    assert.equal(response, handshake);
    assert.equal(captured.upstream.url, "https://api-origin.example.net/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m");
    assert.equal(captured.upstream.headers.get("Upgrade"), "websocket");
    assert.equal(captured.upstream.headers.get("Sec-WebSocket-Protocol"), "dezzta.market.v1");
    // Cloudflare's outbound WebSocket fetch implementation owns handshake
    // transport headers (Connection, Sec-WebSocket-Key/Version/Extensions).
    // Forwarding client-supplied values can conflict with runtime negotiation.
    for (const name of ["Connection", "Sec-WebSocket-Key", "Sec-WebSocket-Version", "Sec-WebSocket-Extensions"]) {
      assert.equal(captured.upstream.headers.has(name), false, name);
    }
    assert.equal(captured.upstream.redirect, "manual");
  } finally { globalThis.fetch = originalFetch; }
});
test("unavailable origin returns a bounded 502 without exposing internal details", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("sensitive internal origin detail"); };
  try {
    const response = await worker.fetch(request("/health"), ENV);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "origin_unavailable" });
  } finally { globalThis.fetch = originalFetch; }
});


test("production ingress exposes the public workers.dev endpoint without preview or custom routes", () => {
  const manifest = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(manifest.workers_dev, true);
  assert.equal(manifest.preview_urls, false);
  assert.equal(manifest.observability.enabled, false);
  assert.equal(manifest.routes, undefined);
});

test("WebSocket route rejects an origin response without a completed 101 handshake", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("origin auth gateway unavailable", { status: 503 });
  try {
    const response = await worker.fetch(request("/ws/market-data", {
      headers: { Upgrade: "websocket", Authorization: "Bearer ticket-placeholder" },
    }), ENV);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "origin_websocket_handshake_failed" });
  } finally { globalThis.fetch = originalFetch; }
});

test("WebSocket route preserves safe JSON authorization and gate rejections", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const [status, payload] of [
      [401, { error: "authentication_required" }],
      [403, { error: "instrument_not_entitled" }],
      [429, { error: "upstream_rate_limited" }],
      [503, { error: "spot_source_unapproved_or_disabled" }],
    ]) {
      globalThis.fetch = async () => Response.json(payload, { status });
      const response = await worker.fetch(request("/ws/spot-market-data", {
        headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "dezzta.spot.v1" },
      }), ENV);
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), payload);
    }
    globalThis.fetch = async () => new Response("not JSON", { status: 503 });
    const response = await worker.fetch(request("/ws/spot-market-data", {
      headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "dezzta.spot.v1" },
    }), ENV);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "origin_websocket_handshake_failed" });
  } finally { globalThis.fetch = originalFetch; }
});

test("HTTP routes reject origin redirects without exposing the Location header", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, {
    status: 302,
    headers: { Location: "https://private-origin.example.net/login" },
  });
  try {
    const response = await worker.fetch(request("/health"), ENV);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "origin_redirect_rejected" });
    assert.equal(response.headers.has("Location"), false);
  } finally { globalThis.fetch = originalFetch; }
});

test("HTTP routes reject unexpected upstream protocol upgrades", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ status: 101, webSocket: { readyState: 1 } });
  try {
    const response = await worker.fetch(request("/health"), ENV);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "unexpected_origin_protocol_upgrade" });
  } finally { globalThis.fetch = originalFetch; }
});


test("Cloudflare Service Binding can provide the production origin without a public hostname", async () => {
  let captured;
  const env = {
    PRODUCTION_ORIGIN: {
      async fetch(upstream, options) {
        captured = { upstream, options };
        return new Response(JSON.stringify({ status: "origin-ok" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  };
  const response = await worker.fetch(request("/health"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "origin-ok" });
  assert.equal(captured.upstream.url, "https://dezzta-chart-origin.internal/health");
  assert.equal(captured.upstream.redirect, "manual");
});


test("Cloudflare Service Binding preserves bounded POST body and authorization for ticket issuance", async () => {
  let captured;
  const env = {
    PRODUCTION_ORIGIN: {
      async fetch(upstream) {
        captured = upstream;
        return new Response(JSON.stringify({ purpose: "market-data", issued: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  };
  const response = await worker.fetch(request("/v1/auth/websocket-ticket?client=android", {
    method: "POST",
    headers: {
      Authorization: "Bearer firebase-id-token-placeholder",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ seriesKey: "provider:dataset:symbol:1m" }),
  }), env);
  assert.equal(response.status, 200);
  assert.equal(captured.url, "https://dezzta-chart-origin.internal/v1/auth/websocket-ticket?client=android");
  assert.equal(captured.method, "POST");
  assert.equal(captured.redirect, "manual");
  assert.equal(captured.headers.get("Authorization"), "Bearer firebase-id-token-placeholder");
  assert.deepEqual(await captured.json(), { seriesKey: "provider:dataset:symbol:1m" });
  assert.deepEqual(await response.json(), { purpose: "market-data", issued: true });
});

test("Cloudflare Service Binding preserves the real WebSocket 101 handshake", async () => {
  const handshake = { status: 101, webSocket: { readyState: 1 }, marker: "service-binding-handshake" };
  let captured;
  const env = {
    PRODUCTION_ORIGIN: {
      async fetch(upstream, options) {
        captured = { upstream, options };
        return handshake;
      },
    },
  };
  const response = await worker.fetch(request("/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m", {
    headers: { Upgrade: "websocket", Authorization: "Bearer short-lived-ticket" },
  }), env);
  assert.equal(response, handshake);
  assert.equal(captured.upstream.url, "https://dezzta-chart-origin.internal/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m");
  assert.equal(captured.upstream.headers.get("Upgrade"), "websocket");
  assert.equal(captured.upstream.headers.get("Authorization"), "Bearer short-lived-ticket");
  assert.equal(captured.upstream.redirect, "manual");
});

test("invalid Service Binding cannot bypass the missing-origin fail-closed response", () => {
  const result = validateIngressRequest(request("/health"), {
    PRODUCTION_ORIGIN: { fetch: "not-a-function" },
  });
  assert.equal(result.ok, false);
  assert.equal(result.response.status, 503);
});


test("a malformed configured Service Binding fails closed instead of falling back to a public origin URL", async () => {
  const originalFetch = globalThis.fetch;
  let publicOriginCalls = 0;
  globalThis.fetch = async () => {
    publicOriginCalls += 1;
    return new Response("unexpected public-origin fallback", { status: 200 });
  };
  try {
    const env = {
      PRODUCTION_ORIGIN: { fetch: "not-a-function" },
      PRODUCTION_ORIGIN_URL: "https://legacy-public-origin.example.net",
    };
    const validation = validateIngressRequest(request("/health"), env);
    assert.equal(validation.ok, false);
    assert.equal(validation.response.status, 503);
    const response = await worker.fetch(request("/health"), env);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "production_origin_unavailable" });
    assert.equal(publicOriginCalls, 0, "malformed binding must not trigger public-origin fallback");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("a configured Service Binding that becomes unavailable never falls back to the legacy public origin", async () => {
  const originalFetch = globalThis.fetch;
  let publicOriginCalls = 0;
  globalThis.fetch = async () => {
    publicOriginCalls += 1;
    return new Response("unexpected public-origin fallback", { status: 200 });
  };
  try {
    const env = {
      PRODUCTION_ORIGIN: {
        async fetch() {
          throw new Error("service binding unavailable");
        },
      },
      PRODUCTION_ORIGIN_URL: "https://legacy-public-origin.example.net",
    };
    const response = await worker.fetch(request("/health"), env);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "origin_unavailable" });
    assert.equal(publicOriginCalls, 0, "runtime binding failure must not trigger public-origin fallback");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Service Binding WebSocket origin must return both status 101 and a WebSocket object", async () => {
  for (const invalidHandshake of [
    new Response(JSON.stringify({ status: "not-a-websocket" }), { status: 200 }),
    { status: 101, webSocket: null },
  ]) {
    const env = {
      PRODUCTION_ORIGIN: {
        async fetch() {
          return invalidHandshake;
        },
      },
    };
    const response = await worker.fetch(request("/ws/market-data", {
      headers: { Upgrade: "websocket" },
    }), env);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "origin_websocket_handshake_failed" });
  }
});


test("Service Binding origin redirects are rejected without exposing Location", async () => {
  const env = {
    PRODUCTION_ORIGIN: {
      async fetch() {
        return new Response(null, {
          status: 307,
          headers: { Location: "https://redirect-target.example.net/private" },
        });
      },
    },
  };
  const response = await worker.fetch(request("/health"), env);
  assert.equal(response.status, 502);
  assert.equal(response.headers.has("Location"), false);
  assert.deepEqual(await response.json(), { error: "origin_redirect_rejected" });
});


test("public WSS entrypoint is available on workers.dev while preview and custom routes stay disabled", () => {
  const manifest = JSON.parse(readFileSync(new URL("../public-wss/wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(manifest.workers_dev, true, "workers.dev is the explicitly enabled public WSS ingress");
  assert.equal(manifest.preview_urls, false, "preview URLs must remain disabled");
  assert.equal(manifest.routes, undefined, "no public custom route is configured before Stage 6");
});


test("Cloudflare Service Binding forwards owner-control GET and POST with the verified bearer header", async () => {
  const captured = [];
  const env = {
    PRODUCTION_ORIGIN: {
      async fetch(upstream) {
        const body = upstream.method === "POST" ? await upstream.clone().json() : null;
        captured.push({ url: upstream.url, method: upstream.method, authorization: upstream.headers.get("Authorization"), body });
        return new Response(JSON.stringify({
          schema_version: 1,
          enabled: false,
          revision: captured.length,
          updatedAtMs: 1000 + captured.length,
          scope: "shared",
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      },
    },
  };

  const read = await worker.fetch(request("/v1/owner/websocket/server", {
    headers: { Authorization: "Bearer owner-id-token-placeholder" },
  }), env);
  assert.equal(read.status, 200);
  assert.equal((await read.json()).scope, "shared");

  const write = await worker.fetch(request("/v1/owner/websocket/server", {
    method: "POST",
    headers: {
      Authorization: "Bearer owner-id-token-placeholder",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ enabled: false }),
  }), env);
  assert.equal(write.status, 200);
  assert.equal((await write.json()).enabled, false);

  assert.deepEqual(captured, [
    {
      url: "https://dezzta-chart-origin.internal/v1/owner/websocket/server",
      method: "GET",
      authorization: "Bearer owner-id-token-placeholder",
      body: null,
    },
    {
      url: "https://dezzta-chart-origin.internal/v1/owner/websocket/server",
      method: "POST",
      authorization: "Bearer owner-id-token-placeholder",
      body: { enabled: false },
    },
  ]);
});


test("readiness endpoint is exposed only as GET and does not accept query parameters", () => {
  assert.equal(validateIngressRequest(request("/ready"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/ready", { method: "POST" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/ready?token=secret"), ENV).response.status, 400);
});


test("production ingress manifest targets the deployed public WSS Worker and private origin binding", () => {
  const manifest = readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8");
  assert.match(manifest, /"name"\s*:\s*"dezzta-chart-public-wss"/);
  assert.match(manifest, /"workers_dev"\s*:\s*true/);
  assert.match(manifest, /"preview_urls"\s*:\s*false/);
  assert.match(manifest, /"binding"\s*:\s*"PRODUCTION_ORIGIN"\s*,\s*"service"\s*:\s*"dezzta-chart-wss-origin"/);
  assert.doesNotMatch(manifest, /"name"\s*:\s*"dezzta-chart-production-ingress"/);
});

test("WSS rejection sanitizer forwards only bounded stable JSON error codes", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const safe = Response.json({ error: "gate_closed", token: "must-not-leak" }, { status: 503 });
    globalThis.fetch = async () => safe;
    const requestSafe = await worker.fetch(request("/ws/spot-market-data", {
      headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "dezzta.spot.v1" },
    }), ENV);
    assert.equal(requestSafe.status, 503);
    assert.deepEqual(await requestSafe.json(), { error: "gate_closed" });
    for (const unsafe of [
      new Response(JSON.stringify({ error: "bad error value with spaces" }), { status: 503, headers: { "content-type": "application/json" } }),
      new Response(JSON.stringify({ error: "oversized" }) + " ".repeat(16 * 1024), { status: 503, headers: { "content-type": "application/json" } }),
      new Response(JSON.stringify({ error: "unsafe" }), { status: 503, headers: { "content-type": "application/json", "set-cookie": "secret=1" } }),
    ]) {
      globalThis.fetch = async () => unsafe;
      const response = await worker.fetch(request("/ws/spot-market-data", {
        headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "dezzta.spot.v1" },
      }), ENV);
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), { error: "origin_websocket_handshake_failed" });
    }
  } finally { globalThis.fetch = originalFetch; }
});

test("public ingress preserves persisted readiness controls from the origin service binding", async () => {
  const expected = {
    status: "ready",
    service: "dezzta-chart-native-backend",
    websocketServerEnabled: false,
    spot: { ingestEnabled: false },
    ctrader: { enabled: false },
    ohlcv: { serverEnabled: false },
  };
  let captured;
  const env = {
    PRODUCTION_ORIGIN: {
      async fetch(upstream) {
        captured = upstream;
        return Response.json(expected, { status: 200 });
      },
    },
  };
  const response = await worker.fetch(request("/ready"), env);
  assert.equal(response.status, 200);
  assert.equal(captured.url, "https://dezzta-chart-origin.internal/ready");
  assert.deepEqual(await response.json(), expected);
});


test("production ingress forwards the owner-only Spot catalogue sync POST through the Service Binding", async () => {
  let captured;
  const env = {
    PRODUCTION_ORIGIN: {
      async fetch(upstream) {
        captured = upstream;
        assert.equal(upstream.url, "https://dezzta-chart-origin.internal/v1/owner/spot/catalog/sync");
        assert.equal(upstream.method, "POST");
        assert.equal(upstream.headers.get("authorization"), "Bearer firebase-owner-id-token");
        assert.equal(upstream.body, null);
        return Response.json({
          provider: "binance_spot",
          dataset: "SPOT",
          marketType: "spot",
          source: "binance_public_exchange_info",
          symbolCount: 2,
        });
      },
    },
  };
  const response = await worker.fetch(request("/v1/owner/spot/catalog/sync", {
    method: "POST",
    headers: { Authorization: "Bearer firebase-owner-id-token" },
  }), env);
  assert.ok(captured);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).symbolCount, 2);
});

test("production ingress exposes Spot catalogue sync only for owner POST/OPTIONS and rejects arbitrary query keys", () => {
  assert.equal(validateIngressRequest(request("/v1/owner/spot/catalog/sync", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/spot/catalog/sync", { method: "OPTIONS" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/spot/catalog/sync"), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/owner/spot/catalog/sync?debug=true", { method: "POST" }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/owner/spot/catalog/sync?token=secret", { method: "POST" }), ENV).response.status, 400);
});
