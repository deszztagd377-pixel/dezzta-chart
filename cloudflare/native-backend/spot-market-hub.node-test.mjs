import test from "node:test";
import assert from "node:assert/strict";
import { SpotMarketHub, normalizeBinanceRestKlineSnapshot, sendInitialSpotMessages } from "./spot-market-hub.mjs";

function harness({ enabled = 0, approved = "false", terms = "false", zeroCost = "true", allowlist = "BTCUSDT", mapping = null } = {}) {
  const tables = new Map();
  const sql = {
    exec(statement, ...args) {
      if (statement.startsWith("SELECT payload_json")) {
        const [symbol,eventId] = args;
        return { toArray: () => tables.has(symbol+":"+eventId) ? [{payload:tables.get(symbol+":"+eventId)}] : [] };
      }
      if (statement.startsWith("INSERT INTO spot_market_events")) {
        const [symbol,eventId,type,seq,time,received,payload] = args;
        tables.set(symbol+":"+eventId,payload);
      }
      if (statement.startsWith("DELETE FROM spot_market_events")) {
        const symbol=args[0]; const rows=[...tables.keys()].filter(k=>k.startsWith(symbol+":"));
        for (const key of rows.slice(2_000)) tables.delete(key);
      }
      if (statement.startsWith("SELECT event_type")) return {toArray:()=>[]};
      return {toArray:()=>[]};
    },
  };
  const ctx={storage:{sql},getWebSockets(){return [];},waitUntil(promise){return promise;}};
  const env={BINANCE_SPOT_SOURCE_APPROVED:approved,BINANCE_SPOT_PROVIDER_TERMS_VERIFIED:terms,BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED:zeroCost,BINANCE_SPOT_ALLOWED_SYMBOLS:allowlist,
    DB:{prepare:()=>({first:async()=>({enabled}),bind:()=>({first:async()=>mapping})})}};
  return new SpotMarketHub(ctx,env);
}

const identity={provider:"binance_spot",dataset:"SPOT",marketType:"spot",symbol:"BTCUSDT",baseAsset:"BTC",quoteAsset:"USDT",canonicalInstrumentId:"123e4567-e89b-42d3-a456-426614174000"};
const event={type:"trade",provider:"binance_spot",symbol:"BTCUSDT",tradeId:1,price:"100",quantity:"0.1",eventTimeMs:1700000000000,buyerIsMaker:false,takerSide:"buy",stream:"btcusdt@trade",receivedAtMs:1700000000001};

test("Spot ingest fails closed while approval/terms/control are OFF", async()=>{
  const hub=harness();
  const response=await hub.fetch(new Request("https://spot.internal/internal/ingest",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({identity,event})}));
  assert.equal(response.status,409);
});

test("Spot ingest drops a provider event when its D1 mapping lookup completes after Global OFF", async () => {
  const hub = harness({
    enabled: 1, approved: "true", terms: "true",
    mapping: { canonicalId: identity.canonicalInstrumentId },
  });
  let releaseMapping;
  let signalMappingStarted;
  const mappingStarted = new Promise(resolve => { signalMappingStarted = resolve; });
  const originalPrepare = hub.env.DB.prepare;
  hub.env.DB.prepare = statement => {
    if (statement.startsWith("SELECT canonical_id AS canonicalId")) {
      return {
        bind() {
          return {
            async first() {
              await new Promise(resolve => {
                releaseMapping = resolve;
                signalMappingStarted();
              });
              return { canonicalId: identity.canonicalInstrumentId };
            },
          };
        },
      };
    }
    return originalPrepare(statement);
  };
  hub.upstream.stop = async () => true;
  let broadcasts = 0;
  hub.broadcast = () => { broadcasts += 1; };

  const pendingIngest = hub.fetch(new Request("https://spot.internal/internal/ingest", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ identity, event }),
  }));
  await mappingStarted;
  const stopped = await hub.stopAll();
  assert.equal((await stopped.json()).confirmed, true);
  releaseMapping();

  const response = await pendingIngest;
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    error: "spot_market_data_disabled_during_ingest",
  });
  assert.equal(broadcasts, 0);
  assert.equal(hub.eventsByInstrument.size, 0);
});

