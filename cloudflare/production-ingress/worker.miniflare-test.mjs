import assert from "node:assert/strict";
import test from "node:test";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as ORIGIN_PROXY_MODULE from "../origin/worker.mjs";
import * as INGRESS_PROXY_MODULE from "./worker.mjs";

const ORIGIN = "https://api-origin.example.net";
const EDGE = "https://dezzta-chart-edge.workers.dev";
const BRANCH_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WORKER_PATH = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const PUBLIC_WSS_WORKER_PATH = fileURLToPath(new URL("../public-wss/worker.mjs", import.meta.url));
const ORIGIN_WORKER_PATH = fileURLToPath(new URL("./worker.websocket-origin-fixture.mjs", import.meta.url));

async function createRuntime({
  outboundService = async (request) => {
    throw new Error(`Unexpected outbound request: ${request.method} ${request.url}`);
  },
  origin = ORIGIN,
} = {}) {
  const options = {
    modules: [{ type: "ESModule", path: WORKER_PATH }],
    rootPath: BRANCH_ROOT,
    bindings: { PRODUCTION_ORIGIN_URL: origin },
    compatibilityDate: "2026-11-23",
  };
  if (outboundService !== null) options.outboundService = outboundService;
  const miniflare = new Miniflare(convertV4MiniflareOptions(options));
  await miniflare.ready;
  return miniflare;
}

