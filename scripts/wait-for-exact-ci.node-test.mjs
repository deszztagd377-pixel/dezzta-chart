import test from "node:test";
import assert from "node:assert/strict";
import { classifyExactCiRun, selectExactCiRun } from "./wait-for-exact-ci.mjs";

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