test("Spot ingest requires an active canonical mapping", async()=>{
  const hub=harness({enabled:1,approved:"true",terms:"true"});
  const response=await hub.fetch(new Request("https://spot.internal/internal/ingest",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({identity,event})}));
  assert.equal(response.status,403);
});

test("Spot ingest rejects missing, invalid, and future provider event timestamps", async () => {
  const invalidEvents = [
    { ...event, eventTimeMs: undefined },
    { ...event, eventTimeMs: 0 },
    { ...event, eventTimeMs: 1_700_000_000_000.5 },
    { ...event, eventTimeMs: event.receivedAtMs + 1 },
  ];
  for (const invalidEvent of invalidEvents) {
    const hub = harness({
      enabled: 1, approved: "true", terms: "true",
      mapping: { canonicalId: identity.canonicalInstrumentId },
    });
    const response = await hub.fetch(new Request("https://spot.internal/internal/ingest", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ identity, event: invalidEvent }),
    }));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: "invalid_spot_market_event",
      detail: "Invalid provider event timestamp",
    });
  }
});

test("ALL_TRADING_SPOT accepts real catalogue symbols only when their canonical D1 mapping is active", async () => {
  const hub = harness({
    enabled: 1, approved: "true", terms: "true", allowlist: "ALL_TRADING_SPOT",
    mapping: { canonicalId: identity.canonicalInstrumentId },
  });
  const response = await hub.fetch(new Request("https://spot.internal/internal/ingest", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ identity, event }),
  }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).accepted, true);
});

test("explicit Binance Spot allowlists still reject symbols outside the configured list", async () => {
  const otherIdentity = { ...identity, symbol: "ETHUSDT", baseAsset: "ETH",
    canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000" };
  const otherEvent = { ...event, symbol: "ETHUSDT" };
  const hub = harness({
    enabled: 1, approved: "true", terms: "true", allowlist: "BTCUSDT",
    mapping: { canonicalId: otherIdentity.canonicalInstrumentId },
  });
  const response = await hub.fetch(new Request("https://spot.internal/internal/ingest", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ identity: otherIdentity, event: otherEvent }),
  }));
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: "invalid_spot_market_event",
    detail: "Spot symbol is not in the explicit allow-list",
  });
});

test("malformed Spot allowlists fail closed before accepting ingest", async () => {
  const hub = harness({
    enabled: 1, approved: "true", terms: "true", allowlist: "BTCUSDT,,ETHUSDT",
    mapping: { canonicalId: identity.canonicalInstrumentId },
  });
  const response = await hub.fetch(new Request("https://spot.internal/internal/ingest", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ identity, event }),
  }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "spot_symbol_allowlist_not_configured" });
});

test("depth and derived book_ticker events with the same update ID remain distinct", async () => {
  const hub = harness({
    enabled: 1, approved: "true", terms: "true",
    mapping: { canonicalId: identity.canonicalInstrumentId },
  });
  const depthEvent = {
    type: "depth_update", provider: "binance_spot", symbol: "BTCUSDT",
    firstUpdateId: 42, finalUpdateId: 42, eventTimeMs: 1_700_000_000_000,
    receivedAtMs: 1_700_000_000_001,
    bids: [["100", "2"]], asks: [["101", "1"]], snapshot: true,
  };
  const bookEvent = {
    type: "book_ticker", provider: "binance_spot", symbol: "BTCUSDT",
    updateId: 42, eventTimeMs: 1_700_000_000_000, receivedAtMs: 1_700_000_000_002,
    bidPrice: "100", bidQuantity: "2", askPrice: "101", askQuantity: "1",
    spread: "1", source: "depth_book_derived", derivedFrom: "synchronized_depth_book",
    stream: "depth_book_derived",
  };
  const ingest = event => hub.fetch(new Request("https://spot.internal/internal/ingest", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ identity, event }),
  }));
  const depthResponse = await ingest(depthEvent);
  const bookResponse = await ingest(bookEvent);
  assert.equal(depthResponse.status, 200);
  assert.equal(bookResponse.status, 200);
  assert.equal((await depthResponse.json()).eventId, "depth_update:42");
  assert.equal((await bookResponse.json()).eventId, "book_ticker:42");
  const recent = hub.eventsByInstrument.get("BTCUSDT:" + identity.canonicalInstrumentId);
  assert.deepEqual(recent.map(item => item.event.type), ["depth_update", "book_ticker"]);
});

