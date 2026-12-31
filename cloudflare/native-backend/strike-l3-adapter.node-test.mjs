import test from "node:test";
import assert from "node:assert/strict";
import { parseStrikeL3Snapshot, parseStrikeL3Frame } from "./strike-l3-adapter.mjs";

test("Strike snapshot preserves individual order IDs and FIFO ordering", () => {
  const snapshot = parseStrikeL3Snapshot({
    type: "l3_snapshot", symbol: "BTC-USD", last_sequence: 9, timestamp: 1797076850000,
    bids: [{ price: "100", orders: [{ order_id: "a", size: "1" }, { order_id: "b", size: "2" }] }],
    asks: [],
  }, { symbol: "BTC-USD" });
  assert.equal(snapshot.orderGranularity, "individual_orders_fifo");
  assert.deepEqual(snapshot.bids[0].orders.map(x => x.orderId), ["a", "b"]);
});

test("Strike L3 lifecycle preserves order, taker and trade linkage", () => {
  const event = parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "partial_fill", order_id: "maker",
    taker_order_id: "taker", side: "sell", price: "100", delta_size: "-0.2",
    remaining_size: "0.8", sequence: 10, trade_id: 44, order_type: "fill",
    timestamp: 1797076850000, last_in_event: true,
  }, { symbol: "BTC-USD" })[0];
  assert.equal(event.type, "mbo_order_event");
  assert.equal(event.takerOrderId, "taker");
  assert.equal(event.tradeId, "44");
  assert.equal(event.lastInEvent, true);
});

test("Strike clear invalidates book, modify is not a documented action, and malformed updates are rejected", () => {
  assert.equal(parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "clear", sequence: 11,
    timestamp: 1797076850000, last_in_event: true,
  }, { symbol: "BTC-USD" })[0].type, "book_reset");
  assert.throws(() => parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "modify", order_id: "x",
    side: "buy", price: "100", delta_size: "0.1", remaining_size: "1",
    sequence: 12, timestamp: 1797076850000,
  }, { symbol: "BTC-USD" }), /action/);
  assert.throws(() => parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "cancel", order_id: "x",
    side: "none", price: "100", delta_size: "-1", remaining_size: "0",
    sequence: 12, timestamp: 1797076850000,
  }, { symbol: "BTC-USD" }), /side/);
});

test("Strike subscription contract uses the public mainnet L3 channel and snapshot URL", async () => {
  const { STRIKE_L3_WS_URL, createStrikeL3SubscribeMessage, createStrikeL3SnapshotUrl } =
    await import("./strike-l3-adapter.mjs");
  assert.equal(STRIKE_L3_WS_URL, "wss://api.strikefinance.org/ws/l3");
  assert.deepEqual(createStrikeL3SubscribeMessage("BTC-USD"), {
    method: "SUBSCRIBE", params: ["btc-usd@l3"], id: 1,
  });
  assert.equal(createStrikeL3SnapshotUrl("BTC-USD"), "https://api.strikefinance.org/v2/l3/snapshot?symbol=BTC-USD");
});

test("Strike market type remains unknown unless an instrument mapping supplies it", () => {
  const snapshot = parseStrikeL3Snapshot({
    type: "l3_snapshot", symbol: "BTC-USD", last_sequence: 1, timestamp: 1797076850000,
    bids: [], asks: [],
  }, { symbol: "BTC-USD" });
  assert.equal(snapshot.marketType, "unknown");
});
