import test from "node:test";
import assert from "node:assert/strict";
import { parseAlcorMboSnapshot, parseAlcorMboFrame } from "./alcor-mbo-adapter.mjs";

test("Alcor snapshot preserves individual order identity and venue identity", () => {
  const snapshot = parseAlcorMboSnapshot({
    market_id: "2", symbol: "TLOS-USDT", seq: "80",
    orders: [{ id: "9001", owner: "maker", side: 0, price: "1.25", qty: "5", qty_rem: "3", created_at: 1797076850 }],
  }, { marketId: 2, symbol: "TLOS-USDT" });
  assert.equal(snapshot.venue, "alcor:telos");
  assert.equal(snapshot.orders[0].orderId, "9001");
  assert.equal(snapshot.orders[0].remainingQuantity, "3");
});

test("Alcor market stream normalizes order open, cancel and trade events without inventing aggressor side", () => {
  const events = parseAlcorMboFrame({
    channel: "market:2", block: 100, events: [
      { type: 2, market_id: "2", seq: "81", time: 1797076850, id: "9002", owner: "maker", side: 0, price: "1.25", qty: "5", qty_rem: "5" },
      { type: 3, market_id: "2", seq: "82", time: 1797076851, id: "9002", owner: "maker", side: 0, price: "1.25", qty: "5", reason: 0 },
      { type: 1, market_id: "2", seq: "83", time: 1797076852, id: "9003", owner: "maker", taker: "taker", side: 1, price: "1.3", qty: "2", qty_rem: "1" },
    ],
  }, { marketId: 2, symbol: "TLOS-USDT" });
  assert.equal(events[0].action, "order_open");
  assert.equal(events[1].action, "order_cancel");
  assert.equal(events[2].type, "trade");
  assert.equal(events[2].aggressorSide, null);
});

test("Alcor rejects wrong market and unknown event types", () => {
  assert.throws(() => parseAlcorMboFrame({
    channel: "market:3", events: [],
  }, { marketId: 2, symbol: "TLOS-USDT" }), /envelope/);
  assert.throws(() => parseAlcorMboFrame({
    channel: "market:2", events: [{ type: 99, seq: "1" }],
  }, { marketId: 2, symbol: "TLOS-USDT" }), /Unsupported/);
});
