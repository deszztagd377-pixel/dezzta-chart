import test from "node:test";
import assert from "node:assert/strict";
import { CtraderMarketHub } from "./ctrader-market-hub.mjs";
import { SpotDailyQuotaGuard } from "./spot-daily-quota-guard.mjs";


function makeQuotaSql() {
  const rows = new Map();
  return {
    exec(statement, ...args) {
      if (statement.startsWith("CREATE TABLE")) return { toArray: () => [] };
      if (statement.startsWith("SELECT reserved_request_units")) {
        const row = rows.get(args[0]);
        return { toArray: () => row ? [{ requestUnits: row.requestUnits, activeMs: row.activeMs, exhausted: row.exhausted }] : [] };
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

function makeState() {
  const sockets = [];
  const values = new Map();
  return {
    sockets,
    storage: {
      async get(key) { return values.get(key); },
      async put(key, value) { values.set(key, value); },
      async delete(key) { values.delete(key); },
      sql: makeQuotaSql(),
      async setAlarm(at) { values.set("alarm", at); },
      async deleteAlarm() { values.delete("alarm"); },
    },
    getWebSockets: () => sockets,
    acceptWebSocket(socket) { sockets.push(socket); },
  };
}
function makeDb(enabled = 1) {
  let current = enabled;
  return {
    setEnabled(value) { current = value; },
    prepare(sql) {
      return {
        bind() { return this; },
        async first() { return { enabled: current }; },
        async run() {
          if (sql.includes("UPDATE ctrader_market_data_control")) current = 0;
          return { success: true };
        },
      };
    },
  };
}
function fakeAdapterFactory(_env, callbacks) {
  let connected = false;
  return {
    async start(symbol) {
      connected = true;
      callbacks.onStatus({ status: "live", detail: { symbol } });
      return this.health();
    },
    async stop() { connected = false; return { stopped: true }; },
    health() {
      return { provider: "ctrader_open_api", status: connected ? "live" : "stopped",
        connected, readOnly: true, depthSequenceAvailable: false, lastError: null };
    },
  };
}

test("cTrader hub starts one live adapter only when global control is ON", async () => {
  const state = makeState();
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD,GBPUSD",
  }, { adapterFactory: fakeAdapterFactory });
  const response = await hub.fetch(new Request("https://hub.internal/internal/start", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "EURUSD" }),
  }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).health.status, "live");
  assert.equal(hub.health().sequenceAvailable, false);
});

test("cTrader hub defaults to the authenticated provider catalogue and rejects malformed explicit allowlists", async () => {
  let adapterStarts = 0;
  const adapterFactory = (_env, callbacks) => {
    const adapter = fakeAdapterFactory(_env, callbacks);
    const start = adapter.start.bind(adapter);
    adapter.start = async symbol => { adapterStarts += 1; return start(symbol); };
    return adapter;
  };
  const catalogueHub = new CtraderMarketHub(makeState(), {
    DB: makeDb(1),
  }, { adapterFactory });
  const catalogueResponse = await catalogueHub.fetch(new Request("https://hub.internal/internal/start", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "EURUSD" }),
  }));
  assert.equal(catalogueResponse.status, 200);
  assert.equal(adapterStarts, 1);

  for (const symbols of ["EURUSD,,GBPUSD", "EURUSD,EURUSD", "EURUSD,@@@"]) {
    const malformedHub = new CtraderMarketHub(makeState(), {
      DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: symbols,
    }, { adapterFactory });
    const response = await malformedHub.fetch(new Request("https://hub.internal/internal/start", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "EURUSD" }),
    }));
    assert.equal(response.status, 400, symbols);
    assert.equal(adapterStarts, 1, "malformed allowlist must not start a provider socket");
  }
});

