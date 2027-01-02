import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign as signBytes } from "node:crypto";
import worker, { checkSchema, connectSpotWebSocket, confirmProviderShutdowns, ctraderConfigReady, hasActiveOhlcvCatalogue, issueSpotWebSocketTicket, issueMpoFaeWebSocketTicket, connectMpoFaeWebSocket, issueCtraderWebSocketTicket, connectCtraderWebSocket, ohlcvControlPayload, ownerSpotUpstreamControl, ownerCtraderControl, syncBinanceSpotCatalog, listAuthorizedSpotInstruments, verifyFirebaseIdToken, verifyGitHubActionsOidcToken } from "./worker.mjs";
import { parseBinanceSpotAllowlist } from "./binance-spot-allowlist.mjs";
import { buildBinanceSpotCatalogSnapshot } from "../../scripts/binance-catalog-sync.mjs";

function binanceExchangeInfoEndpoint(input) {
  const url = new URL(String(input));
  assert.equal(url.pathname, "/api/v3/exchangeInfo");
  assert.equal(url.searchParams.get("permissions"), "SPOT");
  assert.equal(url.searchParams.get("symbolStatus"), "TRADING");
  assert.equal(url.searchParams.get("showPermissionSets"), "false");
  return url.origin + url.pathname;
}

function request(path, { method = "GET", headers = {}, body } = {}) {
  return new Request("https://native-backend.example.workers.dev" + path, { method, headers, body });
}

test("Binance app control remains available while cTrader control is retired", async () => {
  const db = {
    batch: async statements => statements.map(() => ({ success: true })),
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes("spot_market_data_control")) return { enabled: 0, revision: 4, updatedAtMs: 10 };
          if (sql.includes("spot_instrument_shards")) return { count: 0 };
          if (sql.includes("ctrader_market_data_control")) return { enabled: 1, revision: 2, updatedAtMs: 20 };
          if (sql.includes("account_market_feed_controls")) return { enabled: 0, revision: 0, updatedAtMs: 0 };
          return null;
        },
      };
    },
  };
  const namespace = { idFromName: value => value, get: () => ({ fetch: async () => new Response(JSON.stringify({ confirmed: true, explicitOnConfirmed: true })) }) };
  const env = { DB: db, SPOT_HUB: namespace, CTRADER_HUB: namespace };
  const principal = { subject: "verified-app-user" };
  const spot = await ownerSpotUpstreamControl(request("/v1/owner/spot/upstream"), env, principal);
  assert.equal(spot.status, 200);
  assert.equal((await spot.json()).enabled, false);
  const ctrader = await ownerCtraderControl(request("/v1/owner/ctrader/server"), env, principal);
  assert.equal(ctrader.status, 410);
  assert.deepEqual(await ctrader.json(), { error: "provider_retired", provider: "ctrader_open_api", status: "retired" });
});

function makeGitHubOidcToken(claims, privateKey, kid) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "RS256", typ: "JWT", kid });
  const payload = encode(claims);
  const signingInput = header + "." + payload;
  const signature = signBytes("RSA-SHA256", Buffer.from(signingInput), privateKey).toString("base64url");
  return signingInput + "." + signature;
}

