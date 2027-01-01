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

test("Hibachi V1 production parser preserves orderbook update semantics and exposes missing sequence", async () => {
  const { parseHibachiV1MarketFrame, createHibachiV1SubscribeRequest, HIBACHI_V1_MARKET_WS_URL } = await import("./hibachi-market-adapter.mjs");
  assert.equal(HIBACHI_V1_MARKET_WS_URL, "wss://data-api.hibachi.xyz/ws/market");
  assert.deepEqual(createHibachiV1SubscribeRequest("ETH/USDT-P"), { method: "subscribe", parameters: { subscriptions: [{ symbol: "ETH/USDT-P", topic: "orderbook" }, { symbol: "ETH/USDT-P", topic: "trades" }] } });
  const snapshot = parseHibachiV1MarketFrame({ symbol: "ETH/USDT-P", topic: "orderbook", messageType: "Snapshot", depth: 10, granularity: "0.01", bid: { startPrice: "3510", endPrice: "3515", levels: [{ price: "3514", quantity: "2" }] }, ask: { startPrice: "3515", endPrice: "3520", levels: [{ price: "3516", quantity: "3" }] } }, { symbol: "ETH/USDT-P", marketType: "perpetual" })[0];
  assert.equal(snapshot.sequenceAvailable, false);
  assert.equal(snapshot.integrity, "provider_sequence_unavailable");
  assert.equal(snapshot.bids.levels[0].quantity, "2");
  const delta = parseHibachiV1MarketFrame({ symbol: "ETH/USDT-P", topic: "orderbook", messageType: "Update", bid: { startPrice: "3510", endPrice: "3515", levels: [{ price: "3514", quantity: "0.000000000" }] }, ask: null }, { symbol: "ETH/USDT-P" })[0];
  assert.equal(delta.bids.levels[0].quantity, "0.000000000");
  assert.equal(delta.asks, null);
});

test("Hibachi V1 production trade parser converts documented seconds to milliseconds without inventing IDs", async () => {
  const { parseHibachiV1MarketFrame } = await import("./hibachi-market-adapter.mjs");
  const event = parseHibachiV1MarketFrame({ symbol: "ETH/USDT-P", topic: "trades", data: { trade: { price: "3514.370559", quantity: "0.284517521", takerSide: "Sell", timestamp: 1712782611 } } }, { symbol: "ETH/USDT-P" })[0];
  assert.equal(event.price, "3514.370559");
  assert.equal(event.quantity, "0.284517521");
  assert.equal(event.takerSide, "sell");
  assert.equal(event.eventTimeMs, "1712782611000");
  assert.equal(event.tradeId, null);
  assert.equal(event.sequence, null);
});

test("Hibachi V1 orderbook state applies price-range updates, zero deletes and null-side clears", async () => {
  const { parseHibachiV1MarketFrame, applyHibachiV1BookEvent } = await import("./hibachi-market-adapter.mjs");
  const snapshot = parseHibachiV1MarketFrame({
    symbol: "ETH/USDT-P", topic: "orderbook", messageType: "Snapshot",
    bid: { startPrice: "100", endPrice: "102", levels: [{ price: "100", quantity: "1" }, { price: "101", quantity: "2" }] },
    ask: { startPrice: "103", endPrice: "105", levels: [{ price: "104", quantity: "3" }] },
  }, { symbol: "ETH/USDT-P" })[0];
  const book = applyHibachiV1BookEvent(null, snapshot);
  const delta = parseHibachiV1MarketFrame({
    symbol: "ETH/USDT-P", topic: "orderbook", messageType: "Update",
    bid: { startPrice: "101", endPrice: "102", levels: [{ price: "101", quantity: "0.000000000" }, { price: "102", quantity: "4" }] },
    ask: null,
  }, { symbol: "ETH/USDT-P" })[0];
  const next = applyHibachiV1BookEvent(book, delta);
  assert.deepEqual(next.bids, [{ price: "102", quantity: "4" }]);
  assert.deepEqual(next.asks, []);
  assert.equal(next.integrity, "provider_sequence_unavailable");
});

test("Hibachi V1 orderbook delta cannot apply before a snapshot", async () => {
  const { parseHibachiV1MarketFrame, applyHibachiV1BookEvent } = await import("./hibachi-market-adapter.mjs");
  const delta = parseHibachiV1MarketFrame({
    symbol: "ETH/USDT-P", topic: "orderbook", messageType: "Update",
    bid: { startPrice: "1", endPrice: "2", levels: [] }, ask: null,
  }, { symbol: "ETH/USDT-P" })[0];
  assert.throws(() => applyHibachiV1BookEvent(null, delta), /requires a matching snapshot/);
});

test("Hibachi V1 parses the documented nested orderbook data envelope", async () => {
  const { parseHibachiV1MarketFrame } = await import("./hibachi-market-adapter.mjs");
  const snapshot = parseHibachiV1MarketFrame({
    symbol: "ETH/USDT-P",
    topic: "orderbook",
    messageType: "Snapshot",
    data: {
      ask: { startPrice: "3500", endPrice: "3520", levels: [{ price: "3510", quantity: "3" }] },
      bid: { startPrice: "3480", endPrice: "3500", levels: [{ price: "3490", quantity: "2" }] },
      depth: 10,
      granularity: "0.01"
    }
  }, { symbol: "ETH/USDT-P", marketType: "perpetual" })[0];
  assert.equal(snapshot.type, "book_snapshot");
  assert.equal(snapshot.asks.levels[0].price, "3510");
  assert.equal(snapshot.bids.levels[0].price, "3490");
  assert.equal(snapshot.depth, "10");
  assert.equal(snapshot.granularity, "0.01");
  assert.equal(snapshot.sequenceAvailable, false);
});
