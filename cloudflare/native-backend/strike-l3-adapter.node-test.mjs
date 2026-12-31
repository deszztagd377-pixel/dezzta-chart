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

test("Strike clear invalidates book and malformed updates are rejected", () => {
  assert.equal(parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "clear", sequence: 11,
    timestamp: 1797076850000, last_in_event: true,
  }, { symbol: "BTC-USD" })[0].type, "book_reset");
  assert.throws(() => parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "cancel", order_id: "x",
    side: "none", price: "100", delta_size: "-1", remaining_size: "0",
    sequence: 12, timestamp: 1797076850000,
  }, { symbol: "BTC-USD" }), /side/);
});