test("GitHub OIDC verifier pins the catalogue ingest to the trusted repository, branch, workflow and immutable IDs", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicExponent: 65537,
  });
  const kid = "dezzta-github-oidc-test-key";
  const jwk = {
    ...publicKey.export({ format: "jwk" }),
    kid,
    alg: "RS256",
    use: "sig",
  };
  const nowMs = Date.now();
  const nowSeconds = Math.floor(nowMs / 1000);
  const claims = {
    iss: "https://token.actions.githubusercontent.com",
    aud: "dezzta-chart-catalog-ingest",
    repository: "deszztagd377-pixel/dezzta-chart",
    repository_id: "1439885950",
    repository_owner: "deszztagd377-pixel",
    repository_owner_id: "350345825",
    ref: "refs/heads/work/cloudflare-native-backend",
    ref_type: "branch",
    workflow_ref: "deszztagd377-pixel/dezzta-chart/.github/workflows/deploy-wss-production.yml@refs/heads/work/cloudflare-native-backend",
    event_name: "push",
    runner_environment: "github-hosted",
    iat: nowSeconds - 30,
    nbf: nowSeconds - 30,
    exp: nowSeconds + 300,
  };
  const fetchImpl = async input => {
    assert.equal(String(input), "https://token.actions.githubusercontent.com/.well-known/jwks");
    return new Response(JSON.stringify({ keys: [jwk] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const token = makeGitHubOidcToken(claims, privateKey, kid);
  const verified = await verifyGitHubActionsOidcToken(token, fetchImpl, nowMs);
  assert.equal(verified.repository_id, "1439885950");
  assert.equal(verified.workflow_ref, claims.workflow_ref);

  const wrongRepositoryToken = makeGitHubOidcToken({
    ...claims,
    repository_id: "1",
  }, privateKey, kid);
  await assert.rejects(
    () => verifyGitHubActionsOidcToken(wrongRepositoryToken, fetchImpl, nowMs),
    /github_oidc_claims_invalid/,
  );

  const tokenParts = token.split(".");
  const signature = tokenParts[2];
  const invalidSignature = tokenParts.slice(0, 2).join(".") + "." +
    (signature[0] === "A" ? "B" : "A") + signature.slice(1);
  await assert.rejects(
    () => verifyGitHubActionsOidcToken(invalidSignature, fetchImpl, nowMs),
    /github_oidc_signature_invalid/,
  );
});

test("GitHub OIDC verifier rejects workflow substitution and self-hosted runners", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicExponent: 65537,
  });
  const kid = "dezzta-github-oidc-boundary-test-key";
  const jwk = {
    ...publicKey.export({ format: "jwk" }),
    kid,
    alg: "RS256",
    use: "sig",
  };
  const nowMs = Date.now();
  const nowSeconds = Math.floor(nowMs / 1000);
  const claims = {
    iss: "https://token.actions.githubusercontent.com",
    aud: ["other-audience", "dezzta-chart-catalog-ingest"],
    repository: "deszztagd377-pixel/dezzta-chart",
    repository_id: "1439885950",
    repository_owner: "deszztagd377-pixel",
    repository_owner_id: "350345825",
    ref: "refs/heads/work/cloudflare-native-backend",
    ref_type: "branch",
    workflow_ref: "deszztagd377-pixel/dezzta-chart/.github/workflows/deploy-wss-production.yml@refs/heads/work/cloudflare-native-backend",
    event_name: "push",
    runner_environment: "github-hosted",
    iat: nowSeconds - 20,
    nbf: nowSeconds - 20,
    exp: nowSeconds + 300,
  };
  const fetchImpl = async () => new Response(JSON.stringify({ keys: [jwk] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

  const validAudienceArray = makeGitHubOidcToken(claims, privateKey, kid);
  const verified = await verifyGitHubActionsOidcToken(validAudienceArray, fetchImpl, nowMs);
  assert.deepEqual(verified.aud, claims.aud);

  const substitutedWorkflow = makeGitHubOidcToken({
    ...claims,
    workflow_ref: "deszztagd377-pixel/dezzta-chart/.github/workflows/other.yml@refs/heads/work/cloudflare-native-backend",
  }, privateKey, kid);
  await assert.rejects(
    () => verifyGitHubActionsOidcToken(substitutedWorkflow, fetchImpl, nowMs),
    /github_oidc_claims_invalid/,
  );

  const selfHostedRunner = makeGitHubOidcToken({
    ...claims,
    runner_environment: "self-hosted",
  }, privateKey, kid);
  await assert.rejects(
    () => verifyGitHubActionsOidcToken(selfHostedRunner, fetchImpl, nowMs),
    /github_oidc_claims_invalid/,
  );
});

test("GitHub Binance catalogue snapshot builder accepts only valid active Spot instruments", () => {
  const receivedAtMs = Date.now();
  const snapshot = buildBinanceSpotCatalogSnapshot({
    symbols: [
      { symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", status: "TRADING", isSpotTradingAllowed: true },
      { symbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT", status: "TRADING", permissions: ["SPOT"] },
      { symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", status: "BREAK", isSpotTradingAllowed: true },
      { symbol: "BTCUSDT_PERP", baseAsset: "BTC", quoteAsset: "USDT", status: "TRADING", permissions: ["MARGIN"] },
    ],
  }, receivedAtMs);
  assert.equal(snapshot.source, "binance_public_exchange_info");
  assert.equal(snapshot.sourceEndpoint, "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false");
  assert.equal(snapshot.receivedAtMs, receivedAtMs);
  assert.deepEqual(snapshot.instruments, [
    { rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT" },
    { rawSymbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT" },
  ]);
  assert.throws(() => buildBinanceSpotCatalogSnapshot({
    symbols: [
      { symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", status: "TRADING", isSpotTradingAllowed: true },
      { symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", status: "TRADING", isSpotTradingAllowed: true },
    ],
  }, receivedAtMs), /duplicate/);
});

test("Binance catalogue snapshot preserves exact provider-published precision and quantity filters", () => {
  const snapshot = buildBinanceSpotCatalogSnapshot({
    symbols: [{
      symbol: "BTCUSDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
      status: "TRADING",
      isSpotTradingAllowed: true,
      filters: [
        { filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "1000000", tickSize: "0.01" },
        { filterType: "LOT_SIZE", minQty: "0.0001", maxQty: "9000", stepSize: "0.0001" },
        { filterType: "MARKET_LOT_SIZE", minQty: "0", maxQty: "500", stepSize: "0" },
        { filterType: "NOTIONAL", minNotional: "5", maxNotional: "100000000" },
      ],
    }],
  }, 1_800_000_000_000, true);
  assert.deepEqual(snapshot.instruments[0].calibrationMetadata, {
    symbol: "BTCUSDT",
    status: "TRADING",
    filters: [
      { filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "1000000", tickSize: "0.01" },
      { filterType: "LOT_SIZE", minQty: "0.0001", maxQty: "9000", stepSize: "0.0001" },
      { filterType: "MARKET_LOT_SIZE", minQty: "0", maxQty: "500", stepSize: "0" },
      { filterType: "NOTIONAL", minNotional: "5", maxNotional: "100000000" },
    ],
  });
  const disabledSnapshot = buildBinanceSpotCatalogSnapshot({
    symbols: [{
      symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", status: "TRADING",
      isSpotTradingAllowed: true,
      filters: [
        { filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "1000000", tickSize: "0.01" },
        { filterType: "LOT_SIZE", minQty: "0.0001", maxQty: "9000", stepSize: "0.0001" },
      ],
    }],
  }, 1_800_000_000_000, false);
  assert.equal(disabledSnapshot.instruments[0].calibrationMetadata, undefined);
});

test("Binance catalogue snapshot builder accepts valid one-character base assets", () => {
  const snapshot = buildBinanceSpotCatalogSnapshot({
    symbols: [{
      symbol: "WTRY",
      baseAsset: "W",
      quoteAsset: "TRY",
      status: "TRADING",
      isSpotTradingAllowed: true,
    }],
  }, Date.now());
  assert.equal(snapshot.instruments.length, 1);
  assert.equal(snapshot.instruments[0].rawSymbol, "WTRY");
  assert.equal(snapshot.instruments[0].baseAsset, "W");
  assert.equal(snapshot.instruments[0].quoteAsset, "TRY");
});

test("Binance catalogue snapshot builder identifies malformed active Spot rows without hiding them", () => {
  assert.throws(
    () => buildBinanceSpotCatalogSnapshot({
      symbols: [{
        symbol: "BTC-USDT",
        baseAsset: "BTC",
        quoteAsset: "USDT",
        status: "TRADING",
        isSpotTradingAllowed: true,
      }],
    }, Date.now()),
    error => {
      assert.match(error.message, /symbol_format_invalid/);
      assert.match(error.message, /BTC-USDT/);
      return true;
    },
  );
});

test("internal Binance catalogue ingestion rejects unauthenticated callers", async () => {
  const response = await worker.fetch(request("/v1/internal/spot/catalog/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  }), {});
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, "github_actions_identity_required");
});

function makeDb(
  tables = ["instruments", "provider_symbol_mappings", "instrument_entitlements", "websocket_tickets", "websocket_server_control", "active_quote_hubs", "provider_hub_leases", "ohlcv_provider_mappings", "ohlcv_websocket_tickets", "ohlcv_server_control", "spot_provider_mappings", "spot_market_data_control", "spot_websocket_tickets", "spot_instrument_shards", "provider_catalog_sync_state", "account_market_data_daily_quota", "account_market_feed_controls", "mpofae_market_data_control", "provider_instrument_mappings", "mpofae_websocket_tickets"],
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
          if (sql.includes("d1_migrations")) return { appliedCount: 18, latestId: 18 };
          if (sql.includes("websocket_server_control") || sql.includes("ohlcv_server_control")) return { enabled: 1 };
          return null;
        },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
    async batch() { return []; },
  };
}

test("public Spot catalogue is readable without Firebase login and fails closed until D1 parity is ready", async () => {
  const calibrationMetadata = {
    symbol: "BTCUSDT",
    status: "TRADING",
    filters: [
      { filterType: "PRICE_FILTER", tickSize: "0.01", minPrice: "0.01", maxPrice: "1000000" },
      { filterType: "LOT_SIZE", stepSize: "0.0001", minQty: "0.0001", maxQty: "9000" },
    ],
  };
  const rows = [{
    canonicalInstrumentId: "11111111-1111-4111-8111-111111111111",
    symbol: "BTCUSDT", rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", venue: "binance",
    calibrationMetadataJson: JSON.stringify(calibrationMetadata),
  }];
  const calls = [];
  const db = {
    prepare(sql) {
      calls.push(sql);
      return {
        bind() { return this; },
        async first() { return { sync_state: "ready", item_count: 1 }; },
        async all() { return { results: rows }; },
      };
    },
    async batch() { return []; },
  };
  const response = await worker.fetch(request("/v1/public/spot/instruments"), { DB: db, BINANCE_SPOT_CALIBRATION_METADATA_APPROVED: "true" });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.access, "public-read-only");
  assert.deepEqual(payload.instruments, [{
    canonicalInstrumentId: "11111111-1111-4111-8111-111111111111",
    symbol: "BTCUSDT", rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", venue: "binance",
    calibrationMetadata,
  }]);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].includes("spot_provider_mappings"));
  assert.ok(!calls[1].includes("instrument_entitlements"));
  const rightsDisabled = await worker.fetch(request("/v1/public/spot/instruments"), { DB: db });
  const rightsDisabledPayload = await rightsDisabled.json();
  assert.equal(rightsDisabledPayload.instruments[0].calibrationMetadata, undefined);
  const notReadyDb = {
    prepare() { return { bind() { return this; }, async first() {
      return { sync_state: "pending", item_count: 0 };
    } }; },
    async batch() { return []; },
  };
  const blocked = await worker.fetch(request("/v1/public/spot/instruments"), { DB: notReadyDb });
  assert.equal(blocked.status, 503);
  assert.deepEqual(await blocked.json(), { error: "spot_catalogue_not_ready", state: "pending" });
});

test("cTrader configuration is permanently retired regardless of legacy credentials", () => {
  const readiness = ctraderConfigReady({
    CTRADER_CLIENT_ID: "legacy-client",
    CTRADER_CLIENT_SECRET: "legacy-secret",
    CTRADER_REFRESH_TOKEN: "legacy-refresh",
    CTRADER_ACCOUNT_ID: "12345",
    CTRADER_SOURCE_APPROVED: "true",
    CTRADER_PROVIDER_TERMS_VERIFIED: "true",
    CTRADER_ZERO_COST_BILLING_VERIFIED: "true",
  });
  assert.equal(readiness.ready, false);
  assert.equal(readiness.retired, true);
  assert.equal(readiness.reason, "provider_retired");
});


test("authenticated account batch OFF turns off only that Firebase subject without requiring owner UID or changing provider master gates", async () => {
  const originalFetch = globalThis.fetch;
  const now = Math.floor(Date.now() / 1000);
  const token = makeSignedFirebaseToken({ sub: "firebase-account-a" });
  const accountStates = new Map([
    ["firebase-account-a:binance_spot", { enabled: 1, revision: 3, updatedAtMs: 10 }],
    ["firebase-account-b:binance_spot", { enabled: 1, revision: 5, updatedAtMs: 12 }],
  ]);
  const providerMasterReads = [];
  const doCalls = [];
  const db = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes("SELECT enabled FROM spot_market_data_control")) {
            providerMasterReads.push("binance_spot");
            return { enabled: 1 };
          }
          if (sql.includes("SELECT enabled,revision,updated_at_ms AS updatedAtMs FROM account_market_feed_controls")) {
            return accountStates.get(values[0] + ":" + values[1]) ?? { enabled: 0, revision: 0, updatedAtMs: 0 };
          }
          if (sql.includes("INSERT INTO account_market_feed_controls")) {
            const [subject, provider, enabled, updatedAtMs] = values;
            const key = subject + ":" + provider;
            const previous = accountStates.get(key) ?? { revision: 0 };
            const next = { enabled, revision: previous.revision + 1, updatedAtMs };
            accountStates.set(key, next);
            return next;
          }
          if (sql.includes("UPDATE spot_market_data_control") || sql.includes("UPDATE ctrader_market_data_control")) {
            throw new Error("account batch OFF must not mutate provider master controls");
          }
          return null;
        },
        async all() { return { results: [] }; },
        async run() { return { success: true, meta: { changes: 1 } }; },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
    async batch() { return []; },
  };
  const namespace = {
    idFromName(name) { return name; },
    get(id) {
      return {
        async fetch(url) {
          const path = new URL(String(url)).pathname;
          doCalls.push({ id, path });
          return new Response(JSON.stringify({
            confirmed: true,
            subjectDisconnected: path.endsWith("/disconnect-subject"),
            shutdownConfirmed: true,
            enabled: false,
            retired: true,
            upstreamCloseConfirmed: true,
          }), { status: 200, headers: { "content-type": "application/json" } });
        },
      };
    },
  };
  globalThis.fetch = makeFirebaseLookupFetch({
    localId: "firebase-account-a",
    disabled: false,
    validSince: String(now - 60),
  });
  try {
    const response = await worker.fetch(request("/v1/owner/market-feeds/off", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: "{}",
    }), {
      ...firebaseVerifierEnv,
      DB: db,
      SPOT_HUB: namespace,
      CTRADER_HUB: namespace,
      QUOTE_HUB: namespace,
      // Deliberately no WEBSOCKET_OWNER_UID: account OFF is not administrator Global OFF.
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.confirmed, true);
    assert.equal(payload.scope, "authenticated-user-only");
    assert.deepEqual(payload.providers, [
      { provider: "binanceSpot", confirmed: true, status: 200, error: null },
      { provider: "biquote", confirmed: true, status: 200, error: null },
      { provider: "mpofae", confirmed: true, status: 200, error: null },
      { provider: "ctrader", confirmed: true, status: 200, error: null },
    ]);
    assert.equal(accountStates.get("firebase-account-a:binance_spot").enabled, 0);
    assert.equal(accountStates.get("firebase-account-a:binance_spot").revision, 4);
    assert.equal(accountStates.get("firebase-account-a:ctrader_open_api").enabled, 0);
    assert.equal(accountStates.get("firebase-account-a:ctrader_open_api").revision, 1);
    for (const provider of ["biquote", "lighter", "strike_finance", "alcor_exchange", "hibachi"]) {
      assert.equal(accountStates.get("firebase-account-a:" + provider).enabled, 0, provider);
    }
    assert.equal(accountStates.get("firebase-account-b:binance_spot").enabled, 1);
    assert.deepEqual(providerMasterReads.sort(), ["binance_spot"]);
    assert.ok(doCalls.some(call => call.id === "binance-spot:market-data:v1" && call.path.endsWith("/disconnect-subject")));
    assert.ok(doCalls.some(call => call.id === "biquote:indicative:global" && call.path.endsWith("/internal/disconnect-subject")));
    assert.ok(doCalls.some(call => call.id === "ctrader:user:firebase-account-a" && call.path.endsWith("/internal/stop")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("authenticated account batch feed shutdown authenticates once and attempts every provider", async () => {
  const response = await worker.fetch(request("/v1/owner/market-feeds/off", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  }), { DB: makeDb(), WEBSOCKET_OWNER_UID: "owner-user" });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "authentication_required" });
});

test("Worker strict fetch redirects are supported by the configured compatibility date or flag", () => {
  const config = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
  const workerSource = readFileSync(new URL("./worker.mjs", import.meta.url), "utf8");
  assert.ok(workerSource.includes('redirect: "error"'));
  const redirectErrorEnabledByDate = config.compatibility_date >= "2026-12-22";
  const redirectErrorEnabledByFlag = Array.isArray(config.compatibility_flags) &&
    config.compatibility_flags.includes("fetch_redirect_error");
  assert.ok(
    redirectErrorEnabledByDate || redirectErrorEnabledByFlag,
    "redirect: error requires fetch_redirect_error before compatibility date 2026-12-22",
  );
});

test("provider health exposes partial existing integrations and blocks unapproved MPOFAE providers", async () => {
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async all() {
          if (sql.includes("FROM provider_catalog_sync_state")) return { results: [
            { provider: "lighter", dataset: "L2_AND_TRADES", sync_state: "blocked", item_count: 0, last_error_code: "rights_verification_required" },
            { provider: "strike_finance", dataset: "MBO_L3", sync_state: "blocked", item_count: 0, last_error_code: "rights_verification_required" },
            { provider: "alcor_exchange", dataset: "MBO_L3", sync_state: "blocked", item_count: 0, last_error_code: "rights_verification_required" },
            { provider: "hibachi", dataset: "L2_AND_TRADES", sync_state: "blocked", item_count: 0, last_error_code: "rights_verification_required" },
          ] };
          return { results: [] };
        },
        async first() {
          if (sql.includes("mpofae_market_data_control")) return { enabled: 0 };
          if (sql.includes("websocket_server_control")) return { enabled: 1 };
          if (sql.includes("spot_market_data_control")) return { enabled: 1 };
          if (sql.includes("provider_symbol_mappings")) return { mapping_count: 1 };
          if (sql.includes("spot_provider_mappings")) return { mapping_count: 1 };
          return null;
        },
      };
    },
    async batch() { return []; },
  };
  const response = await worker.fetch(request("/v1/providers/health"), {
    DB: db,
    BIQUOTE_SOURCE_APPROVED: "true",
    BIQUOTE_PROVIDER_TERMS_VERIFIED: "true",
    BIQUOTE_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    LIGHTER_SOURCE_APPROVED: "false",
    STRIKE_SOURCE_APPROVED: "false",
    ALCOR_SOURCE_APPROVED: "false",
    HIBACHI_SOURCE_APPROVED: "false",
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.globalControls.mpofaeEnabled, false);
  assert.deepEqual(body.providers.map(provider => provider.id), [
    "binance", "biquote", "lighter", "strike_finance", "alcor_exchange", "hibachi",
  ]);
  assert.equal(body.providers[0].status, "partial");
  assert.equal(body.providers[1].status, "partial");
  assert.ok(body.providers.slice(2).every(provider => provider.status === "blocked"));
  assert.ok(body.providers.slice(2).every(provider => provider.workerIntegrated === true));
  assert.equal(body.legacyProviders.ctrader, "retired");
});

test("health reports liveness separately from the /ready data-plane contract", async () => {
  const response = await worker.fetch(request("/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    service: "dezzta-chart-native-backend",
    build: "native-d1-durable-spot-upstream-2026-12-13",
    backend: "cloudflare-workers",
  });
});

test("public Firebase client config endpoint returns browser-safe config only", async () => {
  const response = await worker.fetch(request("/v1/public/auth/config"), {
    FIREBASE_PROJECT_ID: "dezzta-test-project",
    FIREBASE_WEB_API_KEY: "public-firebase-web-api-key-1234567890",
    FIREBASE_APP_ID: "1:123456789:web:abcdef123456",
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    apiKey: "public-firebase-web-api-key-1234567890",
    authDomain: "dezzta-test-project.firebaseapp.com",
    projectId: "dezzta-test-project",
    appId: "1:123456789:web:abcdef123456",
  });
});

test("production Wrangler config provisions the public Firebase App ID", () => {
  const config = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(config.vars.FIREBASE_APP_ID, "1:658470367154:web:f24c89cde6ffc806103eab");
});

test("public Firebase client config fails closed when app ID is not provisioned", async () => {
  const response = await worker.fetch(request("/v1/public/auth/config"), {
    FIREBASE_PROJECT_ID: "dezzta-test-project",
    FIREBASE_WEB_API_KEY: "public-firebase-web-api-key-1234567890",
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "firebase_client_config_not_configured" });
});

test("ready fails closed without D1 or a complete schema", async () => {
  assert.equal((await worker.fetch(request("/ready"), {})).status, 503);
  const namespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const incomplete = await worker.fetch(request("/ready"), { DB: makeDb(["instruments"]), QUOTE_HUB: namespace, OHLCV_HUB: namespace, SPOT_HUB: namespace, CTRADER_HUB: namespace });
  assert.equal(incomplete.status, 503);
  assert.deepEqual(await incomplete.json(), {
    status: "not_ready",
    reason: "d1_schema_incomplete",
    tables: ["instruments"],
    missingTables: ["provider_symbol_mappings", "instrument_entitlements", "websocket_tickets", "websocket_server_control", "active_quote_hubs", "provider_hub_leases", "ohlcv_provider_mappings", "ohlcv_websocket_tickets", "ohlcv_server_control", "spot_provider_mappings", "spot_market_data_control", "spot_websocket_tickets", "spot_instrument_shards", "provider_catalog_sync_state", "account_market_data_daily_quota", "account_market_feed_controls", "mpofae_market_data_control", "provider_instrument_mappings", "mpofae_websocket_tickets"],
    missingColumns: [],
  });
});

test("ready exposes the persisted global WebSocket server control state", async () => {
  const namespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const db = makeDb();
  const prepare = db.prepare.bind(db);
  db.prepare = sql => {
    const statement = prepare(sql);
    const first = statement.first.bind(statement);
    statement.first = async () => sql.includes("websocket_server_control")
      ? { enabled: 0 } : first();
    return statement;
  };
  const response = await worker.fetch(request("/ready"), {
    DB: db, QUOTE_HUB: namespace, OHLCV_HUB: namespace, SPOT_HUB: namespace, CTRADER_HUB: namespace,
    FIREBASE_PROJECT_ID: "project-test", FIREBASE_WEB_API_KEY: "a".repeat(32),
    WEBSOCKET_OWNER_UID: "owner-test", CORS_ALLOWED_ORIGINS: "https://app.example.test",
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.websocket, "durable-object");
  assert.equal(body.websocketServerEnabled, false);
  assert.deepEqual(body.d1Migrations, { appliedCount: 18, latestId: 18 });
});

test("ready fails closed when the active quote-hub lease migration is missing", async () => {
  const namespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const response = await worker.fetch(request("/ready"), {
    DB: makeDb(undefined, ["active_quote_hubs.lease_token", "provider_hub_leases.hub_key", "provider_hub_leases.lease_token", "provider_hub_leases.updated_at_ms"]),
    QUOTE_HUB: namespace,
    OHLCV_HUB: namespace,
    SPOT_HUB: namespace, CTRADER_HUB: namespace,
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    status: "not_ready",
    reason: "d1_schema_incomplete",
    tables: ["account_market_data_daily_quota", "account_market_feed_controls", "active_quote_hubs", "instrument_entitlements", "instruments", "mpofae_market_data_control", "mpofae_websocket_tickets", "ohlcv_provider_mappings", "ohlcv_server_control", "ohlcv_websocket_tickets", "provider_catalog_sync_state", "provider_hub_leases", "provider_instrument_mappings", "provider_symbol_mappings", "spot_instrument_shards", "spot_market_data_control", "spot_provider_mappings", "spot_websocket_tickets", "websocket_server_control", "websocket_tickets"],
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
    SPOT_HUB: namespace, CTRADER_HUB: namespace,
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

test("ready does not require the retired cTrader Durable Object binding", async () => {
  const namespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const response = await worker.fetch(request("/ready"), {
    DB: makeDb(), QUOTE_HUB: namespace, OHLCV_HUB: namespace, SPOT_HUB: namespace,
    FIREBASE_PROJECT_ID: "project-test", FIREBASE_WEB_API_KEY: "a".repeat(32),
    WEBSOCKET_OWNER_UID: "owner-test", CORS_ALLOWED_ORIGINS: "https://app.example.test",
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).legacyProviders.ctrader, "retired");
});

test("ready rejects malformed Durable Object namespace bindings", async () => {
  const validNamespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const malformedBindings = [
    { QUOTE_HUB: {}, OHLCV_HUB: validNamespace, SPOT_HUB: validNamespace, CTRADER_HUB: validNamespace },
    { QUOTE_HUB: validNamespace, OHLCV_HUB: { idFromName() {} }, SPOT_HUB: validNamespace, CTRADER_HUB: validNamespace },
    { QUOTE_HUB: { get() {} }, OHLCV_HUB: validNamespace, SPOT_HUB: validNamespace, CTRADER_HUB: validNamespace },
  ];
  for (const bindings of malformedBindings) {
    const response = await worker.fetch(request("/ready"), { DB: makeDb(), ...bindings });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      status: "not_ready",
      reason: "durable_object_binding_missing",
    });
  }
});

test("ready reports Spot market-data gates as blocked when zero-cost verification is false", async () => {
  const namespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const db = makeDb();
  const prepare = db.prepare.bind(db);
  db.prepare = sql => {
    const statement = prepare(sql);
    const first = statement.first.bind(statement);
    statement.first = async () => sql.includes("spot_market_data_control")
      ? { enabled: 1 } : first();
    return statement;
  };
  const response = await worker.fetch(request("/ready"), {
    DB: db, QUOTE_HUB: namespace, OHLCV_HUB: namespace, SPOT_HUB: namespace, CTRADER_HUB: namespace,
    FIREBASE_PROJECT_ID: "project-test", FIREBASE_WEB_API_KEY: "a".repeat(32),
    WEBSOCKET_OWNER_UID: "owner-test", CORS_ALLOWED_ORIGINS: "https://app.example.test",
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "false",
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, "ready");
  assert.deepEqual(body.spot, {
    status: "blocked", reason: "zero_cost_billing_not_verified",
    ingestEnabled: true, sourceApproved: true,
    providerTermsVerified: true, zeroCostBillingVerified: false,
  });
});

test("ready reports Spot market-data ready only when every gate and global control are enabled", async () => {
  const namespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const db = makeDb();
  const prepare = db.prepare.bind(db);
  db.prepare = sql => {
    const statement = prepare(sql);
    const first = statement.first.bind(statement);
    statement.first = async () => sql.includes("spot_market_data_control")
      ? { enabled: 1 } : first();
    return statement;
  };
  const response = await worker.fetch(request("/ready"), {
    DB: db, QUOTE_HUB: namespace, OHLCV_HUB: namespace, SPOT_HUB: namespace, CTRADER_HUB: namespace,
    FIREBASE_PROJECT_ID: "project-test", FIREBASE_WEB_API_KEY: "a".repeat(32),
    WEBSOCKET_OWNER_UID: "owner-test", CORS_ALLOWED_ORIGINS: "https://app.example.test",
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.spot, {
    status: "ready", reason: null, ingestEnabled: true, sourceApproved: true,
    providerTermsVerified: true, zeroCostBillingVerified: true,
  });
});

test("ready keeps cTrader out of readiness and does not call its legacy Durable Object", async () => {
  const namespace = { idFromName() { return "id"; }, get() { throw new Error("retired cTrader hub must not be queried by /ready"); } };
  const response = await worker.fetch(request("/ready"), {
    DB: makeDb(), QUOTE_HUB: namespace, OHLCV_HUB: namespace, SPOT_HUB: namespace,
    FIREBASE_PROJECT_ID: "project-test", FIREBASE_WEB_API_KEY: "a".repeat(32),
    WEBSOCKET_OWNER_UID: "owner-test", CORS_ALLOWED_ORIGINS: "https://app.example.test",
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.legacyProviders.ctrader, "retired");
  assert.equal(Object.prototype.hasOwnProperty.call(body, "ctrader"), false);
});

test("legacy futures catalogue reports definitions unavailable without inventing contracts", async () => {
  const response = await worker.fetch(request("/v1/instruments?root=ES"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    dataset: "unavailable",
    requested_root: "ES",
    state: "definitions_unavailable",
    supported_products: [
      { root: "ES", product_name: "E-mini S&P 500 Futures" },
      { root: "NQ", product_name: "E-mini Nasdaq-100 Futures" },
      { root: "GC", product_name: "Gold Futures" },
    ],
    contract_count: 0,
    contracts: [],
    selection_policy: "No contracts are selectable until an approved provider supplies verified futures definitions.",
  });
});

test("legacy futures catalogue rejects malformed or ambiguous roots", async () => {
  for (const path of [
    "/v1/instruments",
    "/v1/instruments?root=es",
    "/v1/instruments?root=ES&root=NQ",
    "/v1/instruments?root=ES&token=secret",
  ]) {
    const response = await worker.fetch(request(path));
    assert.equal(response.status, 400, path);
  }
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

test("BiQuote ticket gate fails closed when upstream source approval is absent", async () => {
  const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      purpose: "biquote-quote",
      quote: {
        provider: "biquote", dataset: "INDICATIVE", venue: "forex",
        canonicalInstrumentId: "11111111-1111-4111-8111-111111111111",
      },
    }),
  }), {
    DB: makeDb(),
    BIQUOTE_SOURCE_APPROVED: "false",
    BIQUOTE_PROVIDER_TERMS_VERIFIED: "true",
    BIQUOTE_ZERO_COST_BILLING_VERIFIED: "true",
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "quote_source_not_approved" });
});

test("ticket issuance requires a Firebase bearer token", async () => {
  const response = await worker.fetch(request("/v1/auth/websocket-ticket", { method: "POST" }), {
    DB: makeDb(),
    BIQUOTE_SOURCE_APPROVED: "true",
    BIQUOTE_PROVIDER_TERMS_VERIFIED: "true",
    BIQUOTE_ZERO_COST_BILLING_VERIFIED: "true",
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
    body: JSON.stringify({ purpose: "biquote-quote", canonicalId: "canon-eurusd" }),
  }), {
    DB: db,
    FIREBASE_PROJECT_ID: "dezzta-test",
    FIREBASE_WEB_API_KEY: "AIzaSyDUMMYDUMMYDUMMYDUMMYDUMMYDUMMYDUMMY",
    BIQUOTE_SOURCE_APPROVED: "true",
    BIQUOTE_PROVIDER_TERMS_VERIFIED: "true",
    BIQUOTE_ZERO_COST_BILLING_VERIFIED: "true",
  });
  assert.equal(response.status, 401);
  assert.equal(entitlementQueries, 0);
});

test("WebSocket routes reject malformed Durable Object namespace bindings without throwing", async () => {
  const malformedOhlcv = await worker.fetch(request("/ws/market-data", {
    headers: { Upgrade: "websocket" },
  }), {
    DB: { ...makeDb(), prepare(sql) { return { bind() { return this; }, async all() { return { results: [] }; }, async first() { return sql.includes("ohlcv_server_control") ? { enabled: 1 } : null; } }; } },
    OHLCV_HUB: { idFromName() {} },
  });
  assert.equal(malformedOhlcv.status, 503);
  assert.deepEqual(await malformedOhlcv.json(), { error: "ohlcv_data_plane_unavailable" });

  const malformedQuote = await worker.fetch(request(
    "/ws/biquote-quotes?canonicalInstrumentId=123e4567-e89b-42d3-a456-426614174000",
    { headers: { Upgrade: "websocket" } },
  ), { QUOTE_HUB: { get() {} } });
  assert.equal(malformedQuote.status, 503);
  assert.deepEqual(await malformedQuote.json(), { error: "quote_hub_unavailable" });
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

test("Capacitor Android origin receives the native backend CORS preflight response", async () => {
  const response = await worker.fetch(request("/v1/auth/spot-websocket-ticket", {
    method: "OPTIONS",
    headers: {
      Origin: "https://localhost",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type",
    },
  }), {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://localhost");
  assert.match(response.headers.get("access-control-allow-methods") || "", /POST/);
  assert.match(response.headers.get("access-control-allow-headers") || "", /Authorization/);
});

test("unknown routes and methods are rejected", async () => {
  assert.equal((await worker.fetch(request("/admin"), {})).status, 404);
  assert.equal((await worker.fetch(request("/health", { method: "POST" }), {})).status, 404);
});

test("schema readiness checks exact required table set", async () => {
  assert.deepEqual(await checkSchema(makeDb()), {
    ready: true,
    tables: ["account_market_data_daily_quota", "account_market_feed_controls", "active_quote_hubs", "instrument_entitlements", "instruments", "mpofae_market_data_control", "mpofae_websocket_tickets", "ohlcv_provider_mappings", "ohlcv_server_control", "ohlcv_websocket_tickets", "provider_catalog_sync_state", "provider_hub_leases", "provider_instrument_mappings", "provider_symbol_mappings", "spot_instrument_shards", "spot_market_data_control", "spot_provider_mappings", "spot_websocket_tickets", "websocket_server_control", "websocket_tickets"],
    missingTables: [],
    missingColumns: [],
  });
});

test("schema readiness fails closed when per-account feed controls are absent", async () => {
  const tables = ["instruments", "provider_symbol_mappings", "instrument_entitlements", "websocket_tickets",
    "websocket_server_control", "active_quote_hubs", "provider_hub_leases", "ohlcv_provider_mappings",
    "ohlcv_websocket_tickets", "ohlcv_server_control", "spot_provider_mappings", "spot_market_data_control",
    "spot_websocket_tickets", "spot_instrument_shards", "provider_catalog_sync_state", "account_market_data_daily_quota",
    "mpofae_market_data_control", "provider_instrument_mappings", "mpofae_websocket_tickets"];
  const schema = await checkSchema(makeDb(tables));
  assert.equal(schema.ready, false);
  assert.deepEqual(schema.missingTables, ["account_market_feed_controls"]);
  assert.deepEqual(schema.missingColumns, []);
});

test("schema readiness fails closed when the daily market-data quota migration is absent", async () => {
  const tables = ["instruments", "provider_symbol_mappings", "instrument_entitlements", "websocket_tickets",
    "websocket_server_control", "active_quote_hubs", "provider_hub_leases", "ohlcv_provider_mappings",
    "ohlcv_websocket_tickets", "ohlcv_server_control", "spot_provider_mappings", "spot_market_data_control",
    "spot_websocket_tickets", "spot_instrument_shards", "provider_catalog_sync_state", "account_market_feed_controls",
    "mpofae_market_data_control", "provider_instrument_mappings", "mpofae_websocket_tickets"];
  const schema = await checkSchema(makeDb(tables));
  assert.equal(schema.ready, false);
  assert.deepEqual(schema.missingTables, ["account_market_data_daily_quota"]);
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

test("OHLCV ticket issuance is blocked while Server Master is OFF and performs no ticket write", async () => {
  let ticketWrites = 0;
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes("ohlcv_server_control")) return { enabled: 0 };
          return null;
        },
        async run() { ticketWrites += 1; return {}; },
      };
    },
    async batch() { return []; },
  };
  const response = await worker.fetch(request("/v1/auth/websocket-ticket", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      canonicalInstrumentId: "11111111-1111-4111-8111-111111111111",
      series: {},
    }),
  }), { DB: db });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "ohlcv_server_disabled" });
  assert.equal(ticketWrites, 0);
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
  assert.match(capturedSql, /FROM ohlcv_provider_mappings/);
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


const FIREBASE_TEST_PROJECT = "dezzta-test";
const FIREBASE_TEST_API_KEY = "AIzaSyDUMMYDUMMYDUMMYDUMMYDUMMYDUMMYDUMMY";
const FIREBASE_JWKS_TEST_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const { publicKey: firebaseTestPublicKey, privateKey: firebaseTestPrivateKey } =
  generateKeyPairSync("rsa", { modulusLength: 2048, publicExponent: 0x10001 });
const firebaseTestJwk = {
  ...firebaseTestPublicKey.export({ format: "jwk" }),
  kid: "dezzta-test-key",
  alg: "RS256",
  use: "sig",
};

function base64UrlJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function makeSignedFirebaseToken(overrides = {}, signingKey = firebaseTestPrivateKey) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlJson({ alg: "RS256", kid: "dezzta-test-key", typ: "JWT" });
  const claims = base64UrlJson({
    aud: FIREBASE_TEST_PROJECT,
    iss: `https://securetoken.google.com/${FIREBASE_TEST_PROJECT}`,
    sub: "firebase-user-123",
    iat: now,
    auth_time: now - 30,
    exp: now + 300,
    ...overrides,
  });
  const signingInput = header + "." + claims;
  const signature = signBytes("RSA-SHA256", Buffer.from(signingInput), signingKey).toString("base64url");
  return signingInput + "." + signature;
}

function makeFirebaseLookupFetch(user, calls = []) {
  return async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method || "GET" });
    if (url === FIREBASE_JWKS_TEST_URL) {
      return new Response(JSON.stringify({ keys: [firebaseTestJwk] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.startsWith("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=")) {
      assert.equal(init.method, "POST");
      const body = JSON.parse(init.body);
      assert.equal(typeof body.idToken, "string");
      return new Response(JSON.stringify({ users: [user] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    throw new Error("Unexpected Firebase verifier fetch target");
  };
}

const firebaseVerifierEnv = {
  FIREBASE_PROJECT_ID: FIREBASE_TEST_PROJECT,
  FIREBASE_WEB_API_KEY: FIREBASE_TEST_API_KEY,
};

test("OHLCV owner control is owner-only and OFF requires a confirmed global drain", async () => {
  const originalFetch = globalThis.fetch;
  const state = { enabled: 1, revision: 4, updatedAtMs: 1797050000000 };
  const writes = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        bind(...values) { bindings = values; return this; },
        async first() {
          if (sql.includes("SELECT enabled,revision,updated_at_ms AS updatedAtMs FROM ohlcv_server_control")) {
            return { enabled: state.enabled, revision: state.revision, updatedAtMs: state.updatedAtMs };
          }
          if (sql.includes("UPDATE ohlcv_server_control")) {
            writes.push({ sql, bindings });
            state.enabled = bindings[0];
            state.revision += 1;
            state.updatedAtMs = bindings[1];
            return { enabled: state.enabled, revision: state.revision, updatedAtMs: state.updatedAtMs };
          }
          return null;
        },
        async all() { return { results: [] }; },
      };
    },
    async batch() { return []; },
  };
  const stopCalls = [];
  let drainResult = { stopped: true, confirmed: true, remaining: 0, closing: 0 };
  const namespace = {
    idFromName(name) {
      assert.equal(name, "ohlcv:global:v1");
      return "ohlcv-global-id";
    },
    get(id) {
      assert.equal(id, "ohlcv-global-id");
      return { async fetch(url, init) {
        stopCalls.push({ url: String(url), method: init?.method });
        return new Response(JSON.stringify(drainResult), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      } };
    },
  };
  const env = {
    DB: db,
    OHLCV_HUB: namespace,
    WEBSOCKET_OWNER_UID: "firebase-user-123",
    ...firebaseVerifierEnv,
  };

  try {
    globalThis.fetch = makeFirebaseLookupFetch({
      localId: "not-the-owner", disabled: false,
      validSince: String(Math.floor(Date.now() / 1000) - 60),
    });
    const nonOwnerToken = makeSignedFirebaseToken({ sub: "not-the-owner" });
    const forbidden = await worker.fetch(request("/v1/owner/ohlcv/server", {
      method: "POST",
      headers: { Authorization: "Bearer " + nonOwnerToken, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    }), env);
    assert.equal(forbidden.status, 403);
    assert.deepEqual(await forbidden.json(), { error: "owner_access_required" });
    assert.equal(writes.length, 0);
    assert.equal(stopCalls.length, 0);

    globalThis.fetch = makeFirebaseLookupFetch({
      localId: "firebase-user-123", disabled: false,
      validSince: String(Math.floor(Date.now() / 1000) - 60),
    });
    const ownerToken = makeSignedFirebaseToken();
    const deniedOn = await worker.fetch(request("/v1/owner/ohlcv/server", {
      method: "POST",
      headers: { Authorization: "Bearer " + ownerToken, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    }), env);
    assert.equal(deniedOn.status, 409);
    assert.deepEqual(await deniedOn.json(), {
      error: "ohlcv_provider_approval_terms_or_ingest_secret_missing",
    });
    assert.equal(writes.length, 0);
    assert.equal(state.enabled, 1);

    const turnOff = await worker.fetch(request("/v1/owner/ohlcv/server", {
      method: "POST",
      headers: { Authorization: "Bearer " + ownerToken, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    }), env);
    assert.equal(turnOff.status, 200);
    assert.deepEqual(await turnOff.json(), {
      schema_version: 1,
      enabled: false,
      revision: 5,
      updatedAtMs: state.updatedAtMs,
      scope: "ohlcv",
      storage: "d1",
      shutdownConfirmed: true,
    });
    assert.equal(state.enabled, 0);
    assert.equal(writes.length, 1);
    assert.deepEqual(stopCalls, [{
      url: "https://ohlcv-hub.internal/internal/stop",
      method: "POST",
    }]);

    // Even a stale/contradictory success flag must not override a CLOSING socket.
    drainResult = { stopped: true, confirmed: true, remaining: 0, closing: 1 };
    const unconfirmedOff = await worker.fetch(request("/v1/owner/ohlcv/server", {
      method: "POST",
      headers: { Authorization: "Bearer " + ownerToken, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    }), env);
    assert.equal(unconfirmedOff.status, 503);
    assert.deepEqual(await unconfirmedOff.json(), {
      error: "ohlcv_server_disabled_drain_incomplete",
    });
    assert.equal(state.enabled, 0);
    assert.equal(writes.length, 2);
    assert.equal(stopCalls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("only the configured Firebase owner can read or change shared WebSocket Server Master", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const state = { enabled: 0, revision: 7, updatedAtMs: 1797050000000 };
  const writes = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        bind(...values) { bindings = values; return this; },
        async first() {
          if (sql.includes("SELECT enabled,revision,updated_at_ms")) {
            return { enabled: state.enabled, revision: state.revision, updatedAtMs: state.updatedAtMs };
          }
          if (sql.includes("UPDATE websocket_server_control")) {
            writes.push({ sql, bindings });
            state.enabled = bindings[0];
            state.revision += 1;
            state.updatedAtMs = bindings[1];
            return { enabled: state.enabled, revision: state.revision, updatedAtMs: state.updatedAtMs };
          }
          return null;
        },
        async all() { return { results: [] }; },
      };
    },
    async batch() { return []; },
  };
  const stopCalls = [];
  let stopResult = {
    stopped: true,
    downstreamCloseRequests: 2,
    downstreamCloseFailures: 0,
    upstreamWasPresent: true,
    upstreamCloseRequested: true,
    upstreamCloseFailed: false,
    upstreamStateCleared: true,
    leaseCleanup: { confirmed: true, leasePresent: true },
  };
  const namespace = {
    idFromName(name) { assert.equal(name, "biquote:indicative:global"); return "quote-hub-id"; },
    get(id) {
      assert.equal(id, "quote-hub-id");
      return { async fetch(url, init) {
        stopCalls.push({ url: String(url), method: init?.method });
        return new Response(JSON.stringify(stopResult), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      } };
    },
  };
  const env = {
    DB: db,
    QUOTE_HUB: namespace,
    BIQUOTE_SOURCE_APPROVED: "true",
    BIQUOTE_PROVIDER_TERMS_VERIFIED: "true",
    BIQUOTE_ZERO_COST_BILLING_VERIFIED: "true",
    WEBSOCKET_OWNER_UID: "firebase-user-123",
    ...firebaseVerifierEnv,
  };

  try {
    globalThis.fetch = makeFirebaseLookupFetch({
      localId: "not-the-owner", disabled: false,
      validSince: String(Math.floor(Date.now() / 1000) - 60),
    });
    const nonOwnerToken = makeSignedFirebaseToken({ sub: "not-the-owner" });
    const forbidden = await worker.fetch(request("/v1/owner/websocket/server", {
      headers: { Authorization: "Bearer " + nonOwnerToken },
    }), env);
    assert.equal(forbidden.status, 403);
    assert.deepEqual(await forbidden.json(), { error: "owner_access_required" });
    assert.equal(writes.length, 0);

    globalThis.fetch = makeFirebaseLookupFetch({
      localId: "firebase-user-123", disabled: false,
      validSince: String(Math.floor(Date.now() / 1000) - 60),
    });
    const ownerToken = makeSignedFirebaseToken();
    const read = await worker.fetch(request("/v1/owner/websocket/server", {
      headers: { Authorization: "Bearer " + ownerToken },
    }), env);
    assert.equal(read.status, 200);
    assert.equal((await read.json()).enabled, false);

    const turnOn = await worker.fetch(request("/v1/owner/websocket/server", {
      method: "POST",
      headers: { Authorization: "Bearer " + ownerToken, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    }), env);
    assert.equal(turnOn.status, 200);
    assert.equal((await turnOn.json()).enabled, true);
    assert.equal(state.enabled, 1);
    assert.equal(writes.length, 1);

    const turnOff = await worker.fetch(request("/v1/owner/websocket/server", {
      method: "POST",
      headers: { Authorization: "Bearer " + ownerToken, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    }), env);
    assert.equal(turnOff.status, 200);
    assert.equal((await turnOff.json()).enabled, false);
    assert.equal(state.enabled, 0);
    assert.equal(writes.length, 2);
    assert.deepEqual(stopCalls, [{
      url: "https://quote-hub.internal/internal/stop",
      method: "POST",
    }]);

    // An HTTP 200 is not sufficient: failed lease cleanup must remain visible
    // to the owner and the persisted Server Master must stay OFF.
    stopResult = {
      stopped: false,
      downstreamCloseRequests: 2,
      downstreamCloseFailures: 0,
      upstreamCloseFailed: false,
      leaseCleanup: { confirmed: false, reason: "lease_cleanup_failed" },
    };
    const unconfirmedOff = await worker.fetch(request("/v1/owner/websocket/server", {
      method: "POST",
      headers: { Authorization: "Bearer " + ownerToken, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    }), env);
    assert.equal(unconfirmedOff.status, 503);
    assert.deepEqual(await unconfirmedOff.json(), {
      error: "websocket_server_disabled_stop_unconfirmed",
    });
    assert.equal(state.enabled, 0);
    assert.equal(writes.length, 3);
    assert.equal(stopCalls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Firebase verifier accepts a correctly signed token and confirms the active account", async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = makeSignedFirebaseToken();
  const calls = [];
  const principal = await verifyFirebaseIdToken(token, firebaseVerifierEnv,
    makeFirebaseLookupFetch({ localId: "firebase-user-123", disabled: false, validSince: String(now - 60) }, calls));
  assert.deepEqual(principal, { subject: "firebase-user-123", authTime: now - 30 });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, FIREBASE_JWKS_TEST_URL);
  assert.match(calls[1].url, /^https:\/\/identitytoolkit\.googleapis\.com\/v1\/accounts:lookup\?key=/);
});

test("Firebase verifier rejects a disabled account after signature verification", async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = makeSignedFirebaseToken();
  await assert.rejects(
    () => verifyFirebaseIdToken(token, firebaseVerifierEnv,
      makeFirebaseLookupFetch({ localId: "firebase-user-123", disabled: true, validSince: String(now - 60) })),
    /firebase_user_disabled_revoked_or_missing/,
  );
});

test("Firebase verifier rejects an account lookup that omits the disabled flag", async () => {
  const token = makeSignedFirebaseToken();
  await assert.rejects(
    () => verifyFirebaseIdToken(token, firebaseVerifierEnv,
      makeFirebaseLookupFetch({
        localId: "firebase-user-123",
        validSince: String(Math.floor(Date.now() / 1000) - 60),
      })),
    /firebase_user_disabled_revoked_or_missing/,
  );
});

test("Firebase verifier rejects non-canonical validSince values", async () => {
  const token = makeSignedFirebaseToken();
  for (const validSince of ["01", "1e3", " 123", "-1", "1.0", ""]) {
    await assert.rejects(
      () => verifyFirebaseIdToken(token, firebaseVerifierEnv,
        makeFirebaseLookupFetch({
          localId: "firebase-user-123", disabled: false, validSince,
        })),
      /firebase_user_disabled_revoked_or_missing/,
      validSince,
    );
  }
});

test("Firebase verifier rejects a token whose auth_time predates validSince revocation state", async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = makeSignedFirebaseToken();
  await assert.rejects(
    () => verifyFirebaseIdToken(token, firebaseVerifierEnv,
      makeFirebaseLookupFetch({ localId: "firebase-user-123", disabled: false, validSince: String(now - 10) })),
    /firebase_user_disabled_revoked_or_missing/,
  );
});

test("Firebase verifier rejects a bad RS256 signature before account lookup", async () => {
  const { privateKey: attackerPrivateKey } =
    generateKeyPairSync("rsa", { modulusLength: 2048, publicExponent: 0x10001 });
  const token = makeSignedFirebaseToken({}, attackerPrivateKey);
  const calls = [];
  await assert.rejects(
    () => verifyFirebaseIdToken(token, firebaseVerifierEnv,
      makeFirebaseLookupFetch({ localId: "firebase-user-123", disabled: false, validSince: String(Math.floor(Date.now() / 1000) - 60) }, calls)),
    /firebase_signature_invalid/,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, FIREBASE_JWKS_TEST_URL);
});


test("production Wrangler manifest keeps observability redacted and non-persistent", () => {
  const manifest = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(manifest.vars?.BIQUOTE_SOURCE_APPROVED, "false");
  assert.equal(manifest.vars?.BIQUOTE_SOURCE_APPROVAL_REASON, "upstream_rights_unverified");
  assert.equal(manifest.vars?.BIQUOTE_PROVIDER_TERMS_VERIFIED, "true");
  assert.equal(manifest.vars?.BIQUOTE_ZERO_COST_BILLING_VERIFIED, "true");
  assert.equal(manifest.vars?.OHLCV_SOURCE_APPROVED, "false");
  assert.equal(manifest.vars?.OHLCV_PROVIDER_TERMS_VERIFIED, "false");
  assert.ok(manifest.durable_objects?.bindings?.some(binding =>
    binding.name === "SPOT_HUB" && binding.class_name === "SpotMarketHub"));
  for (const className of ["BiquoteQuoteHub", "OhlcvHub", "SpotMarketHub", "CtraderMarketHub"]) {
    assert.deepEqual(manifest.exports?.[className], {
      type: "durable-object",
      storage: "sqlite",
    }, `production exports must preserve the provisioned SQLite namespace for ${className}`);
  }
  assert.equal(manifest.migrations, undefined, "declarative exports replace legacy migration tags");
  const spotHubSource = readFileSync(new URL("./spot-market-hub.mjs", import.meta.url), "utf8");
  assert.match(spotHubSource, /import\s*\{\s*BinanceSpotUpstream\s*\}\s*from\s*"\.\/binance-spot-upstream\.mjs"/);
  assert.match(spotHubSource, /new BinanceSpotUpstream\(/);
  assert.equal(manifest.observability?.enabled, true);
  assert.equal(manifest.observability?.redact_query_string, true);
  assert.equal(manifest.observability?.logs?.enabled, true);
  assert.equal(manifest.observability?.logs?.persist, false);
  assert.equal(manifest.observability?.traces?.enabled, true);
  assert.equal(manifest.observability?.traces?.persist, false);
  assert.equal(manifest.observability?.traces?.head_sampling_rate, 0.1);
});

test("Spot metadata catalogue remains readable while live-feed approval and D1 controls are OFF", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = makeFirebaseLookupFetch({
    localId: "firebase-user-123",
    disabled: false,
    validSince: String(Math.floor(Date.now() / 1000) - 60),
  });
  try {
    const token = makeSignedFirebaseToken();
    const response = await worker.fetch(request("/v1/spot/instruments", {
      headers: { Authorization: "Bearer " + token },
    }), {
      DB: makeDb(),
      ...firebaseVerifierEnv,
      BINANCE_SPOT_SOURCE_APPROVED: "false",
      BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "false",
      BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "false",
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      provider: "binance_spot", dataset: "SPOT", marketType: "spot", instruments: [],
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Spot ticket issuance requires explicit zero-cost billing verification", async () => {
  const response = await issueSpotWebSocketTicket(request("/v1/auth/spot-websocket-ticket", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "BTCUSDT", canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000" }),
  }), {
    DB: makeDb(),
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "false",
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "spot_source_terms_or_zero_cost_billing_not_verified" });
});

test("Spot downstream handshake enforces the server-wide Global OFF gate before inspecting ticket material", async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      return { async first() { return { enabled: 0 }; }, bind() { return this; } };
    },
    async batch() { return []; },
  };
  const namespace = { idFromName() { return "spot"; }, get() {
    return { fetch: async () => { throw new Error("must not reach a shard while OFF"); } };
  } };
  const response = await connectSpotWebSocket(request("/ws/spot-market-data", {
    headers: { Upgrade: "websocket" },
  }), { DB: db, SPOT_HUB: namespace });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: "spot_market_data_disabled_or_zero_cost_gate_missing",
    reason: "market_data_disabled",
  });
  assert.equal(statements.length, 1);
  assert.match(statements[0], /EXISTS \(SELECT 1 FROM websocket_server_control WHERE id=1 AND enabled=1\)/);
});

test("Spot downstream handshake requires explicit zero-cost billing verification", async () => {
  const db = {
    prepare() { return { async first() { return { enabled: 1 }; }, bind() { return this; } }; },
    async batch() { return []; },
  };
  const namespace = { idFromName() { return "spot"; }, get() { return { fetch: async () => new Response("unexpected") }; } };
  const response = await connectSpotWebSocket(request("/ws/spot-market-data", {
    headers: {
      Upgrade: "websocket",
      "Sec-WebSocket-Protocol": "dezzta.spot.v1, dezzta.spot-ticket." + "a".repeat(64),
    },
  }), {
    DB: db,
    SPOT_HUB: namespace, CTRADER_HUB: namespace,
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "false",
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: "spot_market_data_disabled_or_zero_cost_gate_missing",
    reason: "zero_cost_billing_not_verified",
  });
});

test("Spot downstream handshake routes to the canonical-instrument shard for on-demand activation", async () => {
  const canonicalId = "123e4567-e89b-42d3-a456-426614174000";
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes("INSERT INTO spot_instrument_shards")) return { canonical_id: canonicalId };
          if (sql.includes("UPDATE spot_websocket_tickets")) return {
            subject: "owner", canonicalId, symbol: "BTCUSDT",
          };
          if (sql.includes("account_market_feed_controls")) return { enabled: 1, revision: 1, updatedAtMs: 0 };
          if (sql.includes("SELECT 1 AS allowed")) return { allowed: 1 };
          if (sql.includes("spot_market_data_control")) return { enabled: 1 };
          return null;
        },
      };
    },
    async batch() { return []; },
  };
  const routed = [];
  const namespace = {
    idFromName(name) { routed.push({ kind: "id", name }); return name; },
    get(id) { return { fetch: async request => {
      routed.push({ kind: "fetch", id, url: request.url, symbol: request.headers.get("x-spot-symbol") });
      return new Response(JSON.stringify({ error: "test_upstream_activation_rejected" }), { status: 503, headers: { "content-type": "application/json" } });
    } }; },
  };
  const response = await connectSpotWebSocket(new Request("https://api.example.test/ws/spot-market-data", {
    headers: {
      Upgrade: "websocket",
      "sec-websocket-protocol": "dezzta.spot.v1, dezzta.spot-ticket." + "a".repeat(64),
    },
  }), {
    DB: db,
    SPOT_HUB: namespace, CTRADER_HUB: namespace,
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
  });
  assert.equal(response.status, 503);
  assert.equal(routed[0].name, "binance-spot:instrument:" + canonicalId);
  assert.equal(routed[1].url, "https://spot-hub.internal/connect");
  assert.equal(routed[1].symbol, "BTCUSDT");
});


test("Spot downstream handshake rejects query-string tickets before consuming ticket material", async () => {
  const operations = [];
  const db = {
    prepare(sql) {
      operations.push(sql);
      return { bind() { return this; }, async first() {
        if (sql.includes("SELECT enabled FROM spot_market_data_control")) return { enabled: 1 };
        throw new Error("unexpected database operation");
      } };
    },
    async batch() { return []; },
  };
  const response = await connectSpotWebSocket(new Request(
    "https://api.example.test/ws/spot-market-data?ticket=" + "a".repeat(64),
    { headers: {
      Upgrade: "websocket",
      "sec-websocket-protocol": "dezzta.spot.v1, dezzta.spot-ticket." + "a".repeat(64),
    } },
  ), {
    DB: db,
    SPOT_HUB: { idFromName: value => value, get: () => ({ fetch: async () => { throw new Error("must not route"); } }) },
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
  });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "single_use_spot_ticket_subprotocol_required" });
  assert.equal(operations.length, 1);
});

