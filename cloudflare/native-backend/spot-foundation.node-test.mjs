import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("./migrations/0007_spot_market_data_foundation.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
const wrangler = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
const wranglerTest = JSON.parse(readFileSync(new URL("./wrangler.test.jsonc", import.meta.url), "utf8"));

test("Spot mapping migration is isolated from derivatives contract mappings", () => {
  assert.match(migration, /provider TEXT NOT NULL CHECK \(provider = 'binance_spot'\)/);
  assert.match(migration, /dataset TEXT NOT NULL CHECK \(dataset = 'SPOT'\)/);
  assert.match(migration, /market_type TEXT NOT NULL CHECK \(market_type = 'spot'\)/);
  assert.doesNotMatch(migration, /series_type|ohlcv_provider_mappings/i);
});

test("Spot market-data control is inserted OFF and has no seeded instruments", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS spot_market_data_control/);
  assert.match(migration, /VALUES \(1, 0, 1, 0, 'system-default-off'\)/);
  assert.doesNotMatch(migration, /INSERT INTO instruments|INSERT INTO spot_provider_mappings/i);
});

test("schema.sql contains the exact standalone Spot migration", () => {
  const marker = "-- Binance Spot identity/mapping foundation. No seed rows and no provider ingest.";
  assert.ok(schema.includes(marker));
  assert.ok(schema.includes(migration.trim()), "schema.sql must contain the exact standalone Spot migration before later additive migrations");
});

test("production Binance Spot approval gates remain fail-closed until independently verified; test gates also stay fail-closed", () => {
  assert.equal(wrangler.workers_dev, false);
  assert.equal(wrangler.preview_urls, false);
  assert.equal(wrangler.vars.BINANCE_SPOT_SOURCE_APPROVED, "false");
  assert.equal(wrangler.vars.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED, "false");
  assert.equal(wrangler.vars.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED, "false");
  assert.equal(wranglerTest.vars.BINANCE_SPOT_SOURCE_APPROVED, "false");
  assert.equal(wranglerTest.vars.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED, "false");
  assert.equal(wranglerTest.vars.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED, "false");
  assert.equal(wrangler.vars.OHLCV_SOURCE_APPROVED, "false");
  assert.equal(wrangler.vars.OHLCV_PROVIDER_TERMS_VERIFIED, "false");
});
