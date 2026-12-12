import test from "node:test";
import assert from "node:assert/strict";
import {
  OHLCV_CURSOR_SCOPE, OHLCV_PROTOCOL_VERSION,
  normalizeOhlcvSeriesIdentity, validateOhlcvBarV1,
} from "./ohlcv-contract.mjs";

const identity = Object.freeze({
  provider: "databento", dataset: "GLBX.MDP3", publisherId: 1, instrumentId: 42,
  seriesType: "contract", rawSymbol: "ESZ6", timeframe: "1m",
  bucketPolicy: "UTC_FIXED_V1", calendarId: "", calendarVersion: "",
  canonicalInstrumentId: "11111111-1111-4111-8111-111111111111",
});
const bar = Object.freeze({
  ...identity, tsStartNs: "1797076800000000000", open: "100.00", high: "102.5",
  low: "99.5", close: "101.25", volume: "12.000", tsEventNs: "1797076850000000000",
  tsReceivedNs: "1797076851000000000", tsProviderOutNs: null, sequence: 7,
  sequenceOrigin: "local", origin: "provider", completeness: "complete",
});

test("OHLCV protocol v1 keeps the established global outbox cursor scope", () => {
  assert.equal(OHLCV_PROTOCOL_VERSION, 1);
  assert.equal(OHLCV_CURSOR_SCOPE, "global-outbox-filtered-by-exact-series");
});

test("series identity requires the exact v1 field set and normalizes only canonical UUID case", () => {
  const normalized = normalizeOhlcvSeriesIdentity(identity);
  assert.equal(normalized.canonicalInstrumentId, identity.canonicalInstrumentId);
  const withClientSeriesKey = normalizeOhlcvSeriesIdentity({ ...identity, seriesKey: "chart:ESZ6:1m" });
  assert.equal(withClientSeriesKey.canonicalInstrumentId, identity.canonicalInstrumentId);
  assert.equal(Object.hasOwn(withClientSeriesKey, "seriesKey"), false);
  assert.throws(() => normalizeOhlcvSeriesIdentity({ ...identity, seriesKey: "bad key" }), /Exact OHLCV/);
  assert.throws(() => normalizeOhlcvSeriesIdentity({ ...identity, extra: true }), /Exact OHLCV/);
  assert.throws(() => normalizeOhlcvSeriesIdentity({ ...identity, publisherId: true }), /publisherId/);
  assert.throws(() => normalizeOhlcvSeriesIdentity({ ...identity, provider: "Databento" }), /provider/);
  assert.throws(() => normalizeOhlcvSeriesIdentity({ ...identity, canonicalInstrumentId: "not-a-uuid" }), /canonical/);
});

test("CME session identity requires a supported timeframe and exact calendar release", () => {
  assert.throws(() => normalizeOhlcvSeriesIdentity({
    ...identity, bucketPolicy: "CME_SESSION_V1", calendarId: "", calendarVersion: "",
  }), /CME session/);
  assert.throws(() => normalizeOhlcvSeriesIdentity({
    ...identity, timeframe: "5m", bucketPolicy: "CME_SESSION_V1",
    calendarId: "CME", calendarVersion: "2026a",
  }), /CME session/);
  assert.doesNotThrow(() => normalizeOhlcvSeriesIdentity({
    ...identity, timeframe: "1d", bucketPolicy: "CME_SESSION_V1",
    calendarId: "CME", calendarVersion: "2026a",
  }));
});

test("validates exact-series OHLCV decimal strings and nanosecond timestamps", () => {
  const parsed = validateOhlcvBarV1(bar, identity);
  assert.equal(parsed.open, "100.00");
  assert.equal(parsed.tsStartNs, bar.tsStartNs);
  assert.equal(parsed.tsProviderOutNs, null);
});

test("rejects series substitution, malformed decimals and exponent notation", () => {
  assert.throws(() => validateOhlcvBarV1({ ...bar, rawSymbol: "NQZ6" }, identity), /series mismatch/);
  assert.throws(() => validateOhlcvBarV1({ ...bar, open: 1.25 }, identity), /decimal string/);
  assert.throws(() => validateOhlcvBarV1({ ...bar, close: "1e2" }, identity), /decimal string/);
});

test("rejects impossible OHLC ranges and negative volume", () => {
  assert.throws(() => validateOhlcvBarV1({ ...bar, high: "100.5" }, identity), /invariants/);
  assert.throws(() => validateOhlcvBarV1({ ...bar, low: "101" }, identity), /invariants/);
  assert.throws(() => validateOhlcvBarV1({ ...bar, volume: "-0.1" }, identity), /invariants/);
});

test("rejects out-of-range nanosecond timestamps and unknown provenance", () => {
  assert.throws(() => validateOhlcvBarV1({ ...bar, tsEventNs: "9223372036854775808" }, identity), /signed-64-bit/);
  assert.throws(() => validateOhlcvBarV1({ ...bar, origin: "fixture" }, identity), /bar origin/);
  assert.throws(() => validateOhlcvBarV1({ ...bar, completeness: "fake" }, identity), /completeness/);
});
