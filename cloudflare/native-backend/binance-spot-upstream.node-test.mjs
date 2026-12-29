import test from "node:test";
import assert from "node:assert/strict";
import { BinanceSpotUpstream, buildBinanceSpotStreams } from "./binance-spot-upstream.mjs";
import { SpotDailyQuotaGuard, SPOT_DAILY_QUOTA_POLICY } from "./spot-daily-quota-guard.mjs";

function makeQuotaSql() {
  const rows = new Map();
  return {
    exec(statement, ...args) {
      if (statement.startsWith("CREATE TABLE")) return { toArray: () => [] };
      if (statement.startsWith("SELECT reserved_request_units")) {
        const row = rows.get(args[0]);
        return { toArray: () => row ? [{
          requestUnits: row.requestUnits, activeMs: row.activeMs, exhausted: row.exhausted,
        }] : [] };
      }
      if (statement.startsWith("INSERT INTO spot_daily_usage")) {
        const day = args[0];
        const row = rows.get(day) || { requestUnits: 0, activeMs: 0, exhausted: 0 };
        if (row.exhausted) return { toArray: () => [] };
        if (statement.includes("reserved_request_units=reserved_request_units+")) {
          const [, units, limit] = args;
          if (row.requestUnits + units > limit) return { toArray: () => [] };
          row.requestUnits += units;
        } else {
          const [, activeMs, limit] = args;
          if (row.activeMs + activeMs > limit) return { toArray: () => [] };
          row.activeMs += activeMs;
        }
        rows.set(day, row);
        return { toArray: () => [{ reserved: true }] };
      }
      if (statement.startsWith("UPDATE spot_daily_usage SET exhausted=1")) {
        const row = rows.get(args[0]);
        if (row) row.exhausted = 1;
        return { toArray: () => [] };
      }
      return { toArray: () => [] };
    },
  };
}

function allowDepthSnapshotRequestBudget(upstream) {
  upstream.dailyQuotaGuard = { reserveRequestUnits: () => true, status: () => ({}) };
  upstream.accountDailyQuotaGuard = { reserveRequestUnits: async () => true };
}

function makeContext(storageValues = new Map()) {
  return {
    storage: {
      sql: makeQuotaSql(),
      async setAlarm(value) { storageValues.set("alarm", value); },
      async deleteAlarm() { storageValues.delete("alarm"); },
      async get(key) { return storageValues.get(key); },
      async put(key, value) { storageValues.set(key, value); },
      async delete(key) { storageValues.delete(key); },
    },
    waitUntil(promise) { return promise; },
  };
}

test("Spot daily quota guard caps request reservations with durable UTC-day accounting", () => {
  const guard = new SpotDailyQuotaGuard(makeQuotaSql());
  const now = Date.parse("2026-12-14T12:00:00.000Z");
  for (let index = 0; index < 800; index += 1) {
    assert.equal(guard.reserveFrames(1_000, now), true);
  }
  assert.equal(guard.reserveFrames(1_000, now), false);
  assert.equal(guard.status(now).requestUnitsReserved, 40_000);
  assert.equal(guard.status(now).exhausted, true);
  assert.equal(guard.reserveFrames(1_000, Date.parse("2026-12-15T00:00:00.000Z")), true);
});

test("Spot daily quota guard splits active-time reservations at UTC midnight", () => {
  const guard = new SpotDailyQuotaGuard(makeQuotaSql());
  const now = Date.parse("2026-12-14T23:58:00.000Z");
  const first = guard.reserveActiveWindow(now);
  assert.equal(first.ok, true);
  assert.equal(first.reservedMs, 120_000);
  assert.equal(first.untilMs, Date.parse("2026-12-15T00:00:00.000Z"));
  const second = guard.reserveActiveWindow(first.untilMs);
  assert.equal(second.ok, true);
  assert.equal(second.reservedMs, SPOT_DAILY_QUOTA_POLICY.activeReservationWindowMs);
  assert.equal(guard.status(now).dayUtc, "2026-12-14");
  assert.equal(guard.status(second.untilMs).dayUtc, "2026-12-15");
});

test("Binance Spot upstream is inert when source approval is missing", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {
    BINANCE_SPOT_SOURCE_APPROVED: "false",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "false",
  });
  const response = await upstream.fetch(new Request("https://internal/internal/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbols: ["BTCUSDT"] }),
  }));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "spot_source_terms_or_zero_cost_billing_not_verified" });
  assert.equal(upstream.running, false);
  assert.equal(upstream.socket, null);
});


test("Binance Spot upstream fails closed when persistent quota storage is unavailable", async () => {
  const ctx = makeContext();
  delete ctx.storage.sql;
  const upstream = new BinanceSpotUpstream(ctx, {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    DB: {
      prepare: () => ({
        first: async () => ({ enabled: 1 }),
        bind: () => ({ first: async () => ({
          canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
          symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
        }) }),
      }),
    },
  }, async () => new Response(JSON.stringify({ accepted: true })));
  const result = await upstream.start(["BTCUSDT"]);
  assert.deepEqual(result, { ok: false, status: 503, error: "spot_daily_quota_guard_unavailable" });
  assert.equal(upstream.running, false);
});

test("Binance Spot upstream refuses activation without verified zero-cost billing", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "false",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    DB: { prepare: () => ({ first: async () => ({ enabled: 1 }) }) },
    SPOT_HUB: {},
  });
  const result = await upstream.start(["BTCUSDT"]);
  assert.deepEqual(result, { ok: false, status: 409, error: "spot_source_terms_or_zero_cost_billing_not_verified" });
  assert.equal(upstream.running, false);
});

test("Binance Spot upstream refuses to start while D1 control is OFF", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    DB: { prepare: () => ({ first: async () => ({ enabled: 0 }) }) },
    SPOT_HUB: {},
  });
  const result = await upstream.start(["BTCUSDT"]);
  assert.deepEqual(result, { ok: false, status: 409, error: "spot_market_data_disabled" });
  assert.equal(upstream.running, false);
});

test("Binance Spot upstream rejects symbols outside the explicit allow-list", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    DB: { prepare: () => ({ first: async () => ({ enabled: 1 }) }) },
    SPOT_HUB: {},
  });
  const result = await upstream.start(["ETHUSDT"]);
  assert.deepEqual(result, { ok: false, status: 403, error: "spot_symbol_not_allowlisted" });
  assert.equal(upstream.running, false);
});

test("Binance Spot upstream health reports a stopped state without opening a socket", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  const response = await upstream.fetch(new Request("https://internal/internal/health"));
  assert.equal(response.status, 200);
  const health = await response.json();
  assert.equal(health.status, "stopped");
  assert.equal(health.connected, false);
  assert.equal(health.metrics.lastEventAgeMs, null);
});

test("Binance Spot upstream health reports receive-time age without mutating source metrics", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  const observedAt = Date.now();
  upstream.metrics.lastEventAtMs = observedAt - 500;
  const response = await upstream.fetch(new Request("https://internal/internal/health"));
  const health = await response.json();
  assert.ok(health.metrics.lastEventAgeMs >= 500);
  assert.ok(health.metrics.lastEventAgeMs < 2_000);
  assert.equal(upstream.metrics.lastEventAtMs, observedAt - 500);
  assert.equal("lastEventAgeMs" in upstream.metrics, false);
});

test("upstream event queue enforces its hard pending-event cap", () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  let closeCode = null;
  upstream.pendingEvents = 256;
  const accepted = upstream.enqueueMessage("{}", {
    close(code) { closeCode = code; },
  });
  assert.equal(accepted, false);
  assert.equal(closeCode, 1013);
  assert.equal(upstream.pendingEvents, 256);
  assert.equal(upstream.metrics.upstreamErrors, 1);
});


