import test from "node:test";
import assert from "node:assert/strict";
import { CtraderMarketHub } from "./ctrader-market-hub.mjs";

function makeState(sockets = []) {
  return { getWebSockets: () => sockets };
}

test("legacy cTrader Durable Object reports retired and cannot start feeds or issue OAuth material", async () => {
  const hub = new CtraderMarketHub(makeState());
  const health = await hub.fetch(new Request("https://ctrader-hub.internal/internal/health"));
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    provider: "ctrader_open_api",
    status: "retired",
    connected: false,
    retired: true,
    readOnly: true,
    sequenceAvailable: false,
    lastError: null,
  });

  for (const [path, method] of [
    ["/internal/start", "POST"],
    ["/internal/enable", "POST"],
    ["/internal/oauth/adapter-env", "POST"],
    ["/connect", "GET"],
  ]) {
    const response = await hub.fetch(new Request("https://ctrader-hub.internal" + path, { method }));
    assert.equal(response.status, 410, path);
    assert.deepEqual(await response.json(), { error: "provider_retired" }, path);
  }
});

test("legacy Global OFF stop closes remaining downstream sockets and confirms shutdown", async () => {
  const sockets = [
    {
      readyState: 1,
      addEventListener(type, listener) { if (type === "close") this.onClose = listener; },
      close() { this.readyState = 3; this.onClose?.(); },
    },
    { readyState: 3, close() { throw new Error("already closed socket must not be closed twice"); } },
  ];
  const hub = new CtraderMarketHub(makeState(sockets));
  const response = await hub.fetch(new Request("https://ctrader-hub.internal/internal/stop", { method: "POST" }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    provider: "ctrader_open_api",
    stopped: true,
    confirmed: true,
    retired: true,
    upstreamCloseConfirmed: true,
    legacyUpstreamState: "not_instantiated",
    closedSockets: 2,
    downstreamCloseFailures: 0,
  });
});

test("legacy stop fails closed when a downstream socket does not close", async () => {
  const hub = new CtraderMarketHub(makeState([{
    readyState: 1,
    addEventListener() {},
    close() { this.readyState = 2; },
  }]));
  const response = await hub.fetch(new Request("https://ctrader-hub.internal/internal/stop", { method: "POST" }));
  assert.equal(response.status, 503);
  const result = await response.json();
  assert.equal(result.confirmed, false);
  assert.equal(result.downstreamCloseFailures, 1);
});
