import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";

const base = "https://origin.internal";

function binding(fetch) {
  return { FASTAPI_BACKEND: { fetch } };
}

test("health and readiness report 503 when the FastAPI Service Binding is absent", async () => {
  for (const path of ["/health", "/ready"]) {
    const response = await worker.fetch(new Request(base + path), {});
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      service: "dezzta-chart-wss-origin",
      build: "origin-fastapi-service-binding-2026-12-11",
      status: "not_ready",
      productionMarketData: false,
      reason: "fastapi_service_binding_not_configured",
    });
  }
});

test("health is forwarded to FastAPI and its actual response is preserved", async () => {
  let calls = 0;
  const response = await worker.fetch(
    new Request(base + "/health"),
    binding(async request => {
      calls += 1;
      assert.equal(request.url, base + "/health");
      assert.equal(request.method, "GET");
      return Response.json({ status: "ok", service: "dezzta-chart-backend" });
    }),
  );
  assert.equal(calls, 1);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    service: "dezzta-chart-backend",
  });
});

test("backend readiness 503 is preserved rather than converted into a false 200", async () => {
  const response = await worker.fetch(
    new Request(base + "/ready"),
    binding(async () => Response.json({
      status: "not_ready",
      market_data_ready: false,
      reason: "production_market_data_runtime_not_configured",
    }, { status: 503 })),
  );
  assert.equal(response.status, 503);
  assert.equal((await response.json()).market_data_ready, false);
});

test("ticket exchange forwards the original bearer and JSON body to FastAPI", async () => {
  const response = await worker.fetch(
    new Request(base + "/v1/auth/websocket-ticket?client=android", {
      method: "POST",
      headers: {
        authorization: "Bearer firebase-test-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ series: "canonical-series" }),
    }),
    binding(async request => {
      assert.equal(request.method, "POST");
      assert.equal(request.headers.get("authorization"), "Bearer firebase-test-token");
      assert.deepEqual(await request.json(), { series: "canonical-series" });
      return Response.json({ ticket: "single-use-ticket" });
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ticket: "single-use-ticket" });
});

test("WebSocket route refuses an upstream HTTP response instead of faking an upgrade", async () => {
  const response = await worker.fetch(
    new Request(base + "/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m", {
      headers: { Upgrade: "websocket" },
    }),
    binding(async request => {
      assert.equal(request.headers.get("Upgrade"), "websocket");
      return new Response("backend did not upgrade", { status: 200 });
    }),
  );
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "fastapi_websocket_handshake_failed" });
});

test("backend transport failures become 502 without leaking exception details", async () => {
  const response = await worker.fetch(
    new Request(base + "/health"),
    binding(async () => { throw new Error("private transport detail"); }),
  );
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "fastapi_backend_unavailable" });
});

test("origin route and query policy rejects unexpected inputs before backend access", async () => {
  const neverCall = async () => { throw new Error("backend must not be called"); };
  const env = binding(neverCall);
  const cases = [
    ["/not-exposed", "GET", {}, 404, "route_not_exposed"],
    ["/health", "POST", {}, 405, "method_not_allowed"],
    ["/health?debug=true", "GET", {}, 400, "query_parameter_not_allowed"],
    ["/ws/market-data?ticket=secret", "GET", { Upgrade: "websocket" }, 400, "credentials_in_query_not_allowed"],
    ["/ws/market-data", "GET", {}, 426, "websocket_upgrade_required"],
  ];
  for (const [path, method, headers, status, error] of cases) {
    const response = await worker.fetch(new Request(base + path, { method, headers }), env);
    assert.equal(response.status, status, path);
    assert.deepEqual(await response.json(), { error }, path);
  }
});

test("origin rejects redirects and unexpected protocol upgrades from FastAPI", async () => {
  const redirect = await worker.fetch(
    new Request(base + "/health"),
    binding(async () => new Response(null, {
      status: 302,
      headers: { location: "https://attacker.example/" },
    })),
  );
  assert.equal(redirect.status, 502);
  assert.deepEqual(await redirect.json(), { error: "fastapi_redirect_rejected" });

  const upgrade = await worker.fetch(
    new Request(base + "/health"),
    binding(async () => Object.assign(new Response(null, { status: 200 }), {
      webSocket: {},
    })),
  );
  assert.equal(upgrade.status, 502);
  assert.deepEqual(await upgrade.json(), { error: "unexpected_backend_protocol_upgrade" });
});
