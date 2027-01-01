import test from "node:test";
import assert from "node:assert/strict";
import { MpoFaeProviderSession } from "./mpofae-provider-session.mjs";

class FakeSocket {
  constructor(url = "fake://socket") {
    this.url = url;
    this.readyState = 0;
    this.listeners = new Map();
    this.sent = [];
    this.closed = null;
  }
  addEventListener(type, listener) {
    const entries = this.listeners.get(type) || [];
    entries.push(listener);
    this.listeners.set(type, entries);
  }
  dispatch(type, event = {}) {
    for (const listener of this.listeners.get(type) || []) listener(event);
  }
  open() {
    this.readyState = 1;
    this.dispatch("open", {});
  }
  send(value) {
    if (this.readyState !== 1) throw new Error("socket is not open");
    this.sent.push(String(value));
  }
  message(value) {
    this.dispatch("message", { data: typeof value === "string" ? value : JSON.stringify(value) });
  }
  close(code = 1000, reason = "") {
    this.closed = { code, reason };
    this.readyState = 3;
    this.dispatch("close", this.closed);
  }
}

class FakeUpstreamSocket extends FakeSocket {
  static instances = [];
  constructor(url) {
    super(url);
    FakeUpstreamSocket.instances.push(this);
  }
}

function timers() {
  let id = 0;
  return {
    setTimeoutImpl: () => ++id,
    clearTimeoutImpl: () => {},
    setIntervalImpl: () => ++id,
    clearIntervalImpl: () => {},
  };
}

function makeSession(provider, options = {}) {
  const downstreamSocket = new FakeSocket("downstream");
  downstreamSocket.readyState = 1;
  const controlSocket = new FakeSocket("control");
  controlSocket.readyState = 1;
  FakeUpstreamSocket.instances = [];
  const session = new MpoFaeProviderSession({
    downstreamSocket,
    controlSocket,
    canonicalInstrumentId: "BTC-USD",
    providers: [provider],
    WebSocketImpl: FakeUpstreamSocket,
    fetchImpl: options.fetchImpl || (async () => ({ ok: false, status: 404, json: async () => ({}) })),
    now: () => 1797076850000,
    ...timers(),
  });
  session.start();
  return { session, downstreamSocket, controlSocket, upstream: FakeUpstreamSocket.instances[0] };
}

const lighterConfig = {
  provider: "lighter", marketId: "1", symbol: "BTC", marketType: "perpetual",
  venue: "lighter:mainnet:perpetual", sequenceMode: "begin_sequence",
};

test("MPOFAE Lighter session validates snapshot/delta sequence and ignores duplicate deltas", () => {
  const { downstreamSocket, upstream } = makeSession(lighterConfig);
  upstream.open();
  assert.deepEqual(upstream.sent.map(value => JSON.parse(value)), [
    { type: "subscribe", channel: "order_book/1" },
    { type: "subscribe", channel: "trade/1" },
  ]);

  upstream.message({
    type: "subscribed/order_book", channel: "order_book:1", timestamp: 1797076850000,
    order_book: {
      nonce: 100, last_updated_at: 1797076850000000,
      bids: [{ price: "99", size: "2" }], asks: [{ price: "101", size: "3" }],
    },
  });
  const delta = {
    type: "update/order_book", channel: "order_book:1", timestamp: 1797076851000,
    order_book: {
      nonce: 101, begin_nonce: 100, last_updated_at: 1797076851000000,
      bids: [{ price: "99", size: "0" }], asks: [],
    },
  };
  upstream.message(delta);
  upstream.message(delta);

  const marketEvents = downstreamSocket.sent.map(value => JSON.parse(value)).filter(value => value.type === "market_data");
  assert.deepEqual(marketEvents.map(value => value.event.type), ["book_snapshot", "book_delta"]);
  assert.equal(marketEvents[1].sequenceIntegrity, "sequence_validated");
  assert.equal(marketEvents[1].event.sequence, "101");
});