test("queued frames from a replaced upstream socket are discarded before processing", async () => {
  const pending = [];
  const ctx = {
    storage: { async setAlarm() {}, async deleteAlarm() {} },
    waitUntil(promise) { pending.push(promise); },
  };
  const upstream = new BinanceSpotUpstream(ctx, {});
  const oldSocket = { readyState: 1 };
  const newSocket = { readyState: 1 };
  upstream.running = true;
  upstream.socket = oldSocket;
  let releaseQueue;
  upstream.eventQueue = new Promise(resolve => { releaseQueue = resolve; });
  const reserveFrames = async () => true;
  upstream.accountDailyQuotaGuard = { reserveFrames };
  let ingested = 0;
  upstream.ingestEnvelope = async () => { ingested += 1; return new Response(JSON.stringify({ accepted: true })); };

  const accepted = upstream.enqueueMessage(JSON.stringify({
    e: "aggTrade", s: "BTCUSDT", a: "10", f: "10", l: "10",
    p: "100", q: "1", T: 1_797_076_850_000, m: false,
  }), oldSocket);
  assert.equal(accepted, true);
  upstream.socket = newSocket;
  releaseQueue();
  await Promise.all(pending);

  assert.equal(ingested, 0);
  assert.equal(upstream.pendingEvents, 0);
});


test("a socket replaced during asynchronous quota reservation cannot publish its queued frame", async () => {
  const pending = [];
  const ctx = {
    storage: { async setAlarm() {}, async deleteAlarm() {} },
    waitUntil(promise) { pending.push(promise); },
  };
  const upstream = new BinanceSpotUpstream(ctx, {});
  const oldSocket = { readyState: 1 };
  const newSocket = { readyState: 1 };
  upstream.running = true;
  upstream.socket = oldSocket;
  upstream.accountActiveQuotaReservedUntilMs = Date.now() + 60_000;
  upstream.activeQuotaReservedUntilMs = Date.now() + 60_000;
  let releaseReservation;
  let reservationStarted;
  const started = new Promise(resolve => { reservationStarted = resolve; });
  upstream.accountDailyQuotaGuard = {
    reserveFrames: () => {
      reservationStarted();
      return new Promise(resolve => { releaseReservation = resolve; });
    },
  };
  let ingested = 0;
  upstream.ingestEnvelope = async () => {
    ingested += 1;
    return new Response(JSON.stringify({ accepted: true }));
  };

  upstream.enqueueMessage(JSON.stringify({
    e: "aggTrade", s: "BTCUSDT", a: "10", f: "10", l: "10",
    p: "100", q: "1", T: 1_797_076_850_000, m: false,
  }), oldSocket);
  await started;
  upstream.socket = newSocket;
  releaseReservation(true);
  await Promise.all(pending);

  assert.equal(ingested, 0);
  assert.equal(upstream.pendingEvents, 0);
});


test("an old depth-sync failure cannot close the replacement upstream socket", async () => {
  const pending = [];
  const ctx = {
    storage: { async setAlarm() {}, async deleteAlarm() {} },
    waitUntil(promise) { pending.push(promise); },
  };
  const upstream = new BinanceSpotUpstream(ctx, {});
  let newSocketCloseCount = 0;
  const oldSocket = { readyState: 1, close() {} };
  const newSocket = { readyState: 1, close() { newSocketCloseCount += 1; } };
  upstream.running = true;
  upstream.socket = oldSocket;
  upstream.symbols = ["BTCUSDT"];
  upstream.depthStates.set("BTCUSDT", {
    status: "syncing", buffer: [], book: null, snapshot: null,
    snapshotRetryAfterMs: 0, syncPromise: null,
    sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
  });
  upstream.accountDailyQuotaGuard = {
    reserveRequestUnits: async () => {
      upstream.socket = newSocket;
      throw new Error("late old-session snapshot failure");
    },
  };

  await upstream.handleDepthFrame(JSON.stringify({
    e: "depthUpdate", E: 1_797_076_850_000, s: "BTCUSDT",
    U: 100, u: 101, b: [["99", "1"]], a: [["101", "2"]],
  }), "BTCUSDT", oldSocket);
  await Promise.all(pending);

  assert.equal(newSocketCloseCount, 0);
  assert.equal(upstream.socket, newSocket);
});

test("upstream event queue serializes frame processing and releases capacity", async () => {
  const pending = [];
  const ctx = {
    storage: { async setAlarm() {}, async deleteAlarm() {} },
    waitUntil(promise) { pending.push(promise); },
  };
  const upstream = new BinanceSpotUpstream(ctx, {});
  const order = [];
  upstream.handleMessage = async value => {
    order.push("start:" + value);
    await Promise.resolve();
    order.push("end:" + value);
  };
  assert.equal(upstream.enqueueMessage("one"), true);
  assert.equal(upstream.enqueueMessage("two"), true);
  await Promise.all(pending);
  assert.deepEqual(order, ["start:one", "end:one", "start:two", "end:two"]);
  assert.equal(upstream.pendingEvents, 0);
});

test("crossed depth updates are counted as invalid book state, not sequence gaps", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  upstream.running = true;
  upstream.symbols = ["BTCUSDT"];
  upstream.depthStates.set("BTCUSDT", {
    status: "ready",
    buffer: [],
    book: {
      status: "ready", symbol: "BTCUSDT", updateId: 100,
      bids: [["100", "1"]], asks: [["101", "1"]], partialDepth: true,
    },
    snapshot: null,
    snapshotRetryAfterMs: 0,
    syncPromise: null,
    sequenceGaps: 0,
    invalidBookStates: 0,
    duplicateOrReplayFrames: 0,
    outOfOrderFrames: 0,
  });
  upstream.synchronizeDepth = async () => {};
  await upstream.handleDepthFrame(JSON.stringify({
    e: "depthUpdate", E: 1_800_000_000_000, s: "BTCUSDT",
    U: 101, u: 101, b: [["101", "1"]], a: [],
  }), "BTCUSDT");
  const state = upstream.depthStates.get("BTCUSDT");
  assert.equal(state.status, "syncing");
  assert.equal(state.sequenceGaps, 0);
  assert.equal(state.invalidBookStates, 1);
  const health = await (await upstream.fetch(new Request("https://internal/internal/health"))).json();
  assert.equal(health.depthIntegrity.BTCUSDT.sequenceGaps, 0);
  assert.equal(health.depthIntegrity.BTCUSDT.invalidBookStates, 1);
});

