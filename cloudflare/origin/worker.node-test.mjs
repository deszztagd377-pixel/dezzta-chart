import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "./worker.mjs";

const base = "https://origin.internal";
const config = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));

test("origin manifest enables low-sampled, query-redacted logs and traces", () => {
  assert.equal(config.name, "dezzta-chart-wss-origin");
  assert.equal(config.observability.enabled, true);
  assert.equal(config.observability.redact_query_string, true);
  assert.deepEqual(config.observability.logs, {
    enabled: true, head_sampling_rate: 0.01, invocation_logs: true, persist: false,
  });
  assert.deepEqual(config.observability.traces, {
    enabled: true, head_sampling_rate: 0.01, persist: false,
  });
});

function binding(fetch) {
  return { FASTAPI_BACKEND: { fetch } };
}

test("health and readiness report 503 when the FastAPI Service Binding is absent", async () => {
  for (const path of ["/health", "/ready"]) {
    const response = await worker.fetch(new Request(base + path), {});
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      service: "dezzta-chart-wss-origin",
      build: "origin-native-ohclv-wss-service-binding-2026-12-12",
      status: "not_ready",
      productionMarketData: false,
      reason: "fastapi_backend_target_not_configured",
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

test("BIQUOTE instrument catalog route forwards authenticated GET without query parameters", async () => {
  const response = await worker.fetch(
    new Request(base + "/v1/biquote/instruments", {
      headers: { authorization: "Bearer firebase-id-token" },
    }),
    binding(async request => {
      assert.equal(request.url, base + "/v1/biquote/instruments");
      assert.equal(request.method, "GET");
      assert.equal(request.headers.get("authorization"), "Bearer firebase-id-token");
      return Response.json({
        provider: "biquote",
        dataset: "INDICATIVE",
        quoteType: "indicative",
        instruments: [],
      });
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).instruments, []);
});

test("BIQUOTE quote WebSocket route requires and preserves a real upstream upgrade", async () => {
  const socket = {};
  const response = await worker.fetch(
    new Request(base + "/ws/biquote-quotes?canonicalInstrumentId=123e4567-e89b-42d3-a456-426614174000", {
      headers: { Upgrade: "websocket", authorization: "Bearer short-lived-ticket" },
    }),
    binding(async request => {
      assert.equal(request.url, base + "/ws/biquote-quotes?canonicalInstrumentId=123e4567-e89b-42d3-a456-426614174000");
      assert.equal(request.headers.get("Upgrade"), "websocket");
      assert.equal(request.headers.get("authorization"), "Bearer short-lived-ticket");
      return { status: 101, webSocket: socket };
    }),
  );
  assert.equal(response.status, 101);
  assert.equal(response.webSocket, socket);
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


test("WebSocket route preserves safe JSON authorization and gate rejections", async () => {
  for (const [status, payload] of [
    [401, { error: "authentication_required" }],
    [403, { error: "instrument_not_entitled" }],
    [429, { error: "upstream_rate_limited" }],
    [503, { error: "spot_market_data_disabled_or_zero_cost_gate_missing" }],
  ]) {
    const response = await worker.fetch(
      new Request(base + "/ws/spot-market-data", {
        headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "dezzta.spot.v1" },
      }),
      binding(async () => Response.json(payload, { status })),
    );
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), payload);
  }
});

test("Spot catalogue and one-time ticket endpoints forward through origin", async () => {
  const seen = [];
  const catalogue = await worker.fetch(new Request(base + "/v1/spot/instruments", {
    headers: { authorization: "Bearer firebase-id-token" },
  }), binding(async request => {
    seen.push({ url: request.url, method: request.method, auth: request.headers.get("authorization") });
    return Response.json({ provider: "binance_spot", dataset: "SPOT", marketType: "spot", instruments: [] });
  }));
  assert.equal(catalogue.status, 200);
  assert.deepEqual(seen[0], { url: base + "/v1/spot/instruments", method: "GET", auth: "Bearer firebase-id-token" });

  const publicCatalogue = await worker.fetch(new Request(base + "/v1/public/spot/instruments"), binding(async request => {
    seen.push({ url: request.url, method: request.method, auth: request.headers.get("authorization") });
    return Response.json({ provider: "binance_spot", dataset: "SPOT", marketType: "spot",
      access: "public-read-only", instruments: [] });
  }));
  assert.equal(publicCatalogue.status, 200);
  assert.deepEqual(seen[1], { url: base + "/v1/public/spot/instruments", method: "GET", auth: null });

  const rejectedPublicQuery = await worker.fetch(new Request(base + "/v1/public/spot/instruments?token=secret"), binding(async () => {
    throw new Error("credential query must be rejected before forwarding");
  }));
  assert.equal(rejectedPublicQuery.status, 400);
  assert.deepEqual(await rejectedPublicQuery.json(), { error: "credentials_in_query_not_allowed" });

  const ticket = await worker.fetch(new Request(base + "/v1/auth/spot-websocket-ticket", {
    method: "POST",
    headers: { authorization: "Bearer firebase-id-token", "content-type": "application/json" },
    body: JSON.stringify({ symbol: "BTCUSDT", canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000" }),
  }), binding(async request => {
    seen.push({ url: request.url, method: request.method, body: await request.json() });
    return Response.json({ purpose: "binance-spot-market-data", expiresIn: 90 });
  }));
  assert.equal(ticket.status, 200);
  assert.deepEqual(seen[2], { url: base + "/v1/auth/spot-websocket-ticket", method: "POST",
    body: { symbol: "BTCUSDT", canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000" } });
  const mpofaeBody = { canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000", providers: ["lighter"] };
  const mpofaeTicket = await worker.fetch(new Request(base + "/v1/auth/mpofae-websocket-ticket", {
    method: "POST", headers: { authorization: "Bearer firebase-id-token", origin: "https://localhost", "content-type": "application/json" },
    body: JSON.stringify(mpofaeBody),
  }), binding(async request => {
    seen.push({ url: request.url, method: request.method, body: await request.json(), origin: request.headers.get("origin"), auth: request.headers.get("authorization") });
    return Response.json({ purpose: "mpofae-market-data", expiresIn: 90 });
  }));
  assert.equal(mpofaeTicket.status, 200);
  assert.deepEqual(seen[3], { url: base + "/v1/auth/mpofae-websocket-ticket", method: "POST", body: mpofaeBody,
    origin: "https://localhost", auth: "Bearer firebase-id-token" });
  const controlBody = { provider: "lighter", enabled: true };
  const control = await worker.fetch(new Request(base + "/v1/owner/market-feeds/control", {
    method: "POST", headers: { authorization: "Bearer firebase-id-token", "content-type": "application/json" },
    body: JSON.stringify(controlBody),
  }), binding(async request => {
    seen.push({ url: request.url, method: request.method, body: await request.json(), auth: request.headers.get("authorization") });
    return Response.json({ provider: "lighter", enabled: true });
  }));
  assert.equal(control.status, 200);
  assert.deepEqual(seen[4], { url: base + "/v1/owner/market-feeds/control", method: "POST", body: controlBody, auth: "Bearer firebase-id-token" });
});


test("owner global market-feed OFF preserves backend authentication rejection", async () => {
  const response = await worker.fetch(new Request(base + "/v1/owner/market-feeds/off", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled: false }),
  }), binding(async request => {
    assert.equal(request.url, base + "/v1/owner/market-feeds/off");
    assert.equal(request.method, "POST");
    assert.equal(request.headers.has("authorization"), false);
    return Response.json({ error: "authentication_required" }, { status: 401 });
  }));
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "authentication_required" });
});

test("owner global market-feed OFF route forwards authenticated POST to backend", async () => {
  const response = await worker.fetch(new Request(base + "/v1/owner/market-feeds/off", {
    method: "POST",
    headers: {
      authorization: "Bearer firebase-owner-id-token",
      "content-type": "application/json",
    },
    body: JSON.stringify({ enabled: false }),
  }), binding(async request => {
    assert.equal(request.url, base + "/v1/owner/market-feeds/off");
    assert.equal(request.method, "POST");
    assert.equal(request.headers.get("authorization"), "Bearer firebase-owner-id-token");
    assert.deepEqual(await request.json(), { enabled: false });
    return Response.json({ status: "stopped", enabled: false, confirmed: true });
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "stopped", enabled: false, confirmed: true });
});

test("administrator Global OFF route is exposed through origin and preserves backend authentication", async () => {
  const response = await worker.fetch(new Request(base + "/v1/admin/market-feeds/global", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled: false }),
  }), binding(async request => {
    assert.equal(request.url, base + "/v1/admin/market-feeds/global");
    assert.equal(request.method, "POST");
    assert.equal(request.headers.has("authorization"), false);
    return Response.json({ error: "authentication_required" }, { status: 401 });
  }));
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "authentication_required" });
});