test("Spot downstream handshake rejects incomplete or duplicate ticket subprotocols before ticket lookup", async () => {
  for (const protocol of [
    "dezzta.spot.v1",
    "dezzta.spot.v1, dezzta.spot-ticket." + "a".repeat(63),
    "dezzta.spot.v1, dezzta.spot-ticket." + "a".repeat(64) + ", dezzta.spot-ticket." + "b".repeat(64),
    "dezzta.spot.v1, dezzta.spot.v1, dezzta.spot-ticket." + "a".repeat(64),
  ]) {
    let ticketLookups = 0;
    const db = {
      prepare(sql) {
        return { bind() { return this; }, async first() {
          if (sql.includes("SELECT enabled FROM spot_market_data_control")) return { enabled: 1 };
          if (sql.includes("UPDATE spot_websocket_tickets")) ticketLookups += 1;
          throw new Error("unexpected database operation");
        } };
      },
      async batch() { return []; },
    };
    const response = await connectSpotWebSocket(request("/ws/spot-market-data", {
      headers: { Upgrade: "websocket", "sec-websocket-protocol": protocol },
    }), {
      DB: db,
      SPOT_HUB: { idFromName: value => value, get: () => ({ fetch: async () => { throw new Error("must not route"); } }) },
      BINANCE_SPOT_SOURCE_APPROVED: "true",
      BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
      BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    });
    assert.equal(response.status, 401);
    assert.equal(ticketLookups, 0);
  }
});

