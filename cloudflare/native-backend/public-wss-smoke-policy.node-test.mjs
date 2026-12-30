import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { shouldAssertAllFeedsRemainOff, shouldDeferGlobalOffCleanup } from "./public-wss-smoke-policy.mjs";

test("default production WSS smoke measures real public Binance WSS and synchronized depth without exchange credentials", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/wss-production-smoke.yml", import.meta.url), "utf8");
  assert.match(workflow, /name: Verify Binance public WSS and sequence-synchronized depth without API credentials/);
  assert.match(workflow, /LIVE_BENCHMARK_SYMBOL: BTCUSDT/);
  assert.match(workflow, /LIVE_BENCHMARK_DURATION_MS: "15000"/);
  assert.match(workflow, /node cloudflare\/native-backend\/benchmark-binance-spot-live\.mjs/);
  const benchmark = await readFile(new URL("./benchmark-binance-spot-live.mjs", import.meta.url), "utf8");
  assert.match(benchmark, /wss:\/\/data-stream\.binance\.vision/);
  assert.match(benchmark, /depth_sync/);
  assert.doesNotMatch(benchmark, /BINANCE_API_KEY|BINANCE_SECRET_KEY/);
});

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

test("cTrader-only authenticated Global OFF is valid without a Binance live probe", async () => {
  const smoke = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  assert.match(smoke, /requireAuthenticatedSpotLive \|\| requireAuthenticatedCtraderLive/);
  assert.doesNotMatch(smoke, /assert\.equal\(\s*requireAuthenticatedSpotLive,\s*true/);
  assert.match(smoke, /strict production Global OFF closeout requires at least one authenticated provider live proof/);
});

test("unauthenticated readiness smoke enforces Global OFF while allowing provider availability gates for user-scoped opt-in", async () => {
  assert.equal(shouldAssertAllFeedsRemainOff({
    requireGlobalOff: false, hasSpotSmokeInputs: false, hasCtraderSmokeInputs: false,
  }), true);
  const smoke = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  const start = smoke.indexOf("if (shouldAssertAllFeedsRemainOff({");
  const end = smoke.indexOf("const fakeTicket", start);
  const noAuthAssertions = smoke.slice(start, end);
  assert.match(noAuthAssertions, /websocketServerEnabled, false/);
  assert.match(noAuthAssertions, /ohlcv\?\.serverEnabled, false/);
  assert.doesNotMatch(noAuthAssertions, /spot\.ingestEnabled, false/);
  assert.doesNotMatch(noAuthAssertions, /ctrader\.enabled, false/);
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


test("manual production WSS closeout defaults to authenticated Binance and cTrader live proof plus persisted Global OFF", async () => {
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
  assert.equal(defaults.get("require_authenticated_ctrader_live"), "true",
    "combined production closeout must require an authenticated cTrader depth event by default");
  assert.ok(workflow.includes("secrets.CTRADER_SMOKE_ID_TOKEN != '' && vars.CTRADER_SMOKE_SYMBOL != '' && vars.CTRADER_SMOKE_EXPECT_ENABLED == 'true'"),
    "configured owner credentials, canonical symbol and explicit ON state must automatically arm cTrader depth proof");
  const smoke = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  assert.match(smoke, /strict production smoke requires SPOT_SMOKE_ID_TOKEN, SPOT_SMOKE_SYMBOL and SPOT_SMOKE_CANONICAL_ID/);
  assert.match(smoke, /strict production Global OFF smoke requires GLOBAL_OFF_SMOKE_ID_TOKEN/);
});

test("production WSS dispatch retains strict cTrader depth proof when explicitly enabled", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/wss-production-smoke.yml", import.meta.url), "utf8");
  assert.match(workflow, /^      require_authenticated_ctrader_live:\n        description: Fail unless authenticated cTrader WSS upgrade and a real market-depth delta are observed\n        required: true\n        default: true\n        type: boolean$/m);
  const smoke = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  assert.match(smoke, /requireAuthenticatedCtraderLive/);
  assert.match(smoke, /eventType === "depth_delta"/);
});

test("production WSS deployment exposes independent Binance and cTrader live probes, both OFF by default", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  for (const name of ["probe_binance_live", "probe_ctrader_live"]) {
    const match = workflow.match(new RegExp("^      " + name + ":\\n[\\s\\S]*?        default: (true|false)", "m"));
    assert.ok(match, name + " input must be declared");
    assert.equal(match[1], "false", name + " must remain opt-in");
  }
  assert.ok(workflow.includes("REQUIRE_AUTHENTICATED_SPOT_LIVE: ${{ inputs.probe_binance_live }}"));
  assert.ok(workflow.includes("REQUIRE_AUTHENTICATED_CTRADER_LIVE: ${{ inputs.probe_ctrader_live }}"));
  assert.ok(workflow.includes("REQUIRE_AUTHENTICATED_GLOBAL_OFF: ${{ inputs.probe_binance_live || inputs.probe_ctrader_live }}"));
  assert.ok(workflow.includes("DEFER_GLOBAL_OFF_CLEANUP: ${{ inputs.probe_binance_live && inputs.probe_ctrader_live }}"));
  assert.ok(workflow.includes("if: ${{ always() && (inputs.probe_binance_live || inputs.probe_ctrader_live) }}"));
});

test("Binance-only live probe requires DEZZTA ticket but does not require cTrader credentials", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  const start = workflow.indexOf("if: ${{ inputs.probe_binance_live || inputs.probe_ctrader_live }}");
  const end = workflow.indexOf("      - name: Keep provider feeds OFF", start);
  assert.ok(start >= 0 && end > start);
  const block = workflow.slice(start, end);
  const script = block.slice(block.indexOf("        run: |"));
  const spotGate = script.indexOf('if [ "$PROBE_BINANCE_LIVE" = "true" ]; then');
  const ctraderGate = script.indexOf('if [ "$PROBE_CTRADER_LIVE" = "true" ]; then');
  assert.ok(spotGate >= 0 && ctraderGate > spotGate);
  assert.ok(script.indexOf("SPOT_SMOKE_ID_TOKEN") < ctraderGate,
    "Binance ticket must be checked in the Binance branch, not required for cTrader");
  assert.ok(script.indexOf("Binance itself requires no API key") >= 0);
  assert.ok(script.indexOf("CTRADER_SMOKE_ID_TOKEN") > ctraderGate,
    "cTrader credentials must be checked only inside the cTrader selection");
  assert.ok(script.includes("Keep cTrader OFF during a Binance-only live probe"));
  assert.ok(script.includes("GLOBAL_OFF_SMOKE_ID_TOKEN"));
});