test("per-user cTrader hubs share one central OAuth refresh state without exposing the rotated refresh token", async () => {
  const globalState = makeState();
  let refreshCalls = 0;
  const globalHub = new CtraderMarketHub(globalState, {
    CTRADER_CLIENT_ID: "central-client",
    CTRADER_CLIENT_SECRET: "central-secret",
    CTRADER_REFRESH_TOKEN: "seed-refresh-token",
  }, {
    fetchImpl: async (url, init) => {
      refreshCalls += 1;
      assert.equal(String(url), "https://openapi.ctrader.com/apps/token?grant_type=refresh_token&refresh_token=seed-refresh-token&client_id=central-client&client_secret=central-secret");
      assert.equal(init.method, "POST");
      return new Response(JSON.stringify({
        accessToken: "central-view-only-access",
        refreshToken: "rotated-refresh-token",
        expiresIn: 3600,
        tokenType: "bearer",
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  const namespace = {
    idFromName(name) { assert.equal(name, "ctrader:market-data:global:v1"); return "central-oauth-do"; },
    get(id) {
      assert.equal(id, "central-oauth-do");
      return { fetch: request => globalHub.fetch(request) };
    },
  };
  const userEnv = {
    CTRADER_CLIENT_ID: "central-client",
    CTRADER_CLIENT_SECRET: "central-secret",
    CTRADER_REFRESH_TOKEN: "seed-refresh-token",
    CTRADER_HUB: namespace,
  };
  const userAState = makeState();
  const userBState = makeState();
  const userA = new CtraderMarketHub(userAState, userEnv, {
    fetchImpl: async () => { throw new Error("per-user hub must not refresh OAuth tokens"); },
  });
  const userB = new CtraderMarketHub(userBState, userEnv, {
    fetchImpl: async () => { throw new Error("per-user hub must not refresh OAuth tokens"); },
  });

  const [envA, envB] = await Promise.all([
    userA.resolveAdapterEnv(),
    userB.resolveAdapterEnv(),
  ]);
  assert.equal(envA.CTRADER_ACCESS_TOKEN, "central-view-only-access");
  assert.equal(envB.CTRADER_ACCESS_TOKEN, "central-view-only-access");
  assert.equal(refreshCalls, 1);
  assert.equal((await globalState.storage.get("ctraderOAuthTokenState")).refreshToken, "rotated-refresh-token");
  assert.equal(await userAState.storage.get("ctraderOAuthTokenState"), undefined);
  assert.equal(await userBState.storage.get("ctraderOAuthTokenState"), undefined);

  const internalResponse = await globalHub.fetch(new Request("https://hub.internal/internal/oauth/adapter-env", { method: "POST" }));
  const internalPayload = await internalResponse.json();
  assert.deepEqual(Object.keys(internalPayload).sort(), ["accessToken"]);
  assert.equal(internalPayload.accessToken, "central-view-only-access");
  assert.equal(refreshCalls, 1);
});

test("central cTrader OAuth broker fails closed without credentials and never returns refresh-token material", async () => {
  const hub = new CtraderMarketHub(makeState(), {
    CTRADER_CLIENT_ID: "",
    CTRADER_CLIENT_SECRET: "",
    CTRADER_REFRESH_TOKEN: "",
  }, {
    fetchImpl: async () => { throw new Error("token endpoint must not be called without credentials"); },
  });
  const response = await hub.fetch(new Request("https://hub.internal/internal/oauth/adapter-env", { method: "POST" }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "ctrader_oauth_access_token_unavailable" });
});

test("per-user cTrader hubs fail closed when the central OAuth broker is unavailable", async () => {
  let localRefreshCalls = 0;
  const namespace = {
    idFromName(name) { assert.equal(name, "ctrader:market-data:global:v1"); return "central-oauth-do"; },
    get() { return { fetch: async () => new Response(JSON.stringify({ error: "unavailable" }), { status: 503 }) }; },
  };
  const userHub = new CtraderMarketHub(makeState(), {
    CTRADER_CLIENT_ID: "central-client",
    CTRADER_CLIENT_SECRET: "central-secret",
    CTRADER_REFRESH_TOKEN: "stale-per-user-token",
    CTRADER_HUB: namespace,
  }, {
    fetchImpl: async () => { localRefreshCalls += 1; throw new Error("per-user OAuth fallback is forbidden"); },
  });
  await assert.rejects(() => userHub.resolveAdapterEnv(), /ctrader_shared_oauth_state_unavailable/);
  assert.equal(localRefreshCalls, 0);
});

test("cTrader connect upgrade failure closes the orphan upstream and persists OFF", async () => {
  const state = makeState();
  const db = makeDb(1);
  let stops = 0;
  const adapterFactory = () => {
    let connected = false;
    return {
      async start() { connected = true; return this.health(); },
      async stop() { stops += 1; connected = false; return { stopped: true }; },
      health() { return { status: connected ? "live" : "stopped", connected, lastError: null }; },
    };
  };
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory });
  const previousPair = globalThis.WebSocketPair;
  globalThis.WebSocketPair = class {
    constructor() { throw new Error("injected_upgrade_construction_failure"); }
  };
  try {
    await assert.rejects(() => hub.fetch(new Request("https://hub.internal/connect", {
      method: "GET",
      headers: {
        upgrade: "websocket",
        "sec-websocket-protocol": "dezzta.ctrader.v1",
        "x-ctrader-symbol": "EURUSD",
      },
    })), /injected_upgrade_construction_failure/);
  } finally {
    if (previousPair === undefined) delete globalThis.WebSocketPair;
    else globalThis.WebSocketPair = previousPair;
  }
  assert.equal(stops, 1);
  assert.equal(hub.health().connected, false);
  assert.equal(hub.health().status, "stopped");
  assert.equal((await db.prepare("SELECT enabled FROM ctrader_market_data_control").first()).enabled, 1);
  assert.equal((await state.storage.get("ctraderManualRestartRequired")).required, true);
});

test("cTrader hub fails closed while global control is OFF", async () => {
  const hub = new CtraderMarketHub(makeState(), {
    DB: makeDb(0), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  const response = await hub.fetch(new Request("https://hub.internal/internal/start", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "EURUSD" }),
  }));
  assert.equal(response.status, 503);
  assert.equal(hub.health().connected, false);
});

test("cTrader global OFF fences a start waiting on quota reservation before adapter creation", async () => {
  const state = makeState();
  const db = makeDb(1);
  let adapterCreations = 0;
  let releaseReservation;
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, {
    adapterFactory: () => {
      adapterCreations += 1;
      return fakeAdapterFactory({}, {});
    },
  });
  hub.reserveQuotaWindow = () => new Promise(resolve => { releaseReservation = resolve; });

  const starting = hub.ensureStarted("EURUSD");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof releaseReservation, "function");

  const stopping = hub.stopAll();
  await new Promise(resolve => setImmediate(resolve));
  releaseReservation(true);

  await assert.rejects(starting, /global_off_interrupted_start/);
  const stopped = await stopping;
  assert.equal(stopped.confirmed, true);
  assert.equal(adapterCreations, 0);
  assert.equal(hub.adapter, null);
  assert.equal(hub.health().connected, false);
  assert.equal((await state.storage.get("ctraderManualRestartRequired")).required, true);
});

test("concurrent cTrader global OFF requests share one shutdown operation", async () => {
  const hub = new CtraderMarketHub(makeState(), {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  let latchCalls = 0;
  hub.setRestartRequired = async () => {
    latchCalls += 1;
    await new Promise(resolve => setImmediate(resolve));
    return true;
  };
  const first = hub.stopAll();
  const second = hub.stopAll();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(latchCalls, 1);
  assert.equal(a.confirmed, true);
  assert.equal(b.confirmed, true);
});

test("cTrader start requested during global OFF waits and remains blocked until explicit ON", async () => {
  const hub = new CtraderMarketHub(makeState(), {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  const stopping = hub.stopAll();
  const starting = hub.ensureStarted("EURUSD");
  const stopped = await stopping;
  assert.equal(stopped.confirmed, true);
  await assert.rejects(starting, /explicit_on_required_after_shutdown/);
  assert.equal(hub.adapter, null);
});

test("cTrader hub stops upstream and confirms OFF", async () => {
  const hub = new CtraderMarketHub(makeState(), {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  await hub.ensureStarted("EURUSD");
  const response = await hub.fetch(new Request("https://hub.internal/internal/stop", { method: "POST" }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).confirmed, true);
  assert.equal(hub.health().status, "stopped");
});

test("cTrader global OFF waits for downstream close confirmation before reporting success", async () => {
  const state = makeState();
  const socket = {
    readyState: 1,
    listeners: new Map(),
    addEventListener(type, listener) {
      const list = this.listeners.get(type) ?? [];
      list.push(listener);
      this.listeners.set(type, list);
    },
    close() {
      this.readyState = 2;
      setImmediate(() => {
        this.readyState = 3;
        for (const listener of this.listeners.get("close") ?? []) listener();
      });
    },
  };
  state.sockets.push(socket);
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  await hub.ensureStarted("EURUSD");
  const result = await hub.stopAll();
  assert.equal(socket.readyState, 3);
  assert.equal(result.confirmed, true);
  assert.equal(result.downstreamCloseFailures, 0);
});

test("cTrader Global OFF rejects a close event unless the socket reaches CLOSED", async () => {
  const state = makeState();
  const socket = {
    readyState: 2,
    addEventListener(type, listener) {
      if (type === "close") queueMicrotask(() => listener());
    },
    close() {},
  };
  state.sockets.push(socket);
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  const result = await hub.stopAll();
  assert.equal(socket.readyState, 2);
  assert.equal(result.confirmed, false);
  assert.equal(result.downstreamCloseFailures, 1,
    "one socket that remains open must count once, not once per close attempt");
});

test("cTrader hub retains an unconfirmed transport and blocks pair switching until retry confirms OFF", async () => {
  let stopCalls = 0;
  const starts = [];
  const adapterFactory = () => {
    let connected = false;
    return {
      async start(symbol) {
        starts.push(symbol);
        connected = true;
        return this.health();
      },
      async stop() {
        stopCalls += 1;
        if (stopCalls === 1) return { stopped: false };
        connected = false;
        return { stopped: true };
      },
      health() {
        return { status: connected ? "live" : "stopped", connected, lastError: null };
      },
    };
  };
  const hub = new CtraderMarketHub(makeState(), {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD,GBPUSD",
  }, { adapterFactory });
  await hub.ensureStarted("EURUSD");
  await assert.rejects(() => hub.ensureStarted("GBPUSD"), /previous_transport_close_unconfirmed/);
  assert.equal(starts.length, 1);
  assert.ok(hub.adapter);
  assert.equal(await hub.stopAdapter(), true);
  assert.equal(hub.adapter, null);
  await hub.ensureStarted("GBPUSD");
  assert.deepEqual(starts, ["EURUSD", "GBPUSD"]);
});

test("cTrader account A OFF stops only A's isolated Durable Object while account B stays live", async () => {
  const stateA = makeState();
  const stateB = makeState();
  const dbA = makeDb(1);
  const dbB = makeDb(1);
  const hubA = new CtraderMarketHub(stateA, {
    DB: dbA, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  const hubB = new CtraderMarketHub(stateB, {
    DB: dbB, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });

  await hubA.ensureStarted("EURUSD");
  await hubB.ensureStarted("EURUSD");
  assert.equal(hubA.health().status, "live");
  assert.equal(hubB.health().status, "live");

  const accountAOff = await hubA.fetch(new Request("https://hub-a.internal/internal/stop", {
    method: "POST",
  }));
  assert.equal(accountAOff.status, 200);
  assert.equal((await accountAOff.json()).confirmed, true);
  assert.equal(hubA.health().connected, false);
  assert.equal(hubA.health().status, "stopped");

  assert.equal(hubB.health().connected, true, "account B adapter must not be stopped by account A OFF");
  assert.equal(hubB.health().status, "live");
  assert.equal((await dbA.prepare("SELECT enabled FROM ctrader_market_data_control").first()).enabled, 1);
  assert.equal((await dbB.prepare("SELECT enabled FROM ctrader_market_data_control").first()).enabled, 1);
});

test("last client disconnect stops this account and preserves the provider master gate", async () => {
  const state = makeState();
  const db = makeDb(1);
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  await hub.ensureStarted("EURUSD");
  state.sockets.push({ readyState: 3, close() {} });
  await hub.webSocketClose();
  assert.equal((await db.prepare("SELECT enabled FROM ctrader_market_data_control").first()).enabled, 1);
  assert.equal((await state.storage.get("ctraderManualRestartRequired")).required, true);
  await assert.rejects(() => hub.ensureStarted("EURUSD"), /explicit_on_required_after_shutdown/);
  db.setEnabled(1);
  const enabled = await hub.fetch(new Request("https://hub.internal/internal/enable", { method: "POST" }));
  assert.equal(enabled.status, 200);
  assert.equal((await state.storage.get("ctraderManualRestartRequired")), undefined);
  await hub.ensureStarted("EURUSD");
  assert.equal(hub.health().status, "live");
});


test("cTrader live start fails closed when durable quota storage cannot reserve active time", async () => {
  const state = makeState();
  const db = makeDb(1);
  let adapterCreations = 0;
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, {
    adapterFactory: () => { adapterCreations += 1; return fakeAdapterFactory({}, {}); },
    quotaGuard: {
      reserveActiveWindow: () => ({ ok: false, reason: "quota_storage_unavailable", untilMs: null }),
      reserveFrames: () => false,
    },
  });
  await assert.rejects(() => hub.ensureStarted("EURUSD"), /daily_quota_exhausted/);
  assert.equal(adapterCreations, 0);
  assert.equal((await db.prepare("SELECT enabled FROM ctrader_market_data_control").first()).enabled, 1);
  assert.equal((await state.storage.get("ctraderManualRestartRequired")).required, true);
});

test("cTrader quota reservations persist before opening the live adapter and cancel on OFF", async () => {
  const state = makeState();
  const db = makeDb(1);
  const quotaGuard = new SpotDailyQuotaGuard(state.storage.sql);
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory, quotaGuard });
  await hub.ensureStarted("EURUSD");
  const quota = quotaGuard.status();
  assert.equal(quota.available, true);
  assert.equal(quota.requestUnitsReserved, 50);
  assert.equal(quota.activeDurationMsReserved > 0, true);
  assert.equal(quota.activeDurationMsReserved <= 300_000, true);
  assert.equal(await state.storage.get("alarm") > Date.now(), true);
  const response = await hub.fetch(new Request("https://hub.internal/internal/stop", { method: "POST" }));
  assert.equal(response.status, 200);
  assert.equal(await state.storage.get("alarm"), undefined);
});

test("cTrader live feed stops and latches global OFF when the next frame reservation is exhausted", async () => {
  const state = makeState();
  const db = makeDb(1);
  let callbacks;
  let stops = 0;
  let frameReservations = 0;
  const quotaGuard = {
    reserveActiveWindow: now => ({ ok: true, untilMs: now + 300_000 }),
    reserveFrames: () => { frameReservations += 1; return frameReservations === 1; },
  };
  const adapterFactory = (_env, cb) => {
    callbacks = cb;
    let connected = false;
    return {
      async start() { connected = true; return this.health(); },
      async stop() { stops += 1; connected = false; return { stopped: true }; },
      health() { return { status: connected ? "live" : "stopped", connected, lastError: null }; },
    };
  };
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory, quotaGuard });
  await hub.ensureStarted("EURUSD");
  hub.framesRemainingInQuotaReservation = 0;
  await callbacks.onEvent({ type: "depth_delta", symbol: "EURUSD", revision: 1 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stops, 1);
  assert.equal(hub.health().connected, false);
  assert.equal((await db.prepare("SELECT enabled FROM ctrader_market_data_control").first()).enabled, 1);
  assert.equal((await state.storage.get("ctraderManualRestartRequired")).required, true);
  assert.equal(hub.health().status, "quota_stopped");
});

test("cTrader serializes concurrent provider events while renewing shared frame quota", async () => {
  const state = makeState();
  const db = makeDb(1);
  let accountReservations = 0;
  let providerReservations = 0;
  let connected = false;
  const accountQuotaGuard = {
    available: true,
    async reserveActiveWindow(now) { return { ok: true, untilMs: now + 300_000 }; },
    async reserveFrames() { accountReservations += 1; await Promise.resolve(); return true; },
  };
  const quotaGuard = {
    reserveActiveWindow(now) { return { ok: true, untilMs: now + 300_000 }; },
    reserveFrames() { providerReservations += 1; return true; },
  };
  const adapterFactory = () => ({
    async start() { connected = true; return this.health(); },
    async stop() { connected = false; return { stopped: true }; },
    health() { return { status: connected ? "live" : "stopped", connected, lastError: null }; },
  });
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory, accountQuotaGuard, quotaGuard });
  await hub.ensureStarted("EURUSD");
  accountReservations = 0;
  providerReservations = 0;
  hub.accountFramesRemainingInQuotaReservation = 0;
  hub.framesRemainingInQuotaReservation = 0;
  let broadcasts = 0;
  hub.broadcast = () => { broadcasts += 1; };

  const results = await Promise.all([
    hub.handleAdapterEvent({ type: "depth_delta", symbol: "EURUSD", revision: 1 }),
    hub.handleAdapterEvent({ type: "depth_delta", symbol: "EURUSD", revision: 2 }),
  ]);
  assert.deepEqual(results, [true, true]);
  assert.equal(accountReservations, 1);
  assert.equal(providerReservations, 1);
  assert.equal(hub.accountFramesRemainingInQuotaReservation, 998);
  assert.equal(hub.framesRemainingInQuotaReservation, 998);
  assert.equal(broadcasts, 2, "each accepted event is delivered exactly once");
});

test("cTrader drops a queued old-pair event after the replacement adapter starts", async () => {
  const state = makeState();
  const db = makeDb(1);
  let releaseReservation;
  let signalReservationStarted;
  const reservationStarted = new Promise(resolve => { signalReservationStarted = resolve; });
  let holdReservation = false;
  const accountQuotaGuard = {
    available: true,
    async reserveActiveWindow(now) { return { ok: true, untilMs: now + 300_000 }; },
    async reserveFrames() {
      if (holdReservation) {
        await new Promise(resolve => {
          releaseReservation = resolve;
          signalReservationStarted();
        });
      }
      return true;
    },
  };
  const quotaGuard = {
    reserveActiveWindow(now) { return { ok: true, untilMs: now + 300_000 }; },
    reserveFrames() { return true; },
  };
  const adapters = [];
  const adapterFactory = (_env, callbacks) => {
    let connected = false;
    const adapter = {
      callbacks,
      async start() { connected = true; return this.health(); },
      async stop() { connected = false; return { stopped: true }; },
      health() { return { status: connected ? "live" : "stopped", connected, lastError: null }; },
    };
    adapters.push(adapter);
    return adapter;
  };
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD,GBPUSD",
  }, { adapterFactory, accountQuotaGuard, quotaGuard });
  await hub.ensureStarted("EURUSD");
  hub.accountFramesRemainingInQuotaReservation = 0;
  hub.framesRemainingInQuotaReservation = 1;
  let broadcasts = 0;
  hub.broadcast = () => { broadcasts += 1; };
  holdReservation = true;

  const pendingOldPairEvent = hub.handleAdapterEvent({
    type: "depth_delta", symbol: "EURUSD", revision: 4,
  });
  await reservationStarted;
  holdReservation = false;
  await hub.ensureStarted("GBPUSD");
  assert.equal(hub.health().symbol, "GBPUSD");
  releaseReservation();

  assert.equal(await pendingOldPairEvent, false);
  assert.equal(broadcasts, 0, "a queued EURUSD frame must not cross into the GBPUSD lifecycle");
  assert.equal(hub.health().symbol, "GBPUSD");
});

test("cTrader drops a provider event whose quota reservation completes after Global OFF", async () => {
  const state = makeState();
  const db = makeDb(1);
  let releaseReservation;
  let signalReservationStarted;
  const reservationStarted = new Promise(resolve => { signalReservationStarted = resolve; });
  let holdReservation = false;
  let connected = false;
  const accountQuotaGuard = {
    available: true,
    async reserveActiveWindow(now) { return { ok: true, untilMs: now + 300_000 }; },
    async reserveFrames() {
      if (holdReservation) {
        await new Promise(resolve => {
          releaseReservation = resolve;
          signalReservationStarted();
        });
      }
      return true;
    },
  };
  const quotaGuard = {
    reserveActiveWindow(now) { return { ok: true, untilMs: now + 300_000 }; },
    reserveFrames() { return true; },
  };
  const adapterFactory = () => ({
    async start() { connected = true; return this.health(); },
    async stop() { connected = false; return { stopped: true }; },
    health() { return { status: connected ? "live" : "stopped", connected, lastError: null }; },
  });
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory, accountQuotaGuard, quotaGuard });
  await hub.ensureStarted("EURUSD");
  hub.accountFramesRemainingInQuotaReservation = 0;
  hub.framesRemainingInQuotaReservation = 1;
  let broadcasts = 0;
  hub.broadcast = () => { broadcasts += 1; };
  holdReservation = true;

  const pendingEvent = hub.handleAdapterEvent({
    type: "depth_delta", symbol: "EURUSD", revision: 3,
  });
  await reservationStarted;
  const stopped = await hub.stopAll();
  assert.equal(stopped.confirmed, true);
  releaseReservation();
  assert.equal(await pendingEvent, false);
  assert.equal(broadcasts, 0, "no provider event may reach downstream after Global OFF");
});

