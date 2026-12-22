import test from "node:test";
import assert from "node:assert/strict";
import { shouldDeferGlobalOffCleanup } from "./public-wss-smoke-policy.mjs";

test("standalone Binance live smoke does not defer Global OFF when cTrader is not being probed", () => {
  assert.equal(shouldDeferGlobalOffCleanup({
    requireGlobalOff: true, requireSpotLive: true, requireCtraderLive: false,
  }), false);
});

test("combined authenticated Binance and cTrader probes defer cleanup until final Global OFF", () => {
  assert.equal(shouldDeferGlobalOffCleanup({
    requireGlobalOff: true, requireSpotLive: true, requireCtraderLive: true,
  }), true);
});

test("deferred cleanup is disabled when strict Global OFF closeout is disabled", () => {
  assert.equal(shouldDeferGlobalOffCleanup({
    requireGlobalOff: false, requireSpotLive: true, requireCtraderLive: true,
  }), false);
});

test("cTrader-only or unarmed provider probes never defer Global OFF", () => {
  assert.equal(shouldDeferGlobalOffCleanup({
    requireGlobalOff: true, requireSpotLive: false, requireCtraderLive: true,
  }), false);
  assert.equal(shouldDeferGlobalOffCleanup({
    requireGlobalOff: true, requireSpotLive: false, requireCtraderLive: false,
  }), false);
});
