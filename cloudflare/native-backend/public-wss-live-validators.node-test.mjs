import test from "node:test";
import assert from "node:assert/strict";
import {
  isValidBinanceSpotKline,
  isValidCtraderDepthMessage,
} from "./public-wss-live-validators.mjs";

const kline = (overrides = {}) => ({
  type: "kline", provider: "binance_spot", symbol: "BTCUSDT", interval: "1m",
  openTimeMs: 1_700_000_040_000, closeTimeMs: 1_700_000_099_999,
  eventTimeMs: 1_700_000_041_000, receivedAtMs: 1_700_000_041_010,
  open: "100", high: "102", low: "99", close: "101",
  baseVolume: "12.5", quoteVolume: "1262.5", tradeCount: 123,
  takerBuyBaseVolume: "5", takerBuyQuoteVolume: "505", ...overrides,
});

const depthMessage = (overrides = {}) => ({
  provider: "ctrader_open_api", symbol: "XAUUSD", dataset: "DEPTH",
  marketType: "broker-cfd", sequenceAvailable: false,
  event: {
    type: "depth_delta", provider: "ctrader_open_api", symbol: "XAUUSD",
    sequenceAvailable: false, receivedAtMs: 1_700_000_041_000,
    newQuotes: [{ id: "7001", side: "bid", price: "2034.5", size: "2" }],
    deletedQuotes: [],
    depth: {
      bids: [["2034.5", "2", "7001"]], asks: [],
      quoteObservations: [{ quoteId: "7001", side: "bid", price: "2034.5", size: "2",
        observedAtMs: 1_700_000_041_000, observedAgeMs: 0,
        lastUpdatedAtMs: 1_700_000_041_000, updateCount: 1 }],
      snapshotComplete: false, sequenceAvailable: false,
      integrity: "provider_sequence_unavailable",
    },
  },
  ...overrides,
});

test("Binance smoke accepts positive OHLC and a valid zero-volume interval", () => {
  assert.equal(isValidBinanceSpotKline(kline(), "BTCUSDT"), true);
});

test("Binance smoke rejects zero or negative OHLC prices", () => {
  for (const field of ["open", "high", "low", "close"]) {
    assert.equal(isValidBinanceSpotKline(kline({ [field]: "0" }), "BTCUSDT"), false);
    assert.equal(isValidBinanceSpotKline(kline({ [field]: "-1" }), "BTCUSDT"), false);
  }
});

test("Binance smoke rejects provider event timestamps later than local receive time", () => {
  assert.equal(isValidBinanceSpotKline(kline({ receivedAtMs: 1_700_000_040_999 }), "BTCUSDT"), false);
  assert.equal(isValidBinanceSpotKline(kline({ receivedAtMs: 1_700_000_041_000 }), "BTCUSDT"), true);
});

test("Binance smoke rejects misaligned or incorrectly sized one-minute candle windows", () => {
  assert.equal(isValidBinanceSpotKline(kline({ openTimeMs: 1_700_000_040_001 }), "BTCUSDT"), false);
  assert.equal(isValidBinanceSpotKline(kline({ closeTimeMs: 1_700_000_099_998 }), "BTCUSDT"), false);
});

test("Binance smoke rejects inconsistent OHLC bounds and malformed volume", () => {
  assert.equal(isValidBinanceSpotKline(kline({ high: "98" }), "BTCUSDT"), false);
  assert.equal(isValidBinanceSpotKline(kline({ baseVolume: "-1" }), "BTCUSDT"), false);
});

test("cTrader smoke accepts a real-shaped depth delta and explicit missing sequence capability", () => {
  assert.equal(isValidCtraderDepthMessage(depthMessage(), "XAUUSD", 1_700_000_042_000), true);
});

test("cTrader smoke rejects inconsistent quote observation age and book identity", () => {
  const staleAge = depthMessage();
  staleAge.event.depth.quoteObservations[0].observedAgeMs = 1;
  assert.equal(isValidCtraderDepthMessage(staleAge, "XAUUSD", 1_700_000_042_000), false);

  const mismatchedPrice = depthMessage();
  mismatchedPrice.event.depth.quoteObservations[0].price = "2034.6";
  assert.equal(isValidCtraderDepthMessage(mismatchedPrice, "XAUUSD", 1_700_000_042_000), false);

  const missingObservation = depthMessage();
  missingObservation.event.depth.quoteObservations = [];
  assert.equal(isValidCtraderDepthMessage(missingObservation, "XAUUSD", 1_700_000_042_000), false);
});

test("cTrader smoke rejects zero-size or malformed resting quotes", () => {
  const message = depthMessage();
  message.event.newQuotes[0].size = "0";
  assert.equal(isValidCtraderDepthMessage(message, "XAUUSD", 1_700_000_042_000), false);
});

test("cTrader smoke rejects invalid book levels and falsely asserted sequence availability", () => {
  const invalidBook = depthMessage();
  invalidBook.event.depth.bids[0][1] = "0";
  assert.equal(isValidCtraderDepthMessage(invalidBook, "XAUUSD", 1_700_000_042_000), false);
  const falseSequence = depthMessage();
  falseSequence.event.depth.sequenceAvailable = true;
  assert.equal(isValidCtraderDepthMessage(falseSequence, "XAUUSD", 1_700_000_042_000), false);
});

