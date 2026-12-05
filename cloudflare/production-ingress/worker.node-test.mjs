import test from "node:test";
import assert from "node:assert/strict";
import worker, { fetchOriginWithTimeout, validateIngressRequest } from "./worker.mjs";
const ENV = { PRODUCTION_ORIGIN_URL: "https://api-origin.example.net" };
function request(path, { method = "GET", headers = {}, body } = {}) {
  const normalizedHeaders = new Headers(headers);
  if (method === "POST" && path.startsWith("/v1/auth/websocket-ticket") && !normalizedHeaders.has("content-type")) {
    normalizedHeaders.set("Content-Type", "application/json");
  }
  const init = { method, headers: normalizedHeaders, body };
  if (body instanceof ReadableStream) init.duplex = "half";
  return new Request(`https://dezzta-chart-edge.workers.dev${path}`, init);
}
test("only explicitly exposed API routes and methods are accepted", () => {
  assert.equal(validateIngressRequest(request("/health"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/ws/market-data", { headers: { Upgrade: "websocket" } }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/admin"), ENV).response.status, 404);
  assert.equal(validateIngressRequest(request("/health", { method: "POST" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/health?debug=true"), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket?client=android", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket?next=https%3A%2F%2Fevil.example", { method: "POST" }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/ws/market-data?seriesKey=series-a&seriesKey=series-b", {
    headers: { Upgrade: "websocket" },
  }), ENV).response.status, 400);
});
test("WebSocket route requires an actual upgrade and rejects upgrades on HTTP routes", () => {
  assert.equal(validateIngressRequest(request("/ws/market-data"), ENV).response.status, 426);
  assert.equal(validateIngressRequest(request("/health", { headers: { Upgrade: "websocket" } }), ENV).response.status, 400);
});
test("production origin must be HTTPS, DNS-based, public-looking and pathless", () => {
  for (const value of [undefined, "http://api-origin.example.net", "https://user:pass@api-origin.example.net",
    "https://api-origin.example.net/path", "https://localhost", "https://backend.local", "https://10.0.0.4",
    "https://192.168.1.2", "https://172.16.0.5", "https://dezzta-chart-edge.workers.dev", "https://127.0.0.1",
    "https://api", "https://api-origin.example.net?x=1", "https://api-origin.example.net:8443",
    "https://api-origin.example.net."]) {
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
test("origin fetch is aborted at its hard deadline and reports a typed timeout", async () => {
  const originalFetch = globalThis.fetch;
  let observedSignal;
  globalThis.fetch = async (_upstream, options) => {
    observedSignal = options.signal;
    return await new Promise((_resolve, reject) => {
      observedSignal.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "AbortError"));
      }, { once: true });
    });
  };
  try {
    await assert.rejects(
      fetchOriginWithTimeout(request("/health"), { timeoutMs: 5 }),
      (error) => error?.name === "OriginFetchTimeoutError",
    );
    assert.equal(observedSignal.aborted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("origin response settling after the deadline is rejected instead of returned", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => await new Promise((resolve) => {
    setTimeout(() => resolve(new Response("late origin response", { status: 200 })), 15);
  });
  try {
    await assert.rejects(
      fetchOriginWithTimeout(request("/health"), { timeoutMs: 5 }),
      (error) => error?.name === "OriginFetchTimeoutError",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("origin fetch cancels the pending handshake when the client disconnects", async () => {
  const originalFetch = globalThis.fetch;
  const client = new AbortController();
  let observedSignal;
  globalThis.fetch = async (_upstream, options) => {
    observedSignal = options.signal;
    return await new Promise((_resolve, reject) => {
      observedSignal.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "AbortError"));
      }, { once: true });
    });
  };
  try {
    const pending = fetchOriginWithTimeout(request("/health"), {
      timeoutMs: 5_000,
      clientSignal: client.signal,
    });
    assert.ok(observedSignal);
    client.abort();
    await assert.rejects(pending, (error) => error?.name === "AbortError");
    assert.equal(observedSignal.aborted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("origin fetch timeout bounds reject invalid deadlines before network access", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response("unexpected", { status: 200 });
  };
  try {
    for (const timeoutMs of [0, -1, 30_001, 1.5, Number.NaN]) {
      await assert.rejects(
        fetchOriginWithTimeout(request("/health"), { timeoutMs }),
        RangeError,
      );
    }
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("upstream redirects are rejected without exposing the origin Location", async () => {
  const originalFetch = globalThis.fetch;
  for (const status of [301, 302, 303, 307, 308]) {
    globalThis.fetch = async () => new Response(null, {
      status,
      headers: { Location: "https://api-origin.example.net/login" },
    });
    try {
      const response = await worker.fetch(request("/health"), ENV);
      assert.equal(response.status, 502, String(status));
      assert.deepEqual(await response.json(), { error: "origin_redirect_not_allowed" });
      assert.equal(response.headers.has("Location"), false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  }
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
test("request URLs and allowed query values are bounded", () => {
  const oversizedUrl = new Request(`https://dezzta-chart-edge.workers.dev/health?${"x".repeat(2050)}`);
  assert.equal(validateIngressRequest(oversizedUrl, ENV).response.status, 414);
  assert.equal(validateIngressRequest(request(`/ws/market-data?seriesKey=${"a".repeat(257)}`, {
    headers: { Upgrade: "websocket" },
  }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/ws/market-data?seriesKey=%00bad", {
    headers: { Upgrade: "websocket" },
  }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/auth/websocket-ticket?client=android", { method: "POST" }), ENV).ok, true);
});

test("browser Origin is preserved for backend exact-origin validation", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (upstream) => {
    captured = upstream;
    return new Response('{"accepted":true}', { status: 200 });
  };
  try {
    const response = await worker.fetch(request("/health", {
      headers: { Origin: "https://chart.example.com" },
    }), ENV);
    assert.equal(response.status, 200);
    assert.equal(captured.headers.get("Origin"), "https://chart.example.com");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("browser Origin and authenticated WebSocket handshake headers reach the configured origin unchanged", async () => {
  const originalFetch = globalThis.fetch;
  const handshake = { status: 101, webSocket: { readyState: 1 }, marker: "origin-handshake" };
  let captured;
  globalThis.fetch = async (upstream, options) => {
    captured = { upstream, options };
    return handshake;
  };
  try {
    const response = await worker.fetch(request("/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m", {
      headers: {
        Upgrade: "websocket",
        Origin: "https://chart.example.com",
        Authorization: "Bearer opaque-ticket-placeholder",
        "Sec-WebSocket-Key": "AAAAAAAAAAAAAAAAAAAAAA==",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Protocol": "market-data-v1",
        "X-Forwarded-For": "198.51.100.99",
        Forwarded: "for=198.51.100.99",
      },
    }), ENV);
    assert.equal(response, handshake);
    assert.equal(captured.upstream.url, "https://api-origin.example.net/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m");
    assert.equal(captured.upstream.headers.get("Origin"), "https://chart.example.com");
    assert.equal(captured.upstream.headers.get("Authorization"), "Bearer opaque-ticket-placeholder");
    assert.equal(captured.upstream.headers.get("Upgrade"), "websocket");
    assert.equal(captured.upstream.headers.get("Sec-WebSocket-Key"), "AAAAAAAAAAAAAAAAAAAAAA==");
    assert.equal(captured.upstream.headers.get("Sec-WebSocket-Version"), "13");
    assert.equal(captured.upstream.headers.get("Sec-WebSocket-Protocol"), "market-data-v1");
    assert.equal(captured.upstream.headers.has("X-Forwarded-For"), false);
    assert.equal(captured.upstream.headers.has("Forwarded"), false);
    assert.equal(captured.options.redirect, "manual");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

 
test("ticket issuance requires application/json and validates Content-Length", () => {
  const missingType = new Request("https://dezzta-chart-edge.workers.dev/v1/auth/websocket-ticket", { method: "POST" });
  assert.equal(validateIngressRequest(missingType, ENV).response.status, 415);
  const invalidLength = request("/v1/auth/websocket-ticket", {
    method: "POST", headers: { "Content-Length": "not-a-number" },
  });
  assert.equal(validateIngressRequest(invalidLength, ENV).response.status, 400);
  const oversizedLength = request("/v1/auth/websocket-ticket", {
    method: "POST", headers: { "Content-Length": String(16 * 1024 + 1) },
  });
  assert.equal(validateIngressRequest(oversizedLength, ENV).response.status, 413);
  const boundaryLength = request("/v1/auth/websocket-ticket", {
    method: "POST", headers: { "Content-Length": String(16 * 1024) },
  });
  assert.equal(validateIngressRequest(boundaryLength, ENV).ok, true);
});

test("ticket issuance rejects oversized streaming bodies without Content-Length", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalled = false;
  globalThis.fetch = async () => { upstreamCalled = true; return new Response("unexpected", { status: 200 }); };
  const oversized = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(16 * 1024));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
  });
  try {
    const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
      method: "POST", body: oversized,
    }), ENV);
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "ticket_request_body_too_large" });
    assert.equal(upstreamCalled, false);
  } finally { globalThis.fetch = originalFetch; }
});

test("ticket issuance enforces actual streamed size despite understated Content-Length", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalled = false;
  globalThis.fetch = async () => { upstreamCalled = true; return new Response("unexpected", { status: 200 }); };
  const oversized = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(16 * 1024));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
  });
  try {
    const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
      method: "POST", headers: { "Content-Length": "1" }, body: oversized,
    }), ENV);
    assert.equal(response.status, 413);
    assert.equal(upstreamCalled, false);
  } finally { globalThis.fetch = originalFetch; }
});

test("ticket issuance accepts the exact 16 KiB boundary and removes Content-Length before forwarding", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (upstream) => { captured = upstream; return new Response('{"accepted":true}', { status: 200 }); };
  const body = new Uint8Array(16 * 1024);
  try {
    const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
      method: "POST", headers: { "Content-Length": String(body.byteLength) }, body,
    }), ENV);
    assert.equal(response.status, 200);
    assert.equal(captured.headers.get("Content-Type"), "application/json");
    assert.equal(captured.headers.has("Content-Length"), false);
    assert.equal((await captured.arrayBuffer()).byteLength, 16 * 1024);
  } finally { globalThis.fetch = originalFetch; }
});


test("origin validation rejects browser-URL-normalized numeric private and loopback addresses", () => {
  // WHATWG URL canonicalizes alternate IPv4 spellings before hostname validation.
  // Keep these regression cases so an apparently DNS-like numeric origin cannot bypass
  // the private-address guard through decimal, hexadecimal, or octal notation.
  for (const value of [
    "https://2130706433",
    "https://0x7f000001",
    "https://0177.0.0.1",
    "https://0x0a000001",
    "https://0xc0a80101",
    "https://[::1]",
    "https://[fc00::1]",
    "https://[fe80::1]",
  ]) {
    assert.equal(
      validateIngressRequest(request("/health"), { PRODUCTION_ORIGIN_URL: value }).response.status,
      503,
      value,
    );
  }
});


