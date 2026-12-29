import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyExactCiRun, selectExactCiRun, CI_WAIT_INTERVAL_MS, CI_WAIT_MAX_ATTEMPTS } from "./wait-for-exact-ci.mjs";

const sha = "d3f0ccfe71ac188d271a09fe889230d5be02e445";
const exact = (overrides = {}) => ({
  databaseId: 100,
  headSha: sha,
  event: "push",
  workflowName: "DEZZTA CHART - Automated Tests",
  status: "completed",
  conclusion: "success",
  ...overrides,
});

test("selects the exact commit's automated test workflow, not unrelated runs", () => {
  const selected = selectExactCiRun([
    exact({ databaseId: 101, headSha: "a".repeat(40) }),
    exact({ databaseId: 102, event: "pull_request" }),
    exact({ databaseId: 103, workflowName: "DEZZTA CHART - Android APK Build (zero-cost CI)" }),
    exact({ databaseId: 104 }),
  ], sha);
  assert.equal(selected.databaseId, 104);
});

test("selects the newest matching exact-commit CI run", () => {
  const selected = selectExactCiRun([exact({ databaseId: 105 }), exact({ databaseId: 106 })], sha);
  assert.equal(selected.databaseId, 106);
});

test("keeps a missing or running CI result pending", () => {
  assert.equal(classifyExactCiRun(null), "pending");
  assert.equal(classifyExactCiRun(exact({ status: "in_progress", conclusion: null })), "pending");
});

test("only accepts completed success and fails closed on other conclusions", () => {
  assert.equal(classifyExactCiRun(exact()), "success");
  assert.equal(classifyExactCiRun(exact({ conclusion: "failure" })), "failure");
  assert.equal(classifyExactCiRun(exact({ conclusion: "cancelled" })), "failure");
});

test("rejects malformed run-list data", () => {
  assert.throws(() => selectExactCiRun(null, sha), /must be an array/);
});


test("deployment CI gate checks out the exact commit before running its local gate script", () => {
  const workflow = readFileSync(new URL("../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  const start = workflow.indexOf("  ci_gate:");
  const end = workflow.indexOf("\n  deploy:", start);
  assert.ok(start >= 0 && end > start, "deployment workflow must define ci_gate before deploy");
  const ciGate = workflow.slice(start, end);
  const checkout = ciGate.indexOf("uses: actions/checkout@");
  const gateScript = ciGate.indexOf("run: node scripts/wait-for-exact-ci.mjs");
  assert.ok(checkout >= 0, "ci_gate must checkout repository contents");
  assert.ok(gateScript > checkout, "exact-CI script must run after checkout");
  const checkoutStep = ciGate.slice(checkout, gateScript);
  assert.ok(checkoutStep.includes("actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"));
  assert.ok(checkoutStep.includes("ref: ${{ github.sha }}"));
  assert.ok(workflow.includes("- 'scripts/wait-for-exact-ci.mjs'"),
    "changes to the deployment gate script must trigger the WSS deployment workflow");
});

test("waits longer than the full automated CI job timeout before declaring a timeout", () => {
  assert.ok(CI_WAIT_INTERVAL_MS > 0);
  assert.ok(CI_WAIT_MAX_ATTEMPTS * CI_WAIT_INTERVAL_MS >= 25 * 60 * 1000);
  const workflow = readFileSync(new URL("../.github/workflows/deploy-wss-production.yml", import.meta.url), "utf8");
  const start = workflow.indexOf("  ci_gate:");
  const end = workflow.indexOf("\n  deploy:", start);
  const ciGate = workflow.slice(start, end);
  assert.match(ciGate, /timeout-minutes: 30/);
});