test("Spot hub reports downstream WebSocket implementation without activation", async()=>{
  const hub=harness();
  const response=await hub.fetch(new Request("https://spot.internal/internal/health"));
  assert.deepEqual(await response.json(),{status:"ready",scope:"spot-ingest-store",downstreamWebSocket:"implemented-not-activated"});
});

test("Spot global OFF fences an upstream start already in flight", async () => {
  const hub = harness({ enabled: 1, approved: "true", terms: "true",
    mapping: { canonicalId: identity.canonicalInstrumentId } });
  let releaseStart;
  let stopCalls = 0;
  hub.upstream.start = () => new Promise(resolve => { releaseStart = () => {
    hub.upstream.running = true;
    resolve({ ok: true });
  }; });
  hub.upstream.stop = async () => {
    stopCalls += 1;
    hub.upstream.running = false;
    hub.upstream.socket = null;
    hub.upstream.symbols = [];
    return true;
  };

  const starting = hub.ensureUpstream("BTCUSDT");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof releaseStart, "function");
  const stopping = hub.stopAll();
  await new Promise(resolve => setImmediate(resolve));
  releaseStart();

  const [startResult, stopResponse] = await Promise.all([starting, stopping]);
  assert.deepEqual(startResult, {
    ok: false, status: 503, error: "spot_owner_shutdown_in_progress",
  });
  assert.equal((await stopResponse.json()).confirmed, true);
  assert.equal(stopCalls, 1);
  assert.equal(hub.upstream.running, false);
});

test("concurrent Spot global OFF requests share one upstream shutdown", async () => {
  const hub = harness();
  let stopCalls = 0;
  hub.upstream.stop = async () => {
    stopCalls += 1;
    await new Promise(resolve => setImmediate(resolve));
    return true;
  };
  const first = hub.stopAll();
  const second = hub.stopAll();
  const results = await Promise.all([first, second]);
  assert.equal(stopCalls, 1);
  assert.equal((await results[0].json()).confirmed, true);
  assert.equal((await results[1].json()).confirmed, true);
});

test("Spot downstream endpoint rejects non-WebSocket requests", async()=>{
  const hub=harness();
  const response=await hub.fetch(new Request("https://spot.internal/connect"));
  assert.equal(response.status,426);
});

test("Spot ingest remains disabled unless zero-cost billing verification is explicit", async()=>{
  const hub=harness({enabled:1,approved:"true",terms:"true",zeroCost:"false",mapping:{canonicalId:identity.canonicalInstrumentId}});
  const response=await hub.fetch(new Request("https://spot.internal/internal/ingest",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({identity,event})}));
  assert.equal(response.status,409);
  assert.deepEqual(await response.json(),{error:"spot_source_unapproved_or_disabled"});
});

test("Spot downstream WebSocket refuses connection without zero-cost billing verification", async()=>{
  const hub=harness({enabled:1,approved:"true",terms:"true",zeroCost:"false",mapping:{canonicalId:identity.canonicalInstrumentId}});
  const response=await hub.fetch(new Request("https://spot.internal/connect",{method:"GET",headers:{
    Upgrade:"websocket","sec-websocket-protocol":"dezzta.spot.v1",
    "x-spot-symbol":"BTCUSDT","x-spot-canonical-id":identity.canonicalInstrumentId,"x-spot-subject":"owner",
  }}));
  assert.equal(response.status,503);
});

test("Spot hub stores recent events in bounded memory and deduplicates without SQL writes", async()=>{
  const hub=harness({enabled:1,approved:"true",terms:"true",mapping:{canonicalId:identity.canonicalInstrumentId}});
  const ingest=()=>hub.fetch(new Request("https://spot.internal/internal/ingest",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({identity,event})}));
  const first=await ingest();
  assert.equal(first.status,200);
  assert.equal((await first.json()).duplicate,false);
  const second=await ingest();
  assert.equal(second.status,200);
  assert.equal((await second.json()).duplicate,true);
  const cached=hub.eventsByInstrument.get("BTCUSDT:"+identity.canonicalInstrumentId);
  assert.equal(cached.length,1);
  assert.equal(cached[0].event.tradeId,1);
  assert.equal(hub.sql,undefined,"live market events must not write a Durable Object SQL row per tick");
});