test("cTrader-only live probe does not require Binance ticket and both probes retain fail-safe Global OFF", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  const start = workflow.indexOf("if: ${{ inputs.probe_binance_live || inputs.probe_ctrader_live }}");
  const end = workflow.indexOf("      - name: Keep provider feeds OFF", start);
  const block = workflow.slice(start, end);
  const ctraderGate = block.indexOf('if [ "$PROBE_CTRADER_LIVE" = "true" ]; then');
  assert.ok(ctraderGate >= 0);
  assert.ok(block.indexOf("Keep Binance OFF during a cTrader-only live probe") > ctraderGate);
  assert.ok(workflow.includes("name: Enforce persisted Global OFF even if an authenticated live probe fails"));
  assert.ok(workflow.includes("state.spot?.ingestEnabled, false"));
  assert.ok(workflow.includes("state.ctrader?.enabled, false"));
});

test("native backend deployment preserves owner-managed runtime approval and feed variables", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("run: npx --yes wrangler@4 deploy --keep-vars --config cloudflare/native-backend/wrangler.jsonc"));
  assert.ok(!workflow.includes("run: npx --yes wrangler@4 deploy --config cloudflare/native-backend/wrangler.jsonc"));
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
  assert.ok(workflow.includes("REQUIRE_CTRADER: ${{ inputs.require_authenticated_ctrader_live || (secrets.CTRADER_SMOKE_ID_TOKEN != '' && vars.CTRADER_SMOKE_SYMBOL != '' && vars.CTRADER_SMOKE_EXPECT_ENABLED == 'true') }}"),
    "the smoke summary must mirror automatic owner-authorized cTrader depth selection");
  assert.match(workflow, /GLOBAL_OFF_OUTCOME/);
});