test("production ingress forwards HTTP health through the real workerd runtime", {
  timeout: 30_000,
}, async () => {
  const miniflare = await createRuntime({ outboundService: async (request) => {
    assert.equal(request.method, "GET");
    assert.equal(request.url, `${ORIGIN}/health`);
    return new Response(JSON.stringify({ status: "ok", service: "fastapi-origin" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }});
  try {
    const response = await miniflare.dispatchFetch(`${EDGE}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok",
      service: "fastapi-origin",
    });
  } finally {
    await miniflare.dispose();
  }
});

test("production ingress preserves ticket authorization and payload while stripping spoofed proxy headers", {
  timeout: 30_000,
}, async () => {
  const miniflare = await createRuntime({ outboundService: async (request) => {
    assert.equal(request.method, "POST");
    assert.equal(request.url, `${ORIGIN}/v1/auth/websocket-ticket?client=android`);
    assert.equal(request.headers.get("authorization"), "Bearer firebase-test-token");
    assert.equal(request.headers.get("content-type"), "application/json");
    for (const name of [
      "x-forwarded-for",
      "forwarded",
      "x-forwarded-host",
      "x-forwarded-proto",
      "x-real-ip",
      "cookie",
      "x-dezzta-internal",
    ]) {
      assert.equal(request.headers.has(name), false, `upstream must not receive spoofed ${name}`);
    }
    assert.deepEqual(await request.json(), { series: "canonical-series-test" });
    return new Response(JSON.stringify({ ticket: "opaque-single-use-ticket" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }});
  try {
    const response = await miniflare.dispatchFetch(
      `${EDGE}/v1/auth/websocket-ticket?client=android`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer firebase-test-token",
          "Content-Type": "application/json",
          "X-Forwarded-For": "198.51.100.99",
          Forwarded: "for=198.51.100.99",
          Cookie: "session=must-not-cross-ingress",
          "X-Dezzta-Internal": "spoofed",
        },
        body: JSON.stringify({ series: "canonical-series-test" }),
      },
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ticket: "opaque-single-use-ticket",
    });
  } finally {
    await miniflare.dispose();
  }
});

test("production ingress fails closed when upstream is unavailable", {
  timeout: 30_000,
}, async () => {
  const miniflare = await createRuntime({
    origin: "https://dezzta-origin-unavailable.example.net",
    outboundService: null,
  });
  try {
    const response = await miniflare.dispatchFetch(`${EDGE}/health`);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "origin_unavailable" });
  } finally {
    await miniflare.dispose();
  }
});

test("production ingress route and WebSocket-upgrade policy execute inside workerd", {
  timeout: 30_000,
}, async () => {
  const miniflare = await createRuntime();
  try {
    const hiddenRoute = await miniflare.dispatchFetch(`${EDGE}/admin`);
    assert.equal(hiddenRoute.status, 404);
    assert.deepEqual(await hiddenRoute.json(), { error: "route_not_exposed" });

    const wrongMethod = await miniflare.dispatchFetch(`${EDGE}/health`, {
      method: "POST",
    });
    assert.equal(wrongMethod.status, 405);

    const missingUpgrade = await miniflare.dispatchFetch(`${EDGE}/ws/market-data`);
    assert.equal(missingUpgrade.status, 426);
    assert.deepEqual(await missingUpgrade.json(), {
      error: "websocket_upgrade_required",
    });

    const unknownQuery = await miniflare.dispatchFetch(`${EDGE}/health?debug=true`);
    assert.equal(unknownQuery.status, 400);
    assert.deepEqual(await unknownQuery.json(), {
      error: "query_parameter_not_allowed",
    });

    const duplicateSeriesKey = await miniflare.dispatchFetch(
      `${EDGE}/ws/market-data?seriesKey=first&seriesKey=second`,
      { headers: { Upgrade: "websocket" } },
    );
    assert.equal(duplicateSeriesKey.status, 400);
    assert.deepEqual(await duplicateSeriesKey.json(), {
      error: "duplicate_query_parameter_not_allowed",
    });

    // Use an actual service-bound origin fixture for the maximum accepted key.
    // The fixture returns its explicit 404 only after the Worker forwards the request.
    const maxKeyRuntime = new Miniflare(convertV4MiniflareOptions({
      workers: [
        {
          name: "production-ingress",
          modules: [{ type: "ESModule", path: WORKER_PATH }],
          rootPath: BRANCH_ROOT,
          compatibilityDate: "2026-11-23",
          bindings: { PRODUCTION_ORIGIN_URL: ORIGIN },
          outboundService: "websocket-origin",
        },
        {
          name: "websocket-origin",
          modules: [{ type: "ESModule", path: ORIGIN_WORKER_PATH }],
          rootPath: BRANCH_ROOT,
          compatibilityDate: "2026-11-23",
        },
      ],
    }));
    await maxKeyRuntime.ready;
    try {
      const maxSeriesKey = await maxKeyRuntime.dispatchFetch(
        `${EDGE}/ws/market-data?seriesKey=${"a".repeat(128)}`,
        { headers: { Upgrade: "websocket" } },
      );
      assert.equal(maxSeriesKey.status, 101, "128-character seriesKey must reach the origin and complete its WebSocket handshake");
      assert.ok(maxSeriesKey.webSocket, "origin fixture must return a live WebSocket");
    } finally {
      await maxKeyRuntime.dispose();
    }

    for (const seriesKey of ["", "a".repeat(129), "contains%20space", "slash%2Fvalue", "unicode-%E2%98%83"]) {
      const invalidSeriesKey = await miniflare.dispatchFetch(
        `${EDGE}/ws/market-data?seriesKey=${seriesKey}`,
        { headers: { Upgrade: "websocket" } },
      );
      assert.equal(invalidSeriesKey.status, 400, seriesKey);
      assert.deepEqual(await invalidSeriesKey.json(), { error: "invalid_series_key" });
    }

    for (const key of [
      "ticket", "accessToken", "access-token", "idToken", "firebaseIdToken",
      "firebaseToken", "websocketTicket", "bearerToken", "jwt", "client_secret",
    ]) {
      const credentialInQuery = await miniflare.dispatchFetch(
        `${EDGE}/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m&${key}=must-not-appear-in-url`,
        { headers: { Upgrade: "websocket" } },
      );
      assert.equal(credentialInQuery.status, 400, key);
      assert.deepEqual(await credentialInQuery.json(), {
        error: "credentials_in_query_not_allowed",
      });
    }
  } finally {
    await miniflare.dispose();
  }
});


test("production ingress proxies a real workerd WebSocket handshake and bidirectional frames through a service-bound origin", {
  timeout: 30_000,
}, async () => {
  const miniflare = new Miniflare(convertV4MiniflareOptions({
    workers: [
      {
        name: "production-ingress",
        modules: [{ type: "ESModule", path: WORKER_PATH }],
        rootPath: BRANCH_ROOT,
        compatibilityDate: "2026-11-23",
        bindings: { PRODUCTION_ORIGIN_URL: ORIGIN },
        outboundService: "websocket-origin",
      },
      {
        name: "websocket-origin",
        modules: [{ type: "ESModule", path: ORIGIN_WORKER_PATH }],
        rootPath: BRANCH_ROOT,
        compatibilityDate: "2026-11-23",
      },
    ],
  }));
  await miniflare.ready;

  let client;
  let reconnectClient;
  try {
    const response = await miniflare.dispatchFetch(
      `${EDGE}/ws/market-data?seriesKey=synthetic%3ADEMO%3AWSS%3A1m`,
      {
        method: "GET",
        headers: {
          Upgrade: "websocket",
          Authorization: "Bearer proxy-transport-test",
          Origin: "https://chart-client.example.net",
          "X-Forwarded-For": "198.51.100.77",
          Forwarded: "for=198.51.100.77",
          "X-Forwarded-Host": "attacker.example.net",
          "X-Forwarded-Proto": "http",
          "X-Real-IP": "198.51.100.77",
          Cookie: "session=must-not-cross-websocket-ingress",
          "X-Dezzta-Internal": "spoofed-websocket-control",
        },
      },
    );
    assert.equal(response.status, 101);
    assert.ok(response.webSocket);

    client = response.webSocket;
    client.accept();

    const reply = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for proxied WebSocket echo.")), 5_000);
      client.addEventListener("message", (event) => {
        clearTimeout(timer);
        resolve(String(event.data));
      }, { once: true });
      client.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("Proxied WebSocket emitted an error."));
      }, { once: true });
      client.addEventListener("close", (event) => {
        clearTimeout(timer);
        reject(new Error(`Proxied WebSocket closed before echo (code ${event.code}).`));
      }, { once: true });
    });

    client.send("dezzta-production-ingress-probe");
    assert.deepEqual(JSON.parse(await reply), {
      type: "echo",
      data: "dezzta-production-ingress-probe",
    });

    // Verify that an upstream close frame and its diagnostic code/reason reach
    // the downstream client through the Worker proxy without being rewritten.
    const upstreamClose = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for upstream close propagation.")), 5_000);
      client.addEventListener("close", (event) => {
        clearTimeout(timer);
        resolve({ code: event.code, reason: event.reason, wasClean: event.wasClean });
      }, { once: true });
      client.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("Proxied WebSocket emitted an error before upstream close propagation."));
      }, { once: true });
    });
    client.send("__close_origin__");
    const close = await upstreamClose;
    assert.equal(close.code, 1012);
    assert.equal(close.reason, "origin restart");
    // Miniflare service-bound transport reports wasClean=false for this
    // upstream-initiated close even though the close code/reason are preserved.
    // Do not promote this harness result to public-device close-handshake proof.
    assert.equal(close.wasClean, false);

    // A stateless ingress must accept a fresh downstream/upstream pair after
    // the origin closes the previous connection. Reconnection policy/backoff
    // remains the frontend client's responsibility and is tested separately.
    const reconnectResponse = await miniflare.dispatchFetch(
      `${EDGE}/ws/market-data?seriesKey=synthetic%3ADEMO%3AWSS%3A1m`,
      {
        method: "GET",
        headers: {
          Upgrade: "websocket",
          Authorization: "Bearer proxy-transport-test",
          Origin: "https://chart-client.example.net",
        },
      },
    );
    assert.equal(reconnectResponse.status, 101);
    assert.ok(reconnectResponse.webSocket);
    reconnectClient = reconnectResponse.webSocket;
    reconnectClient.accept();

    const reconnectReply = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for the post-restart WebSocket echo.")), 5_000);
      reconnectClient.addEventListener("message", (event) => {
        clearTimeout(timer);
        resolve(String(event.data));
      }, { once: true });
      reconnectClient.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("Reconnected WebSocket emitted an error."));
      }, { once: true });
      reconnectClient.addEventListener("close", (event) => {
        clearTimeout(timer);
        reject(new Error(`Reconnected WebSocket closed before echo (code ${event.code}).`));
      }, { once: true });
    });
    reconnectClient.send("post-origin-restart-reconnect");
    assert.deepEqual(JSON.parse(await reconnectReply), {
      type: "echo",
      data: "post-origin-restart-reconnect",
    });
  } finally {
    if (reconnectClient && (reconnectClient.readyState === 1 || reconnectClient.readyState === 2)) {
      try { reconnectClient.close(1000, "reconnect test complete"); } catch { /* already closing */ }
    }
    if (client && (client.readyState === 1 || client.readyState === 2)) {
      try { client.close(1000, "workerd proxy test complete"); } catch { /* already closing */ }
    }
    await miniflare.dispose();
  }
});


test("public WSS entrypoint re-exports the canonical production ingress", async () => {
  const [publicEntry, canonical] = await Promise.all([
    import(pathToFileURL(PUBLIC_WSS_WORKER_PATH).href),
    import(pathToFileURL(WORKER_PATH).href),
  ]);
  assert.equal(publicEntry.default, canonical.default);
  assert.equal(publicEntry.validateIngressRequest, canonical.validateIngressRequest);
});


test("production ingress uses a real workerd Service Binding for HTTP contracts and bidirectional WSS", {
  timeout: 30_000,
}, async () => {
  const miniflare = new Miniflare(convertV4MiniflareOptions({
    workers: [
      {
        name: "production-ingress",
        modules: [{ type: "ESModule", path: WORKER_PATH }],
        rootPath: BRANCH_ROOT,
        compatibilityDate: "2026-12-01",
        serviceBindings: {
          PRODUCTION_ORIGIN: "websocket-origin",
        },
      },
      {
        name: "websocket-origin",
        modules: [{ type: "ESModule", path: ORIGIN_WORKER_PATH }],
        rootPath: BRANCH_ROOT,
        compatibilityDate: "2026-12-01",
      },
    ],
  }));
  await miniflare.ready;

  let client;
  try {
    const health = await miniflare.dispatchFetch(`${EDGE}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), {
      status: "ok",
      service: "service-binding-origin-fixture",
    });

    const ticket = await miniflare.dispatchFetch(
      `${EDGE}/v1/auth/websocket-ticket?client=android`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer service-binding-firebase-token",
          Origin: "https://chart-client.example.net",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          canonicalInstrumentId: "00000000-0000-4000-8000-000000000001",
          series: {
            provider: "synthetic",
            dataset: "DEMO",
            rawSymbol: "WSS",
            timeframe: "1m",
          },
        }),
      },
    );
    assert.equal(ticket.status, 200);
    assert.deepEqual(await ticket.json(), {
      ticket: "service-binding-single-use-ticket-fixture",
      expiresIn: 90,
      purpose: "market-data",
    });

    const ownerRead = await miniflare.dispatchFetch(
      `${EDGE}/v1/owner/websocket/server`,
      {
        headers: { Authorization: "Bearer service-binding-owner-token" },
      },
    );
    assert.equal(ownerRead.status, 200);
    assert.deepEqual(await ownerRead.json(), {
      schema_version: 1,
      enabled: false,
      revision: 1,
      updatedAtMs: 1000,
      scope: "shared",
    });

    const ownerWrite = await miniflare.dispatchFetch(
      `${EDGE}/v1/owner/websocket/server`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer service-binding-owner-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ enabled: false }),
      },
    );
    assert.equal(ownerWrite.status, 200);
    assert.deepEqual(await ownerWrite.json(), {
      schema_version: 1,
      enabled: false,
      revision: 2,
      updatedAtMs: 1000,
      scope: "shared",
    });

    const response = await miniflare.dispatchFetch(
      `${EDGE}/ws/market-data?seriesKey=synthetic%3ADEMO%3AWSS%3A1m`,
      {
        method: "GET",
        headers: {
          Upgrade: "websocket",
          Authorization: "Bearer proxy-transport-test",
          Origin: "https://chart-client.example.net",
        },
      },
    );
    assert.equal(response.status, 101);
    assert.ok(response.webSocket);
    client = response.webSocket;
    client.accept();

    const reply = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for Service Binding WebSocket echo.")), 5_000);
      client.addEventListener("message", (event) => {
        clearTimeout(timer);
        resolve(String(event.data));
      }, { once: true });
      client.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("Service Binding WebSocket emitted an error."));
      }, { once: true });
      client.addEventListener("close", (event) => {
        clearTimeout(timer);
        reject(new Error(`Service Binding WebSocket closed before echo (code ${event.code}).`));
      }, { once: true });
    });
    client.send("service-binding-bidirectional-probe");
    assert.deepEqual(JSON.parse(await reply), {
      type: "echo",
      data: "service-binding-bidirectional-probe",
    });

    const upstreamClose = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for Service Binding close propagation.")), 5_000);
      client.addEventListener("close", (event) => {
        clearTimeout(timer);
        resolve({ code: event.code, reason: event.reason });
      }, { once: true });
      client.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("Service Binding WebSocket errored before close propagation."));
      }, { once: true });
    });
    client.send("__close_origin__");
    assert.deepEqual(await upstreamClose, {
      code: 1012,
      reason: "origin restart",
    });
  } finally {
    if (client && (client.readyState === 1 || client.readyState === 2)) {
      try { client.close(1000, "Service Binding test complete"); } catch { /* already closing */ }
    }
    await miniflare.dispose();
  }
});

