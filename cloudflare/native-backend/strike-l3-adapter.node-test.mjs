import test from "node:test";
import assert from "node:assert/strict";
import {
  STRIKE_L3_WS_URL,
  createStrikeL3SubscribeMessage,
  createStrikeL3SnapshotUrl,
  isStrikeL3SubscriptionAck,
  parseStrikeL3Snapshot,
  parseStrikeL3Frame,
} from "./strike-l3-adapter.mjs";

const maker = "9Ix5zep5IpZafACmP1p_3Q";
const taker = "Qm3x0bJr2dW8cT1uVf5yHg";

test("Strike L3 uses the public anonymous mainnet snapshot and WebSocket contracts", () => {
  assert.equal(STRIKE_L3_WS_URL, "wss://api.strikefinance.org/ws/l3");
  assert.deepEqual(createStrikeL3SubscribeMessage("BTC-USD"), {
    method: "SUBSCRIBE", params: ["btc-usd@l3"], id: 1,
  });
  assert.equal(createStrikeL3SnapshotUrl("BTC-USD"),
    "https://api.strikefinance.org/v2/l3/snapshot?symbol=BTC-USD");
  assert.equal(isStrikeL3SubscriptionAck('{"id":1,"result":null}'), true);
});

test("Strike L3 snapshot preserves individual order IDs and FIFO order", () => {
  const snapshot = parseStrikeL3Snapshot({
    type: "l3_snapshot", symbol: "BTC-USD", last_sequence: 11197, timestamp: 1792438895126,
    bids: [{ price: "72247.3", orders: [{ order_id: maker, size: "0.01107" }] }],
    asks: [{ price: "72250", orders: [{ order_id: taker, size: "0.5" }] }],
  }, { symbol: "BTC-USD", marketType: "perpetual" });
  assert.equal(snapshot.orderGranularity, "individual_orders_fifo");
  assert.equal(snapshot.sequence, "11197");
  assert.equal(snapshot.orderCount, 2);
  assert.deepEqual(snapshot.bids[0].orders.map(x => x.orderId), [maker]);
});

test("Strike L3 open and cancel preserve order lifecycle and exact sequence", () => {
  const opened = parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "open", order_id: maker,
    side: "buy", price: "72247.3", delta_size: "0.01107", remaining_size: "0.01107",
    sequence: 11198, timestamp: 1792438901234,
  }, { symbol: "BTC-USD" })[0];
  assert.equal(opened.type, "mbo_order_event");
  assert.equal(opened.action, "open");
  assert.equal(opened.orderId, maker);
  assert.equal(opened.sequence, "11198");
  assert.equal(opened.orderGranularity, "individual_order");

  const cancelled = parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "cancel", order_id: maker,
    side: "buy", price: "72247.3", delta_size: "-0.01107", remaining_size: "0",
    sequence: 11199, timestamp: 1792438901334,
  }, { symbol: "BTC-USD" })[0];
  assert.equal(cancelled.action, "cancel");
  assert.equal(cancelled.tradeId, null);
});

test("Strike L3 partial/full fill preserve maker/taker/trade linkage and liquidation class", () => {
  const partial = parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "partial_fill", order_id: maker,
    taker_order_id: taker, side: "sell", price: "72247.3", delta_size: "-0.004",
    remaining_size: "0.00707", sequence: 11198, trade_id: 18072, order_type: "liquidation",
    timestamp: 1792438901234,
  }, { symbol: "BTC-USD" })[0];
  assert.equal(partial.action, "partial_fill");
  assert.equal(partial.takerOrderId, taker);
  assert.equal(partial.tradeId, "18072");
  assert.equal(partial.orderType, "liquidation");

  const full = parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "full_fill", order_id: maker,
    taker_order_id: taker, side: "sell", price: "72247.3", delta_size: "-0.00707",
    remaining_size: "0", sequence: 11199, trade_id: 18073, order_type: "fill",
    timestamp: 1792438901334,
  }, { symbol: "BTC-USD" })[0];
  assert.equal(full.action, "full_fill");
  assert.equal(full.remainingSize, "0");
});

test("Strike L3 clear resets the book; unsupported modify is rejected", () => {
  const reset = parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "clear",
    sequence: 11200, timestamp: 1792438901434,
  }, { symbol: "BTC-USD" })[0];
  assert.equal(reset.type, "book_reset");
  assert.throws(() => parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "modify", order_id: maker,
    side: "buy", price: "100", delta_size: "0.1", remaining_size: "1",
    sequence: 12, timestamp: 1797076850000,
  }, { symbol: "BTC-USD" }), /action/);
});

test("Strike L3 rejects malformed IDs, wrong symbol and invalid lifecycle quantities", () => {
  assert.throws(() => parseStrikeL3Frame({
    type: "l3_update", symbol: "ETH-USD", action: "open", order_id: maker,
    side: "buy", price: "100", delta_size: "1", remaining_size: "1",
    sequence: 12, timestamp: 1797076850000,
  }, { symbol: "BTC-USD" }), /symbol does not match/);
  assert.throws(() => parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "open", order_id: "short",
    side: "buy", price: "100", delta_size: "1", remaining_size: "1",
    sequence: 12, timestamp: 1797076850000,
  }, { symbol: "BTC-USD" }), /order id/);
  assert.throws(() => parseStrikeL3Frame({
    type: "l3_update", symbol: "BTC-USD", action: "cancel", order_id: maker,
    side: "buy", price: "100", delta_size: "1", remaining_size: "0",
    sequence: 12, timestamp: 1797076850000,
  }, { symbol: "BTC-USD" }), /cancel contract/);
});

test("Strike L3 raw JSON preserves uint64 sequence and trade IDs above Number.MAX_SAFE_INTEGER", () => {
  const snapshot = parseStrikeL3Snapshot(
    '{"type":"l3_snapshot","symbol":"BTC-USD","last_sequence":9007199254740993,"timestamp":1792438895126,"bids":[],"asks":[]}',
    { symbol: "BTC-USD" },
  );
  assert.equal(snapshot.sequence, "9007199254740993");
  const event = parseStrikeL3Frame(
    '{"type":"l3_update","symbol":"BTC-USD","action":"partial_fill","order_id":"9Ix5zep5IpZafACmP1p_3Q","taker_order_id":"Qm3x0bJr2dW8cT1uVf5yHg","side":"sell","price":"72247.3","delta_size":"-0.004","remaining_size":"0.00707","sequence":9007199254740994,"trade_id":9007199254740995,"order_type":"fill","timestamp":1792438901234}',
    { symbol: "BTC-USD" },
  )[0];
  assert.equal(event.sequence, "9007199254740994");
  assert.equal(event.tradeId, "9007199254740995");
});