test("Spot downstream WSS forwards only the negotiated non-secret protocol to backend", async () => {
  const socket = {};
  const response = await worker.fetch(new Request(base + "/ws/spot-market-data", {
    headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "dezzta.spot.v1" },
  }), binding(async request => {
    assert.equal(request.url, base + "/ws/spot-market-data");
    assert.equal(request.headers.get("Upgrade"), "websocket");
    assert.equal(request.headers.get("Sec-WebSocket-Protocol"), "dezzta.spot.v1");
    return { status: 101, webSocket: socket };
  }));
  assert.equal(response.status, 101);
  assert.equal(response.webSocket, socket);
});

test("origin accepts CORS preflight and forwards it to the backend binding", async () => {
  let captured;
  const response = await worker.fetch(new Request(base + "/v1/auth/websocket-ticket", {
    method: "OPTIONS",
    headers: {
      Origin: "https://dezzta-chart.vercel.app",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type",
    },
  }), binding(async request => {
    captured = request;
    return new Response(null, { status: 204 });
  }));
  assert.equal(response.status, 204);
  assert.equal(captured.method, "OPTIONS");
  assert.equal(captured.headers.get("access-control-request-method"), "POST");
  assert.equal(captured.headers.get("access-control-request-headers"), "authorization,content-type");
});
test("origin rejects CORS preflight methods not exposed by the route", async () => {
  const response = await worker.fetch(new Request(base + "/health", {
    method: "OPTIONS",
    headers: { "Access-Control-Request-Method": "POST" },
  }), binding(async () => { throw new Error("backend must not be called"); }));
  assert.equal(response.status, 405);
  assert.deepEqual(await response.json(), { error: "method_not_allowed" });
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
    ["/v1/ohlcv?debug=true", "GET", {}, 400, "query_parameter_not_allowed"],
    ["/v1/providers/health", "POST", {}, 405, "method_not_allowed"],
    ["/v1/providers/health?debug=true", "GET", {}, 400, "query_parameter_not_allowed"],
    ["/v1/public/auth/config", "POST", {}, 405, "method_not_allowed"],
    ["/v1/public/auth/config?debug=true", "GET", {}, 400, "query_parameter_not_allowed"],
    ["/v1/public/auth/config?token=secret", "GET", {}, 400, "credentials_in_query_not_allowed"],
    ["/v1/providers/health?token=secret", "GET", {}, 400, "credentials_in_query_not_allowed"],
    ["/v1/owner/ohlcv/server?debug=true", "GET", {}, 400, "query_parameter_not_allowed"],
    ["/v1/biquote/instruments?debug=true", "GET", {}, 400, "query_parameter_not_allowed"],
    ["/v1/spot/instruments?debug=true", "GET", {}, 400, "query_parameter_not_allowed"],
    ["/ws/spot-market-data?ticket=secret", "GET", { Upgrade: "websocket" }, 400, "credentials_in_query_not_allowed"],
    ["/ws/spot-market-data", "GET", {}, 426, "websocket_upgrade_required"],
    ["/v1/biquote/instruments", "POST", {}, 405, "method_not_allowed"],
    ["/ws/biquote-quotes?ticket=secret", "GET", { Upgrade: "websocket" }, 400, "credentials_in_query_not_allowed"],
    ["/ws/biquote-quotes", "GET", {}, 426, "websocket_upgrade_required"],
  ];
  for (const [path, method, headers, status, error] of cases) {
    const response = await worker.fetch(new Request(base + path, { method, headers }), env);
    assert.equal(response.status, status, path);
    assert.deepEqual(await response.json(), { error }, path);
  }
});