test("both WSS proxy layers sanitize stable error responses and reject oversized payloads", async () => {
  const makeRequest = url => new Request(url, { method: "GET", headers: { Upgrade: "websocket" } });
  const originResponse = body => ORIGIN_PROXY_MODULE.default.fetch(
    makeRequest("https://origin.example.net/ws/spot-market-data"),
    { FASTAPI_BACKEND: { fetch: async () => new Response(body, {
      status: 503, headers: { "content-type": "application/json" },
    }) } },
  );
  const ingressResponse = body => INGRESS_PROXY_MODULE.default.fetch(
    makeRequest(EDGE + "/ws/spot-market-data"),
    { PRODUCTION_ORIGIN: { fetch: async () => new Response(body, {
      status: 503, headers: { "content-type": "application/json" },
    }) } },
  );
  for (const response of [
    await originResponse(JSON.stringify({ error: "gate_closed", internalToken: "must-not-leak" })),
    await ingressResponse(JSON.stringify({ error: "gate_closed", internalToken: "must-not-leak" })),
  ]) {
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "gate_closed" });
  }
  for (const body of [JSON.stringify({ error: "x".repeat(16 * 1024) }), "not-json"]) {
    for (const response of [await originResponse(body), await ingressResponse(body)]) {
      assert.equal(response.status, 502);
      const payload = await response.json();
      assert.ok(["fastapi_websocket_handshake_failed", "origin_websocket_handshake_failed"].includes(payload.error));
    }
  }
});

