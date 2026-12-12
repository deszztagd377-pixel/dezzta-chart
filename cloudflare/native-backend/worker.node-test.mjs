import test from "node:test";
import assert from "node:assert/strict";
import worker, { checkSchema, hasActiveOhlcvCatalogue, ohlcvControlPayload } from "./worker.mjs";

function request(path, { method = "GET", headers = {} } = {}) {
  return new Request("https://native-backend.example.workers.dev" + path, { method, headers });
}

function makeDb(
  tables = ["instruments", "provider_symbol_mappings", "instrument_entitlements", "websocket_tickets", "websocket_server_control", "active_quote_hubs", "provider_hub_leases", "ohlcv_provider_mappings", "ohlcv_websocket_tickets", "ohlcv_server_control"],
  missingColumns = [],
) {
  return {
    prepare(sql) {
      return {
        bind() { return this; },
        async all() {
          if (sql.includes("sqlite_master")) return { results: tables.map(name => ({ name })) };
          if (missingColumns.some(column => {
            const [table, name] = column.split(".");
            return sql.includes(`SELECT ${name} FROM ${table} LIMIT 0`);
          })) {
            throw new Error("no such column");
          }
          return { results: [] };
        },
        async first() {
          if (sql.includes("websocket_server_control")) return { enabled: 1 };
          return null;
        },
      };
    },
    async batch() { return []; },
  };
}

test("health is explicit and never claims live provider readiness", async () => {
  const response = await worker.fetch(request("/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    service: "dezzta-chart-native-backend",
    build: "native-d1-durable-quote-and-ohlcv-hubs-2026-12-12",
    backend: "cloudflare-workers",
    dataPlane: "not_ready",
  });
});

test("ready fails closed without D1 or a complete schema", async () => {
  assert.equal((await worker.fetch(request("/ready"), {})).status, 503);
  const namespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const incomplete = await worker.fetch(request("/ready"), { DB: makeDb(["instruments"]), QUOTE_HUB: namespace, OHLCV_HUB: namespace });
  assert.equal(incomplete.status, 503);
  assert.deepEqual(await incomplete.json(), {
    status: "not_ready",
    reason: "d1_schema_incomplete",
    tables: ["instruments"],
    missingTables: ["provider_symbol_mappings", "instrument_entitlements", "websocket_tickets", "websocket_server_control", "active_quote_hubs", "provider_hub_leases", "ohlcv_provider_mappings", "ohlcv_websocket_tickets", "ohlcv_server_control"],
    missingColumns: [],
  });
});

test("ready fails closed when the active quote-hub lease migration is missing", async () => {
  const namespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const response = await worker.fetch(request("/ready"), {
    DB: makeDb(undefined, ["active_quote_hubs.lease_token", "provider_hub_leases.hub_key", "provider_hub_leases.lease_token", "provider_hub_leases.updated_at_ms"]),
    QUOTE_HUB: namespace,
    OHLCV_HUB: namespace,
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    status: "not_ready",
    reason: "d1_schema_incomplete",
    tables: ["active_quote_hubs", "instrument_entitlements", "instruments", "ohlcv_provider_mappings", "ohlcv_server_control", "ohlcv_websocket_tickets", "provider_hub_leases", "provider_symbol_mappings", "websocket_server_control", "websocket_tickets"],
    missingTables: [],
    missingColumns: ["active_quote_hubs.lease_token", "provider_hub_leases.hub_key", "provider_hub_leases.lease_token", "provider_hub_leases.updated_at_ms"],
  });
});

test("ready fails closed until Firebase and owner bindings are configured", async () => {
  const namespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const response = await worker.fetch(request("/ready"), {
    DB: makeDb(),
    QUOTE_HUB: namespace,
    OHLCV_HUB: namespace,
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    status: "not_ready",
    reason: "firebase_verifier_not_configured",
  });
});

test("ready fails closed when the Durable Object binding is missing", async () => {
  const response = await worker.fetch(request("/ready"), { DB: makeDb() });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    status: "not_ready",
    reason: "durable_object_binding_missing",
  });
});

test("instrument catalogue requires Firebase authentication", async () => {
  const response = await worker.fetch(request("/v1/biquote/instruments"), { DB: makeDb() });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "authentication_required" });
});

test("instrument catalogue fails closed when Firebase verifier is not configured", async () => {
  const response = await worker.fetch(request("/v1/biquote/instruments", {
    headers: { Authorization: "Bearer " + "a".repeat(512) },
  }), { DB: makeDb(), BIQUOTE_SOURCE_APPROVED: "true" });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "identity_service_unavailable" });
});

test("ticket issuance requires a Firebase bearer token", async () => {
  const response = await worker.fetch(request("/v1/auth/websocket-ticket", { method: "POST" }), {
    DB: makeDb(),
    BIQUOTE_SOURCE_APPROVED: "true",
  });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "authentication_required" });
});

test("ticket issuance fails closed when Firebase verifier secrets are absent", async () => {
  const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + "a".repeat(512),
      "Content-Type": "application/json",
    },
  }), { DB: makeDb(), BIQUOTE_SOURCE_APPROVED: "true" });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "identity_service_unavailable" });
});