test("MPOFAE Lighter sequence gap emits reset and schedules reconnect", () => {
  const { downstreamSocket, upstream, session } = makeSession(lighterConfig);
  upstream.open();
  upstream.message({
    type: "subscribed/order_book", channel: "order_book:1", timestamp: 1797076850000,
    order_book: { nonce: 100, last_updated_at: 1797076850000000, bids: [], asks: [] },
  });
  upstream.message({
    type: "update/order_book", channel: "order_book:1", timestamp: 1797076851000,
    order_book: { nonce: 102, begin_nonce: 102, last_updated_at: 1797076851000000, bids: [], asks: [] },
  });
  const messages = downstreamSocket.sent.map(value => JSON.parse(value));
  assert.ok(messages.some(value => value.type === "book_reset" && value.reason === "begin_sequence_mismatch"));
  assert.ok(session.states.get("lighter").reconnectTimer !== null);
});

test("MPOFAE Strike session seeds official L2 snapshot, validates pu continuity, and preserves executed trades", async () => {
  const snapshot = {
    lastUpdateId: "9", T: 1797076850000,
    bids: [["100", "1"]], asks: [["101", "2"]],
  };
  const { downstreamSocket, upstream } = makeSession({
    provider: "strike_finance", marketId: null, symbol: "BTC-USD", marketType: "perpetual",
    venue: "strike_finance:perpetual", sequenceMode: "begin_sequence",
  }, { fetchImpl: async () => ({ ok: true, text: async () => JSON.stringify(snapshot), json: async () => snapshot }) });
  upstream.open();
  assert.equal(upstream.sent.length, 1);
  assert.deepEqual(upstream.sent[0].split("\n").map(value => JSON.parse(value)), [
    { method: "subscribe", channel: "depth", symbol: "BTC-USD", id: 1 },
    { method: "subscribe", channel: "trade", symbol: "BTC-USD", id: 2 },
  ]);
  await new Promise(resolve => setImmediate(resolve));
  upstream.message({
    e: "depthUpdate", E: 1797076851000, T: 1797076850900, s: "BTC-USD",
    U: "10", u: "10", pu: "9", b: [["100", "0.8"]], a: null,
  });
  const trade = {
    e: "trade", E: 1797076851100, T: 1797076851050, s: "BTC-USD",
    t: "44", seq: "7", p: "100", q: "0.2", m: true, order_type: "fill",
  };
  upstream.message(trade);
  upstream.message(trade);
  const events = downstreamSocket.sent.map(value => JSON.parse(value)).filter(value => value.type === "market_data");
  assert.deepEqual(events.map(value => value.event.type), ["book_snapshot", "book_delta", "trade"]);
  assert.equal(events[1].sequenceIntegrity, "sequence_validated");
  assert.equal(events[1].event.previousSequence, "9");
  assert.equal(events[1].event.sequence, "10");
  assert.equal(events[2].sequenceIntegrity, "trade_sequence_seeded");
  assert.equal(events[2].event.aggressorSide, "sell");
  assert.equal(events[2].event.tradeId, "44");
});
test("MPOFAE Alcor session seeds the Telos DEX book and preserves venue sequence", async () => {
  const snapshot = {
    market_id: "2", symbol: "TLOS-USDT", seq: "80",
    orders: [{ id: "9001", owner: "maker", side: 0, price: "1.25", qty: "5", qty_rem: "3", created_at: 1797076850 }],
  };
  const downstreamSocket = new FakeSocket("downstream");
  downstreamSocket.readyState = 1;
  const controlSocket = new FakeSocket("control");
  controlSocket.readyState = 1;
  FakeUpstreamSocket.instances = [];
  const session = new MpoFaeProviderSession({
    downstreamSocket, controlSocket, canonicalInstrumentId: "TLOS-USDT",
    providers: [{
      provider: "alcor_exchange", marketId: "2", symbol: "TLOS-USDT", marketType: "dex_spot",
      venue: "alcor:telos", sequenceMode: "consecutive",
    }],
    WebSocketImpl: FakeUpstreamSocket,
    fetchImpl: async () => ({ ok: true, text: async () => JSON.stringify(snapshot), json: async () => snapshot }),
    now: () => 1797076850000, ...timers(),
  }).start();
  const upstream = FakeUpstreamSocket.instances[0];
  upstream.open();
  await new Promise(resolve => setImmediate(resolve));
  upstream.message({
    channel: "market:2", block: 100,
    events: [{ type: 2, market_id: "2", seq: "81", time: 1797076851, id: "9002", owner: "maker", side: 0, price: "1.25", qty: "5", qty_rem: "5" }],
  });
  const events = downstreamSocket.sent.map(value => JSON.parse(value)).filter(value => value.type === "market_data");
  assert.deepEqual(events.map(value => value.event.type), ["book_snapshot", "mbo_order_event"]);
  assert.equal(events[1].venue, "alcor:telos");
  assert.equal(events[1].sequenceIntegrity, "sequence_validated");
  await session.stop("test_complete");
});