test("cTrader hub rejects symbols outside the configured broker allowlist", async () => {
  const hub = new CtraderMarketHub(makeState(), {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  const response = await hub.fetch(new Request("https://hub.internal/internal/start", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "BTCUSD" }),
  }));
  assert.equal(response.status, 400);
});


test("cTrader hub refreshes and durably rotates OAuth tokens before opening the live adapter", async () => {
  const state = makeState();
  const db = makeDb(1);
  const calls = [];
  let adapterEnv;
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), method: init.method });
    return Response.json({
      accessToken: "rotated-access-token", refreshToken: "rotated-refresh-token",
      expiresIn: 2_628_000, tokenType: "bearer",
    });
  };
  const adapterFactory = (env, callbacks) => {
    adapterEnv = env;
    return fakeAdapterFactory(env, callbacks);
  };
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
    CTRADER_CLIENT_ID: "client-id", CTRADER_CLIENT_SECRET: "client-secret",
    CTRADER_REFRESH_TOKEN: "initial-refresh-token", CTRADER_ACCESS_TOKEN: "stale-access-token",
  }, { adapterFactory, fetchImpl });
  await hub.ensureStarted("EURUSD");
  assert.equal(calls.length, 1);
  const refreshUrl = new URL(calls[0].url);
  assert.equal(refreshUrl.origin, "https://openapi.ctrader.com");
  assert.equal(refreshUrl.pathname, "/apps/token");
  assert.equal(refreshUrl.searchParams.get("grant_type"), "refresh_token");
  assert.equal(refreshUrl.searchParams.get("refresh_token"), "initial-refresh-token");
  assert.equal(adapterEnv.CTRADER_ACCESS_TOKEN, "rotated-access-token");
  const persisted = await state.storage.get("ctraderOAuthTokenState");
  assert.equal(persisted.accessToken, "rotated-access-token");
  assert.equal(persisted.refreshToken, "rotated-refresh-token");
  assert.ok(Number.isSafeInteger(persisted.expiresAtMs));
  assert.equal(persisted.tokenType, "bearer");
});

