import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { providerGateState } from "./public-wss-provider-state.mjs";

test("an unconfigured provider remains blocked while OFF", () => {
  assert.equal(providerGateState({ configurationReady: false, enabled: false }), "blocked_fail_closed");
});

test("an unconfigured provider cannot be represented as ready when ON", () => {
  assert.equal(providerGateState({ configurationReady: false, enabled: true }), "blocked_fail_closed");
});

test("a fully configured provider intentionally OFF is healthy ready_off", () => {
  assert.equal(providerGateState({ configurationReady: true, enabled: false }), "ready_off");
});

test("a fully configured provider explicitly ON is ready_on", () => {
  assert.equal(providerGateState({ configurationReady: true, enabled: true }), "ready_on");
});

test("missing configuration readiness fails closed", () => {
  assert.equal(providerGateState({ enabled: false }), "blocked_fail_closed");
});

test("null configuration readiness fails closed", () => {
  assert.equal(providerGateState({ configurationReady: null, enabled: false }), "blocked_fail_closed");
});

test("truthy non-boolean configuration readiness fails closed", () => {
  assert.equal(providerGateState({ configurationReady: "true", enabled: false }), "blocked_fail_closed");
});

test("truthy non-boolean enabled value never reports ON", () => {
  assert.equal(providerGateState({ configurationReady: true, enabled: "true" }), "ready_off");
});

test("numeric enabled value never reports ON", () => {
  assert.equal(providerGateState({ configurationReady: true, enabled: 1 }), "ready_off");
});

test("missing enabled state is treated as OFF, not as a live connection", () => {
  assert.equal(providerGateState({ configurationReady: true }), "ready_off");
});

test("production smoke report applies the same OFF-aware state contract to both providers", async () => {
  const source = await readFile(new URL("./public-wss-live-smoke.mjs", import.meta.url), "utf8");
  assert.match(source, /spotGateState: providerGateState\(\{ configurationReady: spotConfiguredReady, enabled: spotEnabled \}\)/);
  assert.match(source, /ctraderGateState: providerGateState\(\{ configurationReady: ctraderReady, enabled: ctraderEnabled \}\)/);
  assert.match(source, /spotOperationalMode: spotEnabled \? "ON" : "OFF"/);
  assert.match(source, /ctraderOperationalMode: ctraderEnabled \? "ON" : "OFF"/);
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
