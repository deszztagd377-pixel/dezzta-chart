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
  let snapshotFetches = 0;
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

test("MPOFAE Strike waits for L3 ACK and preserves uint64 snapshot/event identity", async () => {
  const snapshot = '{"type":"l3_snapshot","symbol":"BTC-USD","last_sequence":9007199254740993,"timestamp":1797076850000,"bids":[{"price":"100","orders":[{"order_id":"9Ix5zep5IpZafACmP1p_3Q","size":"1"}]}],"asks":[]}';
  let snapshotFetches = 0;
  let observedUserAgent = null;
  const { downstreamSocket, upstream } = makeSession({
    provider: "strike_finance", marketId: null, symbol: "BTC-USD", marketType: "perpetual",
    venue: "strike_finance:perpetual", sequenceMode: "consecutive",
  }, { fetchImpl: async (_url, options) => {
    snapshotFetches += 1;
    observedUserAgent = options.headers["User-Agent"];
    return { ok: true, text: async () => snapshot };
  } });
  upstream.open();
  assert.equal(snapshotFetches, 0, "snapshot must wait for the subscription ACK");
  upstream.message({ id: 1, result: null });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(snapshotFetches, 1);
  assert.equal(observedUserAgent, "DEZZTA-CHART-read-only-market-data/1.0");
  upstream.message('{"type":"l3_update","symbol":"BTC-USD","action":"partial_fill","order_id":"9Ix5zep5IpZafACmP1p_3Q","taker_order_id":"Qm3x0bJr2dW8cT1uVf5yHg","side":"sell","price":"100","delta_size":"-0.2","remaining_size":"0.8","sequence":9007199254740994,"trade_id":9007199254740995,"order_type":"fill","timestamp":1797076851000}');
  const marketEvents = downstreamSocket.sent.map(value => JSON.parse(value)).filter(value => value.type === "market_data");
  assert.deepEqual(marketEvents.map(value => value.event.type), ["book_snapshot", "mbo_order_event"]);
  assert.equal(marketEvents[1].sequenceIntegrity, "sequence_validated");
  assert.equal(marketEvents[1].event.sequence, "9007199254740994");
  assert.equal(marketEvents[1].event.tradeId, "9007199254740995");
});
test("MPOFAE Strike trade channel forwards validated taker-side prints and closes with L3", async () => {
  const { session, downstreamSocket, upstream } = makeSession({
    provider: "strike_finance", marketId: null, symbol: "BTC-USD", marketType: "perpetual",
    venue: "strike_finance:perpetual", sequenceMode: "consecutive",
  });
  const marketSocket = FakeUpstreamSocket.instances[1];
  assert.ok(marketSocket, "Strike L2/trade socket must be isolated from the L3 MBO socket");

  upstream.open();
  marketSocket.open();
  const subscription = JSON.parse(marketSocket.sent[0]);
  assert.deepEqual(subscription, { method: "subscribe", channel: "trade", symbol: "BTC-USD", id: 2 });

  marketSocket.message({
    e: "trade", E: 1797076851200, T: 1797076851150, s: "BTC-USD",
    t: "3050186", seq: "150458", p: "58888", q: "0.01328",
    m: false, order_type: "fill",
  });

  const trades = downstreamSocket.sent.map(value => JSON.parse(value))
    .filter(value => value.type === "market_data" && value.event.type === "trade");
  assert.equal(trades.length, 1);
  assert.equal(trades[0].provider, "strike_finance");
  assert.equal(trades[0].venue, "strike_finance:perpetual");
  assert.equal(trades[0].event.tradeId, "3050186");
  assert.equal(trades[0].event.sequence, "150458");
  assert.equal(trades[0].event.takerSide, "buy");
  assert.equal(trades[0].sequenceIntegrity, "trade_sequence_baseline");

  const result = await session.stop("test_complete");
  assert.equal(result.confirmed, true);
  assert.equal(upstream.readyState, 3);
  assert.equal(marketSocket.readyState, 3);
});