test("co-located upstream control endpoint stays fail-closed when approvals are OFF", async()=>{
  const hub=harness();
  const response=await hub.fetch(new Request("https://spot.internal/internal/upstream/start",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({symbols:["BTCUSDT"]})}));
  assert.equal(response.status,409);
  assert.deepEqual(await response.json(),{error:"spot_source_terms_or_zero_cost_billing_not_verified"});
});

test("co-located upstream health endpoint reports the single shared DO state", async()=>{
  const hub=harness();
  const response=await hub.fetch(new Request("https://spot.internal/internal/upstream/health"));
  assert.equal(response.status,200);
  const value=await response.json();
  assert.equal(value.status,"stopped");
  assert.equal(value.connected,false);
});


test("Spot feed activates only for the instrument with an authorized live subscriber and reuses that feed", async () => {
  const hub = harness({ enabled: 1, approved: "true", terms: "true",
    mapping: { canonicalId: identity.canonicalInstrumentId } });
  const starts = [];
  hub.upstream.start = async symbols => {
    starts.push([...symbols]);
    hub.upstream.running = true;
    hub.upstream.socket = { readyState: 1 };
    hub.upstream.symbols = [...symbols];
    hub.upstream.identities.set(symbols[0], identity);
    return { ok: true };
  };
  assert.deepEqual(await hub.ensureUpstream("BTCUSDT"), { ok: true });
  assert.deepEqual(await hub.ensureUpstream("BTCUSDT"), { ok: true, reused: true });
  assert.deepEqual(starts, [["BTCUSDT"]]);
  assert.deepEqual(hub.upstream.symbols, ["BTCUSDT"]);
});

test("Spot feed stops after the last downstream socket closes", async () => {
  const hub = harness();
  let stops = 0;
  hub.upstream.running = true;
  hub.upstream.stop = async () => { stops += 1; hub.upstream.running = false; return true; };
  hub.ctx.getWebSockets = () => [];
  await hub.webSocketClose();
  assert.equal(stops, 1);
  assert.equal(hub.upstream.running, false);
});


test("Binance REST latest candle is normalized as a real initial kline snapshot", () => {
  const row = [
    1_700_000_040_000, "100", "102", "99", "101", "12.5",
    1_700_000_099_999, "1262.5", 123, "5", "505", "0",
  ];
  const candle = normalizeBinanceRestKlineSnapshot(row, "BTCUSDT", 1_700_000_050_000);
  assert.equal(candle.type, "kline");
  assert.equal(candle.symbol, "BTCUSDT");
  assert.equal(candle.interval, "1m");
  assert.equal(candle.open, "100");
  assert.equal(candle.high, "102");
  assert.equal(candle.low, "99");
  assert.equal(candle.close, "101");
  assert.equal(candle.baseVolume, "12.5");
  assert.equal(candle.closed, false);
  assert.equal(candle.stream, "rest_snapshot");
  assert.equal(candle.receivedAtMs, 1_700_000_050_000);
});

