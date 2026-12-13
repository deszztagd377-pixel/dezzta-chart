import test from "node:test";
import assert from "node:assert/strict";
import { BinanceSpotUpstream } from "./binance-spot-upstream.mjs";

function makeContext() {
  return {
    storage: {
      async setAlarm() {},
      async deleteAlarm() {},
    },
    waitUntil(promise) { return promise; },
  };
}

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