test("live depth synchronization publishes an initial snapshot and recovers sequence gaps", async () => {
  const tasks = [];
  const published = [];
  const ctx = {
    storage: { async setAlarm() {}, async deleteAlarm() {} },
    waitUntil(promise) { tasks.push(promise); },
  };
  const identity = {
    provider: "binance_spot", dataset: "SPOT", marketType: "spot",
    symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  };
  const upstream = new BinanceSpotUpstream(ctx, {
    SPOT_HUB: {
      idFromName() { return "spot-hub"; },
      get() { return { fetch: async (_url, init) => {
        published.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ accepted: true }), { status: 200 });
      } }; },
    },
  }, async envelope => {
    published.push(envelope);
    return new Response(JSON.stringify({ accepted: true }), { status: 200 });
  });
  allowDepthSnapshotRequestBudget(upstream);
  upstream.symbols = ["BTCUSDT"];
  upstream.upstreamSessionId = "depth-sync-test-session";
  upstream.identities.set("BTCUSDT", identity);

  let snapshotId = 100;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    lastUpdateId: snapshotId,
    bids: [["100", "1"], ["99", "2"]],
    asks: [["101", "1"], ["102", "2"]],
  }), { status: 200, headers: { "content-type": "application/json" } });

  const frame = (first, final, quantity = "3") => JSON.stringify({
    stream: "btcusdt@depth@100ms",
    data: {
      e: "depthUpdate", E: 1_800_000_000_000, s: "BTCUSDT",
      U: first, u: final, b: [["100", quantity]], a: [],
    },
  });

  try {
    await upstream.handleDepthFrame(frame(101, 101), "BTCUSDT");
    await Promise.all([...tasks]);
    const state = upstream.depthStates.get("BTCUSDT");
    assert.equal(state.status, "ready");
    assert.equal(state.book.updateId, 101);
    assert.equal(published.length, 2);
    assert.equal(published[0].event.type, "depth_update");
    assert.equal(published[0].event.snapshot, true);
    assert.equal(published[0].event.finalUpdateId, 101);
    assert.deepEqual(published[0].event.feedIntegrity, {
      upstreamSessionId: upstream.upstreamSessionId,
      sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
    });
    assert.equal(published[1].event.type, "book_ticker");
    assert.equal(published[1].event.source, "depth_book_derived");
    assert.equal(published[1].event.bidQuantity, "3");

    snapshotId = 102;
    await upstream.handleDepthFrame(frame(103, 103), "BTCUSDT");
    await Promise.all([...tasks]);
    assert.equal(state.status, "ready");
    assert.equal(state.book.updateId, 103);
    assert.deepEqual(published.slice(-2).map(item => item.event.type), ["depth_update", "book_ticker"]);
    assert.equal(published.at(-2).event.finalUpdateId, 103);
    assert.equal(published.at(-1).event.source, "depth_book_derived");
    assert.equal(published.filter(item => item.event.type === "book_ticker").length, 2);

    await upstream.handleDepthFrame(frame(104, 104, "4"), "BTCUSDT");
    await Promise.all([...tasks]);
    assert.equal(state.book.updateId, 104);
    assert.deepEqual(published.slice(-2).map(item => item.event.type), ["depth_update", "book_ticker"]);
    assert.equal(published.at(-1).event.bidQuantity, "4");
    assert.equal(published.filter(item => item.event.type === "book_ticker").length, 3);

    const publishedBeforeStaleFrames = published.length;
    await upstream.handleDepthFrame(frame(104, 104, "99"), "BTCUSDT");
    await upstream.handleDepthFrame(frame(103, 103, "88"), "BTCUSDT");
    assert.equal(published.length, publishedBeforeStaleFrames,
      "duplicate and out-of-order frames must not republish an unchanged depth snapshot");
    const health = await (await upstream.fetch(new Request("https://internal/internal/health"))).json();
    assert.deepEqual(health.depthIntegrity.BTCUSDT, {
      status: "ready", lastUpdateId: 104, sequenceGaps: 1, invalidBookStates: 0,
      duplicateOrReplayFrames: 1, outOfOrderFrames: 1,
    });

    await upstream.handleDepthFrame(frame(105, 105, "5"), "BTCUSDT");
    await Promise.all([...tasks]);
    assert.deepEqual(published.at(-2).event.feedIntegrity, {
      upstreamSessionId: upstream.upstreamSessionId,
      sequenceGaps: state.sequenceGaps,
      duplicateOrReplayFrames: state.duplicateOrReplayFrames,
      outOfOrderFrames: state.outOfOrderFrames,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("drops duplicate and out-of-order frames while the initial depth snapshot is pending", async () => {
  const tasks = [];
  const published = [];
  const ctx = {
    storage: { async setAlarm() {}, async deleteAlarm() {} },
    waitUntil(promise) { tasks.push(promise); },
  };
  const identity = {
    provider: "binance_spot", dataset: "SPOT", marketType: "spot",
    symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  };
  const upstream = new BinanceSpotUpstream(ctx, {}, async envelope => {
    published.push(envelope);
    return new Response(JSON.stringify({ accepted: true }), { status: 200 });
  });
  allowDepthSnapshotRequestBudget(upstream);
  upstream.symbols = ["BTCUSDT"];
  upstream.identities.set("BTCUSDT", identity);

  let releaseSnapshot;
  let markFetchStarted;
  const fetchStarted = new Promise(resolve => { markFetchStarted = resolve; });
  const snapshotResponse = new Promise(resolve => { releaseSnapshot = resolve; });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    markFetchStarted();
    return snapshotResponse;
  };
  const frame = (first, final) => JSON.stringify({
    stream: "btcusdt@depth@100ms",
    data: {
      e: "depthUpdate", E: 1_800_000_000_000, s: "BTCUSDT",
      U: first, u: final, b: [["100", "3"]], a: [],
    },
  });

  try {
    await upstream.handleDepthFrame(frame(101, 101), "BTCUSDT");
    await fetchStarted;
    const state = upstream.depthStates.get("BTCUSDT");
    await upstream.handleDepthFrame(frame(101, 101), "BTCUSDT");
    await upstream.handleDepthFrame(frame(100, 100), "BTCUSDT");
    assert.equal(state.buffer.length, 1, "replayed frames must not consume sync buffer capacity");
    assert.equal(state.duplicateOrReplayFrames, 1);
    assert.equal(state.outOfOrderFrames, 1);

    releaseSnapshot(new Response(JSON.stringify({
      lastUpdateId: 100,
      bids: [["100", "1"]],
      asks: [["101", "1"]],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    await Promise.all([...tasks]);
    assert.equal(state.status, "ready");
    assert.equal(state.book.updateId, 101);
    assert.equal(state.buffer.length, 0);
    assert.equal(published.length, 2, "only the synchronized depth snapshot and its derived top-of-book are published");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("successful upstream start persists minimal restart configuration", async () => {
  const stored = new Map();
  const identity = {
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
    symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
  };
  const env = {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    DB: {
      prepare(sql) {
        return {
          bind() { return this; },
          async first() {
            if (sql.includes("spot_market_data_control")) return { enabled: 1 };
            return identity;
          },
        };
      },
    },
  };
  const upstream = new BinanceSpotUpstream(makeContext(stored), env, async () => new Response(JSON.stringify({ accepted: true })));
  upstream.restartBlocked = true;
  upstream.connect = async () => true;
  const result = await upstream.start(["BTCUSDT"]);
  assert.deepEqual(result, { ok: true });
  assert.equal(upstream.restartBlocked, false);
  assert.deepEqual(stored.get("binanceSpotUpstreamConfig"), { enabled: true, symbols: ["BTCUSDT"] });
});

test("ALL_TRADING_SPOT starts only a mapped selected symbol without enabling multi-pair WSS", async () => {
  const stored = new Map();
  const identity = {
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
    symbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT",
  };
  const env = {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
    DB: {
      prepare(sql) {
        return {
          bind() { return this; },
          async first() {
            if (sql.includes("spot_market_data_control")) return { enabled: 1 };
            return identity;
          },
        };
      },
    },
  };
  const upstream = new BinanceSpotUpstream(makeContext(stored), env,
    async () => new Response(JSON.stringify({ accepted: true })));
  upstream.connect = async () => true;
  const result = await upstream.start(["ETHUSDT"]);
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(upstream.symbols, ["ETHUSDT"]);
  assert.deepEqual(stored.get("binanceSpotUpstreamConfig"), { enabled: true, symbols: ["ETHUSDT"] });
});

test("failed Binance WebSocket handshake persists manual-stop latch and clears stale config", async () => {
  const stored = new Map([["binanceSpotUpstreamConfig", { enabled: true, symbols: ["BTCUSDT"] }]]);
  const env = {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    DB: {
      prepare(sql) {
        return {
          bind() { return this; },
          async first() {
            if (sql.includes("SELECT enabled")) return { enabled: 1 };
            return {
              canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
              symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
            };
          },
        };
      },
    },
  };
  const upstream = new BinanceSpotUpstream(
    makeContext(stored), env, async () => new Response(JSON.stringify({ accepted: true })),
  );
  upstream.connect = async () => false;
  const result = await upstream.start(["BTCUSDT"]);
  assert.deepEqual(result, { ok: false, status: 502, error: "binance_spot_websocket_handshake_failed" });
  assert.equal(upstream.running, false);
  assert.equal(upstream.restartBlocked, true);
  assert.equal(stored.get("binanceSpotManualRestartRequired")?.required, true);
  assert.equal(stored.has("binanceSpotUpstreamConfig"), false);
  assert.equal(stored.has("alarm"), false);
});

test("upstream alarm does not reconnect when quota latch persistence failed in this instance", async () => {
  const ctx = makeContext();
  ctx.storage.put = async () => { throw new Error("storage unavailable"); };
  const upstream = new BinanceSpotUpstream(ctx, {});
  upstream.running = true;
  upstream.socket = { readyState: 3 };
  upstream.stop = async () => { upstream.running = false; upstream.socket = null; upstream.symbols = []; return true; };
  await upstream.stopForQuotaBudget("quota_test");
  assert.equal(upstream.restartBlocked, true);
  let startCalls = 0;
  upstream.start = async () => { startCalls += 1; return { ok: true }; };
  await upstream.alarm();
  assert.equal(startCalls, 0);
});

test("upstream alarm fails closed when persistent restart-latch state cannot be read", async () => {
  const ctx = makeContext();
  ctx.storage.get = async () => { throw new Error("storage unavailable"); };
  const upstream = new BinanceSpotUpstream(ctx, {});
  let startCalls = 0;
  upstream.start = async () => { startCalls += 1; return { ok: true }; };
  await upstream.alarm();
  assert.equal(startCalls, 0);
  assert.equal(upstream.metrics.lastError, "spot_restart_latch_read_failed");
});

test("upstream alarm retries failed socket cleanup before honoring a daily quota stop latch", async () => {
  const stored = new Map([
    ["binanceSpotManualRestartRequired", { required: true, reason: "quota", stoppedAtMs: 1 }],
  ]);
  const upstream = new BinanceSpotUpstream(makeContext(stored), {});
  upstream.socket = { readyState: 1 };
  upstream.symbols = ["BTCUSDT"];
  let cleanupCalls = 0;
  upstream.stop = async () => {
    cleanupCalls += 1;
    upstream.socket = null;
    upstream.symbols = [];
    return true;
  };
  let startCalls = 0;
  upstream.start = async () => { startCalls += 1; return { ok: true }; };
  await upstream.alarm();
  assert.equal(cleanupCalls, 1);
  assert.equal(startCalls, 0);
});

test("upstream alarm restores a previously enabled symbol set after DO restart", async () => {
  const stored = new Map([["binanceSpotUpstreamConfig", { enabled: true, symbols: ["BTCUSDT"] }]]);
  const upstream = new BinanceSpotUpstream(makeContext(stored), {});
  let restored = null;
  upstream.start = async symbols => { restored = symbols; return { ok: true }; };
  await upstream.alarm();
  assert.deepEqual(restored, ["BTCUSDT"]);
});

test("upstream enforces one high-frequency symbol per free-tier stream instance", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  const response = await upstream.fetch(new Request("https://internal/internal/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbols: ["BTCUSDT", "ETHUSDT"] }),
  }));
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "invalid_spot_symbol_set" });
});

test("upstream accepts the latest measured four-stream live frame rate", () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  upstream.running = true;
  upstream.messageWindowStartMs = Date.now();
  upstream.messageWindowCount = 17_795;
  upstream.enqueueMessage = () => true;
  const socket = { readyState: 1, close() { assert.fail("measured live traffic must not close the socket"); } };
  upstream.socket = socket;
  const accepted = upstream.acceptIncomingMessage("{}", socket);
  assert.equal(accepted, true);
  assert.equal(upstream.messageWindowCount, 17_796);
});

test("upstream stops when the persistent daily request reservation is exhausted", async () => {
  const ctx = makeContext();
  const tasks = [];
  ctx.waitUntil = promise => tasks.push(promise);
  const upstream = new BinanceSpotUpstream(ctx, {});
  upstream.running = true;
  upstream.socket = { readyState: 1, close() {} };
  upstream.framesRemainingInQuotaReservation = 0;
  upstream.dailyQuotaGuard.reserveFrames = () => false;
  let stopped = false;
  upstream.stopForQuotaBudget = async reason => {
    stopped = reason === "spot_daily_request_budget_exhausted";
    return true;
  };
  assert.equal(upstream.acceptIncomingMessage("{}", upstream.socket), false);
  await Promise.all(tasks);
  assert.equal(stopped, true);
  assert.equal(upstream.metrics.lastError, "spot_daily_request_budget_exhausted");
});

test("quota stop preserves disabled restart config if latch write and config deletion fail", async () => {
  const stored = new Map([
    ["binanceSpotUpstreamConfig", { enabled: true, symbols: ["BTCUSDT"] }],
  ]);
  const ctx = makeContext(stored);
  const originalPut = ctx.storage.put;
  const originalDelete = ctx.storage.delete;
  ctx.storage.put = async (key, value) => {
    if (key === "binanceSpotManualRestartRequired") throw new Error("latch storage unavailable");
    return originalPut(key, value);
  };
  ctx.storage.delete = async key => {
    if (key === "binanceSpotUpstreamConfig") throw new Error("config delete unavailable");
    return originalDelete(key);
  };

  const upstream = new BinanceSpotUpstream(ctx, {});
  const stopped = await upstream.stopForQuotaBudget("daily_budget_exhausted");
  assert.equal(stopped, false);
  assert.deepEqual(stored.get("binanceSpotUpstreamConfig"), { enabled: false, symbols: [] });
  assert.equal(upstream.metrics.lastError, "spot_quota_stop_cleanup_unconfirmed");

  // Simulate object eviction/reconstruction: the in-memory restartBlocked flag
  // is gone, so the durable disabled config must independently prevent restart.
  const reconstructed = new BinanceSpotUpstream(ctx, {});
  let startCalls = 0;
  reconstructed.start = async () => { startCalls += 1; return { ok: true }; };
  await reconstructed.alarm();
  assert.equal(startCalls, 0);
});

test("upstream latches per-instrument frame safety stops until explicit restart", async () => {
  const stored = new Map();
  const tasks = [];
  const ctx = makeContext(stored);
  ctx.waitUntil = promise => tasks.push(promise);
  const upstream = new BinanceSpotUpstream(ctx, {});
  upstream.running = true;
  upstream.messageWindowStartMs = Date.now();
  upstream.messageWindowCount = 36_000;
  let stopped = false;
  let closeCode = null;
  const socket = { readyState: 1, close(code) { closeCode = code; } };
  upstream.socket = socket;
  upstream.stop = async () => { stopped = true; upstream.running = false; return true; };
  const accepted = upstream.acceptIncomingMessage("{}", socket);
  await Promise.all(tasks);
  assert.equal(accepted, false);
  assert.equal(stopped, true);
  assert.equal(closeCode, 1013);
  assert.equal(stored.get("binanceSpotManualRestartRequired")?.required, true);
  assert.equal(stored.get("binanceSpotManualRestartRequired")?.reason, "upstream_per_instrument_frame_safety_cap");
  assert.equal(upstream.metrics.lastError, "upstream_per_instrument_frame_safety_cap");
});


test("depth synchronization reuses an ahead-of-stream snapshot until a later event bridges it", async () => {
  const tasks = [];
  const published = [];
  const ctx = {
    storage: { async setAlarm() {}, async deleteAlarm() {} },
    waitUntil(promise) { tasks.push(promise); },
  };
  const identity = {
    provider: "binance_spot", dataset: "SPOT", marketType: "spot",
    symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  };
  const upstream = new BinanceSpotUpstream(ctx, {}, async envelope => {
    published.push(envelope);
    return new Response(JSON.stringify({ accepted: true }), { status: 200 });
  });
  allowDepthSnapshotRequestBudget(upstream);
  upstream.symbols = ["BTCUSDT"];
  upstream.identities.set("BTCUSDT", identity);

  let snapshotRequests = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    snapshotRequests += 1;
    return new Response(JSON.stringify({
      lastUpdateId: 105,
      bids: [["100", "1"]],
      asks: [["101", "1"]],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const frame = (first, final) => JSON.stringify({
    stream: "btcusdt@depth@100ms",
    data: {
      e: "depthUpdate", E: 1_800_000_000_000, s: "BTCUSDT",
      U: first, u: final, b: [["100", String(final)]], a: [],
    },
  });

  try {
    await upstream.handleDepthFrame(frame(101, 101), "BTCUSDT");
    await Promise.all([...tasks]);
    const state = upstream.depthStates.get("BTCUSDT");
    assert.equal(state.status, "syncing");
    assert.equal(state.snapshot.lastUpdateId, 105);
    assert.equal(snapshotRequests, 1);
    assert.equal(published.length, 0);

    await upstream.handleDepthFrame(frame(106, 106), "BTCUSDT");
    await Promise.all([...tasks]);
    assert.equal(state.status, "ready");
    assert.equal(state.book.updateId, 106);
    assert.equal(snapshotRequests, 1);
    assert.equal(published.length, 2);
    assert.equal(published[0].event.type, "depth_update");
    assert.equal(published[0].event.finalUpdateId, 106);
    assert.equal(published[1].event.type, "book_ticker");
    assert.equal(published[1].event.source, "depth_book_derived");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Binance Spot upstream subscribes to the real order-flow stream set", () => {
  assert.deepEqual(buildBinanceSpotStreams(["BTCUSDT"]), [
    "btcusdt@aggTrade",
    "btcusdt@kline_1m",
    "btcusdt@depth@100ms",
  ]);
  assert.throws(() => buildBinanceSpotStreams([]), /invalid_spot_symbol_set/);
  assert.throws(() => buildBinanceSpotStreams(["BTCUSDT", "ETHUSDT"]), /invalid_spot_symbol_set/);
  assert.throws(() => buildBinanceSpotStreams(["bad symbol"]), /invalid_spot_symbol_set/);
});


test("switching the selected pair stops the previous upstream before starting only the new pair", async () => {
  const stored = new Map();
  const ctx = makeContext(stored);
  const env = {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT,ETHUSDT",
    DB: {
      prepare(sql) {
        return {
          args: [],
          bind(...args) { this.args = args; return this; },
          async first() {
            if (sql.includes("spot_market_data_control")) return { enabled: 1 };
            const symbol = this.args[0];
            const assets = symbol === "ETHUSDT"
              ? { baseAsset: "ETH", quoteAsset: "USDT" }
              : { baseAsset: "BTC", quoteAsset: "USDT" };
            return {
              canonicalInstrumentId: symbol === "ETHUSDT"
                ? "223e4567-e89b-42d3-a456-426614174000"
                : "123e4567-e89b-42d3-a456-426614174000",
              symbol,
              ...assets,
            };
          },
        };
      },
    },
  };
  const upstream = new BinanceSpotUpstream(ctx, env, async () =>
    new Response(JSON.stringify({ accepted: true }), { status: 200 }),
  );
  upstream.running = true;
  upstream.socket = { readyState: 1, close() {} };
  upstream.symbols = ["BTCUSDT"];
  upstream.identities.set("BTCUSDT", {
    provider: "binance_spot", dataset: "SPOT", marketType: "spot",
    symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  });

  const stopped = [];
  const connected = [];
  upstream.stop = async () => {
    stopped.push([...upstream.symbols]);
    upstream.running = false;
    upstream.socket = null;
    upstream.symbols = [];
    upstream.identities.clear();
    return true;
  };
  upstream.connect = async () => {
    connected.push([...upstream.symbols]);
    return true;
  };

  const result = await upstream.start(["ETHUSDT"]);
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(stopped, [["BTCUSDT"]]);
  assert.deepEqual(connected, [["ETHUSDT"]]);
  assert.deepEqual(upstream.symbols, ["ETHUSDT"]);
  assert.deepEqual(stored.get("binanceSpotUpstreamConfig"), {
    enabled: true,
    symbols: ["ETHUSDT"],
  });
});


test("upstream refuses to replace a running instance when previous stop is unconfirmed", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  upstream.running = true;
  upstream.stop = async () => false;
  let connectCalled = false;
  upstream.connect = async () => { connectCalled = true; return true; };

  const result = await upstream.start(["BTCUSDT"]);
  assert.deepEqual(result, {
    ok: false,
    status: 503,
    error: "spot_upstream_previous_instance_stop_unconfirmed",
  });
  assert.equal(connectCalled, false);
});

test("Binance Spot upstream stop confirms cleanup and reports close failures", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(new Map([
    ["binanceSpotUpstreamConfig", { enabled: true, symbols: ["BTCUSDT"] }],
    ["alarm", Date.now() + 10_000],
  ])), {});
  let closeCalls = 0;
  upstream.running = true;
  upstream.symbols = ["BTCUSDT"];
  const listeners = new Map();
  upstream.socket = {
    readyState: 1,
    addEventListener(type, listener) { listeners.set(type, listener); },
    close() {
      closeCalls += 1;
      this.readyState = 3;
      queueMicrotask(() => listeners.get("close")?.());
    },
  };
  assert.equal(await upstream.stop(), true);
  assert.equal(closeCalls, 1);
  assert.equal(upstream.running, false);
  assert.equal(upstream.socket, null);
  assert.deepEqual(upstream.symbols, []);

  const failingContext = makeContext();
  failingContext.storage.delete = async () => { throw new Error("storage cleanup failed"); };
  const failing = new BinanceSpotUpstream(failingContext, {});
  failing.running = true;
  assert.equal(await failing.stop(), false);
});


test("internal stop endpoint does not report success when cleanup or socket close fails", async () => {
  const failingStorage = makeContext(new Map([
    ["binanceSpotUpstreamConfig", { enabled: true, symbols: ["BTCUSDT"] }],
    ["alarm", Date.now() + 10_000],
  ]));
  failingStorage.storage.delete = async () => { throw new Error("storage cleanup failed"); };
  const cleanupFailure = new BinanceSpotUpstream(failingStorage, {});
  cleanupFailure.running = true;
  cleanupFailure.symbols = ["BTCUSDT"];
  cleanupFailure.socket = { readyState: 1, close() {} };
  const cleanupResponse = await cleanupFailure.fetch(new Request("https://internal/internal/stop", { method: "POST" }));
  assert.equal(cleanupResponse.status, 503);
  assert.deepEqual(await cleanupResponse.json(), { status: "stop_unconfirmed", confirmed: false });

  const closeFailure = new BinanceSpotUpstream(makeContext(), {});
  closeFailure.running = true;
  closeFailure.symbols = ["BTCUSDT"];
  closeFailure.socket = { readyState: 1, close() { throw new Error("socket close rejected"); } };
  const closeResponse = await closeFailure.fetch(new Request("https://internal/internal/stop", { method: "POST" }));
  assert.equal(closeResponse.status, 503);
  assert.deepEqual(await closeResponse.json(), { status: "stop_unconfirmed", confirmed: false });
});


test("upstream stops and rejects activation when restart state cannot persist", async () => {
  const ctx = makeContext();
  ctx.storage.put = async () => { throw new Error("storage write failed"); };
  const env = {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    DB: {
      prepare(sql) {
        return {
          bind() { return this; },
          async first() {
            if (sql.includes("spot_market_data_control")) return { enabled: 1 };
            return {
              canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
              symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
            };
          },
        };
      },
    },
  };
  const upstream = new BinanceSpotUpstream(ctx, env, async () =>
    new Response(JSON.stringify({ accepted: true }), { status: 200 }),
  );
  upstream.connect = async () => true;
  const result = await upstream.start(["BTCUSDT"]);
  assert.deepEqual(result, { ok: false, status: 503, error: "spot_upstream_persistence_and_cleanup_failed" });
  assert.equal(upstream.running, false);
  assert.equal(upstream.socket, null);
  assert.deepEqual(upstream.symbols, []);
});


test("upstream rolls back an opened socket when connection setup fails", async () => {
  const ctx = makeContext();
  ctx.storage.setAlarm = async () => { throw new Error("alarm persistence failed"); };
  const env = {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    DB: {
      prepare(sql) {
        return {
          bind() { return this; },
          async first() {
            if (sql.includes("spot_market_data_control")) return { enabled: 1 };
            return {
              canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
              symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
            };
          },
        };
      },
    },
  };
  const upstream = new BinanceSpotUpstream(ctx, env, async () =>
    new Response(JSON.stringify({ accepted: true }), { status: 200 }),
  );
  let closeCalls = 0;
  upstream.connect = async () => {
    upstream.socket = { readyState: 1, close() { closeCalls += 1; this.readyState = 3; } };
    throw new Error("alarm persistence failed after websocket handshake");
  };
  const result = await upstream.start(["BTCUSDT"]);
  assert.deepEqual(result, { ok: false, status: 503, error: "spot_upstream_connect_setup_failed" });
  assert.equal(closeCalls, 1);
  assert.equal(upstream.running, false);
  assert.equal(upstream.socket, null);
});

test("upstream stop does not claim confirmation and schedules cleanup retry while the WebSocket remains open", async () => {
  const storageValues = new Map();
  const upstream = new BinanceSpotUpstream(makeContext(storageValues), {});
  const socket = {
    readyState: 1,
    close() { this.readyState = 2; },
    addEventListener() {},
  };
  upstream.running = true;
  upstream.socket = socket;
  upstream.symbols = ["BTCUSDT"];
  const confirmed = await upstream.stop();
  assert.equal(confirmed, false);
  assert.equal(upstream.socket, socket);
  assert.equal(upstream.running, false);
  assert.deepEqual(upstream.symbols, ["BTCUSDT"]);
  assert.ok(storageValues.get("alarm") > Date.now(), "an alarm must retry closing the retained socket");
});

test("upstream stop blocks stale persisted config from restarting after storage deletion fails", async () => {
  const storageValues = new Map([["binanceSpotUpstreamConfig", { enabled: true, symbols: ["BTCUSDT"] }]]);
  const ctx = makeContext(storageValues);
  const originalDelete = ctx.storage.delete.bind(ctx.storage);
  ctx.storage.delete = async key => {
    if (key === "binanceSpotUpstreamConfig") throw new Error("storage unavailable");
    return originalDelete(key);
  };
  const upstream = new BinanceSpotUpstream(ctx, {});
  upstream.running = true;
  upstream.symbols = ["BTCUSDT"];
  upstream.socket = null;
  assert.equal(await upstream.stop(), false);
  assert.equal(upstream.restartBlocked, true);
  assert.deepEqual(storageValues.get("binanceSpotUpstreamConfig"), { enabled: true, symbols: ["BTCUSDT"] });

  let connectCalls = 0;
  upstream.connect = async () => { connectCalls += 1; return true; };
  await upstream.alarm();
  assert.equal(connectCalls, 0, "alarm must not restart a stale persisted config after stop");
  assert.equal(upstream.running, false);
});

test("upstream stop persists restart latch across Durable Object re-instantiation", async () => {
  const storageValues = new Map([["binanceSpotUpstreamConfig", { enabled: true, symbols: ["BTCUSDT"] }]]);
  const ctx = makeContext(storageValues);
  const first = new BinanceSpotUpstream(ctx, {});
  first.running = true;
  first.symbols = ["BTCUSDT"];
  assert.equal(await first.stop(), true);
  assert.equal(storageValues.get("binanceSpotManualRestartRequired")?.required, true);

  const rehydrated = new BinanceSpotUpstream(ctx, {});
  let connectCalls = 0;
  rehydrated.connect = async () => { connectCalls += 1; return true; };
  await rehydrated.alarm();
  assert.equal(connectCalls, 0, "persisted stop latch must survive object re-instantiation");
  assert.equal(rehydrated.running, false);
});

test("upstream stop retains disabled config fallback when durable restart latch write fails", async () => {
  const storageValues = new Map([["binanceSpotUpstreamConfig", { enabled: true, symbols: ["BTCUSDT"] }]]);
  const ctx = makeContext(storageValues);
  const originalPut = ctx.storage.put.bind(ctx.storage);
  ctx.storage.put = async (key, value) => {
    if (key === "binanceSpotManualRestartRequired") throw new Error("latch storage unavailable");
    return originalPut(key, value);
  };
  const first = new BinanceSpotUpstream(ctx, {});
  first.running = true;
  first.symbols = ["BTCUSDT"];
  assert.equal(await first.stop(), false);
  assert.deepEqual(storageValues.get("binanceSpotUpstreamConfig"), { enabled: false, symbols: [] });

  const rehydrated = new BinanceSpotUpstream(ctx, {});
  let connectCalls = 0;
  rehydrated.connect = async () => { connectCalls += 1; return true; };
  await rehydrated.alarm();
  assert.equal(connectCalls, 0, "disabled fallback config must prevent restart after re-instantiation");
});

test("upstream stop confirms only after the WebSocket close event", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {}, undefined, {
    accountDailyQuotaGuard: { available: true, reserveActiveWindow: async now => ({ ok: true, untilMs: now + 300_000 }) },
  });
  const listeners = new Map();
  const socket = {
    readyState: 1,
    addEventListener(type, listener) { listeners.set(type, listener); },
    close() {
      this.readyState = 2;
      queueMicrotask(() => {
        this.readyState = 3;
        listeners.get("close")?.();
      });
    },
  };
  upstream.running = true;
  upstream.socket = socket;
  upstream.symbols = ["BTCUSDT"];
  assert.equal(await upstream.stop(), true);
  assert.equal(upstream.socket, null);
  assert.deepEqual(upstream.symbols, []);
});


test("upstream connect refuses to open a replacement while the previous socket is closing", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  upstream.running = true;
  upstream.socket = { readyState: 2 };
  assert.equal(await upstream.connect(), false);
  assert.equal(upstream.socket.readyState, 2);
});

test("upstream start refuses a new connection while a previous socket close is unconfirmed", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  const previous = {
    readyState: 1,
    addEventListener() {},
    close() { this.readyState = 2; },
  };
  upstream.socket = previous;
  const result = await upstream.start(["BTCUSDT"]);
  assert.deepEqual(result, {
    ok: false, status: 503, error: "spot_upstream_previous_instance_stop_unconfirmed",
  });
  assert.equal(upstream.socket, previous);
  assert.equal(upstream.running, false);
});

test("scheduled provider rotation confirms old socket closure before opening the replacement", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {}, undefined, {
    accountDailyQuotaGuard: {
      available: true,
      reserveActiveWindow: async now => ({ ok: true, untilMs: now + 300_000 }),
    },
  });
  const listeners = new Map();
  const oldSocket = {
    readyState: 1,
    addEventListener(type, listener) { listeners.set(type, listener); },
    close() {
      this.readyState = 2;
      queueMicrotask(() => {
        this.readyState = 3;
        listeners.get("close")?.();
      });
    },
  };
  const replacement = { readyState: 1 };
  let connectCalls = 0;
  upstream.running = true;
  upstream.socket = oldSocket;
  upstream.connect = async () => {
    connectCalls += 1;
    assert.equal(oldSocket.readyState, 3);
    assert.equal(upstream.socket, null);
    upstream.socket = replacement;
    return true;
  };
  await upstream.alarm();
  assert.equal(connectCalls, 1);
  assert.equal(upstream.socket, replacement);
});

