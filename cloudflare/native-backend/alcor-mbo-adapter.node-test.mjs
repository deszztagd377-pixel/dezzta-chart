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
  assert.equal(events[0].sequence, "81");
  assert.equal(events[0].side, "buy");
  assert.equal(events[1].action, "order_cancel");
  assert.equal(events[2].type, "trade");
  assert.equal(events[2].aggressorSide, "sell");
});

test("Alcor order_truncated is a venue event, not an order-book mutation", () => {
  const [event] = parseAlcorMboFrame({
    channel: "market:2", block: 100, events: [
      { type: 4, market_id: "2", seq: "84", time: 1797076853, owner: "taker", side: 1, price: "1.3", qty: "2", qty_rem: "0.5" },
    ],
  }, { marketId: 2, symbol: "TLOS-USDT" });
  assert.equal(event.type, "venue_event");
  assert.equal(event.action, "order_truncated");
  assert.equal(event.owner, "taker");
  assert.equal(event.side, "sell");
  assert.equal(event.quantity, "2");
  assert.equal(event.remainingQuantity, "0.5");
  assert.equal(Object.hasOwn(event, "orderId"), false);
});

test("Alcor order lifecycle and trade events require their documented order identity", () => {
  for (const type of [1, 2, 3, 8]) {
    assert.throws(() => parseAlcorMboFrame({
      channel: "market:2", events: [
        { type, market_id: "2", seq: "85", time: 1797076854, owner: "maker", side: 0, price: "1.25", qty: "1", qty_rem: "1" },
      ],
    }, { marketId: 2, symbol: "TLOS-USDT" }), /order id missing/);
  }
});

test("Alcor chain resync explicitly invalidates the local book", () => {
  const event = parseAlcorMboFrame({ op: "resync", block: 495707171 }, {
    marketId: 2, symbol: "TLOS-USDT",
  })[0];
  assert.equal(event.type, "book_reset");
  assert.equal(event.reason, "chain_resync");
  assert.equal(event.blockNumber, "495707171");
});

test("Alcor rejects wrong market and unknown event types", () => {
  assert.throws(() => parseAlcorMboFrame({
    channel: "market:3", events: [],
  }, { marketId: 2, symbol: "TLOS-USDT" }), /envelope/);
  assert.throws(() => parseAlcorMboFrame({
    channel: "market:2", events: [{ type: 99, seq: "1" }],
  }, { marketId: 2, symbol: "TLOS-USDT" }), /Unsupported/);
});

test("Alcor subscription and snapshot URLs use the current Telos book API", async () => {
  const { ALCOR_TELOS_BOOK_WS_URL, createAlcorSubscribeMessage, createAlcorSnapshotUrl } =
    await import("./alcor-mbo-adapter.mjs");
  assert.equal(ALCOR_TELOS_BOOK_WS_URL, "wss://api.alcor.exchange/telos/book/ws");
  assert.deepEqual(createAlcorSubscribeMessage(2), { op: "subscribe", channel: "market:2" });
  assert.equal(createAlcorSnapshotUrl(2), "https://api.alcor.exchange/telos/book/markets/2/book");
});

test("Alcor supports chain-specific WAX endpoints and venue identity", () => {
  const { alcorBookWebSocketUrl, createAlcorSnapshotUrl, parseAlcorMboSnapshot, parseAlcorMboFrame } =
    await import("./alcor-mbo-adapter.mjs");
  assert.equal(alcorBookWebSocketUrl("wax"), "wss://api.alcor.exchange/wax/book/ws");
  assert.equal(createAlcorSnapshotUrl(7, "wax"), "https://api.alcor.exchange/wax/book/markets/7/book");
  const snapshot = parseAlcorMboSnapshot({
    market_id: "7", seq: "100", orders: [
      { id: "7001", owner: "maker", side: 0, price: "1.2", qty: "5", qty_rem: "3" },
    ],
  }, { marketId: 7, symbol: "POL-USDT", chain: "wax" });
  assert.equal(snapshot.venue, "alcor:wax");
  const event = parseAlcorMboFrame({
    channel: "market:7", events: [
      { type: 2, market_id: "7", seq: "101", time: 1797076855, id: "7002", owner: "maker", side: 0, price: "1.2", qty: "5", qty_rem: "5" },
    ],
  }, { marketId: 7, symbol: "POL-USDT", chain: "wax" })[0];
  assert.equal(event.venue, "alcor:wax");
  assert.throws(() => alcorBookWebSocketUrl("eos"), /Unsupported/);
});

test("Alcor snapshot excludes orders expired before the snapshot reference time", () => {
  const snapshot = parseAlcorMboSnapshot({
    market_id: "2", symbol: "TLOS-USDT", seq: "80",
    orders: [
      { id: "1", side: 0, price: "1.25", qty: "5", qty_rem: "5", expires_at: "0" },
      { id: "2", side: 1, price: "1.26", qty: "5", qty_rem: "5", expires_at: "100" },
    ],
  }, { marketId: 2, symbol: "TLOS-USDT", nowSeconds: 101 });
  assert.deepEqual(snapshot.orders.map(order => order.orderId), ["1"]);
});