test("Binance REST candle snapshot rejects invalid OHLC and malformed rows", () => {
  const row = [
    1_700_000_040_000, "100", "98", "99", "101", "12.5",
    1_700_000_099_999, "1262.5", 123, "5", "505", "0",
  ];
  assert.throws(() => normalizeBinanceRestKlineSnapshot(row, "BTCUSDT", 1_700_000_050_000));
  assert.throws(() => normalizeBinanceRestKlineSnapshot([], "BTCUSDT", 1_700_000_050_000));
});
test("initial Spot history requests up to 500 real Binance one-minute candles", async () => {
  const hub = harness();
  const originalFetch = globalThis.fetch;
  const rows = [0, 1, 2].map(index => [
    1_700_000_040_000 + index * 60_000, "100", String(103 + index), "99", String(101 + index), "12.5",
    1_700_000_099_999 + index * 60_000, "1262.5", 123, "5", "505", "0",
  ]);
  let requestedUrl = "";
  globalThis.fetch = async (input, init) => {
    requestedUrl = String(input);
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    return { ok: true, status: 200, async text() { return JSON.stringify(rows); } };
  };
  try {
    const candles = await hub.fetchKlineHistorySnapshot("BTCUSDT");
    assert.equal(requestedUrl, "https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=500");
    assert.equal(candles.length, 3);
    assert.deepEqual(candles.map(candle => candle.openTimeMs), rows.map(row => row[0]));
    assert.equal(candles[0].stream, "rest_snapshot");
    assert.equal(candles[2].close, "103");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("initial Spot history rejects non-chronological Binance REST rows", async () => {
  const hub = harness();
  const originalFetch = globalThis.fetch;
  const rows = [
    [1_700_000_100_000, "100", "102", "99", "101", "12.5", 1_700_000_159_999, "1262.5", 123, "5", "505", "0"],
    [1_700_000_040_000, "100", "102", "99", "101", "12.5", 1_700_000_099_999, "1262.5", 123, "5", "505", "0"],
  ];
  globalThis.fetch = async () => ({ ok: true, status: 200, async text() { return JSON.stringify(rows); } });
  try {
    await assert.rejects(() => hub.fetchKlineHistorySnapshot("BTCUSDT"), /strictly chronological/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("initial history deduplicates REST/live candles by candle identity and keeps the newest live event", () => {
  const sent = [];
  const server = { send(payload) { sent.push(JSON.parse(payload)); } };
  const rest = { type: "market_data", provider: "binance_spot", dataset: "SPOT",
    marketType: "spot", symbol: "BTCUSDT",
    event: { type: "kline", openTimeMs: 1_700_000_040_000, close: "101", receivedAtMs: 100, stream: "rest_snapshot" } };
  const live = { ...rest, event: { ...rest.event, close: "102", receivedAtMs: 200, stream: "btcusdt@kline_1m" } };
  sendInitialSpotMessages(server, [rest, live]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].event.close, "102");
  assert.equal(sent[0].event.stream, "btcusdt@kline_1m");
});


test("Spot live events are buffered until the initial candle snapshot is sent", () => {
  const hub = harness();
  const sent = [];
  const attachment = {
    symbol: "BTCUSDT",
    canonicalId: identity.canonicalInstrumentId,
    subject: "user-1",
    initializing: true,
  };
  const socket = {
    readyState: 1,
    bufferedAmount: 0,
    deserializeAttachment() { return attachment; },
    send(payload) { sent.push(JSON.parse(payload)); },
    close() { assert.fail("socket should not close"); },
  };
  hub.ctx.getWebSockets = () => [socket];
  hub.pendingSocketEvents.set(socket, []);
  const queuedMessage = {
    type: "market_data", provider: "binance_spot", dataset: "SPOT",
    marketType: "spot", symbol: "BTCUSDT", event,
  };
  hub.broadcast("BTCUSDT", identity.canonicalInstrumentId, queuedMessage);
  assert.equal(sent.length, 0);
  assert.deepEqual(hub.pendingSocketEvents.get(socket), [queuedMessage]);
  attachment.initializing = false;
  hub.broadcast("BTCUSDT", identity.canonicalInstrumentId, queuedMessage);
  assert.equal(sent.length, 1);
});


test("initial Spot history is delivered as one atomic market_data_snapshot frame", () => {
  const sent = [];
  const server = { send(payload) { sent.push(JSON.parse(payload)); } };
  const history = [
    { type: "kline", provider: "binance_spot", symbol: "BTCUSDT", openTimeMs: 1_700_000_040_000, open: "100", high: "102", low: "99", close: "101", baseVolume: "12.5" },
    { type: "kline", provider: "binance_spot", symbol: "BTCUSDT", openTimeMs: 1_700_000_100_000, open: "101", high: "103", low: "100", close: "102", baseVolume: "13.5" },
  ];
  sendInitialSpotMessages(server, [{
    type: "market_data_snapshot", provider: "binance_spot", dataset: "SPOT",
    marketType: "spot", symbol: "BTCUSDT", interval: "1m", events: history,
  }]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, "market_data_snapshot");
  assert.deepEqual(sent[0].events, history);
});
test("initial Spot snapshot delivery deduplicates a candle repeated in the buffered live queue", () => {
  const sent = [];
  const server = { send(payload) { sent.push(JSON.parse(payload)); } };
  const candle = {
    type: "market_data", provider: "binance_spot", dataset: "SPOT",
    marketType: "spot", symbol: "BTCUSDT",
    event: { type: "kline", openTimeMs: 1_700_000_040_000, close: "101" },
  };
  sendInitialSpotMessages(server, [candle, candle]);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], candle);
});


test("concurrent first subscribers share exactly one upstream startup", async () => {
  const hub = harness();
  let resolveStart;
  const startGate = new Promise(resolve => { resolveStart = resolve; });
  const starts = [];
  hub.upstream.start = symbols => {
    starts.push([...symbols]);
    return startGate;
  };
  const first = hub.ensureUpstream("BTCUSDT");
  const second = hub.ensureUpstream("BTCUSDT");
  await Promise.resolve();
  assert.deepEqual(starts, [["BTCUSDT"]]);
  hub.upstream.running = true;
  hub.upstream.socket = { readyState: 1 };
  hub.upstream.symbols = ["BTCUSDT"];
  hub.upstream.identities.set("BTCUSDT", identity);
  resolveStart({ ok: true });
  assert.deepEqual(await Promise.all([first, second]), [
    { ok: true },
    { ok: true, reused: true },
  ]);
  assert.equal(starts.length, 1);
});

test("last-client close cleans residual upstream socket state even when running flag is false", async () => {
  const hub = harness();
  let stops = 0;
  hub.upstream.running = false;
  hub.upstream.socket = { readyState: 2 };
  hub.upstream.symbols = ["BTCUSDT"];
  hub.upstream.stop = async () => {
    stops += 1;
    hub.upstream.socket = null;
    hub.upstream.symbols = [];
    return true;
  };
  hub.ctx.getWebSockets = () => [];
  await hub.webSocketClose();
  assert.equal(stops, 1);
  assert.equal(hub.upstream.socket, null);
  assert.deepEqual(hub.upstream.symbols, []);
});

test("socket error cleans residual upstream socket state even when running flag is false", async () => {
  const hub = harness();
  let stops = 0;
  hub.upstream.running = false;
  hub.upstream.socket = { readyState: 2 };
  hub.upstream.symbols = ["BTCUSDT"];
  hub.upstream.stop = async () => {
    stops += 1;
    hub.upstream.socket = null;
    hub.upstream.symbols = [];
    return true;
  };
  hub.ctx.getWebSockets = () => [];
  await hub.webSocketError({ close() {} });
  assert.equal(stops, 1);
  assert.equal(hub.upstream.socket, null);
  assert.deepEqual(hub.upstream.symbols, []);
});

test("Spot hub alarm retries an unconfirmed upstream stop after the last client leaves", async () => {
  const hub = harness();
  let stops = 0;
  let rotations = 0;
  hub.upstream.running = false;
  hub.upstream.socket = { readyState: 2 };
  hub.upstream.symbols = ["BTCUSDT"];
  hub.upstream.stop = async () => { stops += 1; return false; };
  hub.upstream.alarm = async () => { rotations += 1; };
  hub.ctx.getWebSockets = () => [];
  await hub.alarm();
  assert.equal(stops, 1);
  assert.equal(rotations, 0, "a disconnected pair must not rotate or reconnect its upstream");
});

test("last-subscriber close does not stop an upstream while a new subscriber is connecting", async () => {
  const hub = harness();
  let stops = 0;
  hub.pendingConnects = 1;
  hub.upstream.running = true;
  hub.upstream.stop = async () => { stops += 1; hub.upstream.running = false; return true; };
  hub.ctx.getWebSockets = () => [];
  await hub.webSocketClose();
  assert.equal(stops, 0);
  assert.equal(hub.upstream.running, true);
});


test("account OFF disconnects only that subject and preserves another account on the shared instrument upstream", async () => {
  const hub = harness();
  const sockets = [
    {
      readyState: 1,
      deserializeAttachment: () => ({ subject: "firebase-account-a", symbol: "BTCUSDT" }),
      addEventListener() {},
      close() { this.readyState = 3; },
    },
    {
      readyState: 1,
      deserializeAttachment: () => ({ subject: "firebase-account-b", symbol: "BTCUSDT" }),
      addEventListener() {},
      close() { this.readyState = 3; },
    },
  ];
  hub.ctx.getWebSockets = () => sockets;
  hub.upstream.running = true;
  hub.upstream.socket = { readyState: 1 };
  hub.upstream.symbols = ["BTCUSDT"];
  let upstreamStops = 0;
  hub.upstream.stop = async () => {
    upstreamStops += 1;
    hub.upstream.running = false;
    hub.upstream.socket = null;
    hub.upstream.symbols = [];
    return true;
  };

  const accountAOff = await hub.fetch(new Request("https://spot.internal/internal/disconnect-subject", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ subject: "firebase-account-a" }),
  }));
  assert.equal(accountAOff.status, 200);
  assert.deepEqual(await accountAOff.json(), {
    subjectDisconnected: true,
    closedSockets: 1,
    upstreamCloseConfirmed: true,
    confirmed: true,
  });
  assert.equal(sockets[0].readyState, 3, "account A downstream socket must close");
  assert.equal(sockets[1].readyState, 1, "account B downstream socket must remain open");
  assert.equal(upstreamStops, 0, "shared upstream must remain while account B is subscribed");
  assert.equal(hub.upstream.running, true);

  const accountBOff = await hub.fetch(new Request("https://spot.internal/internal/disconnect-subject", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ subject: "firebase-account-b" }),
  }));
  assert.equal(accountBOff.status, 200);
  assert.deepEqual(await accountBOff.json(), {
    subjectDisconnected: true,
    closedSockets: 1,
    upstreamCloseConfirmed: true,
    confirmed: true,
  });
  assert.equal(sockets[1].readyState, 3, "account B socket closes on its own OFF");
  assert.equal(upstreamStops, 1, "last account OFF must stop the shared upstream");
  assert.equal(hub.upstream.running, false);
});