test("scheduled provider rotation does not open a second socket when old close is unconfirmed", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {}, undefined, {
    accountDailyQuotaGuard: { available: true, reserveActiveWindow: async now => ({ ok: true, untilMs: now + 300_000 }) },
  });
  const oldSocket = {
    readyState: 1,
    addEventListener() {},
    close() { this.readyState = 2; },
  };
  let connectCalls = 0;
  let reconnectScheduled = 0;
  upstream.running = true;
  upstream.socket = oldSocket;
  upstream.connect = async () => { connectCalls += 1; return true; };
  upstream.scheduleReconnect = async () => { reconnectScheduled += 1; };
  await upstream.alarm();
  assert.equal(connectCalls, 0);
  assert.equal(upstream.socket, oldSocket);
  assert.equal(oldSocket.readyState, 2);
  assert.equal(reconnectScheduled, 1);
});


function makeApprovedSpotIngestEnvelope() {
  return async () => Response.json({ accepted: true });
}

function makeApprovedSpotEnv() {
  return {
    BINANCE_SPOT_SOURCE_APPROVED: "true",
    BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
    BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
    BINANCE_SPOT_ALLOWED_SYMBOLS: "BTCUSDT",
    DB: {
      prepare(sql) {
        return {
          args: [],
          bind(...args) { this.args = args; return this; },
          async first() {
            if (sql.includes("spot_market_data_control")) return { enabled: 1 };
            return {
              canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
              symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
            };
          },
        };
      },
    },
  };
}

