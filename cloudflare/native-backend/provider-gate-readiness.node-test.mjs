import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBinanceSpotAllowlist } from "./binance-spot-allowlist.mjs";
import { ctraderConfigReady } from "./worker.mjs";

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

test("cTrader readiness requires each provider approval, terms, and zero-cost gate independently", () => {
  const valid = {
    CTRADER_CLIENT_ID: "test-client-id",
    CTRADER_CLIENT_SECRET: "test-client-secret",
    CTRADER_REFRESH_TOKEN: "test-refresh-token",
    CTRADER_ACCOUNT_ID: "12345",
    CTRADER_ALLOWED_SYMBOLS: "EURUSD",
    CTRADER_SOURCE_APPROVED: "true",
    CTRADER_PROVIDER_TERMS_VERIFIED: "true",
    CTRADER_ZERO_COST_BILLING_VERIFIED: "true",
  };
  assert.equal(ctraderConfigReady(valid).ready, true);
  for (const key of [
    "CTRADER_SOURCE_APPROVED",
    "CTRADER_PROVIDER_TERMS_VERIFIED",
    "CTRADER_ZERO_COST_BILLING_VERIFIED",
  ]) {
    const readiness = ctraderConfigReady({ ...valid, [key]: "false" });
    assert.equal(readiness.ready, false, key);
    assert.ok(readiness.missingConfiguration.includes(key), key);
  }
});

test("cTrader account IDs must be positive signed-64-bit decimal identifiers", () => {
  const base = {
    CTRADER_CLIENT_ID: "test-client-id",
    CTRADER_CLIENT_SECRET: "test-client-secret",
    CTRADER_REFRESH_TOKEN: "test-refresh-token",
    CTRADER_ALLOWED_SYMBOLS: "EURUSD",
    CTRADER_SOURCE_APPROVED: "true",
    CTRADER_PROVIDER_TERMS_VERIFIED: "true",
    CTRADER_ZERO_COST_BILLING_VERIFIED: "true",
  };
  for (const accountId of ["", "0", "-1", "1.5", "abc", "9223372036854775808"]) {
    const readiness = ctraderConfigReady({ ...base, CTRADER_ACCOUNT_ID: accountId });
    assert.equal(readiness.accountIdValid, false, accountId);
    assert.equal(readiness.ready, false, accountId);
    assert.ok(readiness.missingConfiguration.includes("CTRADER_ACCOUNT_ID"), accountId);
  }
  const maxSigned64 = ctraderConfigReady({ ...base, CTRADER_ACCOUNT_ID: "9223372036854775807" });
  assert.equal(maxSigned64.accountIdValid, true);
});

test("cTrader readiness uses the authenticated provider catalogue when no optional allowlist is configured", () => {
  const base = {
    CTRADER_CLIENT_ID: "test-client-id",
    CTRADER_CLIENT_SECRET: "test-client-secret",
    CTRADER_REFRESH_TOKEN: "test-refresh-token",
    CTRADER_ACCOUNT_ID: "12345",
    CTRADER_SOURCE_APPROVED: "true",
    CTRADER_PROVIDER_TERMS_VERIFIED: "true",
    CTRADER_ZERO_COST_BILLING_VERIFIED: "true",
  };
  assert.equal(ctraderConfigReady({ ...base }).ready, true);
  assert.equal(ctraderConfigReady({ ...base }).symbolMode, "authenticated_provider_catalogue");
  for (const symbols of [
    "EURUSD,,GBPUSD", "EURUSD,EURUSD", "@@@", "---",
    "EURUSD,EUR.USD", "EURUSD,eur_usd", "EURUSD,EUR-USD",
  ]) {
    const readiness = ctraderConfigReady({ ...base, CTRADER_ALLOWED_SYMBOLS: symbols });
    assert.equal(readiness.ready, false, symbols);
    assert.ok(readiness.missingConfiguration.includes("CTRADER_ALLOWED_SYMBOLS"), symbols);
  }
});