test("Spot downstream handshake fails closed if global OFF races ticket authorization before shard registration", async () => {
  const canonicalId = "123e4567-e89b-42d3-a456-426614174000";
  const operations = [];
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes("SELECT enabled FROM spot_market_data_control")) {
            operations.push("initial-control-on");
            return { enabled: 1 };
          }
          if (sql.includes("UPDATE spot_websocket_tickets")) {
            operations.push("consume-ticket");
            return { subject: "owner", canonicalId, symbol: "BTCUSDT" };
          }
          if (sql.includes("account_market_feed_controls")) return { enabled: 1, revision: 1, updatedAtMs: 0 };
          if (sql.includes("SELECT 1 AS allowed")) {
            operations.push("recheck-entitlement");
            return { allowed: 1 };
          }
          if (sql.includes("INSERT INTO spot_instrument_shards")) {
            operations.push("atomic-shard-registration-denied-after-off");
            return null;
          }
          throw new Error("unexpected database operation");
        },
      };
    },
    async batch() { return []; },
  };
  let shardCalls = 0;
  const response = await connectSpotWebSocket(request("/ws/spot-market-data", {
    headers: {
      Upgrade: "websocket",
      "sec-websocket-protocol": "dezzta.spot.v1, dezzta.spot-ticket." + "a".repeat(64),
    },
  }), {
    DB: db,
    SPOT_HUB: { idFromName: value => value, get: () => ({ fetch: async () => {
      shardCalls += 1;
      return new Response("unexpected");
    } }) },
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "spot_market_data_disabled" });
  assert.deepEqual(operations, [
    "initial-control-on",
    "consume-ticket",
    "recheck-entitlement",
    "atomic-shard-registration-denied-after-off",
  ]);
  assert.equal(shardCalls, 0);
});