test("concurrent direct upstream starts share one provider connection", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), makeApprovedSpotEnv(), makeApprovedSpotIngestEnvelope());
  let releaseConnect;
  let announceConnect;
  const connectStarted = new Promise(resolve => { announceConnect = resolve; });
  const connectGate = new Promise(resolve => { releaseConnect = resolve; });
  let connectCalls = 0;
  upstream.connect = async () => {
    connectCalls += 1;
    announceConnect();
    await connectGate;
    upstream.socket = { readyState: 1 };
    return true;
  };

  const first = upstream.start(["BTCUSDT"]);
  await connectStarted;
  const second = upstream.start(["BTCUSDT"]);
  releaseConnect();
  const results = await Promise.all([first, second]);

  assert.equal(connectCalls, 1);
  assert.deepEqual(results[0], { ok: true });
  assert.deepEqual(results[1], { ok: true, reused: true });
  assert.deepEqual(upstream.symbols, ["BTCUSDT"]);
});

test("explicit stop fences a provider connection whose handshake is still pending", async () => {
  const stored = new Map();
  const upstream = new BinanceSpotUpstream(makeContext(stored), makeApprovedSpotEnv(), makeApprovedSpotIngestEnvelope());
  let releaseConnect;
  let announceConnect;
  const connectStarted = new Promise(resolve => { announceConnect = resolve; });
  const connectGate = new Promise(resolve => { releaseConnect = resolve; });
  let closeCalls = 0;
  upstream.connect = async () => {
    announceConnect();
    await connectGate;
    const listeners = new Map();
    upstream.socket = {
      readyState: 1,
      addEventListener(type, listener) { listeners.set(type, listener); },
      close() {
        closeCalls += 1;
        this.readyState = 3;
        queueMicrotask(() => listeners.get("close")?.());
      },
    };
    return true;
  };

  const starting = upstream.start(["BTCUSDT"]);
  await connectStarted;
  assert.equal(await upstream.stop(), true);
  releaseConnect();
  const result = await starting;

  assert.deepEqual(result, {
    ok: false, status: 409, error: "spot_upstream_start_cancelled_by_stop",
  });
  assert.equal(closeCalls, 1);
  assert.equal(upstream.running, false);
  assert.equal(upstream.socket, null);
  assert.equal(stored.get("binanceSpotManualRestartRequired")?.required, true);
  assert.equal(stored.has("binanceSpotUpstreamConfig"), false);
});