test("origin forwards OHLCV REST and owner-control routes to the native backend binding", async () => {
  const captured = [];
  const response = await worker.fetch(new Request(base + "/v1/ohlcv?provider=databento&dataset=GLBX.MDP3&publisher_id=1&instrument_id=42&raw_symbol=ESZ6&timeframe=1m&bucket_policy=UTC_FIXED_V1"), binding(async request => {
    captured.push({ url: request.url, method: request.method });
    return Response.json({ type: "market_data.ohlcv.snapshot", count: 0, bars: [] });
  }));
  assert.equal(response.status, 200);
  assert.equal(captured[0].method, "GET");
  assert.match(captured[0].url, /\/v1\/ohlcv\?/);

  const control = await worker.fetch(new Request(base + "/v1/owner/ohlcv/server", {
    method: "GET", headers: { Authorization: "Bearer owner-token" },
  }), binding(async request => {
    captured.push({ url: request.url, method: request.method, authorization: request.headers.get("authorization") });
    return Response.json({ scope: "ohlcv", enabled: false });
  }));
  assert.equal(control.status, 200);
  assert.equal(captured[1].method, "GET");
  assert.equal(captured[1].authorization, "Bearer owner-token");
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


test("fixed HTTPS backend URL forwards requests to the configured Tunnel hostname", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (request, init) => {
    captured = { request, init };
    return Response.json({ status: "ok", service: "dezzta-chart-backend" });
  };
  try {
    const response = await worker.fetch(
      new Request(base + "/health"),
      { FASTAPI_BACKEND_URL: "https://api.example.com" },
    );
    assert.equal(captured.request.url, "https://api.example.com/health");
    assert.equal(captured.init.redirect, "manual");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok", service: "dezzta-chart-backend" });
  } finally { globalThis.fetch = originalFetch; }
});

test("HTTPS backend URL preserves ticket route, query, bearer and request body", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (request, init) => {
    captured = { request, init, body: await request.text() };
    return Response.json({ ticket: "single-use-ticket" });
  };
  try {
    const response = await worker.fetch(
      new Request(base + "/v1/auth/websocket-ticket?client=android", {
        method: "POST",
        headers: { authorization: "Bearer test-token", "content-type": "application/json" },
        body: JSON.stringify({ series: "canonical-series" }),
      }),
      { FASTAPI_BACKEND_URL: "https://api.example.com" },
    );
    assert.equal(captured.request.url, "https://api.example.com/v1/auth/websocket-ticket?client=android");
    assert.equal(captured.request.headers.get("authorization"), "Bearer test-token");
    assert.deepEqual(JSON.parse(captured.body), { series: "canonical-series" });
    assert.equal(captured.init.redirect, "manual");
    assert.equal(response.status, 200);
  } finally { globalThis.fetch = originalFetch; }
});

