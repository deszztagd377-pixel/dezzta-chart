import test from "node:test";
import assert from "node:assert/strict";
import worker, { validateIngressRequest } from "./worker.mjs";
const ENV = { PRODUCTION_ORIGIN_URL: "https://api-origin.example.net" };
function request(path, { method = "GET", headers = {}, body } = {}) {
  return new Request(`https://dezzta-chart-edge.workers.dev${path}`, { method, headers, body });
}
test("only explicitly exposed API routes and methods are accepted", () => {
  assert.equal(validateIngressRequest(request("/health"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/ws/market-data", { headers: { Upgrade: "websocket" } }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/admin"), ENV).response.status, 404);
  assert.equal(validateIngressRequest(request("/health", { method: "POST" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/health?debug=true"), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket?client=android", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket?client=android", { method: "OPTIONS", headers: { Origin: "https://chart-client.example.net", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type" } }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/health", { method: "OPTIONS" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket?next=https%3A%2F%2Fevil.example", { method: "POST" }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/ws/market-data?seriesKey=series-a&seriesKey=series-b", {
    headers: { Upgrade: "websocket" },
  }), ENV).response.status, 400);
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

test("Android client marker is forwarded with Firebase identity on the ticket route", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (upstream) => {
    captured = upstream;
    return new Response(JSON.stringify({ ticket: "opaque-single-use-ticket" }), { status: 200 });
  };
  try {
    const response = await worker.fetch(request("/v1/auth/websocket-ticket?client=android", {
      method: "POST",
      headers: {
        Authorization: "Bearer firebase-id-token",
        "Content-Type": "application/json",
        "X-Dezzta-Client": "android",
      },
      body: JSON.stringify({ series: "canonical-series-test" }),
    }), ENV);
    assert.equal(response.status, 200);
    assert.equal(captured.url, "https://api-origin.example.net/v1/auth/websocket-ticket?client=android");
    assert.equal(captured.headers.get("Authorization"), "Bearer firebase-id-token");
    assert.equal(captured.headers.get("X-Dezzta-Client"), "android");
    assert.deepEqual(await captured.json(), { series: "canonical-series-test" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ticket CORS preflight forwards Origin and requested headers to FastAPI", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (upstream) => {
    captured = upstream;
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "https://chart-client.example.net",
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "authorization,content-type",
      },
    });
  };
  try {
    const response = await worker.fetch(request("/v1/auth/websocket-ticket?client=android", {
      method: "OPTIONS",
      headers: {
        Origin: "https://chart-client.example.net",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
      },
    }), ENV);
    assert.equal(response.status, 204);
    assert.equal(captured.method, "OPTIONS");
    assert.equal(captured.url, "https://api-origin.example.net/v1/auth/websocket-ticket?client=android");
    assert.equal(captured.headers.get("Origin"), "https://chart-client.example.net");
    assert.equal(captured.headers.get("Access-Control-Request-Method"), "POST");
    assert.equal(captured.headers.get("Access-Control-Request-Headers"), "authorization,content-type");
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://chart-client.example.net");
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
    "https://api", "https://api-origin.example.net?x=1"]) {
    assert.equal(validateIngressRequest(request("/health"), { PRODUCTION_ORIGIN_URL: value }).response.status, 503, String(value));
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

test("WebSocket upstream handshake response is passed through without replacing it", async () => {
  const originalFetch = globalThis.fetch;
  const handshake = { status: 101, webSocket: { readyState: 1 }, marker: "origin-handshake" }; let captured;
  globalThis.fetch = async (upstream, options) => { captured = { upstream, options }; return handshake; };
  try {
    const response = await worker.fetch(request("/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m", {
      headers: { Upgrade: "websocket", Authorization: "Bearer ticket-placeholder" },
    }), ENV);
    assert.equal(response, handshake);
    assert.equal(captured.upstream.url, "https://api-origin.example.net/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m");
    assert.equal(captured.upstream.headers.get("Upgrade"), "websocket");
    assert.equal(captured.options.redirect, "manual");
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


test("POST body exactly at the 16 KiB limit is forwarded intact", async () => {
  const originalFetch = globalThis.fetch;
  const body = "x".repeat(16 * 1024);
  let captured;
  globalThis.fetch = async (upstream) => {
    captured = upstream;
    return new Response("ok");
  };
  try {
    const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body,
    }), ENV);
    assert.equal(response.status, 200);
    assert.equal(await captured.text(), body);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("POST body above the 16 KiB limit is rejected before upstream fetch", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return new Response("unexpected");
  };
  try {
    const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
      method: "POST",
      body: "x".repeat(16 * 1024 + 1),
    }), ENV);
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "request_body_too_large" });
    assert.equal(upstreamCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("malformed and declared oversized Content-Length values fail closed", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return new Response("unexpected");
  };
  try {
    for (const [length, expectedStatus] of [
      ["16385", 413],
      ["01", 400],
      ["-1", 400],
      ["1e3", 400],
    ]) {
      const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
        method: "POST",
        headers: { "content-length": length },
      }), ENV);
      assert.equal(response.status, expectedStatus, length);
    }
    assert.equal(upstreamCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("untrusted forwarding and cookie headers are stripped while auth and Origin survive", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (upstream) => {
    captured = upstream;
    return new Response("ok");
  };
  try {
    await worker.fetch(request("/v1/auth/websocket-ticket", {
      method: "POST",
      headers: {
        Authorization: "Bearer firebase-id-token-placeholder",
        Origin: "https://chart-client.example.net",
        "X-Forwarded-For": "203.0.113.9",
        Forwarded: "for=203.0.113.9",
        Cookie: "session=placeholder",
        "X-Real-IP": "203.0.113.9",
      },
      body: "{}",
    }), ENV);
    assert.equal(captured.headers.get("Authorization"), "Bearer firebase-id-token-placeholder");
    assert.equal(captured.headers.get("Origin"), "https://chart-client.example.net");
    for (const name of ["x-forwarded-for", "forwarded", "cookie", "x-real-ip"]) {
      assert.equal(captured.headers.has(name), false, name);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