test("cTrader hub reuses a persisted unexpired token after Durable Object reconstruction", async () => {
  const state = makeState();
  await state.storage.put("ctraderOAuthTokenState", {
    accessToken: "persisted-access-token", refreshToken: "rotated-refresh-token",
    expiresAtMs: Date.now() + 60 * 60 * 1000, tokenType: "bearer",
  });
  let adapterEnv;
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
    CTRADER_CLIENT_ID: "client-id", CTRADER_CLIENT_SECRET: "client-secret",
    CTRADER_REFRESH_TOKEN: "stale-initial-refresh-token",
  }, {
    adapterFactory: (env, callbacks) => { adapterEnv = env; return fakeAdapterFactory(env, callbacks); },
    fetchImpl: async () => { throw new Error("refresh_should_not_run"); },
  });
  await hub.ensureStarted("EURUSD");
  assert.equal(adapterEnv.CTRADER_ACCESS_TOKEN, "persisted-access-token");
});

test("cTrader hub refreshes an expiring token using the rotated refresh token", async () => {
  const state = makeState();
  await state.storage.put("ctraderOAuthTokenState", {
    accessToken: "expiring-access-token", refreshToken: "previously-rotated-refresh-token",
    expiresAtMs: Date.now() + 60_000, tokenType: "bearer",
  });
  let adapterEnv;
  let usedRefreshToken;
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
    CTRADER_CLIENT_ID: "client-id", CTRADER_CLIENT_SECRET: "client-secret",
    CTRADER_REFRESH_TOKEN: "stale-initial-refresh-token",
  }, {
    adapterFactory: (env, callbacks) => { adapterEnv = env; return fakeAdapterFactory(env, callbacks); },
    fetchImpl: async url => {
      usedRefreshToken = new URL(String(url)).searchParams.get("refresh_token");
      return Response.json({
        accessToken: "new-access-token", refreshToken: "new-refresh-token",
        expiresIn: 2_628_000, tokenType: "bearer",
      });
    },
  });
  await hub.ensureStarted("EURUSD");
  assert.equal(usedRefreshToken, "previously-rotated-refresh-token");
  assert.equal(adapterEnv.CTRADER_ACCESS_TOKEN, "new-access-token");
  assert.equal((await state.storage.get("ctraderOAuthTokenState")).refreshToken, "new-refresh-token");
});

