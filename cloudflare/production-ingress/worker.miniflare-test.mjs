import assert from "node:assert/strict";
import test from "node:test";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { fileURLToPath } from "node:url";

const ORIGIN = "https://api-origin.example.net";
const EDGE = "https://dezzta-chart-edge.workers.dev";
const BRANCH_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WORKER_PATH = fileURLToPath(new URL("./worker.mjs", import.meta.url));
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
    assert.equal(request.headers.get("x-dezzta-client"), "android");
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
          "X-Dezzta-Client": "android",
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

test("production ingress forwards ticket CORS preflight to the FastAPI origin", {
  timeout: 30_000,
}, async () => {
  const clientOrigin = "https://chart-client.example.net";
  const miniflare = await createRuntime({ outboundService: async (request) => {
    assert.equal(request.method, "OPTIONS");
    assert.equal(request.url, "https://api-origin.example.net/v1/auth/websocket-ticket?client=android");
    assert.equal(request.headers.get("origin"), clientOrigin);
    assert.equal(request.headers.get("access-control-request-method"), "POST");
    assert.equal(request.headers.get("access-control-request-headers"), "authorization,content-type");
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": clientOrigin,
        "access-control-allow-methods": "POST",
        "access-control-allow-headers": "authorization,content-type",
      },
    });
  }});
  try {
    const response = await miniflare.dispatchFetch(
      "https://dezzta-chart-edge.workers.dev/v1/auth/websocket-ticket?client=android",
      {
        method: "OPTIONS",
        headers: {
          Origin: clientOrigin,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "authorization,content-type",
        },
      },
    );
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), clientOrigin);
    assert.equal(response.headers.get("access-control-allow-methods"), "POST");
  } finally {
    await miniflare.dispose();
  }
});

test("production ingress fails closed when upstream is unavailable", {
  timeout: 30_000,
}, async () => {
  const miniflare = await createRuntime({
    origin: "https://dezzta-origin-unavailable.invalid",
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


test("production ingress bounds POST control request bodies before origin forwarding", {
  timeout: 30_000,
}, async () => {
  const forwardedLengths = [];
  const miniflare = await createRuntime({
    outboundService: async (request) => {
      const body = new Uint8Array(await request.arrayBuffer());
      forwardedLengths.push(body.byteLength);
      return new Response(JSON.stringify({ accepted: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  try {
    const atLimit = await miniflare.dispatchFetch(
      `${EDGE}/v1/auth/websocket-ticket?client=android`,
      {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: "x".repeat(16 * 1024),
      },
    );
    assert.equal(atLimit.status, 200, "exactly 16 KiB must be accepted");

    const overLimit = await miniflare.dispatchFetch(
      `${EDGE}/v1/auth/websocket-ticket?client=android`,
      {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: "x".repeat((16 * 1024) + 1),
      },
    );
    assert.equal(overLimit.status, 413);
    assert.deepEqual(await overLimit.json(), { error: "request_body_too_large" });
    assert.deepEqual(forwardedLengths, [16 * 1024], "oversized body must not reach origin");
    const chunkedOverLimit = await miniflare.dispatchFetch(
      `${EDGE}/v1/auth/websocket-ticket?client=android`,
      {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("x".repeat((16 * 1024) + 1)));
            controller.close();
          },
        }),
        duplex: "half",
      },
    );
    assert.equal(chunkedOverLimit.status, 413, "chunked body without Content-Length must be bounded");
    assert.deepEqual(await chunkedOverLimit.json(), { error: "request_body_too_large" });
    assert.deepEqual(forwardedLengths, [16 * 1024], "neither oversized body may reach origin");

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
