import test from "node:test";
import assert from "node:assert/strict";
import {
  SPOT_DATASET, SPOT_PROTOCOL_VERSION, SPOT_PROVIDER,
  normalizeSpotInstrumentIdentity, createSpotProviderMapping,
} from "./spot-instrument-contract.mjs";

const identity = Object.freeze({
  provider: "binance_spot",
  dataset: "SPOT",
  marketType: "spot",
  symbol: "BTCUSDT",
  baseAsset: "BTC",
  quoteAsset: "USDT",
  canonicalInstrumentId: "11111111-1111-4111-8111-111111111111",
});
const allowedSymbols = new Set(["BTCUSDT", "ETHUSDT"]);

test("Spot contract has an independent provider and dataset namespace", () => {
  assert.equal(SPOT_PROTOCOL_VERSION, 1);
  assert.equal(SPOT_PROVIDER, "binance_spot");
  assert.equal(SPOT_DATASET, "SPOT");
});

test("normalizes an explicitly allow-listed Spot identity", () => {
  const result = normalizeSpotInstrumentIdentity(identity, { allowedSymbols });
  assert.equal(result.marketType, "spot");
  assert.equal(result.symbol, "BTCUSDT");
  assert.equal(result.canonicalInstrumentId, identity.canonicalInstrumentId);
});

test("rejects derivatives and legacy contract identities", () => {
  assert.throws(() => normalizeSpotInstrumentIdentity({
    ...identity, marketType: "contract",
  }, { allowedSymbols }), /Unsupported provider/);
  assert.throws(() => normalizeSpotInstrumentIdentity({
    ...identity, provider: "databento", dataset: "GLBX.MDP3",
  }, { allowedSymbols }), /Unsupported provider/);
});

test("rejects unknown symbols and malformed base/quote mapping", () => {
  assert.throws(() => normalizeSpotInstrumentIdentity({
    ...identity, symbol: "XRPUSDT",
  }, { allowedSymbols }), /allow-list/);
  assert.throws(() => normalizeSpotInstrumentIdentity({
    ...identity, baseAsset: "ETH",
  }, { allowedSymbols }), /does not match/);
  assert.throws(() => normalizeSpotInstrumentIdentity({
    ...identity, quoteAsset: "BTC",
  }, { allowedSymbols }), /base\/quote/);
});

test("requires exact fields and a canonical UUID", () => {
  assert.throws(() => normalizeSpotInstrumentIdentity({
    ...identity, seriesType: "contract",
  }, { allowedSymbols }), /Exact Spot/);
  assert.throws(() => normalizeSpotInstrumentIdentity({
    ...identity, canonicalInstrumentId: "not-a-uuid",
  }, { allowedSymbols }), /canonical Spot/);
});

test("creates a versioned mapping record without accepting caller-selected provider IDs", () => {
  const mapping = createSpotProviderMapping(identity, {
    allowedSymbols,
    validFromNs: "1797076800000000000",
    createdAtMs: 1797076800000,
  });
  assert.equal(mapping.provider, "binance_spot");
  assert.equal(mapping.dataset, "SPOT");
  assert.equal(mapping.marketType, "spot");
  assert.equal(mapping.validToNs, null);
  assert.equal(mapping.canonicalInstrumentId, identity.canonicalInstrumentId);
});

test("rejects malformed mapping timestamps and creation times", () => {
  assert.throws(() => createSpotProviderMapping(identity, {
    validFromNs: "1797076800000000000", createdAtMs: 1,
  }), /allow-list/);
  assert.throws(() => createSpotProviderMapping(identity, {
    allowedSymbols, validFromNs: "1e9", createdAtMs: 1,
  }), /nanosecond string/);
  assert.throws(() => createSpotProviderMapping(identity, {
    allowedSymbols, validFromNs: "9999999999999999999", createdAtMs: 1,
  }), /nanosecond string/);
  assert.throws(() => createSpotProviderMapping(identity, {
    allowedSymbols, validFromNs: "1000", createdAtMs: -1,
  }), /safe integer/);
});

test("binds parsed Spot market events only to the matching canonical Spot instrument", async () => {
  const { bindSpotMarketEventToInstrument } = await import("./spot-instrument-contract.mjs");
  const parsed = {
    type: "trade", provider: "binance_spot", symbol: "BTCUSDT",
    tradeId: 17, price: "100.0", quantity: "0.5",
  };
  const bound = bindSpotMarketEventToInstrument(parsed, identity, { allowedSymbols });
  assert.equal(bound.dataset, "SPOT");
  assert.equal(bound.marketType, "spot");
  assert.equal(bound.canonicalInstrumentId, identity.canonicalInstrumentId);
  assert.throws(() => bindSpotMarketEventToInstrument({
    ...parsed, symbol: "ETHUSDT",
  }, identity, { allowedSymbols }), /does not match/);
  assert.throws(() => bindSpotMarketEventToInstrument({
    ...parsed, provider: "databento",
  }, identity, { allowedSymbols }), /does not match/);
  assert.throws(() => bindSpotMarketEventToInstrument({
    ...parsed, type: "contract",
  }, identity, { allowedSymbols }), /does not match/);
});


test("Spot identity supports Unicode assets and one-character base assets", () => {
  const symbol = "币安人生USDT";
  const result = normalizeSpotInstrumentIdentity({
    ...identity,
    symbol,
    baseAsset: "币安人生",
  }, { allowedSymbols: new Set([symbol]) });
  assert.equal(result.symbol, symbol);
  assert.equal(result.baseAsset, "币安人生");
  const short = normalizeSpotInstrumentIdentity({
    ...identity,
    symbol: "WTRY",
    baseAsset: "W",
    quoteAsset: "TRY",
  }, { allowedSymbols: new Set(["WTRY"]) });
  assert.equal(short.symbol, "WTRY");
  assert.throws(() => normalizeSpotInstrumentIdentity({
    ...identity, symbol: "btcusdt",
  }, { allowedSymbols: new Set(["btcusdt"]) }), /allow-list/);
});
