import test from "node:test";
import assert from "node:assert/strict";
import { handleProductionIngress } from "./worker.mjs";

const enabled = {
  PRODUCTION_INGRESS_ENABLED: "true",
  BACKEND_ORIGIN: "https://backend.example.test",
};

function req(path, init = {}) {
  return new Request(`https://edge.example.test${path}`, init);
}

test("ingress is dormant by default", async () => {
  const response = await handleProductionIngress(req("/v1/auth/websocket-ticket", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  }), { PRODUCTION_INGRESS_ENABLED: "false" }, async () => {
    throw new Error("fetch must not be called while disabled");
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "production_ingress_disabled" });
});

test("only exact ticket and websocket routes are accepted", async () => {
  for (const path of ["/", "/health", "/ws/other", "/v1/auth/session", "/ws/market-data/extra"]) {
    const response = await handleProductionIngress(req(path), enabled, async () => {
      throw new Error("fetch must not be called for an unknown route");
    });
    assert.equal(response.status, 404, path);
  }
});

test("backend origin must be HTTPS and an origin only", async () => {
  for (const BACKEND_ORIGIN of [
    "http://backend.example.test",
    "https://user:pass@backend.example.test",
    "https://backend.example.test/private",
    "https://backend.example.test?token=x",
    "not a url",
  ]) {
    const response = await handleProductionIngress(req("/v1/auth/websocket-ticket", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    }), { ...enabled, BACKEND_ORIGIN }, async () => {
      throw new Error("fetch must not be called for invalid backend origin");
    });
    assert.equal(response.status, 503, BACKEND_ORIGIN);
  }
});

test("ticket endpoint forwards bearer token and Origin without cookies", async () => {
  let captured;
  const response = await handleProductionIngress(req("/v1/auth/websocket-ticket?x=1", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer firebase-id-token",
      Origin: "https://app.example.test",
      Cookie: "session=should-not-forward",
    },
    body: JSON.stringify({ series: { seriesKey: "canonical" } }),
  }), enabled, async (upstream) => {
    captured = upstream;
    return new Response(JSON.stringify({ ticket: "short-lived" }), {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "public,max-age=60", "Set-Cookie": "x=y" },
    });
  });
  assert.equal(captured.url, "https://backend.example.test/v1/auth/websocket-ticket?x=1");
  assert.equal(captured.headers.get("Authorization"), "Bearer firebase-id-token");
  assert.equal(captured.headers.get("Origin"), "https://app.example.test");
  assert.equal(captured.headers.get("Cookie"), null);
  assert.match(captured.headers.get("Cache-Control"), /no-store/);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Cache-Control"), /no-store/);
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.deepEqual(await response.json(), { ticket: "short-lived" });
});

test("ticket payload is bounded before origin fetch", async () => {
  const response = await handleProductionIngress(req("/v1/auth/websocket-ticket", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": "17000" },
    body: JSON.stringify({ data: "x".repeat(17000) }),
  }), enabled, async () => {
    throw new Error("fetch must not be called for oversized request");
  });
  assert.equal(response.status, 413);
});

test("ticket payload is bounded while streaming when Content-Length is absent", async () => {
  const oversizedBody = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(12 * 1024));
      controller.enqueue(new Uint8Array(12 * 1024));
      controller.close();
    },
  });
  const request = new Request("https://edge.example.test/v1/auth/websocket-ticket", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: oversizedBody,
    duplex: "half",
  });
  const response = await handleProductionIngress(request, enabled, async () => {
    throw new Error("fetch must not be called for oversized streamed request");
  });
  assert.equal(response.status, 413);
});

test("ticket route rejects non-JSON payloads", async () => {
  const response = await handleProductionIngress(req("/v1/auth/websocket-ticket", {
    method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}",
  }), enabled, async () => {
    throw new Error("fetch must not be called for non-JSON request");
  });
  assert.equal(response.status, 415);
});

test("WebSocket 101 response passes through without frame interception", async () => {
  let captured;
  const socket = { marker: "origin-owned-websocket" };
  const originUpgrade = { status: 101, webSocket: socket, headers: new Headers() };
  const response = await handleProductionIngress(req("/ws/market-data?seriesKey=canonical", {
    method: "GET", headers: { Upgrade: "websocket", Origin: "https://app.example.test" },
  }), enabled, async (upstream) => {
    captured = upstream;
    return originUpgrade;
  });
  assert.equal(captured.url, "https://backend.example.test/ws/market-data?seriesKey=canonical");
  assert.equal(captured.headers.get("Upgrade"), "websocket");
  assert.equal(captured.headers.get("Origin"), "https://app.example.test");
  assert.equal(response, originUpgrade);
});

test("WebSocket route requires a valid upgrade request", async () => {
  const response = await handleProductionIngress(req("/ws/market-data"), enabled, async () => {
    throw new Error("fetch must not be called without Upgrade");
  });
  assert.equal(response.status, 404);
});

test("HTTP redirects from backend are not followed or exposed", async () => {
  const response = await handleProductionIngress(req("/v1/auth/websocket-ticket", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  }), enabled, async (upstream) => {
    assert.equal(upstream.redirect, "manual");
    return new Response(null, { status: 307, headers: { Location: "https://attacker.example.test/" } });
  });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "upstream_redirect_not_permitted" });
});

test("backend transport exceptions return bounded 502 responses", async () => {
  const response = await handleProductionIngress(req("/v1/auth/websocket-ticket", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  }), enabled, async () => { throw new Error("private origin detail"); });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error#¢'W7G&VÕö‡GG÷Væf–Æ&ÆR"Ò“°§Ò“°