test("WSS origin preserves intentional backend 503 gate rejection instead of rewriting it as 502", async () => {
  const request = new Request("https://origin.example.net/ws/spot-market-data", {
    method: "GET",
    headers: { Upgrade: "websocket" },
  });
  const response = await ORIGIN_PROXY_MODULE.default.fetch(request, {
    FASTAPI_BACKEND: {
      fetch: async upstreamRequest => {
        assert.equal(upstreamRequest.url, request.url);
        return new Response(JSON.stringify({
          error: "spot_market_data_disabled",
        }), {
          status: 503,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      },
    },
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "spot_market_data_disabled" });
});

test("WSS origin still maps a non-error invalid handshake response to 502", async () => {
  const request = new Request("https://origin.example.net/ws/spot-market-data", {
    method: "GET",
    headers: { Upgrade: "websocket" },
  });
  const response = await ORIGIN_PROXY_MODULE.default.fetch(request, {
    FASTAPI_BACKEND: {
      fetch: async () => new Response("unexpected ordinary HTTP response", { status: 200 }),
    },
  });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "fastapi_websocket_handshake_failed" });
});


test("production ingress preserves intentional backend 503 WSS gate rejection", async () => {
  const request = new Request(EDGE + "/ws/spot-market-data", {
    method: "GET",
    headers: { Upgrade: "websocket" },
  });
  const response = await INGRESS_PROXY_MODULE.default.fetch(request, {
    PRODUCTION_ORIGIN: {
      fetch: async upstreamRequest => {
        assert.equal(new URL(upstreamRequest.url).pathname, "/ws/spot-market-data");
        assert.equal(upstreamRequest.headers.get("Upgrade"), "websocket");
        return new Response(JSON.stringify({ error: "spot_market_data_disabled" }), {
          status: 503,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      },
    },
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "spot_market_data_disabled" });
});

test("production ingress rejects an ordinary HTTP 200 as an invalid WebSocket handshake", async () => {
  const request = new Request(EDGE + "/ws/spot-market-data", {
    method: "GET",
    headers: { Upgrade: "websocket" },
  });
  const response = await INGRESS_PROXY_MODULE.default.fetch(request, {
    PRODUCTION_ORIGIN: {
      fetch: async () => new Response("ordinary HTTP response", { status: 200 }),
    },
  });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "origin_websocket_handshake_failed" });
});