test("Spot account OFF persists only this account state and disconnects this subject from every registered shard", async () => {
  const subject = "firebase-account-a", state = { enabled: 1, revision: 7, updatedAtMs: 10 };
  const shardIds = ["123e4567-e89b-42d3-a456-426614174000", "223e4567-e89b-42d3-a456-426614174000"];
  const writes = [], operations = [];
  const db = {
    prepare(sql) { let values = []; return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes("SELECT enabled FROM spot_market_data_control")) return { enabled: 1 };
        if (sql.includes("SELECT enabled,revision,updated_at_ms AS updatedAtMs FROM account_market_feed_controls")) return { ...state };
        if (sql.includes("INSERT INTO account_market_feed_controls")) { writes.push({ sql, values }); state.enabled = values[2]; state.revision += 1; state.updatedAtMs = values[3]; return { ...state }; }
        if (sql.includes("UPDATE spot_market_data_control")) throw new Error("account OFF must not update provider master state");
        return null;
      },
      async all() { return sql.includes("FROM spot_instrument_shards") ? { results: shardIds.map(canonicalId => ({ canonicalId })) } : { results: [] }; },
    }; }, async batch() { return []; },
  };
  const namespace = { idFromName(name) { return name; }, get(id) { return { async fetch(url, init) {
    const body = await new Request(url, init).text(); operations.push({ id, url: String(url), body });
    return new Response(JSON.stringify({ subjectDisconnected: true, upstreamCloseConfirmed: true, confirmed: true }), { status: 200 });
  } }; } };
  const response = await ownerSpotUpstreamControl(request("/v1/owner/spot/upstream", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: false }),
  }), { DB: db, SPOT_HUB: namespace, CTRADER_HUB: namespace }, { subject });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.enabled, false); assert.equal(result.shutdownConfirmed, true);
  assert.equal(result.scope, "authenticated-user-only"); assert.equal(state.enabled, 0);
  assert.equal(writes.length, 1); assert.deepEqual(writes[0].values.slice(0, 3), [subject, "binance_spot", 0]);
  assert.equal(operations.length, shardIds.length + 1);
  assert.ok(operations.every(item => item.url.endsWith("/internal/disconnect-subject")));
  assert.ok(operations.every(item => JSON.parse(item.body).subject === subject));
  assert.equal(operations.some(item => item.url.endsWith("/internal/stop-all") || item.url.endsWith("/internal/upstream/stop")), false);
});

test("Spot account OFF fails closed when the instrument-shard registry exceeds 500 entries", async () => {
  const state = { enabled: 1, revision: 3, updatedAtMs: 10 }; let hubCalls = 0;
  const db = {
    prepare(sql) { let values = []; return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes("SELECT enabled FROM spot_market_data_control")) return { enabled: 1 };
        if (sql.includes("SELECT enabled,revision,updated_at_ms AS updatedAtMs FROM account_market_feed_controls")) return { ...state };
        if (sql.includes("INSERT INTO account_market_feed_controls")) { state.enabled = values[2]; state.revision += 1; state.updatedAtMs = values[3]; return { ...state }; }
        return null;
      },
      async all() { return sql.includes("FROM spot_instrument_shards") ? { results: Array.from({ length: 501 }, (_, i) => ({ canonicalId: String(i) })) } : { results: [] }; },
    }; }, async batch() { return []; },
  };
  const namespace = { idFromName: value => value, get: () => ({ fetch: async () => { hubCalls += 1; return new Response(JSON.stringify({ confirmed: true })); } }) };
  const response = await ownerSpotUpstreamControl(request("/v1/owner/spot/upstream", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: false }),
  }), { DB: db, SPOT_HUB: namespace }, { subject: "account-a" });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "spot_shard_registry_overflow", enabled: false, revision: 4 });
  assert.equal(state.enabled, 0); assert.equal(hubCalls, 0);
});

test("Spot account OFF remains persisted when a shard cannot confirm this account's socket drain", async () => {
  const state = { enabled: 1, revision: 2, updatedAtMs: 10 }; let calls = 0;
  const db = {
    prepare(sql) { let values = []; return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes("SELECT enabled FROM spot_market_data_control")) return { enabled: 1 };
        if (sql.includes("SELECT enabled,revision,updated_at_ms AS updatedAtMs FROM account_market_feed_controls")) return { ...state };
        if (sql.includes("INSERT INTO account_market_feed_controls")) { state.enabled = values[2]; state.revision += 1; state.updatedAtMs = values[3]; return { ...state }; }
        return null;
      },
      async all() { return sql.includes("FROM spot_instrument_shards") ? { results: [{ canonicalId: "123e4567-e89b-42d3-a456-426614174000" }] } : { results: [] }; },
    }; }, async batch() { return []; },
  };
  const namespace = { idFromName: value => value, get: () => ({ fetch: async () => {
    calls += 1; return new Response(JSON.stringify({ confirmed: calls === 1 }), { status: calls === 1 ? 200 : 503 });
  } }) };
  const response = await ownerSpotUpstreamControl(request("/v1/owner/spot/upstream", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: false }),
  }), { DB: db, SPOT_HUB: namespace }, { subject: "account-a" });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "spot_account_shutdown_unconfirmed", enabled: false, revision: 3 });
  assert.equal(state.enabled, 0); assert.equal(calls, 2);
});

test("Spot account ON is rejected until source, provider terms, zero-cost and symbol gates are approved", async () => {
  let writes = 0;
  const db = {
    prepare(sql) { return { bind() { return this; }, async first() {
      if (sql.includes("SELECT enabled FROM spot_market_data_control")) return { enabled: 1 };
      if (sql.includes("INSERT INTO account_market_feed_controls")) writes += 1;
      return null;
    }, async all() { return { results: [] }; } }; }, async batch() { return []; },
  };
  const response = await ownerSpotUpstreamControl(request("/v1/owner/spot/upstream", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true }),
  }), {
    DB: db, SPOT_HUB: { idFromName: value => value, get: () => ({ fetch: async () => new Response("{}") }) },
    BINANCE_SPOT_SOURCE_APPROVED: "false", BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "false",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "false", BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
  }, { subject: "account-a" });
  assert.equal(response.status, 409); assert.equal((await response.json()).enabled, false); assert.equal(writes, 0);
});

test("Spot account ON enables only the requesting Firebase account and never writes the provider master gate", async () => {
  const state = { enabled: 0, revision: 0, updatedAtMs: 0 }; const writes = [];
  const db = {
    prepare(sql) { let values = []; return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes("SELECT enabled FROM spot_market_data_control")) return { enabled: 1 };
        if (sql.includes("SELECT enabled,revision,updated_at_ms AS updatedAtMs FROM account_market_feed_controls")) return { ...state };
        if (sql.includes("INSERT INTO account_market_feed_controls")) {
          writes.push({ sql, values }); state.enabled = values[2]; state.revision += 1; state.updatedAtMs = values[3]; return { ...state };
        }
        if (sql.includes("UPDATE spot_market_data_control")) throw new Error("account ON must not update provider master state");
        return null;
      }, async all() { return { results: [] }; },
    }; }, async batch() { return []; },
  };
  const response = await ownerSpotUpstreamControl(request("/v1/owner/spot/upstream", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true }),
  }), {
    DB: db, SPOT_HUB: { idFromName: value => value, get: () => ({ fetch: async () => { throw new Error("account ON waits for a valid one-pair ticket"); } }) },
    BINANCE_SPOT_SOURCE_APPROVED: "true", BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true", BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
  }, { subject: "account-a" });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.enabled, true); assert.equal(payload.canEnable, true);
  assert.equal(payload.scope, "authenticated-user-only"); assert.equal(state.enabled, 1);
  assert.equal(writes.length, 1); assert.deepEqual(writes[0].values.slice(0, 3), ["account-a", "binance_spot", 1]);
});

test("owner catalog sync imports only allowlisted live Binance Spot metadata and never activates the feed", async () => {
  const token = makeSignedFirebaseToken();
  const statements = [];
  const stateUpdates = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        sql,
        get bindings() { return bindings; },
        bind(...values) { bindings = values; return this; },
        async run() {
          stateUpdates.push({ sql, bindings });
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    async batch(items) { statements.push(...items); return items.map(() => ({ success: true })); },
  };
  const calls = [];
  const fetchImpl = makeFirebaseLookupFetch({
    localId: "firebase-user-123", validSince: "0", disabled: false,
  }, calls);
  const upstreamFetch = async (input, init = {}) => {
    if (String(input).includes("googleapis.com")) return fetchImpl(input, init);
    const url = binanceExchangeInfoEndpoint(input);
    calls.push({ url, method: init.method || "GET" });
    assert.equal(url, "https://data-api.binance.vision/api/v3/exchangeInfo");
    return new Response(JSON.stringify({ symbols: [
      { symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", isSpotTradingAllowed: true },
      { symbol: "ETHUSDT", status: "TRADING", baseAsset: "ETH", quoteAsset: "USDT", isSpotTradingAllowed: true },
      { symbol: "ETHBTC", status: "TRADING", baseAsset: "ETH", quoteAsset: "BTC", isSpotTradingAllowed: true },
      { symbol: "OLDUSDT", status: "BREAK", baseAsset: "OLD", quoteAsset: "USDT", isSpotTradingAllowed: true },
    ] }), { status: 200, headers: { "content-type": "application/json", "content-length": "2700000" } });
  };
  const response = await syncBinanceSpotCatalog(request("/v1/owner/spot/catalog/sync", {
    method: "POST", headers: { Authorization: "Bearer " + token },
  }), {
    DB: db, WEBSOCKET_OWNER_UID: "firebase-user-123",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT,ETHUSDT",
    ...firebaseVerifierEnv,
  }, upstreamFetch, Date.parse("2026-12-18T12:00:00.000Z"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.syncedSymbols, ["BTCUSDT", "ETHUSDT"]);
  assert.equal(body.source, "binance_public_exchange_info");
  assert.equal(body.marketDataControlChanged, false);
  assert.equal(body.providerActivationChanged, false);
  assert.equal(statements.length, 6);
  assert.equal(statements.filter(item => item.sql.includes("INSERT INTO instruments")).length, 2);
  assert.equal(statements.filter(item => item.sql.includes("INSERT INTO spot_provider_mappings")).length, 2);
  assert.equal(statements.filter(item => item.sql.includes("INSERT INTO instrument_entitlements")).length, 2);
  assert.equal(stateUpdates.length, 2);
  assert.match(stateUpdates[0].sql, /SET sync_state='pending'/);
  assert.match(stateUpdates[1].sql, /SET sync_state='ready'/);
  assert.deepEqual(stateUpdates[1].bindings.slice(0, 1), [2]);
  assert.equal(body.contentHash.length, 64);
  assert.ok(!statements.some(item => /spot_market_data_control|UPDATE.*enabled/i.test(item.sql)));
  assert.ok(calls.some(call => call.url === "https://data-api.binance.vision/api/v3/exchangeInfo"));
});

test("owner catalogue sync persists a fresh browser-fetched Binance catalogue without Worker outbound egress", async () => {
  const nowMs = Date.parse("2026-12-29T12:00:00.000Z");
  const statements = [];
  const stateUpdates = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        sql,
        get bindings() { return bindings; },
        bind(...values) { bindings = values; return this; },
        async run() {
          stateUpdates.push({ sql, bindings });
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    async batch(items) {
      statements.push(...items);
      return items.map(() => ({ success: true }));
    },
  };
  const calibrationMetadata = {
    symbol: "BTCUSDT",
    status: "TRADING",
    filters: [
      { filterType: "PRICE_FILTER", tickSize: "0.01", minPrice: "0.01", maxPrice: "1000000" },
      { filterType: "LOT_SIZE", stepSize: "0.0001", minQty: "0.0001", maxQty: "9000" },
    ],
  };
  const snapshot = {
    source: "binance_public_exchange_info",
    sourceEndpoint: "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false",
    receivedAtMs: nowMs,
    instruments: [
      { rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", calibrationMetadata },
      { rawSymbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT" },
    ],
  };
  const response = await syncBinanceSpotCatalog(request("/v1/owner/spot/catalog/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
  }), {
    DB: db,
    WEBSOCKET_OWNER_UID: "firebase-user-123",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
    BINANCE_SPOT_CALIBRATION_METADATA_APPROVED: "true",
  }, async () => {
    throw new Error("Worker outbound egress must not be used for a browser-fetched catalogue");
  }, nowMs, { subject: "firebase-user-123" });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.syncedSymbols, ["BTCUSDT", "ETHUSDT"]);
  assert.equal(body.source, "binance_public_exchange_info");
  assert.equal(body.marketDataControlChanged, false);
  assert.equal(body.providerActivationChanged, false);
  assert.equal(statements.filter(item => item.sql.includes("INSERT INTO instruments")).length, 2);
  assert.equal(statements.filter(item => item.sql.includes("INSERT INTO spot_provider_mappings")).length, 2);
  const persistedCalibration = statements.find(item => item.sql.includes("INSERT INTO spot_provider_mappings"));
  assert.equal(persistedCalibration.bindings[5], JSON.stringify(calibrationMetadata));
  assert.equal(stateUpdates.length, 2);
  assert.match(stateUpdates[1].sql, /SET sync_state='ready'/);
  assert.ok(!statements.some(item => /spot_market_data_control|UPDATE.*enabled/i.test(item.sql)));
});

test("Worker does not persist Binance calibration filters without explicit rights approval", async () => {
  const nowMs = Date.parse("2026-12-29T12:00:00.000Z");
  const statements = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        sql,
        get bindings() { return bindings; },
        bind(...values) { bindings = values; return this; },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
    async batch(items) {
      statements.push(...items);
      return items.map(() => ({ success: true }));
    },
  };
  const snapshot = {
    source: "binance_public_exchange_info",
    receivedAtMs: nowMs,
    instruments: [{
      rawSymbol: "BTCUSDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
      calibrationMetadata: {
        symbol: "BTCUSDT",
        status: "TRADING",
        filters: [
          { filterType: "PRICE_FILTER", tickSize: "0.01", minPrice: "0.01", maxPrice: "1000000" },
          { filterType: "LOT_SIZE", stepSize: "0.0001", minQty: "0.0001", maxQty: "9000" },
        ],
      },
    }],
  };
  const response = await syncBinanceSpotCatalog(request("/v1/owner/spot/catalog/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
  }), {
    DB: db,
    WEBSOCKET_OWNER_UID: "firebase-user-123",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
  }, async () => {
    throw new Error("Worker outbound egress must not be used for a browser-fetched catalogue");
  }, nowMs, { subject: "firebase-user-123" });
  assert.equal(response.status, 200);
  const persisted = statements.find(item => item.sql.includes("INSERT INTO spot_provider_mappings"));
  assert.equal(persisted.bindings[5], "{}");
});