test("cTrader smoke reconciles provider delta IDs and values with the resulting local book", () => {
  const missingAddition = depthMessage();
  missingAddition.event.depth.bids = [];
  assert.equal(isValidCtraderDepthMessage(missingAddition, "XAUUSD", 1_700_000_042_000), false);

  const mismatchedAddition = depthMessage();
  mismatchedAddition.event.depth.bids[0][1] = "3";
  assert.equal(isValidCtraderDepthMessage(mismatchedAddition, "XAUUSD", 1_700_000_042_000), false);

  const deletedStillPresent = depthMessage();
  deletedStillPresent.event.deletedQuotes = ["7002"];
  deletedStillPresent.event.depth.asks = [["2034.6", "1", "7002"]];
  assert.equal(isValidCtraderDepthMessage(deletedStillPresent, "XAUUSD", 1_700_000_042_000), false);

  const duplicateBookId = depthMessage();
  duplicateBookId.event.depth.asks = [["2034.6", "1", "7001"]];
  assert.equal(isValidCtraderDepthMessage(duplicateBookId, "XAUUSD", 1_700_000_042_000), false);
});

test("cTrader smoke rejects empty and stale depth deltas", () => {
  const empty = depthMessage();
  empty.event.newQuotes = [];
  empty.event.depth.bids = [];
  assert.equal(isValidCtraderDepthMessage(empty, "XAUUSD", 1_700_000_042_000), false);
  assert.equal(isValidCtraderDepthMessage(depthMessage(), "XAUUSD", 1_700_000_060_000), false);
});

test("cTrader smoke rejects duplicate quote IDs and add/delete overlap", () => {
  const duplicateAdds = depthMessage();
  duplicateAdds.event.newQuotes.push({ ...duplicateAdds.event.newQuotes[0] });
  assert.equal(isValidCtraderDepthMessage(duplicateAdds, "XAUUSD", 1_700_000_042_000), false);

  const duplicateDeletes = depthMessage();
  duplicateDeletes.event.newQuotes = [];
  duplicateDeletes.event.deletedQuotes = ["7001", "7001"];
  assert.equal(isValidCtraderDepthMessage(duplicateDeletes, "XAUUSD", 1_700_000_042_000), false);

  const overlapping = depthMessage();
  overlapping.event.deletedQuotes = ["7001"];
  assert.equal(isValidCtraderDepthMessage(overlapping, "XAUUSD", 1_700_000_042_000), false);
});


test("Binance smoke rejects incomplete kline integrity fields and invalid candle times", () => {
  for (const overrides of [
    { tradeCount: undefined },
    { tradeCount: -1 },
    { tradeCount: Number.MAX_SAFE_INTEGER + 1 },
    { closeTimeMs: 1_700_000_039_999 },
    { eventTimeMs: 1_700_000_039_999 },
    { quoteVolume: "not-a-number" },
    { takerBuyBaseVolume: "1e3" },
  ]) {
    assert.equal(isValidBinanceSpotKline(kline(overrides), "BTCUSDT"), false);
  }
});

test("Binance smoke rejects taker-buy volume greater than total candle volume", () => {
  assert.equal(isValidBinanceSpotKline(kline({ takerBuyBaseVolume: "12.5001" }), "BTCUSDT"), false);
  assert.equal(isValidBinanceSpotKline(kline({ takerBuyQuoteVolume: "1262.5001" }), "BTCUSDT"), false);
  assert.equal(isValidBinanceSpotKline(kline({ baseVolume: "0", takerBuyBaseVolume: "0" }), "BTCUSDT"), true);
});


test("cTrader WSS depth validator rejects unsorted book sides and oversized provider deltas", () => {
  const unsortedBids = depthMessage();
  unsortedBids.event.depth.bids = [
    ["2034.4", "1", "7002"],
    ["2034.5", "2", "7001"],
  ];
  assert.equal(isValidCtraderDepthMessage(unsortedBids, "XAUUSD", 1_700_000_042_000), false);

  const unsortedAsks = depthMessage();
  unsortedAsks.event.newQuotes = [];
  unsortedAsks.event.deletedQuotes = ["7001"];
  unsortedAsks.event.depth.bids = [];
  unsortedAsks.event.depth.asks = [
    ["2034.7", "1", "7003"],
    ["2034.6", "1", "7002"],
  ];
  assert.equal(isValidCtraderDepthMessage(unsortedAsks, "XAUUSD", 1_700_000_042_000), false);

  const oversizedDelta = depthMessage();
  oversizedDelta.event.newQuotes = Array.from({ length: 5_001 }, (_, index) => ({
    id: String(index + 1), side: "bid", price: "2034.5", size: "1",
  }));
  assert.equal(isValidCtraderDepthMessage(oversizedDelta, "XAUUSD", 1_700_000_042_000), false);

  const oversizedBook = depthMessage();
  oversizedBook.event.newQuotes = [];
  oversizedBook.event.deletedQuotes = ["7001"];
  oversizedBook.event.depth.bids = Array.from({ length: 20_001 }, (_, index) => [
    "2034.5", "1", String(index + 1),
  ]);
  assert.equal(isValidCtraderDepthMessage(oversizedBook, "XAUUSD", 1_700_000_042_000), false);
});
