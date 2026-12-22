import test from "node:test";
import assert from "node:assert/strict";
import { shouldAssertAllFeedsRemainOff, shouldDeferGlobalOffCleanup } from "./public-wss-smoke-policy.mjs";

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

test("unauthenticated public readiness smoke requires every provider to remain OFF", () => {
  assert.equal(shouldAssertAllFeedsRemainOff({
    requireGlobalOff: false, hasSpotSmokeInputs: false, hasCtraderSmokeInputs: false,
  }), true);
});

test("authenticated provider probes use their explicit lifecycle assertions instead of the no-auth OFF assertion", () => {
  assert.equal(shouldAssertAllFeedsRemainOff({
    requireGlobalOff: false, hasSpotSmokeInputs: true, hasCtraderSmokeInputs: false,
  }), false);
  assert.equal(shouldAssertAllFeedsRemainOff({
    requireGlobalOff: false, hasSpotSmokeInputs: false, hasCtraderSmokeInputs: true,
  }), false);
});

test("authenticated Global OFF closeout owns the final OFF assertion", () => {
  assert.equal(shouldAssertAllFeedsRemainOff({
    requireGlobalOff: true, hasSpotSmokeInputs: false, hasCtraderSmokeInputs: false,
  }), false);
});