test("MPOFAE Hibachi V1 buffers book deltas and preserves trades without stable IDs", () => {
  const { downstreamSocket, upstream } = makeSession({
    provider: "hibachi", marketId: null, symbol: "ETH/USDT-P", marketType: "perpetual",
    venue: "hibachi:perpetual", sequenceMode: "none",
  });
  upstream.open();
  const subscription = JSON.parse(upstream.sent[0]);
  assert.deepEqual(subscription.parameters.subscriptions.map(item => item.topic), ["orderbook", "trades"]);
  const delta = {
    symbol: "ETH/USDT-P", topic: "orderbook", messageType: "Update",
    bid: { startPrice: "100", endPrice: "102", levels: [{ price: "101", quantity: "0.000000000" }] },
    ask: null,
  };
  upstream.message(delta);
  upstream.message({
    symbol: "ETH/USDT-P", topic: "orderbook", messageType: "Snapshot",
    bid: { startPrice: "100", endPrice: "102", levels: [{ price: "101", quantity: "2" }] },
    ask: { startPrice: "103", endPrice: "105", levels: [{ price: "104", quantity: "3" }] },
  });
  const trade = {
    symbol: "ETH/USDT-P", topic: "trades",
    data: { trade: { price: "101", quantity: "1", takerSide: "Buy", timestamp: 1712782611 } },
  };
  upstream.message(trade);
  upstream.message(trade);
  const events = downstreamSocket.sent.map(value => JSON.parse(value)).filter(value => value.type === "market_data");
  assert.deepEqual(events.map(value => value.event.type), ["book_snapshot", "book_delta", "trade", "trade"]);
  assert.equal(events[1].sequenceIntegrity, "provider_sequence_unavailable");
  assert.equal(events[2].sequenceIntegrity, "trade_deduplication_unavailable");
  assert.equal(events[2].event.eventTimeMs, "1712782611000");
  assert.equal(events[3].event.eventTimeMs, "1712782611000");
});

test("MPOFAE control-plane OFF waits for upstream socket closure and returns an acknowledgement", async () => {
  const { session, downstreamSocket, controlSocket, upstream } = makeSession(lighterConfig);
  upstream.open();
  controlSocket.message({ type: "stop", requestId: "stop-123", reason: "account_off" });
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  const ack = controlSocket.sent.map(value => JSON.parse(value)).find(value => value.type === "stopped");
  assert.deepEqual(ack, { type: "stopped", requestId: "stop-123", confirmed: true });
  assert.equal(upstream.readyState, 3);
  assert.equal(downstreamSocket.readyState, 3);
  assert.equal(session.stopped, true);
});

