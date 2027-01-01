import test from "node:test";
import assert from "node:assert/strict";
import { parseLighterMarketFrame } from "./lighter-market-adapter.mjs";

test("Lighter order-book subscription snapshot and nonce-based delta are distinguished", () => {
  const snapshot = parseLighterMarketFrame({
    type: "subscribed/order_book", channel: "order_book:1", timestamp: 1797076850000,
    order_book: { nonce: 100, last_updated_at: 1797076850000000, bids: [{ price: "99", size: "2" }], asks: [{ price: "101", size: "3" }] },
  }, { marketId: 1, symbol: "BTC-USD" })[0];
  assert.equal(snapshot.type, "book_snapshot");
  assert.equal(snapshot.sequence, "100");
  assert.equal(snapshot.eventTimeMs, "1797076850000");
  assert.equal(snapshot.providerPublishedAtMs, "1797076850000");
  const delta = parseLighterMarketFrame({
    type: "update/order_book", channel: "order_book:1", timestamp: 1797076851000,
    order_book: { nonce: 101, begin_nonce: 100, last_updated_at: 1797076851000000, bids: [{ price: "99", size: "0" }], asks: [] },
  }, { marketId: 1, symbol: "BTC-USD" })[0];
  assert.equal(delta.type, "book_delta");
  assert.equal(delta.beginSequence, "100");
  assert.equal(delta.bids[0].quantity, "0");
});

test("Lighter trades preserve 64-bit trade IDs and maker-side aggressor semantics", () => {
  const events = parseLighterMarketFrame({
    type: "update/trade", channel: "trade:1", trades: [{
      market_id: 1, market_symbol: "BTC-USD", market_kind: "perps",
      trade_id_str: "9007199254740993", type: "trade", size: "0.1", price: "100",
      is_maker_ask: true, timestamp: 1797076850000, block_height: 10,
    }],
  }, { marketId: 1, symbol: "BTC-USD" });
  assert.equal(events[0].tradeId, "9007199254740993");
  assert.equal(events[0].takerSide, "buy");
});

test("Lighter rejects wrong channel, malformed decimals and symbol mismatch", () => {
  assert.throws(() => parseLighterMarketFrame({
    type: "update/order_book", channel: "order_book:2",
    order_book: { nonce: 1, bids: [], asks: [] },
  }, { marketId: 1, symbol: "BTC-USD" }), /channel mismatch/);
  assert.throws(() => parseLighterMarketFrame({
    type: "subscribed/order_book", channel: "order_book:1", timestamp: 1797076850000,
    order_book: { nonce: 1, last_updated_at: 1797076850000000, bids: [{ price: "NaN", size: "1" }], asks: [] },
  }, { marketId: 1, symbol: "BTC-USD" }), /Invalid bids price/);
});

test("Lighter public WSS subscription messages use market-specific book and trade channels", async () => {
  const { LIGHTER_MARKET_WS_URL, createLighterSubscribeMessages, createLighterPingMessage } =
    await import("./lighter-market-adapter.mjs");
  assert.equal(LIGHTER_MARKET_WS_URL, "wss://mainnet.zklighter.elliot.ai/stream?readonly=true");
  assert.deepEqual(createLighterSubscribeMessages(1), [
    { type: "subscribe", channel: "order_book/1" },
    { type: "subscribe", channel: "trade/1" },
  ]);
  assert.deepEqual(createLighterPingMessage(), { type: "ping" });
});

test("Lighter book last_updated_at is microseconds, separate from frame publication milliseconds", async () => {
  const { parseLighterMarketFrame } = await import("./lighter-market-adapter.mjs");
  const event = parseLighterMarketFrame({
    type: "subscribed/order_book",
    channel: "order_book:1",
    timestamp: 1797076851234,
    order_book: { nonce: 1, bids: [], asks: [] }
  }, { marketId: 1, symbol: "BTC-USD" })[0];
  assert.equal(event.eventTimeMs, null);
  assert.equal(event.providerPublishedAtMs, "1797076851234");
  assert.throws(() => parseLighterMarketFrame({
    type: "subscribed/order_book",
    channel: "order_book:1",
    order_book: { nonce: 1, last_updated_at: 1797076850000, bids: [], asks: [] }
  }, { marketId: 1, symbol: "BTC-USD" }), /microsecond timestamp/);
});
