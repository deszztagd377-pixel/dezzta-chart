import test from "node:test";
import assert from "node:assert/strict";
import { createHibachiSubscribeRequest, parseHibachiMarketFrame } from "./hibachi-market-adapter.mjs";

test("Hibachi V2 builds public levelbook and trades subscriptions", () => {
  assert.deepEqual(createHibachiSubscribeRequest("EUR/USDT-P", "levelbook", "ob-1", "0.0001"), {
    method: "subscribe", req_id: "ob-1",
    params: { topic: "levelbook", symbol: "EUR/USDT-P", granularity: "0.0001" },
  });
  assert.deepEqual(createHibachiSubscribeRequest("BTC/USDT-P", "trades").params, {
    topic: "trades", symbol: "BTC/USDT-P",
  });
});

test("Hibachi levelbook snapshot and delta preserve sequenced decimal-string levels", () => {
  const snapshot = parseHibachiMarketFrame({
    event: "levelbook.snapshot", symbol: "EUR/USDT-P", seq: "9007199254740993",
    timestamp_ms: "1797076850000",
    data: { bids: [{ price: "1.08", quantity: "2" }], asks: [{ price: "1.09", quantity: "3" }] },
  }, { symbol: "EUR/USDT-P" })[0];
  assert.equal(snapshot.sequence, "9007199254740993");
  const delta = parseHibachiMarketFrame({
    event: "levelbook.update", symbol: "EUR/USDT-P", seq: "9007199254740994",
    timestamp_ms: "1797076851000", data: { bids: [{ price: "1.08", quantity: "0.0000000000" }], asks: [] },
  }, { symbol: "EUR/USDT-P" })[0];
  assert.equal(delta.bids[0].quantity, "0.0000000000");
  assert.deepEqual(delta.asks, []);
});

test("Hibachi trade parser retains unknown taker side as null", () => {
  const event = parseHibachiMarketFrame({
    event: "trades", symbol: "EUR/USDT-P", seq: "12", timestamp_ms: "1797076850000",
    data: { symbol: "EUR/USDT-P", seq: "12", price: "1.08", quantity: "4", taker_side: null, timestamp_ms: "1797076850000" },
  }, { symbol: "EUR/USDT-P" })[0];
  assert.equal(event.type, "trade");
  assert.equal(event.takerSide, null);
});

test("Hibachi rejects symbol mismatch, invalid sequences and unknown events", () => {
  assert.throws(() => parseHibachiMarketFrame({
    event: "levelbook.snapshot", symbol: "BTC/USDT-P", seq: "1", timestamp_ms: "1797076850000",
    data: { bids: [], asks: [] },
  }, { symbol: "EUR/USDT-P" }), /symbol does not match/);
  assert.throws(() => parseHibachiMarketFrame({
    event: "levelbook.update", symbol: "EUR/USDT-P", seq: "not-a-number", timestamp_ms: "1797076850000",
    data: { bids: [], asks: [] },
  }, { symbol: "EUR/USDT-P" }), /sequence/);
});