test("MPOFAE rejects unsupported providers and inconsistent sequence contracts", () => {
  const downstreamSocket = new FakeSocket();
  downstreamSocket.readyState = 1;
  const controlSocket = new FakeSocket();
  controlSocket.readyState = 1;
  assert.throws(() => new MpoFaeProviderSession({
    downstreamSocket, controlSocket, canonicalInstrumentId: "BTC-USD",
    providers: [{ ...lighterConfig, provider: "ctrader" }], WebSocketImpl: FakeUpstreamSocket,
  }), /Unsupported MPOFAE provider/);
  assert.throws(() => new MpoFaeProviderSession({
    downstreamSocket, controlSocket, canonicalInstrumentId: "BTC-USD",
    providers: [{ ...lighterConfig, sequenceMode: "consecutive" }], WebSocketImpl: FakeUpstreamSocket,
  }), /sequence mode/);
});

test("MPOFAE deduplicates trades only when a stable trade ID or event sequence exists", () => {
  const { downstreamSocket, upstream } = makeSession({
    provider: "hibachi", marketId: null, symbol: "ETH/USDT-P", marketType: "perpetual",
    venue: "hibachi:perpetual", sequenceMode: "none",
  });
  upstream.open();
  const snapshot = {
    symbol: "ETH/USDT-P", topic: "orderbook", messageType: "Snapshot",
    bid: { startPrice: "100", endPrice: "102", levels: [] },
    ask: { startPrice: "103", endPrice: "105", levels: [] },
  };
  upstream.message(snapshot);
  const trade = {
    symbol: "ETH/USDT-P", topic: "trades",
    data: { trade: { tradeId: "trade-42", price: "101", quantity: "1", takerSide: "Buy", timestamp: 1712782611 } },
  };
  upstream.message(trade);
  upstream.message(trade);
  const events = downstreamSocket.sent.map(value => JSON.parse(value)).filter(value => value.type === "market_data" && value.event.type === "trade");
  assert.equal(events.length, 1);
  assert.equal(events[0].sequenceIntegrity, "provider_trade_id_deduplicated");
});

test("MPOFAE Strike trade sequence gaps mark the trade feed stale and stay unresolved", async () => {
  const snapshot = {
    lastUpdateId: "9", T: 1797076850000,
    bids: [["100", "1"]], asks: [["101", "2"]],
  };
  const { downstreamSocket, upstream } = makeSession({
    provider: "strike_finance", marketId: null, symbol: "BTC-USD", marketType: "perpetual",
    venue: "strike_finance:perpetual", sequenceMode: "begin_sequence",
  }, { fetchImpl: async () => ({ ok: true, text: async () => JSON.stringify(snapshot), json: async () => snapshot }) });
  upstream.open();
  await new Promise(resolve => setImmediate(resolve));
  upstream.message({
    e: "depthUpdate", E: 1797076851000, T: 1797076850900, s: "BTC-USD",
    U: "10", u: "10", pu: "9", b: [], a: null,
  });
  const makeTrade = (tradeId, sequence) => ({
    e: "trade", E: 1797076851100, T: 1797076851050, s: "BTC-USD",
    t: String(tradeId), seq: String(sequence), p: "100", q: "0.2", m: true, order_type: "fill",
  });
  upstream.message(makeTrade(44, 7));
  upstream.message(makeTrade(45, 9));
  upstream.message(makeTrade(46, 10));
  const messages = downstreamSocket.sent.map(value => JSON.parse(value));
  const trades = messages.filter(value => value.type === "market_data" && value.event.type === "trade");
  assert.deepEqual(trades.map(value => value.sequenceIntegrity), [
    "trade_sequence_seeded",
    "trade_sequence_gap_detected",
    "trade_sequence_gap_unresolved",
  ]);
  assert.ok(messages.some(value =>
    value.type === "provider_status" &&
    value.status === "stale" &&
    value.reason === "strike_trade_sequence_gap_requires_rest_backfill"
  ));
});