test("owner stop-all closes every downstream socket and confirms upstream shutdown", async () => {
  const hub = harness();
  let stops = 0;
  const closed = [];
  const sockets = [1, 2].map(id => ({
    readyState: 1,
    addEventListener() {},
    close(code, reason) { closed.push({ id, code, reason }); this.readyState = 3; },
  }));
  hub.ctx.getWebSockets = () => sockets;
  hub.upstream.stop = async () => { stops += 1; hub.upstream.running = false; return true; };
  const response = await hub.fetch(new Request("https://spot.internal/internal/stop-all", { method: "POST" }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "stopped",
    confirmed: true,
    upstreamCloseConfirmed: true,
    downstreamCloseRequests: 2,
    downstreamCloseFailures: 0,
  });
  assert.equal(hub.shutdownInProgress, false);
  assert.equal(hub.controlCache.expiresAtMs, 0);
  assert.equal(stops, 1);
  assert.equal(closed.length, 2);
});

test("owner stop-all waits for an in-flight upstream start before closing it", async () => {
  const hub = harness();
  let resolveStart;
  let stops = 0;
  const startGate = new Promise(resolve => { resolveStart = resolve; });
  hub.upstream.start = () => startGate;
  hub.upstream.stop = async () => { stops += 1; return true; };
  const starting = hub.ensureUpstream("BTCUSDT");
  await Promise.resolve();
  const stopping = hub.stopAll();
  await Promise.resolve();
  assert.equal(stops, 0);
  resolveStart({ ok: true });
  await starting;
  const response = await stopping;
  assert.equal(response.status, 200);
  assert.equal(stops, 1);
});


