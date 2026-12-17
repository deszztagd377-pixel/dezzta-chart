import test from "node:test";
import assert from "node:assert/strict";
import { CtraderMarketHub } from "./ctrader-market-hub.mjs";

function makeState() {
  const sockets = [];
  return {
    sockets,
    getWebSockets: () => sockets,
    acceptWebSocket(socket) { sockets.push(socket); },
  };
}
function makeDb(enabled = 1) {
  return { prepare() { return { async first() { return { enabled }; } }; } };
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