test("production ingress preserves only bounded JSON WSS rejections and blocks unsafe origin responses", async () => {
  const makeRequest = () => new Request(EDGE + "/ws/spot-market-data", {
    method: "GET",
    headers: { Upgrade: "websocket" },
  });
  const responseFor = statusAndHeaders => INGRESS_PROXY_MODULE.default.fetch(makeRequest(), {
    PRODUCTION_ORIGIN: {
      fetch: async () => new Response(JSON.stringify({ error: "origin_rejected" }), {
        status: statusAndHeaders.status,
        headers: statusAndHeaders.headers,
      }),
    },
  });

  for (const status of [401, 403, 429, 503]) {
    const response = await responseFor({
      status,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: "origin_rejected" });
  }

  for (const unsafe of [
    { status: 500, headers: { "content-type": "application/json" } },
    { status: 302, headers: { "content-type": "application/json", location: "https://elsewhere.example" } },
    { status: 503, headers: { "content-type": "application/json", "set-cookie": "session=private" } },
    { status: 503, headers: { "content-type": "text/html" } },
  ]) {
    const response = await responseFor(unsafe);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "origin_websocket_handshake_failed" });
  }
});

test("production ingress exposes the cTrader read-only WebSocket route and preserves its fail-closed provider response", async () => {
  const request = new Request(EDGE + "/ws/ctrader-market-data", {
    method: "GET",
    headers: { Upgrade: "websocket" },
  });
  const response = await INGRESS_PROXY_MODULE.default.fetch(request, {
    PRODUCTION_ORIGIN: {
      fetch: async upstreamRequest => {
        assert.equal(new URL(upstreamRequest.url).pathname, "/ws/ctrader-market-data");
        assert.equal(upstreamRequest.headers.get("Upgrade"), "websocket");
        return new Response(JSON.stringify({ error: "ctrader_feed_not_configured" }), {
          status: 503,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      },
    },
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "ctrader_feed_not_configured" });
});
