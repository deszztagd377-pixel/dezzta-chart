import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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


test("production WSS dispatch requires authenticated cTrader depth proof by default", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/wss-production-smoke.yml", import.meta.url), "utf8");
  assert.match(workflow, /^      require_authenticated_ctrader_live:\n        description: Fail unless authenticated cTrader WSS upgrade and a real market-depth delta are observed\n        required: true\n        default: true\n        type: boolean$/m);
});

test("production WSS deployment requires both authenticated providers and Global OFF before any deploy", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  const preflight = workflow.indexOf("Require owner-authorized Binance, cTrader depth, and Global OFF proof inputs before deployment");
  const firstDeploy = workflow.indexOf("Validate all three Worker deployments without publishing");
  assert.ok(preflight >= 0 && firstDeploy > preflight, "owner proof preflight must run before any Worker deployment");
  assert.ok(workflow.includes("SPOT_SMOKE_EXPECT_ENABLED: ${{ vars.SPOT_SMOKE_EXPECT_ENABLED }}"));
  assert.ok(workflow.includes("CTRADER_SMOKE_EXPECT_ENABLED: ${{ vars.CTRADER_SMOKE_EXPECT_ENABLED }}"));
  assert.match(workflow, /REQUIRE_AUTHENTICATED_SPOT_LIVE: "true"/);
  assert.match(workflow, /REQUIRE_AUTHENTICATED_CTRADER_LIVE: "true"/);
  assert.match(workflow, /REQUIRE_AUTHENTICATED_GLOBAL_OFF: "true"/);
  assert.doesNotMatch(workflow, /inputs\.require_authenticated_ctrader_live/);
});