test("backend URL rejects insecure, local, private, Workers and malformed targets", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return Response.json({ status: "ok" }); };
  try {
    for (const value of [
      "http://api.example.com", "https://localhost", "https://127.0.0.1",
      "https://10.0.0.5", "https://192.168.1.4", "https://172.16.0.2",
      "https://backend.local", "https://worker.example.workers.dev", "https://metadata.google.internal", "https://nas.lan", "https://service.test", "https://service.invalid", "https://service.example", "https://service.home.arpa", "https://service.onion", "https://service.alt", "https://local",
      "https://user:pass@api.example.com", "https://api.example.com/path",
      "https://api.example.com?x=1", "https://api.example.com:8443",
    ]) {
      const response = await worker.fetch(new Request(base + "/health"), { FASTAPI_BACKEND_URL: value });
      assert.equal(response.status, 503, value);
    }
    assert.equal(calls, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test("HTTPS backend redirects are not followed and are rejected", async () => {
  const originalFetch = globalThis.fetch;
  let options;
  globalThis.fetch = async (_request, init) => {
    options = init;
    return new Response(null, { status: 302, headers: { location: "https://elsewhere.example/" } });
  };
  try {
    const response = await worker.fetch(new Request(base + "/health"), { FASTAPI_BACKEND_URL: "https://api.example.com" });
    assert.equal(options.redirect, "manual");
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "fastapi_redirect_rejected" });
  } finally { globalThis.fetch = originalFetch; }
});