test("user OFF during internal replacement cleanup cancels the pending restart", async () => {
  const stored = new Map();
  const ctx = makeContext(stored);
  const originalGet = ctx.storage.get.bind(ctx.storage);
  let getCalls = 0;
  let releaseFirstGet;
  let announceFirstGet;
  const firstGetStarted = new Promise(resolve => { announceFirstGet = resolve; });
  const firstGetGate = new Promise(resolve => { releaseFirstGet = resolve; });
  ctx.storage.get = async key => {
    if (key === "binanceSpotManualRestartRequired" && ++getCalls === 1) {
      announceFirstGet();
      await firstGetGate;
    }
    return originalGet(key);
  };

  const upstream = new BinanceSpotUpstream(ctx, makeApprovedSpotEnv(), makeApprovedSpotIngestEnvelope());
  upstream.running = true;
  let connectCalls = 0;
  upstream.connect = async () => { connectCalls += 1; return true; };

  const starting = upstream.start(["BTCUSDT"]);
  await firstGetStarted;
  assert.equal(await upstream.stop(), true);
  releaseFirstGet();
  const result = await starting;

  assert.deepEqual(result, {
    ok: false, status: 409, error: "spot_upstream_start_cancelled_by_stop",
  });
  assert.equal(connectCalls, 0, "OFF must prevent replacement connection from opening");
  assert.equal(upstream.running, false);
  assert.equal(stored.get("binanceSpotManualRestartRequired")?.required, true);
  assert.equal(stored.has("binanceSpotUpstreamConfig"), false);
});