test("owner stop-all permits a later explicit start after global control is re-enabled", async () => {
  const hub = harness();
  let enabled = 0;
  let reads = 0;
  hub.env.DB = { prepare() { return { async first() { reads += 1; return { enabled }; } }; } };
  hub.upstream.running = true;
  hub.upstream.stop = async () => { hub.upstream.running = false; return true; };
  hub.ctx.getWebSockets = () => [];
  const response = await hub.stopAll();
  assert.equal(response.status, 200);
  assert.equal(hub.shutdownInProgress, false);
  enabled = 1;
  assert.equal(await hub.enabled(), true);
  assert.equal(reads, 1);
});

test("owner stop-all waits for a downstream socket already in CLOSING state", async () => {
  const hub = harness();
  const listeners = new Map();
  let closeRequests = 0;
  const socket = {
    readyState: 2,
    addEventListener(type, listener) {
      const registered = listeners.get(type) ?? [];
      registered.push(listener);
      listeners.set(type, registered);
      if (type === "close") queueMicrotask(() => {
        this.readyState = 3;
        for (const callback of listeners.get("close") ?? []) callback();
      });
    },
    close() { closeRequests += 1; },
  };
  hub.ctx.getWebSockets = () => [socket];
  hub.upstream.stop = async () => true;
  const response = await hub.fetch(new Request("https://spot.internal/internal/stop-all", { method: "POST" }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.confirmed, true);
  assert.equal(body.downstreamCloseRequests, 1);
  assert.equal(body.downstreamCloseFailures, 0);
  assert.equal(socket.readyState, 3);
  assert.equal(closeRequests, 0);
});

test("owner stop-all does not treat a close event without CLOSED state as confirmation", async () => {
  const hub = harness();
  hub.ctx.getWebSockets = () => [{
    readyState: 2,
    addEventListener(type, listener) {
      if (type === "close") queueMicrotask(() => listener());
    },
    close() {},
  }];
  hub.upstream.stop = async () => true;
  const response = await hub.fetch(new Request("https://spot.internal/internal/stop-all", { method: "POST" }));
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.confirmed, false);
  assert.equal(body.downstreamCloseRequests, 1);
  assert.equal(body.downstreamCloseFailures, 1);
});