test("concurrent cTrader OAuth consumers share one refresh and persist the rotated token", async () => {
  const state = makeState();
  await state.storage.put("ctraderOAuthTokenState", {
    accessToken: "expired-access-token",
    refreshToken: "single-use-refresh-token",
    expiresAtMs: Date.now() - 1,
    tokenType: "bearer",
  });
  let refreshCalls = 0;
  let releaseRefresh;
  const refreshGate = new Promise(resolve => { releaseRefresh = resolve; });
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1),
    CTRADER_CLIENT_ID: "client-id",
    CTRADER_CLIENT_SECRET: "client-secret",
    CTRADER_REFRESH_TOKEN: "stale-bootstrap-token",
  }, {
    fetchImpl: async url => {
      refreshCalls += 1;
      assert.equal(new URL(String(url)).searchParams.get("refresh_token"), "single-use-refresh-token");
      await refreshGate;
      return Response.json({
        accessToken: "shared-new-access-token",
        refreshToken: "shared-new-refresh-token",
        expiresIn: 3600,
        tokenType: "bearer",
      });
    },
  });

  const first = hub.resolveAdapterEnv();
  const second = hub.resolveAdapterEnv();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(refreshCalls, 1, "rotating refresh token must only be consumed once");
  releaseRefresh();
  const [firstEnv, secondEnv] = await Promise.all([first, second]);
  assert.equal(firstEnv.CTRADER_ACCESS_TOKEN, "shared-new-access-token");
  assert.equal(secondEnv.CTRADER_ACCESS_TOKEN, "shared-new-access-token");
  assert.deepEqual(await state.storage.get("ctraderOAuthTokenState"), {
    accessToken: "shared-new-access-token",
    refreshToken: "shared-new-refresh-token",
    expiresAtMs: (await state.storage.get("ctraderOAuthTokenState")).expiresAtMs,
    tokenType: "bearer",
  });
  assert.ok(Number.isSafeInteger((await state.storage.get("ctraderOAuthTokenState")).expiresAtMs));
});