test("invalid Firebase token is rejected before any entitlement lookup", async () => {
  const db = makeDb();
  let entitlementQueries = 0;
  db.prepare = sql => ({
    bind() { return this; },
    async first() {
      if (sql.includes("websocket_server_control")) return { enabled: 1 };
      entitlementQueries += 1;
      return null;
    },
    async all() { return { results: [] }; },
  });
  const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + "not-a-jwt",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ canonicalId: "canon-eurusd" }),
  }), {
    DB: db,
    FIREBASE_PROJECT_ID: "dezzta-test",
    FIREBASE_WEB_API_KEY: "AIzaSyDUMMYDUMMYDUMMYDUMMYDUMMYDUMMYDUMMY",
    BIQUOTE_SOURCE_APPROVED: "true",
  });
  assert.equal(response.status, 401);
  assert.equal(entitlementQueries, 0);
});

test("quote WebSocket requires a canonical identity and configured Durable Object", async () => {
  const noUpgrade = await worker.fetch(request("/ws/biquote-quotes"), {});
  assert.equal(noUpgrade.status, 426);
  const noIdentity = await worker.fetch(request("/ws/biquote-quotes", {
    headers: { Upgrade: "websocket" },
  }), {});
  assert.equal(noIdentity.status, 400);
  const noBinding = await worker.fetch(request(
    "/ws/biquote-quotes?canonicalInstrumentId=123e4567-e89b-42d3-a456-426614174000",
    { headers: { Upgrade: "websocket" } },
  ), {});
  assert.equal(noBinding.status, 503);
  assert.deepEqual(await noBinding.json(), { error: "quote_hub_unavailable" });
});

test("browser requests are rejected unless their exact origin is allowlisted", async () => {
  const response = await worker.fetch(request("/health", {
    headers: { Origin: "https://untrusted.example" },
  }), {});
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "origin_not_allowed" });
});

test("unknown routes and methods are rejected", async () => {
  assert.equal((await worker.fetch(request("/admin"), {})).status, 404);
  assert.equal((await worker.fetch(request("/health", { method: "POST" }), {})).status, 404);
});

test("schema readiness checks exact required table set", async () => {
  assert.deepEqual(await checkSchema(makeDb()), {
    ready: true,
    tables: ["active_quote_hubs", "instrument_entitlements", "instruments", "ohlcv_provider_mappings", "ohlcv_server_control", "ohlcv_websocket_tickets", "provider_hub_leases", "provider_symbol_mappings", "websocket_server_control", "websocket_tickets"],
    missingTables: [],
    missingColumns: [],
  });
});

test("OHLCV WebSocket remains OFF by default and never falls through to BIQUOTE", async () => {
  const requestNoUpgrade = await worker.fetch(request("/ws/market-data"), {
    DB: makeDb(), OHLCV_HUB: { idFromName() { return "ohlcv"; }, get() { throw new Error("must not connect while OFF"); } },
  });
  assert.equal(requestNoUpgrade.status, 426);
  const requestUpgrade = await worker.fetch(request("/ws/market-data", {
    headers: { Upgrade: "websocket" },
  }), {
    DB: { ...makeDb(), prepare(sql) { return { bind() { return this; }, async all() { return { results: [] }; }, async first() { return sql.includes("ohlcv_server_control") ? { enabled: 0 } : null; } }; } },
    OHLCV_HUB: { idFromName() { return "ohlcv"; }, get() { throw new Error("must not connect while OFF"); } },
  });
  assert.equal(requestUpgrade.status, 503);
  assert.deepEqual(await requestUpgrade.json(), { error: "ohlcv_server_disabled" });
});

test("OHLCV ticket route fails closed without Firebase authentication", async () => {
  const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ canonicalInstrumentId: "11111111-1111-4111-8111-111111111111", series: {} }),
  }), { DB: makeDb() });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "authentication_required" });
});

test("OHLCV WebSocket rejects duplicate seriesKey query parameters before touching storage", async () => {
  const response = await worker.fetch(request("/ws/market-data?seriesKey=a&seriesKey=b", {
    headers: { Upgrade: "websocket" },
  }), {});
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "invalid_ohlcv_query" });
});

test("OHLCV activation requires a real active mapping and at least one active entitlement", async () => {
  assert.equal(await hasActiveOhlcvCatalogue(makeDb()), false);
  let capturedSql = "";
  const db = {
    prepare(sql) {
      capturedSql = sql;
      return { bind(...values) { this.values = values; return this; }, async first() { return { active_instruments: 1 }; } };
    },
    async batch() { return []; },
  };
  assert.equal(await hasActiveOhlcvCatalogue({ DB: db }), true);
  assert.match(capturedSql, /JOIN ohlcv_provider_mappings/);
  assert.match(capturedSql, /JOIN instrument_entitlements/);
  assert.match(capturedSql, /i\.is_active=1 AND e\.status='active'/);
});

test("OHLCV owner control response always matches the frontend schema for GET and mutation results", () => {
  assert.deepEqual(ohlcvControlPayload({ enabled: 1, revision: 7, updatedAtMs: 1797050000000 }), {
    schema_version: 1,
    enabled: true,
    revision: 7,
    updatedAtMs: 1797050000000,
    scope: "ohlcv",
    storage: "d1",
  });
  assert.deepEqual(ohlcvControlPayload({ enabled: 0, revision: 8, updatedAtMs: 1797050001000 }), {
    schema_version: 1,
    enabled: false,
    revision: 8,
    updatedAtMs: 1797050001000,
    scope: "ohlcv",
    storage: "d1",
  });
});
