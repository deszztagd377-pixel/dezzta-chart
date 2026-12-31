import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { providerGateState } from "./public-wss-provider-state.mjs";

test("an intentionally OFF provider is healthy even when provider configuration is not armed", () => {
  assert.equal(providerGateState({ configurationReady: false, enabled: false }), "ready_off");
});

test("an OFF provider with unavailable configuration remains a healthy OFF state", () => {
  assert.equal(providerGateState({ configurationReady: null, enabled: false }), "ready_off");
});

test("a configured provider explicitly OFF is healthy ready_off", () => {
  assert.equal(providerGateState({ configurationReady: true, enabled: false }), "ready_off");
});

test("a fully configured provider explicitly ON is ready_on", () => {
  assert.equal(providerGateState({ configurationReady: true, enabled: true }), "ready_on");
});

test("an unconfigured provider cannot be represented as ready when ON", () => {
  assert.equal(providerGateState({ configurationReady: false, enabled: true }), "blocked_fail_closed");
});

test("missing configuration readiness fails closed when provider is ON", () => {
  assert.equal(providerGateState({ enabled: true }), "blocked_fail_closed");
});

test("null configuration readiness fails closed when provider is ON", () => {
  assert.equal(providerGateState({ configurationReady: null, enabled: true }), "blocked_fail_closed");
});

test("truthy non-boolean configuration readiness fails closed when provider is ON", () => {
  assert.equal(providerGateState({ configurationReady: "true", enabled: true }), "blocked_fail_closed");
});

test("truthy non-boolean enabled value never reports ON or healthy OFF", () => {
  assert.equal(providerGateState({ configurationReady: true, enabled: "true" }), "unknown_fail_closed");
});

test("numeric enabled value never reports ON or healthy OFF", () => {
  assert.equal(providerGateState({ configurationReady: true, enabled: 1 }), "unknown_fail_closed");
});

test("missing enabled state fails closed instead of being assumed OFF", () => {
  assert.equal(providerGateState({ configurationReady: true }), "unknown_fail_closed");
});

test("production smoke distinguishes provider availability gates from account-scoped ON state", async () => {
  const source = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  assert.match(source, /spotGateState: providerGateState\(\{ configurationReady: spotConfiguredReady, enabled: spotProviderEnabled \}\)/);
  assert.match(source, /ctraderGateState: "RETIRED"/);
  assert.match(source, /spotProviderAvailabilityMode: spotProviderEnabled \? "AVAILABLE" : "BLOCKED"/);
  assert.doesNotMatch(source, /ctraderProviderAvailabilityMode/);
  assert.match(source, /spotAccountFeedExpectedOn: expectSpotAccountFeedOn/);
  assert.doesNotMatch(source, /ctraderAccountFeedExpectedOn/);
  assert.match(source, /function requestGlobalOffProbe\(idToken = ""\)/);
  assert.match(source, /const shutdownRoute = await requestGlobalOffProbe\(\)/);
  assert.match(source, /requestGlobalOffProbe\(globalOffSmokeToken\)/);
  assert.match(source, /new URL\("\/v1\/admin\/market-feeds\/global", base\)/);
  assert.match(source, /account-scoped ON action/);
});

test("GitHub Actions summary consumes provider gate states emitted by the real smoke", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/wss-production-smoke.yml", import.meta.url), "utf8");
  assert.match(workflow, /Test provider gate state keeps intentional OFF green/);
  assert.match(workflow, /steps\.authenticated_ingress\.outputs\.spot_gate_state/);
  assert.match(workflow, /steps\.public_readiness\.outputs\.spot_gate_state/);
  assert.match(workflow, /steps\.authenticated_ingress\.outputs\.ctrader_gate_state/);
  assert.match(workflow, /steps\.public_readiness\.outputs\.ctrader_gate_state/);
  assert.match(workflow, /ready_off is an intentional, healthy OFF state/);
});