test("MPOFAE Strike trade sequence gap is backfilled from REST before forwarding buffered prints", async () => {
  let backfillUrl = null;
  const { session, downstreamSocket, upstream } = makeSession({
    provider: "strike_finance", marketId: null, symbol: "BTC-USD", marketType: "perpetual",
    venue: "strike_finance:perpetual", sequenceMode: "consecutive",
  }, { fetchImpl: async url => {
    backfillUrl = String(url);
    return {
      ok: true,
      text: async () => '[{"id":9007199254741002,"seq":9007199254740994,"price":"102","qty":"1","quoteQty":"102","time":1797076851202,"isBuyerMaker":true,"order_type":"fill"},{"id":9007199254741001,"seq":9007199254740993,"price":"101","qty":"1","quoteQty":"101","time":1797076851201,"isBuyerMaker":false,"order_type":"fill"}]',
    };
  } });
  const marketSocket = FakeUpstreamSocket.instances[1];
  upstream.open();
  marketSocket.open();

  marketSocket.message({
    e: "trade", E: 1797076851100, T: 1797076851090, s: "BTC-USD",
    t: "9007199254741000", seq: "9007199254740992", p: "100", q: "1", m: false, order_type: "fill",
  });
  marketSocket.message({
    e: "trade", E: 1797076851300, T: 1797076851290, s: "BTC-USD",
    t: "9007199254741003", seq: "9007199254740995", p: "103", q: "1", m: false, order_type: "fill",
  });
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));

  assert.ok(backfillUrl.includes("fromSeq=9007199254740993"));
  const trades = downstreamSocket.sent.map(value => JSON.parse(value))
    .filter(value => value.type === "market_data" && value.event.type === "trade");
  assert.deepEqual(trades.map(value => value.event.sequence), ["9007199254740992", "9007199254740993", "9007199254740994", "9007199254740995"]);
  assert.equal(trades[1].sequenceIntegrity, "trade_backfill_sequence_validated");
  assert.equal(trades[2].sequenceIntegrity, "trade_backfill_sequence_validated");
  assert.equal(session.states.get("strike_finance").marketTradeGap, false);
  assert.equal(session.states.get("strike_finance").marketLastTradeSequence, "9007199254740995");
  assert.equal(trades[1].event.tradeId, "9007199254741001");
  assert.equal(trades[2].event.tradeId, "9007199254741002");
  await session.stop("test_complete");
});