test("owner stop-all reports unconfirmed when downstream sockets remain open after close request", async () => {
  const hub = harness();
  hub.ctx.getWebSockets = () => [{
    readyState: 1,
    addEventListener() {},
    close() { this.readyState = 2; },
  }];
  hub.upstream.stop = async () => true;
  const response = await hub.fetch(new Request("https://spot.internal/internal/stop-all", { method: "POST" }));
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.status, "stop_unconfirmed");
  assert.equal(body.confirmed, false);
  assert.equal(body.downstreamCloseRequests, 1);
  assert.equal(body.downstreamCloseFailures, 1);
});

test("Spot Global OFF clears its close-confirmation timer after downstream CLOSED", async () => {
  const hub = harness();
  const socket = {
    readyState: 1,
    addEventListener(type, listener) { if (type === "close") this.onClose = listener; },
    close() {
      this.readyState = 2;
      setImmediate(() => { this.readyState = 3; this.onClose?.(); });
    },
  };
  hub.ctx.getWebSockets = () => [socket];
  hub.upstream.stop = async () => true;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  let created = 0;
  let cleared = 0;
  globalThis.setTimeout = (...args) => { created += 1; return originalSetTimeout(...args); };
  globalThis.clearTimeout = handle => { cleared += 1; return originalClearTimeout(handle); };
  try {
    const response = await hub.stopAll();
    assert.equal(response.status, 200);
    assert.equal(socket.readyState, 3);
    assert.equal(created, 1);
    assert.equal(cleared, 1);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test("Spot ingest rejects conflicting payloads for immutable provider event IDs", async () => {
  const hub = harness({
    enabled: 1, approved: "true", terms: "true",
    mapping: { canonicalId: identity.canonicalInstrumentId },
  });
  const firstEvent = { ...event, tradeId: 77, price: "100" };
  const conflictingEvent = { ...event, tradeId: 77, price: "101" };
  let broadcasts = 0;
  hub.broadcast = () => { broadcasts += 1; };
  const ingest = payloadEvent => hub.fetch(new Request("https://spot.internal/internal/ingest", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ identity, event: payloadEvent }),
  }));

  const first = await ingest(firstEvent);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).accepted, true);
  const conflict = await ingest(conflictingEvent);
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), {
    error: "spot_event_id_payload_conflict",
    eventType: "trade",
    eventId: "trade:77",
  });

  const stored = hub.eventsByInstrument.get("BTCUSDT:" + identity.canonicalInstrumentId);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].event.price, "100", "conflicting duplicate must not overwrite the original event");
  assert.equal(broadcasts, 1, "conflicting duplicate must not be broadcast");
});
