import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { validateIngressRequest } from "./worker.mjs";
import originWorker from "../origin/worker.mjs";
import nativeBackendWorker from "../native-backend/worker.mjs";
const ENV = { PRODUCTION_ORIGIN_URL: "https://api-origin.example.net" };
const request = (path, init={}) => new Request("https://dezzta-chart-http-ingress.workers.dev"+path, init);

test("HTTP ingress exposes HTTP routes and rejects all WebSocket paths/upgrades", () => {
  assert.equal(validateIngressRequest(request("/health"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/instruments?root=ES"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/public/auth/config"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/providers/health"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/providers/health", { method: "POST" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/public/auth/config?token=secret"), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/public/spot/instruments"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/mpofae-websocket-ticket", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/mpofae-websocket-ticket", { method: "GET" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/auth/mpofae-websocket-ticket?token=secret", { method: "POST" }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/owner/market-feeds/control", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/market-feeds/control", { method: "GET" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/owner/market-feeds/control?provider=lighter", { method: "POST" }), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/admin/market-feeds/global", { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/admin/market-feeds/global", { method: "GET" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/admin/market-feeds/global", { method: "DELETE" }), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/public/spot/instruments", { method: "POST" }), ENV).response.status, 405);
  for (const path of ["/ws/market-data", "/ws/biquote-quotes", "/ws/spot-market-data", "/ws/ctrader-market-data"]) {
    assert.equal(validateIngressRequest(request(path, {headers:{Upgrade:"websocket"}}), ENV).response.status, 404);
  }
  assert.equal(validateIngressRequest(request("/health", {headers:{Upgrade:"websocket"}}), ENV).response.status, 400);
});

test("HTTP ingress exposes cTrader owner control and ticket routes without exposing cTrader WebSocket on HTTP ingress", () => {
  assert.equal(validateIngressRequest(request("/v1/owner/ctrader/server"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/owner/ctrader/server", {method:"POST"}), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/ctrader-websocket-ticket", {method:"POST"}), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/auth/ctrader-websocket-ticket", {method:"GET"}), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/auth/ctrader-websocket-ticket?token=secret", {method:"POST"}), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/ws/ctrader-market-data", {headers:{Upgrade:"websocket"}}), ENV).response.status, 404);
});

test("HTTP ingress forwards authenticated global market-feed OFF to the native backend", async () => {
  let forwarded = null;
  const env = {
    PRODUCTION_ORIGIN: {
      async fetch(request) {
        forwarded = request;
        return new Response(JSON.stringify({
          status: "stopped", enabled: false, confirmed: true,
          providers: [
            { provider: "websocket", confirmed: true },
            { provider: "ohlcv", confirmed: true },
            { provider: "binanceSpot", confirmed: true },
            { provider: "ctrader", confirmed: true },
          ],
        }), { status: 200, headers: { "content-type": "application/json" } });
      },
    },
  };
  const response = await worker.fetch(request("/v1/owner/market-feeds/off", {
    method: "POST",
    headers: {
      Origin: "https://localhost",
      Authorization: "Bearer test-owner-token",
      "Content-Type": "application/json",
    },
    body: "{}",
  }), env);
  assert.equal(response.status, 200);
  assert.equal(new URL(forwarded.url).pathname, "/v1/owner/market-feeds/off");
  assert.equal(forwarded.method, "POST");
  assert.equal(forwarded.headers.get("authorization"), "Bearer test-owner-token");
  assert.equal(forwarded.headers.has("origin"), false);
  assert.equal((await response.json()).confirmed, true);
});

test("HTTP ingress forwards administrator Global OFF through the origin binding", async () => {
  let forwarded = null;
  const env = { PRODUCTION_ORIGIN: { async fetch(request) {
    forwarded = request;
    return Response.json({
      enabled: false, scope: "administrator-global-override", confirmed: true,
      shutdowns: { websocket: true, ohlcv: true, binanceSpot: true, legacyCtrader: true },
    });
  } } };
  const response = await worker.fetch(request("/v1/admin/market-feeds/global", {
    method: "POST",
    headers: { Origin: "https://localhost", Authorization: "Bearer admin-owner-token", "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: false }),
  }), env);
  assert.equal(response.status, 200);
  assert.equal(new URL(forwarded.url).pathname, "/v1/admin/market-feeds/global");
  assert.equal(forwarded.method, "POST");
  assert.equal(forwarded.headers.get("authorization"), "Bearer admin-owner-token");
  assert.equal(forwarded.headers.has("origin"), false);
  assert.deepEqual((await response.json()).shutdowns, {
    websocket: true, ohlcv: true, binanceSpot: true, legacyCtrader: true,
  });
});

test("HTTP ingress terminates valid CORS preflight locally and rejects invalid origins/headers", async () => {
  let forwarded=false;
  const env={PRODUCTION_ORIGIN:{async fetch(){forwarded=true;return new Response(null,{status:204});}}};
  const response=await worker.fetch(request("/health",{method:"OPTIONS",headers:{
    Origin:"https://dezzta-chart.vercel.app",
    "Access-Control-Request-Method":"GET",
    "Access-Control-Request-Headers":"accept",
  }}),env);
  assert.equal(response.status,204);
  assert.equal(response.headers.get("access-control-allow-origin"),"https://dezzta-chart.vercel.app");
  assert.ok(response.headers.get("access-control-allow-methods").split(",").map(v=>v.trim()).includes("GET"));
  assert.equal(forwarded,false,"preflight must terminate at the HTTP ingress");

  const androidPreflight=await worker.fetch(request("/v1/spot/instruments",{method:"OPTIONS",headers:{
    Origin:"https://localhost",
    "Access-Control-Request-Method":"GET",
    "Access-Control-Request-Headers":"authorization,accept",
  }}),env);
  assert.equal(androidPreflight.status,204);
  assert.equal(androidPreflight.headers.get("access-control-allow-origin"),"https://localhost");
  assert.ok(androidPreflight.headers.get("access-control-allow-headers").toLowerCase().includes("authorization"));

  const publicCatalogPreflight=await worker.fetch(request("/v1/public/spot/instruments",{method:"OPTIONS",headers:{
    Origin:"https://localhost",
    "Access-Control-Request-Method":"GET",
    "Access-Control-Request-Headers":"accept",
  }}),env);
  assert.equal(publicCatalogPreflight.status,204);
  assert.equal(publicCatalogPreflight.headers.get("access-control-allow-origin"),"https://localhost");

  const deniedOrigin=await worker.fetch(request("/health",{method:"OPTIONS",headers:{
    Origin:"https://untrusted.example","Access-Control-Request-Method":"GET",
  }}),env);
  assert.equal(deniedOrigin.status,403);

  const deniedHeader=await worker.fetch(request("/health",{method:"OPTIONS",headers:{
    Origin:"https://dezzta-chart.vercel.app",
    "Access-Control-Request-Method":"GET",
    "Access-Control-Request-Headers":"x-unknown",
  }}),env);
  assert.equal(deniedHeader.status,403);

  assert.equal(validateIngressRequest(request("/health",{method:"OPTIONS",headers:{
    "Access-Control-Request-Method":"POST",
  }}),ENV).response.status,405);
});

test("HTTP preflight applies no-store security headers and Vary Origin exactly once", async () => {
  const response=await worker.fetch(request("/health",{method:"OPTIONS",headers:{
    Origin:"https://dezzta-chart.vercel.app",
    "Access-Control-Request-Method":"GET",
  }}),{PRODUCTION_ORIGIN:{async fetch(){throw new Error("preflight must not be forwarded");}}});
  assert.equal(response.status,204);
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal(response.headers.get("x-content-type-options"),"nosniff");
  assert.equal(response.headers.get("vary"),"Origin");
});

test("HTTP ingress preserves existing Vary tokens without duplicating Origin", async () => {
  const env={PRODUCTION_ORIGIN:{async fetch(){
    return new Response("ok",{headers:{Vary:"Accept-Encoding, Origin"}});
  }}};
  const response=await worker.fetch(request("/health",{
    headers:{Origin:"https://dezzta-chart.vercel.app"},
  }),env);
  const vary=response.headers.get("vary").split(",").map(value=>value.trim().toLowerCase());
  assert.deepEqual(vary.sort(),["accept-encoding","origin"]);
});

test("HTTP E2E: ingress -> origin -> native backend serves health and explicit empty futures catalogue", async () => {
  const env={PRODUCTION_ORIGIN:{fetch:req=>originWorker.fetch(req,{
    FASTAPI_BACKEND:{fetch:req=>nativeBackendWorker.fetch(req,{
      DB:{prepare(){return {};},batch(){}},
      CORS_ALLOWED_ORIGINS:"https://dezzta-chart.vercel.app",
    })}
  })}};
  const origin="https://dezzta-chart.vercel.app";
  const health=await worker.fetch(request("/health",{headers:{Origin:origin}}),env);
  assert.equal(health.status,200);
  assert.equal(health.headers.get("access-control-allow-origin"),origin);
  assert.equal((await health.json()).service,"dezzta-chart-native-backend");

  const catalogue=await worker.fetch(request("/v1/instruments?root=ES",{headers:{Origin:origin}}),env);
  assert.equal(catalogue.status,200);
  assert.equal(catalogue.headers.get("access-control-allow-origin"),origin);
  assert.deepEqual(await catalogue.json(),{
    dataset:"unavailable",
    requested_root:"ES",
    state:"definitions_unavailable",
    supported_products:[
      {root:"ES",product_name:"E-mini S&P 500 Futures"},
      {root:"NQ",product_name:"E-mini Nasdaq-100 Futures"},
      {root:"GC",product_name:"Gold Futures"},
    ],
    contract_count:0,
    contracts:[],
    selection_policy:"No contracts are selectable until an approved provider supplies verified futures definitions.",
  });

  // Provider-specific BIQUOTE listings remain authenticated and fail closed.
  const biquote=await worker.fetch(request("/v1/biquote/instruments",{headers:{Origin:origin}}),env);
  assert.equal(biquote.status,401);
  assert.equal(biquote.headers.get("access-control-allow-origin"),origin);
  assert.equal((await biquote.json()).error,"authentication_required");
});

test("HTTP E2E: MPOFAE account control is forwarded with Firebase authorization", async () => {
  const seen = [];
  const env = { PRODUCTION_ORIGIN: { fetch: req => originWorker.fetch(req, {
    FASTAPI_BACKEND: { fetch: async req => {
      seen.push({ path: new URL(req.url).pathname, authorization: req.headers.get("Authorization"), body: await req.json() });
      return Response.json({ provider: "lighter", enabled: true }, { status: 200 });
    } },
  }) } };
  const body = { provider: "lighter", enabled: true };
  const response = await worker.fetch(request("/v1/owner/market-feeds/control", {
    method: "POST", headers: { Authorization: "Bearer firebase-id-token", "Content-Type": "application/json" }, body: JSON.stringify(body),
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(seen, [{ path: "/v1/owner/market-feeds/control", authorization: "Bearer firebase-id-token", body }]);
});

test("HTTP E2E: validated MPOFAE ticket Origin is preserved through ingress and origin", async () => {
  const seen = [];
  const env = { PRODUCTION_ORIGIN: { fetch: req => originWorker.fetch(req, {
    FASTAPI_BACKEND: { fetch: async req => {
      seen.push({ path: new URL(req.url).pathname, origin: req.headers.get("Origin"), authorization: req.headers.get("Authorization"), body: await req.json() });
      return Response.json({ error: "probe_reached_backend" }, { status: 409 });
    } },
  }) } };
  const body = { canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000", providers: ["lighter", "alcor_exchange"] };
  const response = await worker.fetch(request("/v1/auth/mpofae-websocket-ticket", {
    method: "POST", headers: { Origin: "https://localhost", Authorization: "Bearer firebase-id-token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), env);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "probe_reached_backend" });
  assert.deepEqual(seen, [{ path: "/v1/auth/mpofae-websocket-ticket", origin: "https://localhost", authorization: "Bearer firebase-id-token", body }]);
});

test("HTTP E2E: validated Spot ticket Origin is preserved through ingress and origin", async () => {
  const seen = [];
  const env = { PRODUCTION_ORIGIN: { fetch: req => originWorker.fetch(req, {
    FASTAPI_BACKEND: { fetch: req => {
      seen.push({ path: new URL(req.url).pathname, origin: req.headers.get("Origin") });
      return nativeBackendWorker.fetch(req, {
        DB: {
          prepare(sql) {
            return {
              bind() { return this; },
              async first() {
                return sql.includes("spot_market_data_control") ? { enabled: 0 } : null;
              },
              async run() { return { success: true }; },
            };
          },
          async batch() { return []; },
        },
        CORS_ALLOWED_ORIGINS: "https://dezzta-chart.vercel.app,https://localhost",
      });
    } },
  }) } };
  const body = JSON.stringify({
    symbol: "BTCUSDT",
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  });
  const response = await worker.fetch(request("/v1/auth/spot-websocket-ticket", {
    method: "POST",
    headers: {
      Origin: "https://localhost",
      "Content-Type": "application/json",
    },
    body,
  }), env);
  assert.equal(response.status, 503, "the native Spot handler must be reached and fail closed while its feed is OFF");
  assert.deepEqual(await response.json(), { error: "spot_source_terms_or_zero_cost_billing_not_verified" });
  assert.deepEqual(seen, [{
    path: "/v1/auth/spot-websocket-ticket",
    origin: "https://localhost",
  }], "validated Capacitor Origin must reach the backend for ticket-origin binding");

  const denied = await worker.fetch(request("/v1/auth/spot-websocket-ticket", {
    method: "POST",
    headers: { Origin: "https://untrusted.example", "Content-Type": "application/json" },
    body,
  }), env);
  assert.equal(denied.status, 403);
  assert.equal(seen.length, 1, "untrusted Origin must never reach the origin/backend");
});

test("HTTP ingress manifest exposes only the dedicated HTTP Worker", () => {
  const config=JSON.parse(readFileSync(new URL("./wrangler.jsonc",import.meta.url),"utf8"));
  assert.equal(config.name,"dezzta-chart-http-ingress");
  assert.equal(config.workers_dev,true);
  assert.equal(config.preview_urls,false);
  assert.equal(Object.hasOwn(config, "limits"), false, "custom limits require Standard usage model and are excluded from Workers Free");
  assert.deepEqual(config.services,[{binding:"PRODUCTION_ORIGIN",service:"dezzta-chart-wss-origin"}]);
});


test("HTTP E2E: ingress -> origin -> native backend exposes public Firebase config and provider health", async () => {
  const DB = {
    prepare(sql) {
      return {
        bind() { return this; },
        all: async () => ({ results: [] }),
        first: async () => {
          if (sql.includes("mpofae_market_data_control")) return { enabled: 0 };
          if (sql.includes("websocket_server_control")) return { enabled: 0 };
          if (sql.includes("spot_market_data_control")) return { enabled: 1 };
          if (sql.includes("provider_symbol_mappings")) return { mapping_count: 0 };
          if (sql.includes("spot_provider_mappings")) return { mapping_count: 1389 };
          return null;
        },
      };
    },
    batch: async () => [],
  };
  const backendEnv = {
    DB,
    FIREBASE_PROJECT_ID: "dezzta-test-project",
    FIREBASE_WEB_API_KEY: "test-api-key-value-1234567890",
    FIREBASE_APP_ID: "1:123456789:web:test-app",
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BIQUOTE_SOURCE_APPROVED: "false",
    BIQUOTE_PROVIDER_TERMS_VERIFIED: "true",
    BIQUOTE_ZERO_COST_BILLING_VERIFIED: "true",
    LIGHTER_SOURCE_APPROVED: "false",
    LIGHTER_PROVIDER_TERMS_VERIFIED: "false",
    LIGHTER_ZERO_COST_BILLING_VERIFIED: "false",
    STRIKE_SOURCE_APPROVED: "false",
    STRIKE_PROVIDER_TERMS_VERIFIED: "false",
    STRIKE_ZERO_COST_BILLING_VERIFIED: "false",
    ALCOR_SOURCE_APPROVED: "false",
    ALCOR_PROVIDER_TERMS_VERIFIED: "false",
    ALCOR_ZERO_COST_BILLING_VERIFIED: "false",
    HIBACHI_SOURCE_APPROVED: "false",
    HIBACHI_PROVIDER_TERMS_VERIFIED: "false",
    HIBACHI_ZERO_COST_BILLING_VERIFIED: "false",
  };
  const env = {
    PRODUCTION_ORIGIN: {
      fetch: request => originWorker.fetch(request, {
        FASTAPI_BACKEND: { fetch: request => nativeBackendWorker.fetch(request, backendEnv) },
      }),
    },
  };

  const config = await worker.fetch(request("/v1/public/auth/config"), env);
  assert.equal(config.status, 200);
  assert.deepEqual(await config.json(), {
    apiKey: "test-api-key-value-1234567890",
    authDomain: "dezzta-test-project.firebaseapp.com",
    projectId: "dezzta-test-project",
    appId: "1:123456789:web:test-app",
  });

  const providerHealth = await worker.fetch(request("/v1/providers/health"), env);
  assert.equal(providerHealth.status, 200);
  const health = await providerHealth.json();
  assert.deepEqual(health.providers.map(provider => provider.id),
    ["binance", "biquote", "lighter", "strike_finance", "alcor_exchange", "hibachi"]);
  assert.equal(health.providers.find(provider => provider.id === "biquote").status, "blocked");
  for (const provider of health.providers.filter(item =>
    ["lighter", "strike_finance", "alcor_exchange", "hibachi"].includes(item.id))) {
    assert.equal(provider.status, "blocked");
    assert.equal(provider.reason, "rights_verification_required");
  }
  assert.equal(health.globalControls.mpofaeEnabled, false);
  assert.equal(health.legacyProviders.ctrader, "retired");

  const rejectedCredentialQuery = await worker.fetch(request("/v1/providers/health?token=secret"), env);
  assert.equal(rejectedCredentialQuery.status, 400);
  assert.deepEqual(await rejectedCredentialQuery.json(), { error: "credentials_in_query_not_allowed" });

  const preflight = await worker.fetch(request("/v1/providers/health", {
    method: "OPTIONS",
    headers: {
      Origin: "https://localhost",
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "accept",
    },
  }), env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://localhost");
});

test("HTTP ingress rejects unexposed routes, invalid methods, credentials and ambiguous query parameters", async () => {
  assert.equal(validateIngressRequest(request("/admin"), ENV).response.status, 404);
  assert.equal(validateIngressRequest(request("/health", {method:"POST"}), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request("/v1/instruments?root=ES&root=NQ"), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/instruments?token=secret"), ENV).response.status, 400);
  assert.equal(validateIngressRequest(request("/v1/instruments?unexpected=1"), ENV).response.status, 400);
  const invalidSeriesKey = await worker.fetch(request("/v1/ohlcv?provider=databento&seriesKey=bad%20key", {
    headers:{Origin:"https://dezzta-chart.vercel.app"},
  }), {PRODUCTION_ORIGIN:{async fetch(){throw new Error("invalid series key must be rejected before forwarding");}}});
  assert.equal(invalidSeriesKey.status,400);
  assert.equal(invalidSeriesKey.headers.get("access-control-allow-origin"),"https://dezzta-chart.vercel.app");
  assert.equal((await invalidSeriesKey.json()).error,"invalid_series_key");
});

test("HTTP ingress enforces bounded control bodies and fails closed on invalid origin bindings", async () => {
  let forwarded=false;
  const env={PRODUCTION_ORIGIN:{async fetch(){forwarded=true;return new Response("ok");}}};
  const oversized=await worker.fetch(request("/v1/owner/websocket/server", {
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({payload:"x".repeat(17*1024)}),
  }),env);
  assert.equal(oversized.status,413);
  assert.equal((await oversized.json()).error,"request_body_too_large");
  assert.equal(oversized.headers.get("access-control-allow-origin"),null);
  assert.equal(forwarded,false);

  const corsOversized = await worker.fetch(request("/v1/owner/websocket/server", {
    method:"POST",
    headers:{"Content-Type":"application/json",Origin:"https://dezzta-chart.vercel.app"},
    body:JSON.stringify({payload:"x".repeat(17*1024)}),
  }),env);
  assert.equal(corsOversized.status,413);
  assert.equal(corsOversized.headers.get("access-control-allow-origin"),"https://dezzta-chart.vercel.app");

  const invalidBinding=validateIngressRequest(request("/health"),{PRODUCTION_ORIGIN:{}});
  assert.equal(invalidBinding.ok,false);
  assert.equal(invalidBinding.response.status,503);
});

test("HTTP ingress never forwards origin redirects to clients", async () => {
  const env={PRODUCTION_ORIGIN:{async fetch(){return new Response(null,{status:302,headers:{Location:"https://internal.example/private"}});}}};
  const response=await worker.fetch(request("/health"),env);
  assert.equal(response.status,502);
  assert.equal((await response.json()).error,"origin_redirect_rejected");
  assert.equal(response.headers.has("location"),false);
});

test("HTTP ingress normalizes upstream security and allowed-origin CORS headers", async () => {
  const env={PRODUCTION_ORIGIN:{async fetch(){
    return new Response(JSON.stringify({status:"ok"}),{
      status:200,
      headers:{"Content-Type":"application/json"},
    });
  }}};
  const response=await worker.fetch(request("/health",{
    headers:{Origin:"https://dezzta-chart.vercel.app"},
  }),env);
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal(response.headers.get("x-content-type-options"),"nosniff");
  assert.equal(response.headers.get("access-control-allow-origin"),"https://dezzta-chart.vercel.app");
  assert.match(response.headers.get("vary") || "",/Origin/i);
  assert.equal((await response.json()).status,"ok");
});

test("HTTP ingress does not grant CORS to disallowed origins on upstream responses", async () => {
  const env={PRODUCTION_ORIGIN:{async fetch(){
    return new Response(JSON.stringify({error:"denied"}),{
      status:403,
      headers:{"Content-Type":"application/json"},
    });
  }}};
  const response=await worker.fetch(request("/health",{
    headers:{Origin:"https://untrusted.example"},
  }),env);
  assert.equal(response.status,403);
  assert.equal(response.headers.get("access-control-allow-origin"),null);
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal(response.headers.get("x-content-type-options"),"nosniff");
});


test("HTTP ingress accepts Capacitor Android origin and keeps Origin inside the ingress boundary", async () => {
  let backendSawOrigin = "not-called";
  const env={PRODUCTION_ORIGIN:{async fetch(req){
    backendSawOrigin=req.headers.get("Origin");
    return new Response(JSON.stringify({status:"ok"}),{headers:{"Content-Type":"application/json"}});
  }}};
  const response=await worker.fetch(request("/health",{
    headers:{Origin:"https://localhost",Accept:"application/json"},
  }),env);
  assert.equal(response.status,200);
  assert.equal(backendSawOrigin,null,"internal backend must not apply its separate browser CORS allowlist");
  assert.equal(response.headers.get("access-control-allow-origin"),"https://localhost");
  assert.equal((await response.json()).status,"ok");
});

test("HTTP and WSS ingress manifests remain compatible with Workers Free usage model", () => {
  for (const path of ["./wrangler.jsonc", "../production-ingress/wrangler.jsonc", "../public-wss/wrangler.jsonc"]) {
    const manifest = JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
    assert.equal(Object.hasOwn(manifest, "limits"), false,
      `${path} must not configure custom limits because Wrangler custom limits require Standard usage model`);
  }
});


test("HTTP ingress exposes and forwards the authenticated owner Spot catalogue sync route", async () => {
  const path = "/v1/owner/spot/catalog/sync";
  assert.equal(validateIngressRequest(request(path, { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request(path, { method: "OPTIONS" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request(path), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request(path + "?token=secret", { method: "POST" }), ENV).response.status, 400);

  let captured;
  const env = {
    PRODUCTION_ORIGIN: {
      async fetch(upstream) {
        captured = upstream;
        assert.equal(new URL(upstream.url).pathname, path);
        assert.equal(upstream.method, "POST");
        assert.equal(upstream.headers.get("authorization"), "Bearer firebase-owner-id-token");
        assert.equal(upstream.headers.get("origin"), null,
          "HTTP ingress owns browser CORS; the internal origin must not receive browser Origin");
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
  const response = await worker.fetch(request(path, {
    method: "POST",
    headers: {
      Origin: "https://localhost",
      Authorization: "Bearer firebase-owner-id-token",
    },
  }), env);
  assert.ok(captured);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://localhost");
  assert.equal((await response.json()).symbolCount, 2);
});


test("HTTP E2E: owner Spot catalogue sync reaches the native backend through HTTP ingress and origin", async () => {
  const seen = [];
  const origin = "https://localhost";
  const env = {
    PRODUCTION_ORIGIN: {
      fetch: req => originWorker.fetch(req, {
        FASTAPI_BACKEND: {
          fetch: req => {
            seen.push({
              path: new URL(req.url).pathname,
              method: req.method,
              authorization: req.headers.get("authorization"),
              origin: req.headers.get("origin"),
            });
            return nativeBackendWorker.fetch(req, {
              DB: { prepare() { return {}; }, async batch() { return []; } },
              WEBSOCKET_OWNER_UID: "firebase-owner-uid",
              CORS_ALLOWED_ORIGINS: origin,
            });
          },
        },
      }),
    },
  };
  const response = await worker.fetch(request("/v1/owner/spot/catalog/sync", {
    method: "POST",
    headers: { Origin: origin },
  }), env);
  assert.equal(response.status, 401,
    "the real native owner handler must reject the missing Firebase bearer token, not the proxy route");
  assert.deepEqual(await response.json(), { error: "authentication_required" });
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.deepEqual(seen, [{
    path: "/v1/owner/spot/catalog/sync",
    method: "POST",
    authorization: null,
    origin: null,
  }]);
});

test("HTTP E2E: public read-only Spot catalogue is exposed without forwarding credentials", async () => {
  const path = "/v1/public/spot/instruments";
  assert.equal(validateIngressRequest(request(path), ENV).ok, true);
  assert.equal(validateIngressRequest(request(path + "?token=secret"), ENV).response.status, 400);

  const instruments = [
    { canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000", symbol: "BTC/USDT", rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", venue: "crypto" },
    { canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174001", symbol: "ETH/USDT", rawSymbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT", venue: "crypto" },
  ];
  const forwarded = [];
  const env = {
    PRODUCTION_ORIGIN: {
      fetch: upstream => originWorker.fetch(upstream, {
        FASTAPI_BACKEND: {
          fetch: upstream => {
            forwarded.push({
              path: new URL(upstream.url).pathname,
              origin: upstream.headers.get("Origin"),
              authorization: upstream.headers.get("Authorization"),
            });
            return nativeBackendWorker.fetch(upstream, {
              DB: {
                prepare(sql) {
                  return {
                    bind() { return this; },
                    async first() {
                      return sql.includes("provider_catalog_sync_state")
                        ? { sync_state: "ready", item_count: 2 }
                        : null;
                    },
                    async all() {
                      return { results: sql.includes("spot_provider_mappings") ? instruments : [] };
                    },
                  };
                },
                async batch() { return []; },
              },
              CORS_ALLOWED_ORIGINS: "https://dezzta-chart.vercel.app,https://localhost",
            });
          },
        },
      }),
    },
  };

  const response = await worker.fetch(request(path, {
    headers: {
      Origin: "https://localhost",
      Authorization: "Bearer public-catalog-must-not-forward-this",
      Accept: "application/json",
    },
  }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://localhost");
  const payload = await response.json();
  assert.equal(payload.access, "public-read-only");
  assert.equal(payload.provider, "binance_spot");
  assert.equal(payload.instruments.length, 2);
  assert.deepEqual(forwarded, [{
    path,
    origin: null,
    authorization: null,
  }]);
});

test("HTTP ingress forwards the GitHub OIDC internal Spot catalogue sync route", async () => {
  const path = "/v1/internal/spot/catalog/sync";
  assert.equal(validateIngressRequest(request(path, { method: "POST" }), ENV).ok, true);
  assert.equal(validateIngressRequest(request(path), ENV).response.status, 405);
  assert.equal(validateIngressRequest(request(path + "?token=secret", { method: "POST" }), ENV).response.status, 400);
  let captured;
  const payload = JSON.stringify({ provider: "binance_spot", dataset: "SPOT", symbols: [] });
  const response = await worker.fetch(request(path, {
    method: "POST",
    headers: { Authorization: "Bearer github-actions-oidc-token" },
    body: payload,
  }), {
    PRODUCTION_ORIGIN: {
      async fetch(upstream) {
        captured = upstream;
        assert.equal(new URL(upstream.url).pathname, path);
        assert.equal(upstream.method, "POST");
        assert.equal(upstream.headers.get("authorization"), "Bearer github-actions-oidc-token");
        assert.equal(await upstream.text(), payload);
        return Response.json({ accepted: true });
      },
    },
  });
  assert.ok(captured);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { accepted: true });
});


test("HTTP ingress permits a bounded full Binance Spot catalogue payload without relaxing other controls", async () => {
  const path = "/v1/owner/spot/catalog/sync";
  const payload = JSON.stringify({ snapshot: "x".repeat(1024 * 1024) });
  let forwardedBody = null;
  const response = await worker.fetch(request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payload,
  }), {
    PRODUCTION_ORIGIN: {
      async fetch(upstream) {
        forwardedBody = await upstream.text();
        return Response.json({ accepted: true });
      },
    },
  });
  assert.equal(response.status, 200);
  assert.equal(forwardedBody, payload);
  assert.deepEqual(await response.json(), { accepted: true });

  const oversizedCatalogue = await worker.fetch(request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snapshot: "x".repeat(4 * 1024 * 1024) }),
  }), {
    PRODUCTION_ORIGIN: {
      async fetch() {
        throw new Error("oversized catalogue payload must not reach origin");
      },
    },
  });
  assert.equal(oversizedCatalogue.status, 413);
  assert.equal((await oversizedCatalogue.json()).error, "request_body_too_large");
});