test("cTrader hub fails closed on token refresh failure without opening an adapter", async () => {
  const state = makeState();
  let adapterCreations = 0;
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
    CTRADER_CLIENT_ID: "client-id", CTRADER_CLIENT_SECRET: "client-secret",
    CTRADER_REFRESH_TOKEN: "refresh-token",
  }, {
    adapterFactory: () => { adapterCreations += 1; return fakeAdapterFactory({}, {}); },
    fetchImpl: async () => new Response("unavailable", { status: 503 }),
  });
  await assert.rejects(() => hub.ensureStarted("EURUSD"), /ctrader_token_refresh_http_503/);
  assert.equal(adapterCreations, 0);
});


test("cTrader pair switch waits for downstream close confirmation before starting the replacement feed", async () => {
  const state = makeState();
  const starts = [];
  const adapterFactory = () => {
    let connected = false;
    return {
      async start(symbol) { starts.push(symbol); connected = true; return this.health(); },
      async stop() { connected = false; return { stopped: true }; },
      health() { return { status: connected ? "live" : "stopped", connected, lastError: null }; },
    };
  };
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD,GBPUSD",
  }, { adapterFactory });
  await hub.ensureStarted("EURUSD");

  const listeners = new Map();
  const downstream = {
    readyState: 1,
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    close() {
      this.readyState = 2;
      setTimeout(() => {
        this.readyState = 3;
        for (const listener of listeners.get("close") ?? []) listener();
      }, 25);
    },
  };
  state.sockets.push(downstream);

  const switching = hub.ensureStarted("GBPUSD");
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(starts, ["EURUSD"]);
  assert.equal(downstream.readyState, 2);

  await switching;
  assert.equal(downstream.readyState, 3);
  assert.deepEqual(starts, ["EURUSD", "GBPUSD"]);
  assert.equal(hub.health().symbol, "GBPUSD");
});

test("cTrader hub fences delayed callbacks from a stopped pair and stopped lifecycle", async () => {
  const state = makeState();
  const callbackSets = [];
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD,GBPUSD",
  }, {
    adapterFactory: (_env, callbacks) => {
      callbackSets.push(callbacks);
      let connected = false;
      return {
        async start() { connected = true; return this.health(); },
        async stop() { connected = false; return { stopped: true }; },
        health() { return { status: connected ? "live" : "stopped", connected, lastError: null }; },
      };
    },
  });
  const firstDownstream = {
    readyState: 1,
    sent: [],
    send(value) { this.sent.push(JSON.parse(value)); },
    close() { this.readyState = 3; },
  };
  state.sockets.push(firstDownstream);

  await hub.ensureStarted("EURUSD");
  const oldPairCallbacks = callbackSets[0];
  await hub.ensureStarted("GBPUSD");

  const replacementDownstream = {
    readyState: 1,
    sent: [],
    send(value) { this.sent.push(JSON.parse(value)); },
    close() { this.readyState = 3; },
  };
  state.sockets.push(replacementDownstream);

  oldPairCallbacks.onEvent({ type: "depth_delta", symbol: "EURUSD", revision: 1 });
  oldPairCallbacks.onStatus({ status: "disconnected", detail: "late_old_pair_status" });
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(replacementDownstream.sent.length, 0,
    "callbacks from the previous adapter must not cross the pair boundary");
  assert.equal(hub.health().symbol, "GBPUSD");
  assert.equal(hub.health().connected, true);

  const currentPairCallbacks = callbackSets[1];
  currentPairCallbacks.onEvent({ type: "depth_delta", symbol: "GBPUSD", revision: 2 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(replacementDownstream.sent.some(item =>
    item.type === "market_data" && item.symbol === "GBPUSD"
  ), true, "the current adapter must continue publishing its own selected-pair events");

  await hub.stopAll();
  const sentAtStop = replacementDownstream.sent.length;
  currentPairCallbacks.onEvent({ type: "depth_delta", symbol: "GBPUSD", revision: 3 });
  currentPairCallbacks.onStatus({ status: "live", detail: "late_after_global_off" });
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(replacementDownstream.sent.length, sentAtStop,
    "callbacks after confirmed Global OFF must not publish or mutate feed status");
  assert.equal(hub.health().connected, false);
  assert.equal(hub.health().status, "stopped");
});

test("cTrader quota shutdown waits for downstream close confirmation", async () => {
  const state = makeState();
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  await hub.ensureStarted("EURUSD");

  const listeners = new Map();
  const downstream = {
    readyState: 1,
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    close() {
      this.readyState = 2;
      setTimeout(() => {
        this.readyState = 3;
        for (const listener of listeners.get("close") ?? []) listener();
      }, 25);
    },
  };
  state.sockets.push(downstream);

  let settled = false;
  const stopping = hub.stopForQuota("test_quota").then(value => {
    settled = true;
    return value;
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(settled, false);
  assert.equal(downstream.readyState, 2);

  assert.equal(await stopping, true);
  assert.equal(downstream.readyState, 3);
  assert.equal(hub.health().connected, false);
});

test("cTrader renews the account-level active-time reservation even while its provider reservation remains valid", async () => {
  const state = makeState();
  const db = makeDb(1);
  let accountReservations = 0;
  let providerReservations = 0;
  const accountQuotaGuard = {
    available: true,
    reserveActiveWindow(now) {
      accountReservations += 1;
      return { ok: true, untilMs: now + 60_000 };
    },
    reserveFrames() { return true; },
  };
  const quotaGuard = {
    reserveActiveWindow(now) {
      providerReservations += 1;
      return { ok: true, untilMs: now + 300_000 };
    },
    reserveFrames() { return true; },
  };
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory, accountQuotaGuard, quotaGuard });

  assert.equal(await hub.reserveQuotaWindow(), true);
  assert.equal(accountReservations, 1);
  assert.equal(providerReservations, 1);

  // Simulate the shorter account-wide lease expiring before the provider lease.
  hub.accountActiveQuotaReservedUntilMs = Date.now() - 1;
  assert.equal(hub.activeQuotaReservedUntilMs > Date.now(), true);
  assert.equal(await hub.reserveQuotaWindow(), true);

  assert.equal(accountReservations, 2);
  assert.equal(providerReservations, 1);
  assert.equal(hub.accountActiveQuotaReservedUntilMs > Date.now(), true);
  assert.equal(hub.activeQuotaReservedUntilMs > Date.now(), true);

  // The inverse expiry renews only the provider lease, not the account lease.
  hub.activeQuotaReservedUntilMs = Date.now() - 1;
  assert.equal(await hub.reserveQuotaWindow(), true);
  assert.equal(accountReservations, 2);
  assert.equal(providerReservations, 2);
  assert.equal(hub.accountActiveQuotaReservedUntilMs > Date.now(), true);
  assert.equal(hub.activeQuotaReservedUntilMs > Date.now(), true);
});

