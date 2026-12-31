import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { shouldAssertAllFeedsRemainOff, shouldDeferGlobalOffCleanup } from "./public-wss-smoke-policy.mjs";

test("default production WSS smoke measures real public Binance WSS without exchange credentials", async () => {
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

test("Global OFF cleanup is deferred only for an authenticated Binance Spot live probe", () => {
  assert.equal(shouldDeferGlobalOffCleanup({ requireGlobalOff: true, requireSpotLive: true }), true);
  assert.equal(shouldDeferGlobalOffCleanup({ requireGlobalOff: true, requireSpotLive: false }), false);
  assert.equal(shouldDeferGlobalOffCleanup({ requireGlobalOff: false, requireSpotLive: true }), false);
});

test("unauthenticated readiness smoke enforces all feeds OFF when no Spot live probe is selected", async () => {
  assert.equal(shouldAssertAllFeedsRemainOff({ requireGlobalOff: false, hasSpotSmokeInputs: false }), true);
  assert.equal(shouldAssertAllFeedsRemainOff({ requireGlobalOff: false, hasSpotSmokeInputs: true }), false);
  assert.equal(shouldAssertAllFeedsRemainOff({ requireGlobalOff: true, hasSpotSmokeInputs: false }), false);
  const smoke = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  assert.match(smoke, /legacyProviders\?\.ctrader, "retired"/);
  assert.match(smoke, /ctraderHandshake\.status, 410/);
  assert.match(smoke, /provider_retired/);
  assert.doesNotMatch(smoke, /CTRADER_SMOKE_ID_TOKEN|REQUIRE_AUTHENTICATED_CTRADER_LIVE/);
});

test("manual production WSS closeout exposes only Binance live proof and persisted Global OFF", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/wss-production-smoke.yml", import.meta.url), "utf8");
  for (const name of ["require_authenticated_spot_live", "require_authenticated_global_off"]) {
    assert.match(workflow, new RegExp("^      " + name + ":", "m"));
  }
  assert.doesNotMatch(workflow, /require_authenticated_ctrader_live|CTRADER_SMOKE_ID_TOKEN|REQUIRE_AUTHENTICATED_CTRADER_LIVE/);
  const smoke = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  assert.match(smoke, /strict production smoke requires SPOT_SMOKE_ID_TOKEN, SPOT_SMOKE_SYMBOL and SPOT_SMOKE_CANONICAL_ID/);
  assert.match(smoke, /strict production Global OFF smoke requires GLOBAL_OFF_SMOKE_ID_TOKEN/);
});

test("production WSS deployment exposes only the Binance live probe; legacy cTrader is OFF-only", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  assert.match(workflow, /^      probe_binance_live:/m);
  assert.doesNotMatch(workflow, /probe_ctrader_live|PROBE_CTRADER_LIVE|CTRADER_SMOKE_ID_TOKEN|REQUIRE_AUTHENTICATED_CTRADER_LIVE/);
  assert.match(workflow, /REQUIRE_AUTHENTICATED_GLOBAL_OFF: \$\{\{ inputs\.probe_binance_live \}\}/);
  assert.match(workflow, /state\.legacyProviders\?\.ctrader, "retired"/);
  assert.match(workflow, /legacyCtrader: true/);
  assert.match(workflow, /state\.spot\?\.ingestEnabled, false/);
});

test("Global OFF uses the server-wide admin route and confirms legacy cTrader shutdown only", async () => {
  const smoke = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  assert.match(smoke, /\/v1\/admin\/market-feeds\/global/);
  assert.match(smoke, /shutdowns\?\.legacyCtrader/);
  assert.match(smoke, /afterOff\.body\?\.legacyProviders\?\.ctrader, "retired"/);
  assert.doesNotMatch(smoke, /\/v1\/owner\/market-feeds\/off/);
  const deploy = await readFile(new URL("../../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  assert.match(deploy, /legacyCtrader: true/);
});

test("native backend deployment preserves owner-managed runtime approval and feed variables", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("run: npx --yes wrangler@4 deploy --keep-vars --config cloudflare/native-backend/wrangler.jsonc"));
  assert.ok(!workflow.includes("run: npx --yes wrangler@4 deploy --config cloudflare/native-backend/wrangler.jsonc"));
});

test("Production WSS smoke summary distinguishes readiness, Binance live proof and cTrader retirement", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/wss-production-smoke.yml", import.meta.url), "utf8");
  assert.match(workflow, /Authenticated Binance Spot live event: NOT RUN \(CI default mode\)/);
  assert.match(workflow, /cTrader provider: RETIRED/);
  assert.match(workflow, /Authenticated persisted Global OFF: NOT RUN \(CI default mode\)/);
  assert.match(workflow, /does not prove authenticated live-provider acceptance/);
  assert.match(workflow, /READINESS_OUTCOME/);
  assert.match(workflow, /AUTHENTICATED_OUTCOME/);
});