test("Service Binding takes precedence over the HTTPS URL fallback", async () => {
  const originalFetch = globalThis.fetch;
  let externalCalls = 0;
  globalThis.fetch = async () => { externalCalls += 1; return Response.json({ status: "external" }); };
  try {
    const response = await worker.fetch(new Request(base + "/health"), {
      ...binding(async () => Response.json({ status: "binding" })),
      FASTAPI_BACKEND_URL: "https://api.example.com",
    });
    assert.deepEqual(await response.json(), { status: "binding" });
    assert.equal(externalCalls, 0);
  } finally { globalThis.fetch = originalFetch; }
});


test("HTTPS backend URL forwards the WebSocket upgrade to FastAPI", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  const socket = {};
  globalThis.fetch = async (request, init) => {
    captured = { request, init };
    return { status: 101, webSocket: socket };
  };
  try {
    const response = await worker.fetch(
      new Request(base + "/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m", {
        headers: { Upgrade: "websocket" },
      }),
      { FASTAPI_BACKEND_URL: "https://api.example.com" },
    );
    assert.equal(captured.request.url, "https://api.example.com/ws/market-data?seriesKey=provider%3Adataset%3Asymbol%3A1m");
    assert.equal(captured.request.headers.get("Upgrade"), "websocket");
    assert.equal(captured.init.redirect, "manual");
    assert.equal(response.status, 101);
    assert.equal(response.webSocket, socket);
  } finally { globalThis.fetch = originalFetch; }
});

test("HTTPS backend transport failure is returned as a sanitized 502", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("private tunnel detail"); };
  try {
    const response = await worker.fetch(
      new Request(base + "/health"),
      { FASTAPI_BACKEND_URL: "https://api.example.com" },
    );
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "fastapi_backend_unavailable" });
  } finally { globalThis.fetch = originalFetch; }
});

test("origin WSS rejection sanitizer strips arbitrary fields and rejects oversized or invalid bodies", async () => {
  const baseRequest = () => new Request(base + "/ws/spot-market-data", {
    headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "dezzta.spot.v1" },
  });
  const safe = await worker.fetch(baseRequest(), binding(async () => Response.json({
    error: "spot_market_data_disabled_or_zero_cost_gate_missing",
    token: "private-token",
    debug: { origin: "internal", stack: "private" },
  }, { status: 503 })));
  assert.equal(safe.status, 503);
  assert.deepEqual(await safe.json(), {
    error: "spot_market_data_disabled_or_zero_cost_gate_missing",
  });
  for (const upstream of [
    Response.json({ error: "invalid error text", private: true }, { status: 503 }),
    new Response(JSON.stringify({ error: "oversized" }), {
      status: 503,
      headers: { "content-type": "application/json", "content-length": String(16 * 1024 + 1) },
    }),
    new Response(JSON.stringify({ error: "oversized" }) + " ".repeat(16 * 1024), {
      status: 503,
      headers: { "content-type": "application/json" },
    }),
    new Response(JSON.stringify({ error: "wrong type" }), {
      status: 503,
      headers: { "content-type": "text/plain" },
    }),
  ]) {
    const response = await worker.fetch(baseRequest(), binding(async () => upstream));
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "fastapi_websocket_handshake_failed" });
  }
});

test("OHLCV snapshot route preserves the frontend seriesKey query to the backend", async () => {
  const path = "/v1/ohlcv?provider=databento&dataset=GLBX.MDP3&publisher_id=1&instrument_id=42&raw_symbol=ESZ6&timeframe=1m&seriesKey=chart.ESZ6.1m";
  let seen;
  const response = await worker.fetch(new Request(base + path), binding(async request => {
    seen = request.url;
    return Response.json({ state: "unavailable", bars: [] });
  }));
  assert.equal(response.status, 200);
  assert.equal(seen, base + path);
});