test("cTrader quota alarm stops the upstream feed when global control was switched OFF", async () => {
  const state = makeState();
  const db = makeDb(1);
  let stops = 0;
  const adapterFactory = () => {
    let connected = false;
    return {
      async start() { connected = true; return this.health(); },
      async stop() { stops += 1; connected = false; return { stopped: true }; },
      health() { return { status: connected ? "live" : "stopped", connected, lastError: null }; },
    };
  };
  const hub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory });
  await hub.ensureStarted("EURUSD");
  assert.equal(hub.health().connected, true);
  assert.equal(await state.storage.get("alarm") > Date.now(), true);

  // Simulate an owner/server OFF arriving between scheduled quota alarms.
  db.setEnabled(0);
  await hub.alarm();

  assert.equal(stops, 1);
  assert.equal(hub.health().connected, false);
  assert.equal(hub.health().status, "stopped");
  assert.equal(await state.storage.get("alarm"), undefined);
  assert.equal((await state.storage.get("ctraderManualRestartRequired")).required, true);
});


test("cTrader pair switch closes the previous upstream before awaiting OAuth token refresh", async () => {
  const state = makeState();
  await state.storage.put("ctraderOAuthTokenState", {
    accessToken: "current-access-token", refreshToken: "current-refresh-token",
    expiresAtMs: Date.now() + 60 * 60 * 1000, tokenType: "bearer",
  });
  const order = [];
  const adapterFactory = (env, callbacks) => {
    const adapter = fakeAdapterFactory(env, callbacks);
    const stop = adapter.stop.bind(adapter);
    adapter.stop = async () => {
      order.push("previous-upstream-stopped");
      return stop();
    };
    return adapter;
  };
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD,GBPUSD",
    CTRADER_CLIENT_ID: "client-id", CTRADER_CLIENT_SECRET: "client-secret",
    CTRADER_REFRESH_TOKEN: "initial-refresh-token",
  }, {
    adapterFactory,
    fetchImpl: async () => {
      order.push("oauth-refresh-started");
      return Response.json({
        accessToken: "replacement-access-token", refreshToken: "replacement-refresh-token",
        expiresIn: 2_628_000, tokenType: "bearer",
      });
    },
  });

  await hub.ensureStarted("EURUSD");
  await state.storage.put("ctraderOAuthTokenState", {
    accessToken: "expiring-access-token", refreshToken: "rotated-refresh-token",
    expiresAtMs: Date.now() - 1, tokenType: "bearer",
  });
  await hub.ensureStarted("GBPUSD");

  assert.deepEqual(order.slice(0, 2), [
    "previous-upstream-stopped",
    "oauth-refresh-started",
  ]);
  assert.equal(hub.activeSymbol, "GBPUSD");
  assert.equal(hub.health().connected, true);
  await hub.stopAll();
});


test("concurrent cTrader pair switches serialize upstream ownership", async () => {
  const metrics = { activeAdapters: 0, maximumActiveAdapters: 0, starts: [] };
  const hub = new CtraderMarketHub(makeState(), {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD,GBPUSD,USDJPY",
  }, {
    adapterFactory: () => {
      let connected = false;
      return {
        async start(symbol) {
          if (connected) throw new Error("test_adapter_already_connected");
          connected = true;
          metrics.activeAdapters += 1;
          metrics.maximumActiveAdapters = Math.max(metrics.maximumActiveAdapters, metrics.activeAdapters);
          metrics.starts.push(symbol);
          await new Promise(resolve => setImmediate(resolve));
          return this.health();
        },
        async stop() {
          if (connected) {
            await new Promise(resolve => setImmediate(resolve));
            connected = false;
            metrics.activeAdapters -= 1;
          }
          return { stopped: true };
        },
        health() {
          return {
            status: connected ? "live" : "stopped",
            connected,
            readOnly: true,
            sequenceAvailable: false,
            lastError: null,
          };
        },
      };
    },
  });

  await hub.ensureStarted("EURUSD");
  const switchToGbp = hub.ensureStarted("GBPUSD");
  const switchToUsdjpy = hub.ensureStarted("USDJPY");
  const results = await Promise.allSettled([switchToGbp, switchToUsdjpy]);

  assert.deepEqual(results.map(result => result.status), ["fulfilled", "fulfilled"]);
  assert.deepEqual(metrics.starts, ["EURUSD", "GBPUSD", "USDJPY"]);
  assert.equal(metrics.maximumActiveAdapters, 1,
    "a pair switch must close the previous upstream before starting the next");
  assert.equal(metrics.activeAdapters, 1);
  const stopped = await hub.stopAll();
  assert.equal(stopped.confirmed, true);
  assert.equal(metrics.activeAdapters, 0);
});


