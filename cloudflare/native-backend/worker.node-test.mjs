import test from "node:test";
import assert from "node:assert/strict";
import worker, { checkSchema } from "./worker.mjs";

function request(path, { method = "GET", headers = {} } = {}) {
  return new Request("https://native-backend.example.workers.dev" + path, { method, headers });
}

function makeDb(tables = ["instruments", "provider_symbol_mappings", "instrument_entitlements", "websocket_tickets"]) {
  return {
    prepare(sql) {
      return {
        bind() { return this; },
        async all() {
          if (sql.includes("sqlite_master")) return { results: tables.map(name => ({ name })) };
          return { results: [] };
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
    build: "native-d1-foundation-2026-12-11",
    backend: "cloudflare-workers",
    dataPlane: "not_ready",
  });
});

test("ready fails closed without D1 or a complete schema", async () => {
  assert.equal((await worker.fetch(request("/ready"), {})).status, 503);
  const incomplete = await worker.fetch(request("/ready"), { DB: makeDb(["instruments"]) });
  assert.equal(incomplete.status, 503);
  assert.deepEqual(await incomplete.json(), {
    status: "not_ready",
    reason: "d1_schema_incomplete",
    tables: ["instruments"],
  });
});

test("ready passes only when every required D1 table exists", async () => {
  const response = await worker.fetch(request("/ready"), { DB: makeDb() });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ready",
    service: "dezzta-chart-native-backend",
    storage: "d1",
    schema: "native-v1",
    firebaseVerifierConfigured: false,
    liveProvider: false,
    websocket: "not_enabled",
  });
});

test("instrument catalogue returns only persisted active canonical metadata", async () => {
  const db = makeDb();
  db.prepare = sql => ({
    bind(limit) {
      assert.equal(limit, 500);
      return this;
    },
    async all() {
      assert.match(sql, /WHERE is_active = 1/);
      return { results: [{ canonicalId: "canon-eurusd", symbol: "EURUSD" }] };
    },
  });
  const response = await worker.fetch(request("/v1/biquote/instruments"), { DB: db });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    provider: "canonical-registry",
    dataset: "catalogue-metadata",
    count: 1,
    instruments: [{ canonicalId: "canon-eurusd", symbol: "EURUSD" }],
    quotesIncluded: false,
  });
});

test("ticket issuance requires a Firebase bearer token", async () => {
  const response = await worker.fetch(request("/v1/auth/websocket-ticket", { method: "POST" }), {
    DB: makeDb(),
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
  }), { DB: makeDb() });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "identity_service_unavailable" });
});

test("invalid Firebase token is rejected before any entitlement lookup", async () => {
  const db = makeDb();
  let entitlementQueries = 0;
  db.prepare = sql => ({
    bind() { return this; },
    async first() { entitlementQueries += 1; return null; },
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
  });
  assert.equal(response.status, 401);
  assert.equal(entitlementQueries, 0);
});

test("quote WebSocket never falls back to synthetic data or unauthenticated streams", async () => {
  const noUpgrade = await worker.fetch(request("/ws/biquote-quotes"), {});
  assert.equal(noUpgrade.status, 426);
  const upgrade = await worker.fetch(request("/ws/biquote-quotes", {
    headers: { Upgrade: "websocket" },
  }), {});
  assert.equal(upgrade.status, 503);
  assert.deepEqual(await upgrade.json(), {
    error: "quote_stream_not_configured",
    providerConnected: false,
    syntheticFallback: false,
  });
});

test("unknown routes and methods are rejected", async () => {
  assert.equal((await worker.fetch(request("/admin"), {})).status, 404);
  assert.equal((await worker.fetch(request("/health", { method: "POST" }), {})).status, 404);
});

test("schema readiness checks exact required table set", async () => {
  assert.deepEqual(await checkSchema(makeDb()), {
    ready: true,
    tables: ["instrument_entitlements", "instruments", "provider_symbol_mappings", "websocket_tickets"],
  });
});