test("reserves account and shard request units before each real REST depth snapshot", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {}, async () =>
    new Response(JSON.stringify({ accepted: true }), { status: 200 }),
  );
  const reservations = [];
  upstream.accountDailyQuotaGuard = {
    reserveRequestUnits: async units => { reservations.push(["account", units]); return true; },
  };
  upstream.dailyQuotaGuard = {
    reserveRequestUnits: units => { reservations.push(["shard", units]); return true; },
  };
  upstream.symbols = ["BTCUSDT"];
  upstream.identities.set("BTCUSDT", {
    provider: "binance_spot", dataset: "SPOT", marketType: "spot",
    symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  });
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({
      lastUpdateId: 100, bids: [["100", "1"]], asks: [["101", "1"]],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    await upstream.synchronizeDepth("BTCUSDT", {
      snapshot: null,
      buffer: [{
        type: "depth_update", provider: "binance_spot", symbol: "BTCUSDT",
        firstUpdateId: 99, finalUpdateId: 101, eventTimeMs: 1_800_000_000_000,
        bids: [["100", "2"]], asks: [],
      }],
      status: "syncing", sequenceGaps: 0, duplicateOrReplayFrames: 0,
      outOfOrderFrames: 0, snapshotRetryAfterMs: 0, book: null,
    });
    assert.deepEqual(reservations, [["account", 1], ["shard", 1]]);
    assert.equal(fetchCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("depth snapshot reader cancels an oversized streaming response before buffering it", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {}, async () =>
    new Response(JSON.stringify({ accepted: true }), { status: 200 }),
  );
  upstream.accountDailyQuotaGuard = { reserveRequestUnits: async () => true };
  upstream.dailyQuotaGuard = { reserveRequestUnits: () => true };
  const originalFetch = globalThis.fetch;
  let cancelled = false;
  globalThis.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(1_000_001));
    },
    cancel() { cancelled = true; },
  }), { status: 200 });
  try {
    await assert.rejects(upstream.synchronizeDepth("BTCUSDT", {
      snapshot: null, buffer: [], status: "syncing", sequenceGaps: 0,
      duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      snapshotRetryAfterMs: 0, book: null,
    }), /Binance depth snapshot exceeds byte limit/);
    assert.equal(cancelled, true, "oversized upstream response must be cancelled immediately");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("does not issue a REST depth snapshot when account request budget is exhausted", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {}, async () =>
    new Response(JSON.stringify({ accepted: true }), { status: 200 }),
  );
  let shardReservations = 0;
  let stopReason = null;
  upstream.accountDailyQuotaGuard = { reserveRequestUnits: async () => false };
  upstream.dailyQuotaGuard = { reserveRequestUnits: () => { shardReservations += 1; return true; } };
  upstream.stopForQuotaBudget = async reason => { stopReason = reason; return true; };
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("snapshot must not be fetched");
  };
  try {
    await assert.rejects(upstream.synchronizeDepth("BTCUSDT", {
      snapshot: null, buffer: [], status: "syncing", sequenceGaps: 0,
      duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      snapshotRetryAfterMs: 0, book: null,
    }), /account_daily_depth_snapshot_request_budget_exhausted/);
    assert.equal(stopReason, "account_daily_depth_snapshot_request_budget_exhausted");
    assert.equal(shardReservations, 0);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Binance Spot upstream rejects a malformed full allowlist instead of filtering invalid entries", async () => {
  for (const configured of ["BTCUSDT,@@@", "BTCUSDT,BTCUSDT", "btcusdt"]) {
    const env = makeApprovedSpotEnv();
    env.BINANCE_SPOT_ALLOWED_SYMBOLS = configured;
    const upstream = new BinanceSpotUpstream(makeContext(), env, makeApprovedSpotIngestEnvelope());
    let connectCalls = 0;
    upstream.connect = async () => { connectCalls += 1; return true; };

    const result = await upstream.start(["BTCUSDT"]);
    assert.deepEqual(result, {
      ok: false, status: 409, error: "spot_symbol_allowlist_invalid",
    }, configured);
    assert.equal(connectCalls, 0, "malformed configuration must not open a provider socket");
    assert.equal(upstream.running, false);
  }
});