test("simultaneous initial cTrader starts never create multiple upstream adapters", async () => {
  const metrics = { active: 0, maximum: 0, starts: [] };
  const hub = new CtraderMarketHub(makeState(), {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD,GBPUSD,USDJPY",
  }, {
    adapterFactory: () => {
      let connected = false;
      return {
        async start(symbol) {
          connected = true;
          metrics.active += 1;
          metrics.maximum = Math.max(metrics.maximum, metrics.active);
          metrics.starts.push(symbol);
          await new Promise(resolve => setImmediate(resolve));
          return this.health();
        },
        async stop() {
          if (connected) {
            await new Promise(resolve => setImmediate(resolve));
            connected = false;
            metrics.active -= 1;
          }
          return { stopped: true };
        },
        health() {
          return { status: connected ? "live" : "stopped", connected, readOnly: true,
            sequenceAvailable: false, lastError: null };
        },
      };
    },
  });

  const results = await Promise.allSettled([
    hub.ensureStarted("EURUSD"),
    hub.ensureStarted("GBPUSD"),
    hub.ensureStarted("USDJPY"),
  ]);
  assert.deepEqual(results.map(result => result.status), ["fulfilled", "fulfilled", "fulfilled"]);
  assert.deepEqual(metrics.starts, ["EURUSD", "GBPUSD", "USDJPY"]);
  assert.equal(metrics.maximum, 1);
  assert.equal(metrics.active, 1);
  const stopped = await hub.stopAll();
  assert.equal(stopped.confirmed, true);
  assert.equal(metrics.active, 0);
});

test("cTrader Global OFF clears its close-confirmation timer after downstream CLOSED", async () => {
  const state = makeState();
  const socket = {
    readyState: 1,
    addEventListener(type, listener) { if (type === "close") this.onClose = listener; },
    close() {
      this.readyState = 2;
      setImmediate(() => { this.readyState = 3; this.onClose?.(); });
    },
  };
  state.sockets.push(socket);
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1), CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory: fakeAdapterFactory });
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  let created = 0;
  let cleared = 0;
  globalThis.setTimeout = (...args) => { created += 1; return originalSetTimeout(...args); };
  globalThis.clearTimeout = handle => { cleared += 1; return originalClearTimeout(handle); };
  try {
    const result = await hub.stopAll();
    assert.equal(result.confirmed, true);
    assert.equal(socket.readyState, 3);
    assert.equal(created, 1);
    assert.equal(cleared, 1);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});


test("cTrader stops before broadcast when either active-time quota reservation has expired", async () => {
  for (const expired of [
    {
      field: "accountActiveQuotaReservedUntilMs",
      reason: "account_daily_active_duration_budget_exhausted",
    },
    {
      field: "activeQuotaReservedUntilMs",
      reason: "ctrader_daily_active_duration_budget_exhausted",
    },
  ]) {
    const state = makeState();
    const db = makeDb(1);
    const hub = new CtraderMarketHub(state, {
      DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
    }, { adapterFactory: fakeAdapterFactory });
    await hub.ensureStarted("EURUSD");
    let broadcastCalls = 0;
    hub.broadcast = () => { broadcastCalls += 1; };
    hub[expired.field] = Date.now() - 1;

    assert.equal(await hub.handleAdapterEvent({
      type: "depth_delta", symbol: "EURUSD", revision: 1,
    }), false);
    assert.equal(broadcastCalls, 0);
    assert.equal(hub.health().status, "quota_stopped");
    assert.equal(hub.health().lastError, expired.reason);
    assert.equal(
      (await db.prepare("SELECT enabled FROM ctrader_market_data_control WHERE id=1").first()).enabled,
      1,
    );
    assert.equal((await state.storage.get("ctraderManualRestartRequired")).required, true);
  }
});

test("cTrader OFF latch fences a fresh hub instance when durable storage is retained", async () => {
  const state = makeState();
  const db = makeDb(1);
  let adapterCreations = 0;
  const adapterFactory = (...args) => {
    adapterCreations += 1;
    return fakeAdapterFactory(...args);
  };

  const firstHub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory });
  await firstHub.ensureStarted("EURUSD");
  const stopped = await firstHub.stopAll();
  assert.equal(stopped.confirmed, true);
  assert.equal((await state.storage.get("ctraderManualRestartRequired")).required, true);

  // Reconstruct the hub with the same durable-storage backing. This verifies
  // instance re-creation semantics in the unit harness; it does not claim to
  // simulate a Cloudflare platform eviction or production restore.
  db.setEnabled(1);
  const nextHub = new CtraderMarketHub(state, {
    DB: db, CTRADER_ALLOWED_SYMBOLS: "EURUSD",
  }, { adapterFactory });

  await assert.rejects(
    () => nextHub.ensureStarted("EURUSD"),
    /explicit_on_required_after_shutdown/,
  );
  assert.equal(adapterCreations, 1, "the fresh instance must not create another provider adapter");
  assert.equal(nextHub.health().connected, false);
});


test("cTrader global OFF fences an OAuth refresh already in flight before adapter creation", async () => {
  const state = makeState();
  await state.storage.put("ctraderOAuthTokenState", {
    accessToken: "expired-access-token",
    refreshToken: "single-use-refresh-token",
    expiresAtMs: Date.now() - 1,
    tokenType: "bearer",
  });
  let adapterCreations = 0;
  let releaseRefresh;
  let refreshStartedResolve;
  const refreshStarted = new Promise(resolve => { refreshStartedResolve = resolve; });
  const refreshGate = new Promise(resolve => { releaseRefresh = resolve; });
  const hub = new CtraderMarketHub(state, {
    DB: makeDb(1),
    CTRADER_ALLOWED_SYMBOLS: "EURUSD",
    CTRADER_CLIENT_ID: "client-id",
    CTRADER_CLIENT_SECRET: "client-secret",
    CTRADER_REFRESH_TOKEN: "stale-bootstrap-token",
  }, {
    adapterFactory: () => {
      adapterCreations += 1;
      return fakeAdapterFactory({}, {});
    },
    fetchImpl: async () => {
      refreshStartedResolve();
      await refreshGate;
      return Response.json({
        accessToken: "refreshed-access-token",
        refreshToken: "rotated-refresh-token",
        expiresIn: 3600,
        tokenType: "bearer",
      });
    },
  });

  const starting = hub.ensureStarted("EURUSD");
  await refreshStarted;
  const stopping = hub.stopAll();
  await new Promise(resolve => setImmediate(resolve));
  releaseRefresh();

  await assert.rejects(starting, /global_off_interrupted_start/);
  const stopped = await stopping;
  assert.equal(stopped.confirmed, true);
  assert.equal(adapterCreations, 0);
  assert.equal(hub.adapter, null);
  assert.equal(hub.health().connected, false);
  assert.equal((await state.storage.get("ctraderManualRestartRequired")).required, true);
  assert.equal((await state.storage.get("ctraderOAuthTokenState")).refreshToken, "rotated-refresh-token");
});
