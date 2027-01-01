import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBinanceSpotAllowlist } from "./binance-spot-allowlist.mjs";
import { ctraderConfigReady, providerApprovalGateStatus, selectMpoFaeProviderCatalog } from "./worker.mjs";

test("Binance Spot allowlist accepts only a bounded, complete, unique uppercase symbol list", () => {
  assert.deepEqual(parseBinanceSpotAllowlist("BTCUSDT"), {
    valid: true, symbols: ["BTCUSDT"], reason: null,
  });
  assert.deepEqual(parseBinanceSpotAllowlist("BTCUSDT, ETHUSDT").symbols,
    ["BTCUSDT", "ETHUSDT"]);
  assert.equal(parseBinanceSpotAllowlist(Array.from({ length: 150 }, (_, i) =>
    "PAIR" + String(i).padStart(3, "0")).join(",")).valid, true);
});

test("Binance Spot allowlist rejects malformed, duplicate, and oversized configuration without partial acceptance", () => {
  for (const value of [
    undefined, "", "BTCUSDT,", "BTCUSDT,,ETHUSDT", "btcusdt",
    "BTCUSDT,@@@", "BTCUSDT,BTCUSDT",
    Array.from({ length: 151 }, (_, i) => "PAIR" + String(i).padStart(3, "0")).join(","),
  ]) {
    const result = parseBinanceSpotAllowlist(value);
    assert.equal(result.valid, false, String(value));
    assert.deepEqual(result.symbols, [], "invalid lists must not be partially accepted");
    assert.equal(typeof result.reason, "string");
  }
});

test("production Binance Spot approval, terms, and billing gates match the verified production configuration", () => {
  const productionConfig = JSON.parse(
    readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"),
  );
  assert.equal(productionConfig.vars.BINANCE_SPOT_ALLOWED_SYMBOLS, "ALL_TRADING_SPOT");
  for (const key of [
    "BINANCE_SPOT_SOURCE_APPROVED",
    "BINANCE_SPOT_PROVIDER_TERMS_VERIFIED",
    "BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED",
  ]) {
    assert.equal(productionConfig.vars[key], "true", key);
  }
});

test("cTrader provider readiness is retired regardless of legacy credentials", () => {
  const result = ctraderConfigReady({
    CTRADER_CLIENT_ID: "legacy-client",
    CTRADER_CLIENT_SECRET: "legacy-secret",
    CTRADER_REFRESH_TOKEN: "legacy-refresh",
    CTRADER_ACCOUNT_ID: "12345",
    CTRADER_SOURCE_APPROVED: "true",
    CTRADER_PROVIDER_TERMS_VERIFIED: "true",
    CTRADER_ZERO_COST_BILLING_VERIFIED: "true",
  });
  assert.equal(result.ready, false);
  assert.equal(result.retired, true);
  assert.equal(result.provider, "ctrader_open_api");
  assert.equal(result.reason, "provider_retired");
});

test("MPOFAE missing approval flags are reported as internal configuration, not provider rejection", () => {
  const result = providerApprovalGateStatus({
    LIGHTER_SOURCE_APPROVED: "false",
    LIGHTER_PROVIDER_TERMS_VERIFIED: "false",
    LIGHTER_ZERO_COST_BILLING_VERIFIED: "false",
  }, "lighter");
  assert.equal(result.ready, false);
  assert.equal(result.category, "internal_configuration");
  assert.equal(result.providerRejected, false);
  assert.deepEqual(result.missingFlags, [
    "LIGHTER_SOURCE_APPROVED",
    "LIGHTER_PROVIDER_TERMS_VERIFIED",
    "LIGHTER_ZERO_COST_BILLING_VERIFIED",
  ]);
});

test("MPOFAE provider approval gate opens only when all three explicit flags are true", () => {
  const result = providerApprovalGateStatus({
    STRIKE_SOURCE_APPROVED: "true",
    STRIKE_PROVIDER_TERMS_VERIFIED: "true",
    STRIKE_ZERO_COST_BILLING_VERIFIED: "true",
  }, "strike_finance");
  assert.equal(result.ready, true);
  assert.equal(result.category, "approved");
  assert.deepEqual(result.missingFlags, []);
  assert.equal(result.providerRejected, false);
});

test("MPOFAE health selects Strike L2/trades catalogue and never collapses it into the MBO row", () => {
  const rows = [
    { provider: "strike_finance", dataset: "MBO_L3", sync_state: "blocked", item_count: 0 },
    { provider: "strike_finance", dataset: "L2_AND_TRADES", sync_state: "pending", item_count: 0 },
  ];
  const selected = selectMpoFaeProviderCatalog(rows, "strike_finance");
  assert.equal(selected.dataset, "L2_AND_TRADES");
  assert.equal(selected.sync_state, "pending");
  assert.equal(selectMpoFaeProviderCatalog(rows, "unknown"), null);
});