test("owner-only Spot upstream control route forwards authenticated requests to native backend", async () => {
  const response = await worker.fetch(new Request(base + "/v1/owner/spot/upstream", {
    method: "POST",
    headers: { authorization: "Bearer firebase-owner-id-token", "content-type": "application/json" },
    body: JSON.stringify({ enabled: false, symbols: [] }),
  }), binding(async request => {
    assert.equal(request.url, base + "/v1/owner/spot/upstream");
    assert.equal(request.method, "POST");
    assert.equal(request.headers.get("authorization"), "Bearer firebase-owner-id-token");
    assert.deepEqual(await request.json(), { enabled: false, symbols: [] });
    return Response.json({ status: "stopped", confirmed: true });
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "stopped", confirmed: true });
});

test("futures catalog GET and root query are forwarded to the backend", async () => {
  const response = await worker.fetch(new Request(base + "/v1/instruments?root=ES"), binding(async request => {
    assert.equal(request.url, base + "/v1/instruments?root=ES");
    assert.equal(request.method, "GET");
    return Response.json({ dataset: "GLBX.MDP3", state: "definitions_unavailable",
      supported_products: [{ root: "ES", product_name: "E-mini S&P 500 Futures" }],
      contract_count: 0, contracts: [],
      selection_policy: "No contract is auto-selected; expiry and rollover policy require explicit validation.",
      requested_root: "ES" });
  }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).requested_root, "ES");
});

test("cTrader owner control and one-time ticket routes are forwarded through the origin allowlist", async () => {
  for (const [path, method] of [
    ["/v1/owner/ctrader/server", "GET"],
    ["/v1/auth/ctrader-websocket-ticket", "POST"],
  ]) {
    const response = await worker.fetch(new Request(base + path, {
      method, headers: method === "POST" ? { "content-type": "application/json" } : {},
      body: method === "POST" ? JSON.stringify({ symbol: "EURUSD" }) : undefined,
    }), binding(async request => {
      assert.equal(new URL(request.url).pathname, path);
      assert.equal(request.method, method);
      return Response.json({ forwarded: true });
    }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { forwarded: true });
  }
});

test("MPOFAE market-data route forwards only a real WebSocket upgrade and ticket subprotocol", async () => {
  const socket = {};
  const response = await worker.fetch(new Request(base + "/ws/mpofae-market-data", {
    headers: { Upgrade: "websocket", Origin: "https://localhost", "sec-websocket-protocol": "dezzta.mpofae.v1, dezzta.mpofae-ticket." + "a".repeat(64) },
  }), binding(async request => {
    assert.equal(new URL(request.url).pathname, "/ws/mpofae-market-data");
    assert.equal(request.headers.get("Upgrade"), "websocket");
    assert.equal(request.headers.get("Origin"), "https://localhost");
    assert.equal(request.headers.get("sec-websocket-protocol"), "dezzta.mpofae.v1, dezzta.mpofae-ticket." + "a".repeat(64));
    return { status: 101, webSocket: socket };
  }));
  assert.equal(response.status, 101);
  assert.equal(response.webSocket, socket);
});

test("cTrader market-data route forwards only a real WebSocket upgrade", async () => {
  const socket = {};
  const response = await worker.fetch(new Request(base + "/ws/ctrader-market-data", {
    headers: { Upgrade: "websocket", "sec-websocket-protocol": "dezzta.ctrader.v1, dezzta.ctrader-ticket." + "a".repeat(64) },
  }), binding(async request => {
    assert.equal(new URL(request.url).pathname, "/ws/ctrader-market-data");
    assert.equal(request.headers.get("Upgrade"), "websocket");
    return { status: 101, webSocket: socket };
  }));
  assert.equal(response.status, 101);
  assert.equal(response.webSocket, socket);
});

test("origin requires a canonical instrument ID for BIQUOTE WSS", async () => {
  const invalid = await worker.fetch(new Request(base + "/ws/biquote-quotes?canonicalInstrumentId=not-a-uuid", {
    headers: { Upgrade: "websocket" },
  }), binding(async () => ({ status: 101, webSocket: {} })));
  assert.equal(invalid.status, 400);
  assert.deepEqual(await invalid.json(), { error: "invalid_canonical_instrument" });
  const missing = await worker.fetch(new Request(base + "/ws/biquote-quotes", {
    headers: { Upgrade: "websocket" },
  }), binding(async () => ({ status: 101, webSocket: {} })));
  assert.equal(missing.status, 400);
  assert.deepEqual(await missing.json(), { error: "invalid_canonical_instrument" });
  const valid = await worker.fetch(new Request(base + "/ws/biquote-quotes?canonicalInstrumentId=123e4567-e89b-42d3-a456-426614174000", {
    headers: { Upgrade: "websocket" },
  }), binding(async request => {
    assert.match(request.url, /canonicalInstrumentId=123e4567-e89b-42d3-a456-426614174000/);
    return { status: 101, webSocket: {} };
  }));
  assert.equal(valid.status, 101);
});

test("origin preserves explicit persisted WSS and OHLCV control booleans from backend readiness", async () => {
  const expected = {
    status: "ready",
    service: "dezzta-chart-native-backend",
    websocketServerEnabled: false,
    spot: { ingestEnabled: false },
    ctrader: { enabled: false },
    ohlcv: { serverEnabled: false },
  };
  let calls = 0;
  const response = await worker.fetch(
    new Request(base + "/ready"),
    binding(async request => {
      calls += 1;
      assert.equal(new URL(request.url).pathname, "/ready");
      assert.equal(request.method, "GET");
      return Response.json(expected, { status: 200 });
    }),
  );
  assert.equal(calls, 1);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), expected);
});