test("daily quota stop persists the Spot control row OFF before returning confirmed", async () => {
  const ctx = makeContext();
  const control = { enabled: 1, revision: 4, updatedAtMs: 0, updatedBy: "owner" };
  const db = {
    prepare(statement) {
      let args = [];
      const query = {
        bind(...values) { args = values; return query; },
        async run() {
          if (statement.startsWith("UPDATE spot_market_data_control")) {
            control.enabled = 0;
            control.revision += 1;
            control.updatedAtMs = args[0];
            control.updatedBy = args[1];
          }
          return { success: true };
        },
        async first() {
          if (statement.startsWith("SELECT enabled FROM spot_market_data_control")) {
            return { enabled: control.enabled };
          }
          return null;
        },
      };
      return query;
    },
  };
  const upstream = new BinanceSpotUpstream(ctx, { DB: db });
  upstream.running = true;
  const confirmed = await upstream.stopForQuotaBudget("spot_daily_request_budget_exhausted");
  assert.equal(confirmed, true);
  assert.equal(upstream.running, false);
  assert.equal(upstream.restartBlocked, true);
  assert.equal(control.enabled, 0);
  assert.equal(control.revision, 5);
  assert.equal(control.updatedBy, "daily-quota-guard");
  assert.equal((await ctx.storage.get("binanceSpotManualRestartRequired")).required, true);
});

test("daily quota stop closes the feed even when D1 OFF persistence is unavailable", async () => {
  const ctx = makeContext();
  const upstream = new BinanceSpotUpstream(ctx, {
    DB: { prepare() { throw new Error("D1 unavailable"); } },
  });
  upstream.running = true;
  const confirmed = await upstream.stopForQuotaBudget("account_daily_request_budget_exhausted");
  assert.equal(confirmed, false, "do not report a confirmed server OFF without D1 read-back");
  assert.equal(upstream.running, false, "the provider socket is still stopped fail-closed");
  assert.equal(upstream.restartBlocked, true);
  assert.equal(upstream.metrics.lastControlError, "spot_quota_global_off_persist_failed");
  assert.equal(upstream.metrics.quotaStopControlOffConfirmed, false);
});


test("Binance Spot stops before ingest when either active-time quota reservation has expired", async () => {
  for (const expired of [
    {
      field: "accountActiveQuotaReservedUntilMs",
      reason: "account_daily_active_duration_budget_exhausted",
    },
    {
      field: "activeQuotaReservedUntilMs",
      reason: "spot_daily_active_duration_budget_exhausted",
    },
  ]) {
    const upstream = new BinanceSpotUpstream(makeContext(), {});
    const socket = { readyState: 1 };
    upstream.running = true;
    upstream.socket = socket;
    upstream.symbols = ["BTCUSDT"];
    upstream.accountFramesRemainingInQuotaReservation = 1;
    upstream.accountActiveQuotaReservedUntilMs = Date.now() + 60_000;
    upstream.activeQuotaReservedUntilMs = Date.now() + 60_000;
    upstream[expired.field] = Date.now() - 1;
    let stopReason = null;
    let ingestCalls = 0;
    upstream.stopForQuotaBudget = async reason => {
      stopReason = reason;
      return true;
    };
    upstream.ingestEnvelope = async () => {
      ingestCalls += 1;
      return Response.json({ accepted: true });
    };

    await assert.rejects(
      () => upstream.handleMessage("{}", socket),
      new RegExp(expired.reason),
    );
    assert.equal(stopReason, expired.reason);
    assert.equal(ingestCalls, 0);
  }
});

test("late Binance WebSocket upgrade after stop is closed and never attached", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  upstream.running = true;
  upstream.symbols = ["BTCUSDT"];

  let resolveUpgrade;
  const upgradePending = new Promise(resolve => { resolveUpgrade = resolve; });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => upgradePending;

  const socket = {
    readyState: 0,
    accepted: false,
    closeCalls: 0,
    accept() { this.accepted = true; this.readyState = 1; },
    addEventListener() {},
    close() { this.closeCalls += 1; this.readyState = 3; },
  };

  try {
    const connecting = upstream.connect();
    await Promise.resolve();
    assert.equal(upstream.socket, null);

    assert.equal(await upstream.stop(), true);
    assert.equal(upstream.running, false);

    resolveUpgrade({ status: 101, webSocket: socket });
    assert.equal(await connecting, false);
    assert.equal(socket.accepted, true);
    assert.equal(socket.closeCalls, 1);
    assert.equal(socket.readyState, 3);
    assert.equal(upstream.socket, null);
    assert.deepEqual(upstream.symbols, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("each successful Binance upstream connection receives a distinct depth session identity", async () => {
  const upstream = new BinanceSpotUpstream(makeContext(), {});
  upstream.running = true;
  upstream.symbols = ["BTCUSDT"];
  upstream.activeQuotaReservedUntilMs = Date.now() + 60_000;
  const sockets = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    const socket = {
      readyState: 0,
      accept() { this.readyState = 1; },
      addEventListener() {},
      close() { this.readyState = 3; },
    };
    sockets.push(socket);
    return { status: 101, webSocket: socket };
  };
  try {
    assert.equal(await upstream.connect(), true);
    const firstSession = upstream.upstreamSessionId;
    assert.equal(typeof firstSession, "string");
    assert.ok(firstSession.length > 0);
    sockets[0].readyState = 3;
    upstream.socket = null;
    assert.equal(await upstream.connect(), true);
    assert.notEqual(upstream.upstreamSessionId, firstSession);
    assert.equal(upstream.socket, sockets[1]);
  } finally {
    globalThis.fetch = originalFetch;
    await upstream.stop();
  }
});


test("Binance Spot stream builder accepts short and Unicode provider symbols", () => {
  assert.deepEqual(buildBinanceSpotStreams(["WTRY"]), [
    "wtry@aggTrade", "wtry@kline_1m", "wtry@depth@100ms",
  ]);
  assert.deepEqual(buildBinanceSpotStreams(["币安人生USDT"]), [
    "币安人生usdt@aggTrade", "币安人生usdt@kline_1m", "币安人生usdt@depth@100ms",
  ]);
});