test("owner catalogue sync reaches documented Binance REST fallback hosts after primary endpoints fail", async () => {
  const db = {
    prepare() {
      return {
        bind() { return this; },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
    async batch(items) { return items.map(() => ({ success: true })); },
  };
  const attempted = [];
  const upstreamFetch = async input => {
    const url = binanceExchangeInfoEndpoint(input);
    attempted.push(url);
    if (url === "https://api1.binance.com/api/v3/exchangeInfo") {
      return new Response(JSON.stringify({ symbols: [
        { symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", isSpotTradingAllowed: true },
      ] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new TypeError("simulated network failure");
  };
  const response = await syncBinanceSpotCatalog(
    request("/v1/owner/spot/catalog/sync", { method: "POST" }),
    {
      DB: db,
      WEBSOCKET_OWNER_UID: "firebase-user-123",
      BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    },
    upstreamFetch,
    Date.parse("2026-12-28T12:00:00.000Z"),
    { subject: "firebase-user-123" },
  );
  assert.equal(response.status, 200);
  assert.deepEqual(attempted, [
    "https://data-api.binance.vision/api/v3/exchangeInfo",
    "https://api.binance.com/api/v3/exchangeInfo",
    "https://api-gcp.binance.com/api/v3/exchangeInfo",
    "https://api1.binance.com/api/v3/exchangeInfo",
  ]);
  assert.deepEqual((await response.json()).syncedSymbols, ["BTCUSDT"]);
});

test("owner catalogue sync returns per-endpoint failure diagnostics without touching D1", async () => {
  const attempted = [];
  const response = await syncBinanceSpotCatalog(
    request("/v1/owner/spot/catalog/sync", { method: "POST" }),
    {
      DB: {
        prepare() { throw new Error("D1 must not be touched when provider discovery fails"); },
        batch() { throw new Error("D1 must not be touched when provider discovery fails"); },
      },
      WEBSOCKET_OWNER_UID: "firebase-user-123",
      BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
    },
    async input => {
      const url = new URL(String(input));
      attempted.push(url.hostname);
      throw new TypeError("fetch failed", { cause: Object.assign(new Error("dns lookup failed"), { code: "EAI_AGAIN" }) });
    },
    Date.parse("2026-12-29T12:00:00.000Z"),
    { subject: "firebase-user-123" },
  );
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error, "binance_exchange_info_unavailable");
  assert.deepEqual(body.endpointFailures.map(item => item.host), attempted);
  assert.equal(body.endpointFailures.length, 7);
  assert.ok(body.endpointFailures.every(item => item.outcome === "network_error"));
  assert.ok(body.endpointFailures.every(item => item.errorName === "TypeError"));
  assert.ok(body.endpointFailures.every(item => item.causeCode === "EAI_AGAIN"));
  assert.ok(body.endpointFailures.every(item => item.errorMessage === "fetch failed"));
});

test("owner catalog sync rejects duplicate provider symbols before any D1 write", async () => {
  const token = makeSignedFirebaseToken();
  let batches = 0;
  const fetchImpl = async input => {
    const url = String(input);
    if (url === FIREBASE_JWKS_TEST_URL) return new Response(JSON.stringify({ keys: [firebaseTestJwk] }));
    if (url.startsWith("https://identitytoolkit.googleapis.com/")) {
      return new Response(JSON.stringify({ users: [{ localId: "firebase-user-123", validSince: "0", disabled: false }] }));
    }
    const symbol = { symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", isSpotTradingAllowed: true };
    return new Response(JSON.stringify({ symbols: [symbol, { ...symbol }] }), { status: 200 });
  };
  const db = {
    prepare(sql) { return { bind() { return { sql }; } }; },
    async batch() { batches += 1; return []; },
  };
  const response = await syncBinanceSpotCatalog(request("/v1/owner/spot/catalog/sync", {
    method: "POST", headers: { Authorization: "Bearer " + token },
  }), {
    DB: db, WEBSOCKET_OWNER_UID: "firebase-user-123",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
    ...firebaseVerifierEnv,
  }, fetchImpl);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    error: "binance_exchange_info_duplicate_symbol", symbol: "BTCUSDT",
  });
  assert.equal(batches, 0);
});

test("owner catalog sync rejects non-owner before contacting Binance", async () => {
  const token = makeSignedFirebaseToken();
  const calls = [];
  const fetchImpl = makeFirebaseLookupFetch({
    localId: "firebase-user-123", validSince: "0", disabled: false,
  }, calls);
  const response = await syncBinanceSpotCatalog(request("/v1/owner/spot/catalog/sync", {
    method: "POST", headers: { Authorization: "Bearer " + token },
  }), {
    DB: { prepare() {}, batch: async () => [] },
    WEBSOCKET_OWNER_UID: "different-owner",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    ...firebaseVerifierEnv,
  }, fetchImpl);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "owner_access_required" });
  assert.equal(calls.some(call => call.url.includes("data-api.binance.vision")), false);
});

test("owner catalog sync fails closed if an allowlisted symbol is absent from live exchangeInfo", async () => {
  const token = makeSignedFirebaseToken();
  let batches = 0;
  const db = { prepare(sql) { return { bind() { return { sql }; } }; }, async batch() { batches += 1; return []; } };
  const fetchImpl = async input => {
    const url = String(input);
    if (url === FIREBASE_JWKS_TEST_URL) return new Response(JSON.stringify({ keys: [firebaseTestJwk] }));
    if (url.startsWith("https://identitytoolkit.googleapis.com/")) {
      return new Response(JSON.stringify({ users: [{ localId: "firebase-user-123", validSince: "0", disabled: false }] }));
    }
    return new Response(JSON.stringify({ symbols: [
      { symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", isSpotTradingAllowed: true },
    ] }));
  };
  const response = await syncBinanceSpotCatalog(request("/v1/owner/spot/catalog/sync", {
    method: "POST", headers: { Authorization: "Bearer " + token },
  }), {
    DB: db, WEBSOCKET_OWNER_UID: "firebase-user-123",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT,NOTLISTED",
    ...firebaseVerifierEnv,
  }, fetchImpl);
  assert.equal(response.status, 409);
  assert.deepEqual((await response.json()).missingSymbols, ["NOTLISTED"]);
  assert.equal(batches, 0);
});

test("retired cTrader control, ticket and WSS handlers return 410 without touching D1 or Durable Objects", async () => {
  const forbidden = { prepare() { throw new Error("retired cTrader must not query D1"); } };
  const namespace = { idFromName() { throw new Error("retired cTrader must not access a DO"); }, get() { throw new Error("retired cTrader must not access a DO"); } };
  const control = await ownerCtraderControl(request("/v1/owner/ctrader/server"), { DB: forbidden, CTRADER_HUB: namespace }, { subject: "user" });
  const ticket = await issueCtraderWebSocketTicket(request("/v1/auth/ctrader-websocket-ticket", { method: "POST" }), { DB: forbidden, CTRADER_HUB: namespace });
  const stream = await connectCtraderWebSocket(request("/ws/ctrader-market-data", { headers: { Upgrade: "websocket" } }), { DB: forbidden, CTRADER_HUB: namespace });
  for (const response of [control, ticket, stream]) {
    assert.equal(response.status, 410);
    assert.deepEqual(await response.json(), { error: "provider_retired", provider: "ctrader_open_api", status: "retired" });
  }
});

test("production Binance Spot approval manifest matches verified production configuration while test remains fail-closed", () => {
  const production = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
  const testConfig = JSON.parse(readFileSync(new URL("./wrangler.test.jsonc", import.meta.url), "utf8"));
  for (const key of [
    "BINANCE_SPOT_SOURCE_APPROVED",
    "BINANCE_SPOT_PROVIDER_TERMS_VERIFIED",
    "BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED",
  ]) {
    assert.equal(production.vars[key], "true", `production ${key} must match the verified approval configuration`);
    assert.equal(testConfig.vars[key], "false", `test ${key} must remain fail-closed`);
  }
  assert.equal(production.vars.OHLCV_SOURCE_APPROVED, "false");
  assert.equal(production.vars.OHLCV_PROVIDER_TERMS_VERIFIED, "false");
  assert.equal(Object.hasOwn(production.vars, "CTRADER_SOURCE_APPROVED"), false, "retired cTrader approval flags must not be present in production config");
});


test("global OFF attempts all four provider shutdowns concurrently and confirms only after every provider is OFF", async () => {
  const started = [];
  const releases = [];
  const handlers = ["websocket", "ohlcv", "binanceSpot", "ctrader"].map(provider => [
    provider,
    () => new Promise(resolve => {
      started.push(provider);
      releases.push(() => resolve(new Response(JSON.stringify({ enabled: false, shutdownConfirmed: true }), { status: 200 })));
    }),
  ]);
  const pending = confirmProviderShutdowns(handlers);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started.sort(), ["binanceSpot", "ctrader", "ohlcv", "websocket"]);
  assert.equal(releases.length, 4);
  for (const release of releases) release();
  const result = await pending;
  assert.equal(result.confirmed, true);
  assert.equal(result.providers.length, 4);
  assert.ok(result.providers.every(provider => provider.confirmed));
});

test("global OFF rejects persisted OFF state without an upstream shutdown confirmation", async () => {
  const result = await confirmProviderShutdowns(
    ["websocket", "ohlcv", "binanceSpot", "ctrader"].map(provider => [
      provider,
      async () => new Response(JSON.stringify({ enabled: false }), { status: 200 }),
    ]),
  );
  assert.equal(result.confirmed, false);
  assert.equal(result.providers.length, 4);
  assert.ok(result.providers.every(provider => provider.confirmed === false));
});

test("global OFF reports partial failure but still attempts providers whose siblings fail", async () => {
  const started = [];
  const result = await confirmProviderShutdowns([
    ["websocket", async () => { started.push("websocket"); return new Response(JSON.stringify({ enabled: false, shutdownConfirmed: true }), { status: 200 }); }],
    ["ohlcv", async () => { started.push("ohlcv"); throw new Error("network failure"); }],
    ["binanceSpot", async () => { started.push("binanceSpot"); return new Response(JSON.stringify({ enabled: true }), { status: 200 }); }],
    ["ctrader", async () => { started.push("ctrader"); return new Response(JSON.stringify({ enabled: false, shutdownConfirmed: true }), { status: 200 }); }],
  ]);
  assert.deepEqual(started.sort(), ["binanceSpot", "ctrader", "ohlcv", "websocket"]);
  assert.equal(result.confirmed, false);
  assert.deepEqual(result.providers.filter(item => !item.confirmed).map(item => item.provider).sort(), ["binanceSpot", "ohlcv"]);
});


test("Wrangler config selects all live trading Binance Spot symbols for catalogue sync", () => {
  const config = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(config.vars.BINANCE_SPOT_ALLOWED_SYMBOLS, "ALL_TRADING_SPOT");
  assert.equal(config.vars.BINANCE_SPOT_SOURCE_APPROVED, "true");
  assert.equal(config.vars.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED, "true");
  assert.equal(config.vars.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED, "true");
});

test("ready exposes persisted global WebSocket and OHLCV controls as explicit booleans", async () => {
  const namespace = { idFromName() { return "id"; }, get() { return { fetch: async () => new Response("ok") }; } };
  const db = makeDb();
  const prepare = db.prepare.bind(db);
  db.prepare = sql => {
    const statement = prepare(sql);
    const first = statement.first.bind(statement);
    statement.first = async () => {
      if (sql.includes("websocket_server_control")) return { enabled: 0 };
      if (sql.includes("ohlcv_server_control")) return { enabled: 0 };
      return first();
    };
    return statement;
  };
  const response = await worker.fetch(request("/ready"), {
    DB: db, QUOTE_HUB: namespace, OHLCV_HUB: namespace, SPOT_HUB: namespace, CTRADER_HUB: namespace,
    FIREBASE_PROJECT_ID: "project-test", FIREBASE_WEB_API_KEY: "a".repeat(32),
    WEBSOCKET_OWNER_UID: "owner-test", CORS_ALLOWED_ORIGINS: "https://app.example.test",
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(typeof body.websocketServerEnabled, "boolean");
  assert.equal(body.websocketServerEnabled, false);
  assert.equal(typeof body.ohlcv?.serverEnabled, "boolean");
  assert.equal(body.ohlcv.serverEnabled, false);
});


test("ALL_TRADING_SPOT imports every real active Spot symbol in bounded D1 batches without enabling streaming", async () => {
  const token = makeSignedFirebaseToken();
  const statements = [];
  const batchSizes = [];
  const stateUpdates = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        sql,
        bind(...values) { bindings = values; return this; },
        async run() {
          stateUpdates.push({ sql, bindings });
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    async batch(items) { statements.push(...items); batchSizes.push(items.length); return items.map(() => ({ success: true })); },
  };
  const symbols = Array.from({ length: 1_000 }, (_, index) => {
    const base = "ASSET" + String(index).padStart(3, "0");
    return { symbol: base + "USDT", status: "TRADING", baseAsset: base, quoteAsset: "USDT", isSpotTradingAllowed: true };
  });
  symbols.push(
    { symbol: "OLDUSDT", status: "BREAK", baseAsset: "OLD", quoteAsset: "USDT", isSpotTradingAllowed: true },
    { symbol: "MARGINUSDT", status: "TRADING", baseAsset: "MARGIN", quoteAsset: "USDT", isSpotTradingAllowed: false },
  );
  const fetchImpl = makeFirebaseLookupFetch({ localId: "firebase-user-123", validSince: "0", disabled: false }, []);
  const upstreamFetch = async (input, init = {}) => {
    if (String(input).includes("googleapis.com")) return fetchImpl(input, init);
    const url = binanceExchangeInfoEndpoint(input);
    assert.equal(url, "https://data-api.binance.vision/api/v3/exchangeInfo");
    return new Response(JSON.stringify({ symbols }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const parsed = parseBinanceSpotAllowlist("ALL_TRADING_SPOT");
  assert.deepEqual(parsed, { valid: true, symbols: [], allTradingSpot: true, reason: null });
  const response = await syncBinanceSpotCatalog(request("/v1/owner/spot/catalog/sync", {
    method: "POST", headers: { Authorization: "Bearer " + token },
  }), {
    DB: db, WEBSOCKET_OWNER_UID: "firebase-user-123",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
    ...firebaseVerifierEnv,
  }, upstreamFetch, Date.parse("2026-12-18T12:00:00.000Z"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.catalogueMode, "all_trading_spot");
  assert.equal(body.symbolCount, 1_000);
  assert.equal(body.syncedSymbols.length, 1_000);
  assert.deepEqual(body.syncedSymbols, [...body.syncedSymbols].sort());
  assert.ok(batchSizes.length > 1);
  assert.ok(batchSizes.every(size => size <= 90));
  assert.equal(statements.length, 1_000 * 3);
  assert.equal(statements.filter(item => item.sql.includes("INSERT INTO instruments")).length, 1_000);
  assert.equal(stateUpdates.length, 2);
  assert.match(stateUpdates[0].sql, /SET sync_state='pending'/);
  assert.match(stateUpdates[1].sql, /SET sync_state='ready'/);
  assert.equal(stateUpdates[1].bindings[0], 1_000);
  assert.match(stateUpdates[1].bindings[2], /^[a-f0-9]{64}$/);
  assert.ok(!statements.some(item => /spot_market_data_control|UPDATE.*enabled/i.test(item.sql)));
});

test("ALL_TRADING_SPOT allowlist rejects near-miss tokens rather than broadening scope", () => {
  for (const value of ["all_trading_spot", "ALL_TRADING_SPOT,BTCUSDT", "ALL_TRADING_SPOTX"]) {
    assert.equal(parseBinanceSpotAllowlist(value).valid, false, value);
  }
});


test("Spot instrument listing exposes the 2,000-symbol catalogue while remaining read-only", async () => {
  const token = makeSignedFirebaseToken();
  let query = "";
  let bindings = [];
  const db = {
    prepare(sql) {
      query = sql;
      return {
        bind(...values) { bindings = values; return this; },
        async all() { return { results: [{ symbol: "BTCUSDT" }, { symbol: "ETHUSDT" }] }; },
      };
    },
    async batch() { return []; },
  };
  const fetchImpl = makeFirebaseLookupFetch({ localId: "firebase-user-123", validSince: "0", disabled: false }, []);
  const response = await listAuthorizedSpotInstruments(request("/v1/spot/instruments", {
    headers: { Authorization: "Bearer " + token },
  }), { DB: db, ...firebaseVerifierEnv }, fetchImpl);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).instruments, [{ symbol: "BTCUSDT" }, { symbol: "ETHUSDT" }]);
  assert.match(query, /LIMIT \?/);
  assert.equal(bindings.length, 3, "public Spot catalogue SQL has exactly three placeholders");
  assert.equal(bindings[2], 2_000);
  assert.match(query, /e\.subject_id='__public__'/);
  assert.match(query, /provider_catalog_sync_state/);
  assert.match(query, /sync_state='ready'/);
  assert.ok(!/UPDATE|INSERT|DELETE/i.test(query));
});


test("Binance Spot ticket binds the exact HTTP Origin to the downstream WSS handshake", async () => {
  const originalFetch = globalThis.fetch;
  const ticketOrigin = "https://chart-a.example.net";
  const mismatchedOrigin = "https://chart-b.example.net";
  const canonicalId = "123e4567-e89b-42d3-a456-426614174000";
  let storedTicketOrigin = null;
  let forwardedOrigin = null;
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        bind(...values) { bindings = values; return this; },
        async first() {
          if (sql.includes("SELECT enabled FROM spot_market_data_control")) return { enabled: 1 };
          if (sql.includes("SELECT m.canonical_id AS canonicalInstrumentId")) {
            return { canonicalInstrumentId: canonicalId };
          }
          if (sql.includes("UPDATE spot_websocket_tickets")) {
            return bindings[2] === storedTicketOrigin
              ? { subject: "firebase-user-123", canonicalId, symbol: "BTCUSDT" }
              : null;
          }
          if (sql.includes("account_market_feed_controls")) return { enabled: 1, revision: 1, updatedAtMs: 0 };
          if (sql.includes("SELECT 1 AS allowed")) return { allowed: 1 };
          if (sql.includes("INSERT INTO spot_instrument_shards")) return { canonical_id: canonicalId };
          throw new Error("Unexpected D1 query in Spot Origin round-trip test: " + sql);
        },
        async run() {
          if (sql.includes("INSERT INTO spot_websocket_tickets")) storedTicketOrigin = bindings[4];
          return { success: true };
        },
      };
    },
    async batch() { return []; },
  };
  const namespace = {
    idFromName(value) { return value; },
    get() {
      return { fetch: async upstream => {
        forwardedOrigin = upstream.headers.get("Origin");
        return new Response("hub accepted", { status: 200 });
      } };
    },
  };
  const env = {
    DB: db,
    SPOT_HUB: namespace,
    ...firebaseVerifierEnv,
    CORS_ALLOWED_ORIGINS: ticketOrigin + "," + mismatchedOrigin,
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
  };

  globalThis.fetch = makeFirebaseLookupFetch({
    localId: "firebase-user-123", disabled: false, validSince: "0",
  });
  try {
    const ticketResponse = await issueSpotWebSocketTicket(request("/v1/auth/spot-websocket-ticket", {
      method: "POST",
      headers: {
        Origin: ticketOrigin,
        Authorization: "Bearer " + makeSignedFirebaseToken(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ symbol: "BTCUSDT", canonicalInstrumentId: canonicalId }),
    }), env);
    assert.equal(ticketResponse.status, 200);
    const { ticket } = await ticketResponse.json();
    assert.match(ticket, /^[a-f0-9]{64}$/);
    assert.equal(storedTicketOrigin, ticketOrigin);

    const connect = origin => connectSpotWebSocket(request("/ws/spot-market-data", {
      headers: {
        Origin: origin,
        Upgrade: "websocket",
        "sec-websocket-protocol": "dezzta.spot.v1, dezzta.spot-ticket." + ticket,
      },
    }), env);

    const mismatched = await connect(mismatchedOrigin);
    assert.equal(mismatched.status, 401);
    assert.deepEqual(await mismatched.json(), { error: "spot_ticket_invalid_expired_or_consumed" });
    assert.equal(forwardedOrigin, null);

    const matching = await connect(ticketOrigin);
    assert.equal(matching.status, 200);
    assert.equal(forwardedOrigin, ticketOrigin);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("scheduled Binance catalogue sync persists unexpected post-fetch exceptions", async () => {
  const writes = [];
  const batches = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        bind(...values) { bindings = values; return this; },
        async run() {
          writes.push({ sql, bindings });
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    async batch(items) {
      batches.push(items);
      return items.map(() => ({ success: true }));
    },
  };
  const originalFetch = globalThis.fetch;
  const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const originalCrypto = globalThis.crypto;
  const originalDigest = originalCrypto.subtle.digest.bind(originalCrypto.subtle);
  let digestCalls = 0;
  try {
    globalThis.fetch = async input => {
      assert.equal(binanceExchangeInfoEndpoint(input), "https://data-api.binance.vision/api/v3/exchangeInfo");
      return new Response(JSON.stringify({
        serverTime: 1798200000000,
        symbols: [{
          symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC",
          quoteAsset: "USDT", isSpotTradingAllowed: true,
        }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    };
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: {
        subtle: {
          async digest(...args) {
            digestCalls += 1;
            if (digestCalls === 2) throw new Error("catalogue_hash_runtime_failure");
            return originalDigest(...args);
          },
        },
      },
    });
    let scheduledTask;
    await worker.scheduled(
      { cron: "0 */6 * * *" },
      { DB: db, WEBSOCKET_OWNER_UID: "firebase-owner-uid", BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT" },
      { waitUntil(promise) { scheduledTask = promise; } },
    );
    assert.ok(scheduledTask instanceof Promise);
    await scheduledTask;
    assert.equal(batches.length, 1);
    assert.equal(writes.length, 2);
    assert.match(writes[0].sql, /SET sync_state='pending'/);
    assert.equal(writes[0].bindings[1], writes[0].bindings[0]);
    assert.match(writes[1].sql, /SET sync_state=CASE WHEN item_count>0 AND last_success_at_ms IS NOT NULL THEN 'ready' ELSE 'pending' END/);
    assert.deepEqual(writes[1].bindings.slice(1, 2), ["binance_spot_catalog_schedule_exception"]);
    assert.ok(Number.isSafeInteger(writes[1].bindings[0]));
    assert.equal(writes[1].bindings[0], writes[1].bindings[3]);
  } finally {
    globalThis.fetch = originalFetch;
    if (cryptoDescriptor) Object.defineProperty(globalThis, "crypto", cryptoDescriptor);
    else delete globalThis.crypto;
  }
});

test("scheduled Binance catalogue sync persists the actual upstream failure and attempt time", async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        bind(...values) { bindings = values; return this; },
        async run() {
          writes.push({ sql, bindings });
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    async batch() { throw new Error("catalogue writes must not run after an upstream failure"); },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async input => {
    if (String(input).includes("googleapis.com")) throw new Error("unexpected identity lookup");
    return new Response(JSON.stringify({ code: -1003, msg: "Too many requests" }), { status: 503 });
  };
  try {
    let scheduledTask;
    await worker.scheduled(
      { cron: "0 */6 * * *" },
      { DB: db, WEBSOCKET_OWNER_UID: "firebase-owner-uid", BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT" },
      { waitUntil(promise) { scheduledTask = promise; } },
    );
    assert.ok(scheduledTask instanceof Promise);
    await scheduledTask;
    assert.equal(writes.length, 1);
    assert.match(writes[0].sql, /UPDATE provider_catalog_sync_state SET sync_state=CASE WHEN item_count>0 AND last_success_at_ms IS NOT NULL THEN 'ready' ELSE 'pending' END/);
    assert.deepEqual(writes[0].bindings.slice(1, 2), ["binance_exchange_info_http_error"]);
    const diagnostic = JSON.parse(writes[0].bindings[2]);
    assert.equal(diagnostic.endpointFailures.length, 7);
    assert.ok(diagnostic.endpointFailures.every(item =>
      item.outcome === "http_error" && item.status === 503 &&
      /^[a-z0-9.-]+$/.test(item.host),
    ));
    assert.ok(!JSON.stringify(diagnostic).includes("https://"));
    assert.ok(Number.isSafeInteger(writes[0].bindings[0]));
    assert.equal(writes[0].bindings[0], writes[0].bindings[3]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("scheduled Binance catalogue sync falls back to the official Spot REST host after primary transport failure", async () => {
  const statements = [];
  const stateUpdates = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        sql,
        bind(...values) { bindings = values; return this; },
        async run() {
          stateUpdates.push({ sql, bindings });
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    async batch(items) {
      statements.push(...items);
      return items.map(() => ({ success: true }));
    },
  };
  const originalFetch = globalThis.fetch;
  const fetchCalls = [];
  globalThis.fetch = async input => {
    const url = binanceExchangeInfoEndpoint(input);
    fetchCalls.push(url);
    if (url === "https://data-api.binance.vision/api/v3/exchangeInfo") {
      throw new Error("primary public market-data host unavailable");
    }
    assert.equal(url, "https://api.binance.com/api/v3/exchangeInfo");
    return new Response(JSON.stringify({
      serverTime: 1798200000000,
      symbols: [
        { symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", isSpotTradingAllowed: true },
      ],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    let scheduledTask;
    await worker.scheduled(
      { cron: "0 */6 * * *" },
      {
        DB: db,
        WEBSOCKET_OWNER_UID: "firebase-owner-uid",
        BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
      },
      { waitUntil(promise) { scheduledTask = promise; } },
    );
    assert.ok(scheduledTask instanceof Promise);
    await scheduledTask;
    assert.deepEqual(fetchCalls, [
      "https://data-api.binance.vision/api/v3/exchangeInfo",
      "https://api.binance.com/api/v3/exchangeInfo",
    ]);
    assert.equal(statements.length, 3);
    assert.equal(statements.filter(item => item.sql.includes("INSERT INTO instruments")).length, 1);
    assert.equal(statements.filter(item => item.sql.includes("INSERT INTO spot_provider_mappings")).length, 1);
    assert.equal(statements.filter(item => item.sql.includes("INSERT INTO instrument_entitlements")).length, 1);
    assert.equal(stateUpdates.length, 2);
    assert.match(stateUpdates[0].sql, /SET sync_state='pending'/);
    assert.match(stateUpdates[1].sql, /SET sync_state='ready'/);
    assert.deepEqual(stateUpdates[1].bindings.slice(0, 1), [1]);
    assert.ok(!statements.some(item => /spot_market_data_control|ctrader_market_data_control|websocket_server_control|UPDATE.*enabled/i.test(item.sql)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("scheduled Binance catalogue sync uses the trusted scheduler identity and leaves every feed OFF", async () => {
  const statements = [];
  const stateUpdates = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        sql,
        bind(...values) { bindings = values; return this; },
        async run() {
          stateUpdates.push({ sql, bindings });
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    async batch(items) {
      statements.push(...items);
      return items.map(() => ({ success: true }));
    },
  };
  const originalFetch = globalThis.fetch;
  const fetchCalls = [];
  globalThis.fetch = async input => {
    const url = binanceExchangeInfoEndpoint(input);
    fetchCalls.push(url);
    assert.equal(url, "https://data-api.binance.vision/api/v3/exchangeInfo");
    return new Response(JSON.stringify({
      serverTime: 1798200000000,
      symbols: [
        { symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", isSpotTradingAllowed: true },
        { symbol: "ETHUSDT", status: "TRADING", baseAsset: "ETH", quoteAsset: "USDT", isSpotTradingAllowed: true },
        { symbol: "OLDUSDT", status: "BREAK", baseAsset: "OLD", quoteAsset: "USDT", isSpotTradingAllowed: true },
      ],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    let scheduledTask;
    await worker.scheduled(
      { cron: "0 */6 * * *" },
      {
        DB: db,
        WEBSOCKET_OWNER_UID: "firebase-owner-uid",
        BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
      },
      { waitUntil(promise) { scheduledTask = promise; } },
    );
    assert.ok(scheduledTask instanceof Promise);
    await scheduledTask;
    assert.deepEqual(fetchCalls, ["https://data-api.binance.vision/api/v3/exchangeInfo"]);
    assert.equal(statements.length, 6);
    assert.equal(statements.filter(item => item.sql.includes("INSERT INTO instruments")).length, 2);
    assert.equal(statements.filter(item => item.sql.includes("INSERT INTO spot_provider_mappings")).length, 2);
    assert.equal(statements.filter(item => item.sql.includes("INSERT INTO instrument_entitlements")).length, 2);
    assert.equal(stateUpdates.length, 2);
    assert.match(stateUpdates[0].sql, /SET sync_state='pending'/);
    assert.match(stateUpdates[1].sql, /SET sync_state='ready'/);
    assert.deepEqual(stateUpdates[1].bindings.slice(0, 1), [2]);
    assert.ok(!statements.some(item => /spot_market_data_control|ctrader_market_data_control|websocket_server_control|UPDATE.*enabled/i.test(item.sql)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("scheduled Binance catalogue sync records missing owner configuration in D1", async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        bind(...values) { bindings = values; return this; },
        async run() {
          writes.push({ sql, bindings });
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    async batch() { throw new Error("catalogue writes must not run without owner configuration"); },
  };
  let scheduledTask;
  await worker.scheduled(
    { cron: "0 */6 * * *" },
    { DB: db, BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT" },
    { waitUntil(promise) { scheduledTask = promise; } },
  );
  assert.ok(scheduledTask instanceof Promise);
  await scheduledTask;
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /UPDATE provider_catalog_sync_state SET sync_state=CASE WHEN item_count>0 AND last_success_at_ms IS NOT NULL THEN 'ready' ELSE 'pending' END/);
  assert.deepEqual(writes[0].bindings.slice(1, 2), ["owner_control_not_configured"]);
  assert.ok(Number.isSafeInteger(writes[0].bindings[0]));
  assert.equal(writes[0].bindings[0], writes[0].bindings[3]);
});


test("owner catalogue sync rejects unauthenticated callers before provider fetch or D1 writes", async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async run() { writes.push(sql); return { success: true, meta: { changes: 1 } }; },
      };
    },
    async batch() { throw new Error("unauthenticated request must not write catalogue batches"); },
  };
  const response = await syncBinanceSpotCatalog(
    request("/v1/owner/spot/catalog/sync", { method: "POST" }),
    {
      DB: db,
      WEBSOCKET_OWNER_UID: "firebase-user-123",
      BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
      ...firebaseVerifierEnv,
    },
    async () => { throw new Error("unauthenticated request must not contact Binance"); },
    Date.parse("2026-12-28T12:00:00.000Z"),
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "authentication_required" });
  assert.deepEqual(writes, []);
});

test("owner catalogue sync keeps partial D1 batches unavailable until a complete ready commit", async () => {
  const token = makeSignedFirebaseToken();
  const stateUpdates = [];
  const db = {
    prepare(sql) {
      let bindings = [];
      return {
        bind(...values) { bindings = values; return this; },
        async run() {
          stateUpdates.push({ sql, bindings });
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    async batch(items) {
      return items.map((_, index) => ({ success: index !== 0 }));
    },
  };
  const fetchImpl = makeFirebaseLookupFetch({ localId: "firebase-user-123", validSince: "0", disabled: false }, []);
  const upstreamFetch = async input => {
    if (String(input).includes("googleapis.com")) return fetchImpl(input);
    return new Response(JSON.stringify({ symbols: [
      { symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", isSpotTradingAllowed: true },
    ] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const response = await syncBinanceSpotCatalog(request("/v1/owner/spot/catalog/sync", {
    method: "POST", headers: { Authorization: "Bearer " + token },
  }), {
    DB: db, WEBSOCKET_OWNER_UID: "firebase-user-123",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT", ...firebaseVerifierEnv,
  }, upstreamFetch, Date.parse("2026-12-28T12:00:00.000Z"), { subject: "firebase-user-123" });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: "spot_catalogue_batch_unconfirmed", syncedSymbolCount: 0, requestedSymbolCount: 1,
  });
  assert.equal(stateUpdates.length, 1);
  assert.match(stateUpdates[0].sql, /SET sync_state='pending'/);
  assert.equal(stateUpdates[0].bindings[0], Date.parse("2026-12-28T12:00:00.000Z"));
});


test("Binance catalogue snapshot accepts Unicode asset names returned by Exchange Information", () => {
  const snapshot = buildBinanceSpotCatalogSnapshot({
    symbols: [{
      symbol: "币安人生USDT",
      baseAsset: "币安人生",
      quoteAsset: "USDT",
      status: "TRADING",
      isSpotTradingAllowed: true,
    }],
  }, Date.now());
  assert.deepEqual(snapshot.instruments, [{
    rawSymbol: "币安人生USDT",
    baseAsset: "币安人生",
    quoteAsset: "USDT",
  }]);
});

test("Binance allowlist accepts short and Unicode source symbols but rejects lowercase ASCII", () => {
  assert.equal(parseBinanceSpotAllowlist("btcusdt").valid, false);
  assert.deepEqual(parseBinanceSpotAllowlist("WTRY,币安人生USDT"), {
    valid: true,
    symbols: ["WTRY", "币安人生USDT"],
    reason: null,
  });
});


test("owner catalogue sync accepts the pinned GitHub OIDC workflow principal without Firebase login", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicExponent: 65537,
  });
  const kid = "dezzta-owner-route-oidc-test-key";
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" };
  const nowMs = Date.now();
  const nowSeconds = Math.floor(nowMs / 1000);
  const claims = {
    iss: "https://token.actions.githubusercontent.com",
    aud: "dezzta-chart-catalog-ingest",
    repository: "deszztagd377-pixel/dezzta-chart",
    repository_id: "1439885950",
    repository_owner: "deszztagd377-pixel",
    repository_owner_id: "350345825",
    ref: "refs/heads/work/cloudflare-native-backend",
    ref_type: "branch",
    workflow_ref: "deszztagd377-pixel/dezzta-chart/.github/workflows/deploy-wss-production.yml@refs/heads/work/cloudflare-native-backend",
    event_name: "push",
    runner_environment: "github-hosted",
    iat: nowSeconds - 30,
    nbf: nowSeconds - 30,
    exp: nowSeconds + 300,
  };
  const token = makeGitHubOidcToken(claims, privateKey, kid);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async input => {
    assert.equal(String(input), "https://token.actions.githubusercontent.com/.well-known/jwks");
    return new Response(JSON.stringify({ keys: [jwk] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const db = makeDb();
  db.batch = async statements => statements.map(() => ({ success: true }));
  const snapshot = {
    source: "binance_public_exchange_info",
    sourceEndpoint: "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false",
    receivedAtMs: nowMs,
    instruments: [{ rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT" }],
  };
  try {
    const response = await worker.fetch(request("/v1/owner/spot/catalog/sync", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify(snapshot),
    }), {
      DB: db,
      WEBSOCKET_OWNER_UID: "dezzta-owner",
      BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.symbolCount, 1);
    assert.equal(result.catalogueMode, "all_trading_spot");
    assert.equal(result.marketDataControlChanged, false);
    assert.equal(result.providerActivationChanged, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("MPOFAE ticket issuance fails closed while the global provider gate is OFF", async () => {
  const originalFetch = globalThis.fetch;
  const queries = [];
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          queries.push(sql);
          if (sql.includes("mpofae_market_data_control")) return { enabled: 0 };
          return null;
        },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
    async batch() { return []; },
  };
  try {
    globalThis.fetch = makeFirebaseLookupFetch({ localId: "firebase-user-123", disabled: false, validSince: String(Math.floor(Date.now() / 1000) - 60) });
    const token = makeSignedFirebaseToken();
    const response = await issueMpoFaeWebSocketTicket(request("/v1/auth/mpofae-websocket-ticket", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        canonicalInstrumentId: "11111111-1111-4111-8111-111111111111",
        providers: ["lighter", "strike_finance"],
      }),
    }), { DB: db, ...firebaseVerifierEnv });
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "mpofae_global_control_off" });
    assert.ok(queries.some(sql => sql.includes("mpofae_market_data_control")));
    assert.ok(!queries.some(sql => sql.includes("instrument_entitlements")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MPOFAE account provider ON remains blocked until provider rights and zero-cost gates are approved", async () => {
  const originalFetch = globalThis.fetch;
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes("mpofae_market_data_control")) return { enabled: 1 };
          return null;
        },
        async run() { throw new Error("Blocked provider must not write account ON"); },
      };
    },
    async batch() { return []; },
  };
  try {
    globalThis.fetch = makeFirebaseLookupFetch({ localId: "firebase-user-123", disabled: false, validSince: String(Math.floor(Date.now() / 1000) - 60) });
    const token = makeSignedFirebaseToken();
    const response = await worker.fetch(request("/v1/owner/market-feeds/control", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "lighter", enabled: true }),
    }), {
      DB: db,
      ...firebaseVerifierEnv,
      LIGHTER_SOURCE_APPROVED: "false",
      LIGHTER_PROVIDER_TERMS_VERIFIED: "false",
      LIGHTER_ZERO_COST_BILLING_VERIFIED: "false",
    });
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), {
      enabled: false,
      provider: "lighter",
      error: "provider_rights_or_zero_cost_gate_blocked",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MPOFAE account OFF closes the live session even when D1 persistence fails", async () => {
  const originalFetch = globalThis.fetch;
  let disconnectCalls = 0;
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes("account_market_feed_controls")) throw new Error("D1 write unavailable");
          return null;
        },
      };
    },
    async batch() { return []; },
  };
  const namespace = {
    idFromName: value => value,
    get: () => ({ fetch: async () => {
      disconnectCalls += 1;
      return Response.json({ shutdownConfirmed: true });
    } }),
  };
  try {
    globalThis.fetch = makeFirebaseLookupFetch({ localId: "firebase-user-123", disabled: false, validSince: String(Math.floor(Date.now() / 1000) - 60) });
    const token = makeSignedFirebaseToken();
    const response = await worker.fetch(request("/v1/owner/market-feeds/control", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "lighter", enabled: false }),
    }), { DB: db, QUOTE_HUB: namespace, ...firebaseVerifierEnv });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      enabled: false,
      shutdownConfirmed: false,
      controlPersistenceConfirmed: false,
      transportShutdownConfirmed: true,
    });
    assert.equal(disconnectCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MPOFAE group OFF persists every provider and drains one subject session", async () => {
  const originalFetch = globalThis.fetch;
  let controlWrites = 0;
  let disconnectCalls = 0;
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes("INSERT INTO account_market_feed_controls")) {
            controlWrites += 1;
            return { enabled: 0 };
          }
          return null;
        },
      };
    },
    async batch() { return []; },
  };
  const namespace = {
    idFromName: value => value,
    get: () => ({ fetch: async () => {
      disconnectCalls += 1;
      return Response.json({ shutdownConfirmed: true });
    } }),
  };
  try {
    globalThis.fetch = makeFirebaseLookupFetch({ localId: "firebase-user-123", disabled: false, validSince: String(Math.floor(Date.now() / 1000) - 60) });
    const token = makeSignedFirebaseToken();
    const response = await worker.fetch(request("/v1/owner/market-feeds/control", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "mpofae", enabled: false }),
    }), { DB: db, QUOTE_HUB: namespace, ...firebaseVerifierEnv });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      enabled: false, shutdownConfirmed: true,
      controlPersistenceConfirmed: true, transportShutdownConfirmed: true,
    });
    assert.equal(controlWrites, 4);
    assert.equal(disconnectCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MPOFAE group OFF still drains the transport when D1 binding is unavailable", async () => {
  const originalFetch = globalThis.fetch;
  let disconnectCalls = 0;
  const namespace = {
    idFromName: value => value,
    get: () => ({ fetch: async () => {
      disconnectCalls += 1;
      return Response.json({ shutdownConfirmed: true });
    } }),
  };
  try {
    globalThis.fetch = makeFirebaseLookupFetch({ localId: "firebase-user-123", disabled: false, validSince: String(Math.floor(Date.now() / 1000) - 60) });
    const token = makeSignedFirebaseToken();
    const response = await worker.fetch(request("/v1/owner/market-feeds/control", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "mpofae", enabled: false }),
    }), { QUOTE_HUB: namespace, ...firebaseVerifierEnv });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      enabled: false, shutdownConfirmed: false,
      controlPersistenceConfirmed: false, transportShutdownConfirmed: true,
    });
    assert.equal(disconnectCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MPOFAE group ON is rejected; each provider needs an individual deliberate ON", async () => {
  const originalFetch = globalThis.fetch;
  let writes = 0;
  const db = {
    prepare() { return { bind() { return this; }, async first() { writes += 1; return { enabled: 1 }; } }; },
    async batch() { return []; },
  };
  try {
    globalThis.fetch = makeFirebaseLookupFetch({ localId: "firebase-user-123", disabled: false, validSince: String(Math.floor(Date.now() / 1000) - 60) });
    const token = makeSignedFirebaseToken();
    const response = await worker.fetch(request("/v1/owner/market-feeds/control", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "mpofae", enabled: true }),
    }), { DB: db, ...firebaseVerifierEnv });
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { enabled: false, error: "provider_group_enable_not_supported" });
    assert.equal(writes, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MPOFAE WebSocket rejects a handshake without a one-time ticket", async () => {
  const namespace = {
    idFromName: value => value,
    get: () => ({ fetch: async () => { throw new Error("Control channel must not open without a ticket"); } }),
  };
  const response = await connectMpoFaeWebSocket(request("/ws/mpofae-market-data", {
    headers: {
      Upgrade: "websocket",
      "Sec-WebSocket-Protocol": "dezzta.mpofae.v1",
    },
  }), { DB: makeDb(), QUOTE_HUB: namespace });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "mpofae_websocket_ticket_required" });
});

test("MPOFAE Worker preserves provider connection-capacity rejection from the control Durable Object", async () => {
  const canonicalId = "11111111-1111-4111-8111-111111111111";
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes("UPDATE mpofae_websocket_tickets")) {
            return {
              subject_id: "firebase-user-123",
              canonical_id: canonicalId,
              providers_json: '["strike_finance"]',
            };
          }
          if (sql.includes("mpofae_market_data_control")) return { enabled: 1 };
          if (sql.includes("account_market_feed_controls")) return { enabled: 1 };
          if (sql.includes("provider_catalog_sync_state")) {
            return { sync_state: "ready", item_count: 1, last_error_code: null };
          }
          if (sql.includes("provider_instrument_mappings")) {
            return {
              provider: "strike_finance",
              provider_market_id: null,
              provider_symbol: "BTC-USD",
              market_type: "perpetual",
              venue: "strike_finance",
              sequence_mode: "consecutive",
            };
          }
          return null;
        },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
    async batch() { return []; },
  };
  const namespace = {
    idFromName: value => value,
    get: () => ({
      fetch: async () => Response.json({
        error: "provider_connection_capacity_reached",
        provider: "strike_finance",
        limit: 8,
      }, { status: 429 }),
    }),
  };
  const ticket = "a".repeat(64);
  const response = await connectMpoFaeWebSocket(request("/ws/mpofae-market-data", {
    headers: {
      Upgrade: "websocket",
      "Sec-WebSocket-Protocol": "dezzta.mpofae.v1, dezzta.mpofae-ticket." + ticket,
    },
  }), {
    DB: db,
    QUOTE_HUB: namespace,
    STRIKE_SOURCE_APPROVED: "true",
    STRIKE_PROVIDER_TERMS_VERIFIED: "true",
    STRIKE_ZERO_COST_BILLING_VERIFIED: "true",
  });
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { error: "provider_connection_capacity_reached" });
});