test("owner-only Spot catalogue sync route forwards the authenticated POST to the native backend", async () => {
  const path = "/v1/owner/spot/catalog/sync";
  let captured;
  const response = await worker.fetch(new Request(base + path, {
    method: "POST",
    headers: { authorization: "Bearer firebase-owner-id-token" },
  }), binding(async request => {
    captured = request;
    assert.equal(request.url, base + path);
    assert.equal(request.method, "POST");
    assert.equal(request.headers.get("authorization"), "Bearer firebase-owner-id-token");
    assert.equal(request.body, null);
    return Response.json({
      provider: "binance_spot",
      dataset: "SPOT",
      marketType: "spot",
      source: "binance_public_exchange_info",
      syncedSymbols: ["BTCUSDT", "ETHUSDT"],
      symbolCount: 2,
      marketDataControlChanged: false,
      providerActivationChanged: false,
    });
  }));
  assert.ok(captured);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).symbolCount, 2);

  const wrongMethod = await worker.fetch(new Request(base + path), binding(async () => {
    throw new Error("backend must not receive an unsupported method");
  }));
  assert.equal(wrongMethod.status, 405);
  assert.deepEqual(await wrongMethod.json(), { error: "method_not_allowed" });

  const credentialQuery = await worker.fetch(new Request(base + path + "?token=secret", {
    method: "POST",
  }), binding(async () => {
    throw new Error("backend must not receive credentials in the query");
  }));
  assert.equal(credentialQuery.status, 400);
  assert.deepEqual(await credentialQuery.json(), { error: "credentials_in_query_not_allowed" });
});

test("GitHub OIDC internal Spot catalogue sync route forwards POST to the native backend", async () => {
  const path = "/v1/internal/spot/catalog/sync";
  let captured;
  const payload = JSON.stringify({ provider: "binance_spot", dataset: "SPOT", symbols: [] });
  const response = await worker.fetch(new Request(base + path, {
    method: "POST",
    headers: { authorization: "Bearer github-actions-oidc-token" },
    body: payload,
  }), binding(async request => {
    captured = request;
    assert.equal(new URL(request.url).pathname, path);
    assert.equal(request.method, "POST");
    assert.equal(request.headers.get("authorization"), "Bearer github-actions-oidc-token");
    assert.equal(await request.text(), payload);
    return Response.json({ accepted: true });
  }));
  assert.ok(captured);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { accepted: true });
  const wrongMethod = await worker.fetch(new Request(base + path), binding(async () => {
    throw new Error("unsupported internal catalogue method must not reach backend");
  }));
  assert.equal(wrongMethod.status, 405);
});
