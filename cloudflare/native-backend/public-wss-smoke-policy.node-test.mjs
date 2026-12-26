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


test("manual production WSS closeout defaults to authenticated Binance live proof and persisted Global OFF; cTrader remains opt-in until owner configuration exists", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/wss-production-smoke.yml", import.meta.url), "utf8");
  const defaults = new Map();
  for (const name of ["require_authenticated_spot_live", "require_authenticated_ctrader_live", "require_authenticated_global_off"]) {
    const match = workflow.match(new RegExp("^      " + name + ":\\n[\\s\\S]*?        default: (true|false)", "m"));
    assert.ok(match, name + " input must be declared");
    defaults.set(name, match[1]);
  }
  assert.equal(defaults.get("require_authenticated_spot_live"), "true",
    "manual production closeout must not pass on readiness-only coverage");
  assert.equal(defaults.get("require_authenticated_global_off"), "true",
    "manual production closeout must prove owner Global OFF and persisted OFF state");
  assert.equal(defaults.get("require_authenticated_ctrader_live"), "false",
    "cTrader live depth remains an explicit owner opt-in until its production credentials and canonical mappings are configured");
  assert.ok(workflow.includes("secrets.CTRADER_SMOKE_ID_TOKEN != '' && vars.CTRADER_SMOKE_SYMBOL != '' && vars.CTRADER_SMOKE_EXPECT_ENABLED == 'true'"),
    "configured owner credentials, canonical symbol and explicit ON state must automatically arm cTrader depth proof");
  const smoke = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  assert.match(smoke, /strict production smoke requires SPOT_SMOKE_ID_TOKEN, SPOT_SMOKE_SYMBOL and SPOT_SMOKE_CANONICAL_ID/);
  assert.match(smoke, /strict production Global OFF smoke requires GLOBAL_OFF_SMOKE_ID_TOKEN/);
});

test("production WSS dispatch retains strict cTrader depth proof when explicitly enabled", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/wss-production-smoke.yml", import.meta.url), "utf8");
  assert.match(workflow, /^      require_authenticated_ctrader_live:\n        description: Fail unless authenticated cTrader WSS upgrade and a real market-depth delta are observed\n        required: true\n        default: false\n        type: boolean$/m);
  const smoke = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  assert.match(smoke, /requireAuthenticatedCtraderLive/);
  assert.match(smoke, /eventType === "depth_delta"/);
});

test("production WSS deployment defaults to an OFF-only deploy without owner live credentials", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  assert.match(workflow, /^      run_authenticated_live_probes:\n        description: .*\n        required: true\n        default: false\n        type: boolean$/m);
  const cloudflareCredentials = workflow.indexOf("Require Cloudflare deployment credentials");
  const livePreflight = workflow.indexOf("Require owner-authorized inputs only when authenticated live probes are explicitly selected");
  const firstDeploy = workflow.indexOf("Validate all three Worker deployments without publishing");
  assert.ok(cloudflareCredentials >= 0 && livePreflight > cloudflareCredentials && firstDeploy > livePreflight);
  assert.match(workflow, /if: \$\{\{ inputs\.run_authenticated_live_probes \}\}/);
  assert.match(workflow, /REQUIRE_AUTHENTICATED_SPOT_LIVE: \$\{\{ inputs\.run_authenticated_live_probes \}\}/);
  assert.match(workflow, /REQUIRE_AUTHENTICATED_CTRADER_LIVE: \$\{\{ inputs\.run_authenticated_live_probes \}\}/);
  assert.match(workflow, /REQUIRE_AUTHENTICATED_GLOBAL_OFF: \$\{\{ inputs\.run_authenticated_live_probes \}\}/);
  assert.match(workflow, /SPOT_SMOKE_EXPECT_ENABLED: \$\{\{ inputs\.run_authenticated_live_probes && vars\.SPOT_SMOKE_EXPECT_ENABLED \|\| 'false' \}\}/);
  assert.match(workflow, /CTRADER_SMOKE_EXPECT_ENABLED: \$\{\{ inputs\.run_authenticated_live_probes && vars\.CTRADER_SMOKE_EXPECT_ENABLED \|\| 'false' \}\}/);
  assert.match(workflow, /always\(\) && inputs\.run_authenticated_live_probes/);
});

test("authenticated WSS deployment mode still requires explicit owner tokens and provider ON state", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  const preflight = workflow.indexOf("Require owner-authorized inputs only when authenticated live probes are explicitly selected");
  const firstDeploy = workflow.indexOf("Validate all three Worker deployments without publishing");
  const block = workflow.slice(preflight, firstDeploy);
  for (const required of ["SPOT_SMOKE_ID_TOKEN", "SPOT_SMOKE_SYMBOL", "SPOT_SMOKE_CANONICAL_ID",
    "CTRADER_SMOKE_ID_TOKEN", "CTRADER_SMOKE_SYMBOL", "GLOBAL_OFF_SMOKE_ID_TOKEN"]) {
    assert.ok(block.includes(required), `authenticated live mode must require ${required}`);
  }
  assert.match(block, /SPOT_SMOKE_EXPECT_ENABLED.*true/);
  assert.match(block, /CTRADER_SMOKE_EXPECT_ENABLED.*true/);
});

test("Production WSS smoke summary separates readiness success from authenticated live acceptance", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/wss-production-smoke.yml", import.meta.url), "utf8");
  assert.match(workflow, /name: Publish exact WSS smoke coverage/);
  assert.match(workflow, /Authenticated Binance Spot live event: NOT RUN \(CI default mode\)/);
  assert.match(workflow, /Authenticated cTrader depth event: NOT RUN \(CI default mode\)/);
  assert.match(workflow, /Authenticated persisted Global OFF: NOT RUN \(CI default mode\)/);
  assert.match(workflow, /does not prove authenticated live-provider acceptance/);
  assert.match(workflow, /READINESS_OUTCOME/);
  assert.match(workflow, /EVENT_NAME.*workflow_dispatch.*AUTHENTICATED_OUTCOME/);
  assert.match(workflow, /AUTHENTICATED_OUTCOME/);
  assert.match(workflow, /GLOBAL_OFF_OUTCOME/);
});


test("combined production WSS smoke policy requires real Binance and cTrader proof before Global OFF closeout", () => {
  assert.equal(shouldDeferGlobalOffCleanup({
    requireGlobalOff: true,
    requireSpotLive: true,
    requireCtraderLive: true,
  }), true);
  assert.equal(shouldDeferGlobalOffCleanup({
    requireGlobalOff: true,
    requireSpotLive: true,
    requireCtraderLive: false,
  }), false);
});