test("MPOFAE Strike OFF aborts an in-flight trade backfill before reading or emitting its response body", async () => {
  let resolveBackfill;
  let backfillSignal;
  let responseBodyRead = false;
  const { session, downstreamSocket, upstream } = makeSession({
    provider: "strike_finance", marketId: null, symbol: "BTC-USD", marketType: "perpetual",
    venue: "strike_finance:perpetual", sequenceMode: "consecutive",
  }, { fetchImpl: (_url, options) => new Promise(resolve => {
    backfillSignal = options.signal;
    resolveBackfill = resolve;
  }) });
  const marketSocket = FakeUpstreamSocket.instances[1];
  upstream.open();
  marketSocket.open();
  marketSocket.message({
    e: "trade", E: 1797076851100, T: 1797076851090, s: "BTC-USD",
    t: "3000", seq: "100", p: "100", q: "1", m: false, order_type: "fill",
  });
  marketSocket.message({
    e: "trade", E: 1797076851300, T: 1797076851290, s: "BTC-USD",
    t: "3003", seq: "103", p: "103", q: "1", m: false, order_type: "fill",
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof resolveBackfill, "function");

  const stopped = await session.stop("user_off");
  assert.equal(stopped.confirmed, true);
  assert.equal(backfillSignal.aborted, true);
  resolveBackfill({
    ok: true,
    text: async () => {
      responseBodyRead = true;
      return '[{"id":9007199254741001,"seq":9007199254740993,"price":"101","qty":"1","time":1797076851201,"isBuyerMaker":false,"order_type":"fill"},{"id":9007199254741002,"seq":9007199254740994,"price":"102","qty":"1","time":1797076851202,"isBuyerMaker":false,"order_type":"fill"}]';
    },
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(responseBodyRead, false, "OFF must stop before reading a late REST response body");

  const trades = downstreamSocket.sent.map(value => JSON.parse(value))
    .filter(value => value.type === "market_data" && value.event.type === "trade");
  assert.deepEqual(trades.map(value => value.event.sequence), ["100"]);
  assert.equal(upstream.readyState, 3);
  assert.equal(marketSocket.readyState, 3);
});

test("MPOFAE Alcor session seeds the WAX DEX book and preserves venue sequence", async () => {
  const snapshot = {
    market_id: "7", symbol: "POL-USDT", seq: "80",
    orders: [{ id: "9001", owner: "maker", side: 0, price: "1.25", qty: "5", qty_rem: "3", created_at: 1797076850 }],
  };
  const downstreamSocket = new FakeSocket("downstream");
  downstreamSocket.readyState = 1;
  const controlSocket = new FakeSocket("control");
  controlSocket.readyState = 1;
  FakeUpstreamSocket.instances = [];
  let snapshotFetches = 0;
  let snapshotUrl = null;
  const session = new MpoFaeProviderSession({
    downstreamSocket, controlSocket, canonicalInstrumentId: "POL-USDT",
    providers: [{
      provider: "alcor_exchange", marketId: "7", symbol: "POL-USDT", marketType: "dex_spot",
      venue: "alcor:wax", sequenceMode: "consecutive",
    }],
    WebSocketImpl: FakeUpstreamSocket,
    fetchImpl: async url => {
      snapshotUrl = String(url);
      snapshotFetches += 1;
      return { ok: true, json: async () => snapshot };
    },
    now: () => 1797076850000, ...timers(),
  }).start();
  const upstream = FakeUpstreamSocket.instances[0];
  assert.equal(upstream.url, "wss://api.alcor.exchange/wax/book/ws");
  upstream.open();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(snapshotFetches, 0, "Alcor snapshot must wait for subscription ACK");
  upstream.message({ ok: true, channel: "market:7" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(snapshotFetches, 1);
  assert.equal(snapshotUrl, "https://api.alcor.exchange/wax/book/markets/7/book");
  upstream.message({
    channel: "market:7", block: 100,
    events: [{ type: 2, market_id: "7", seq: "81", time: 1797076851, id: "9002", owner: "maker", side: 0, price: "1.25", qty: "5", qty_rem: "5" }],
  });
  const events = downstreamSocket.sent.map(value => JSON.parse(value)).filter(value => value.type === "market_data");
  assert.deepEqual(events.map(value => value.event.type), ["book_snapshot", "mbo_order_event"]);
  assert.equal(events[1].venue, "alcor:wax");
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

test("MPOFAE repeated OFF does not confirm shutdown while an upstream socket is still closing", async () => {
  const { session, upstream } = makeSession(lighterConfig);
  upstream.open();
  upstream.close = function (code = 1000, reason = "") {
    this.closed = { code, reason };
    this.readyState = 2;
  };
  session.setTimeout = callback => {
    queueMicrotask(callback);
    return 999;
  };

  const first = await session.stop("account_off", { closeDownstream: false, closeControl: false });
  assert.equal(first.confirmed, false);
  assert.equal(upstream.readyState, 2);

  const second = await session.stop("account_off", { closeDownstream: false, closeControl: false });
  assert.equal(second.confirmed, false);
  assert.equal(upstream.readyState, 2);
});

test("MPOFAE repeated OFF retains downstream closure confirmation requirements", async () => {
  const { session, downstreamSocket, upstream } = makeSession(lighterConfig);
  upstream.open();
  downstreamSocket.close = function (code = 1000, reason = "") {
    this.closed = { code, reason };
    this.readyState = 2;
  };
  session.setTimeout = callback => {
    queueMicrotask(callback);
    return 999;
  };

  const first = await session.stop("manual_off", { closeDownstream: true, closeControl: false });
  assert.equal(first.confirmed, false);
  assert.equal(downstreamSocket.readyState, 2);

  downstreamSocket.readyState = 3;
  const second = await session.stop("repeat_off", { closeDownstream: false, closeControl: false });
  assert.equal(second.confirmed, true);
});

test("MPOFAE repeated OFF can add control-socket closure and waits for it", async () => {
  const { session, controlSocket, upstream } = makeSession(lighterConfig);
  upstream.open();
  const first = await session.stop("upstream_only", { closeDownstream: false, closeControl: false });
  assert.equal(first.confirmed, true);

  controlSocket.close = function (code = 1000, reason = "") {
    this.closed = { code, reason };
    this.readyState = 2;
  };
  session.setTimeout = callback => {
    queueMicrotask(callback);
    return 999;
  };
  const second = await session.stop("include_control", { closeDownstream: false, closeControl: true });
  assert.equal(second.confirmed, false);
  assert.equal(controlSocket.readyState, 2);

  controlSocket.readyState = 3;
  const third = await session.stop("confirm_control", { closeDownstream: false, closeControl: false });
  assert.equal(third.confirmed, true);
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
