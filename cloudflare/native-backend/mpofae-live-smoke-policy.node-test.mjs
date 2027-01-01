import test from "node:test";
import assert from "node:assert/strict";
import { strikeProbePolicy, providerSequenceAvailable } from "./mpofae-live-smoke-policy.mjs";
import { providerApprovalGateStatus } from "./worker.mjs";

test("Strike public read-only diagnostic is allowed without production redistribution approval", () => {
  assert.deepEqual(strikeProbePolicy({}), {
    allowed: true,
    reason: null,
    scope: "public_read_only_diagnostic",
    productionApproved: false,
  });
});

test("Strike production approval remains gated by all explicit internal flags", () => {
  assert.equal(strikeProbePolicy({ STRIKE_SOURCE_APPROVED: "true" }).productionApproved, false);
  assert.equal(strikeProbePolicy({ STRIKE_PROVIDER_TERMS_VERIFIED: "true" }).productionApproved, false);
  assert.equal(strikeProbePolicy({
    STRIKE_SOURCE_APPROVED: "true",
    STRIKE_PROVIDER_TERMS_VERIFIED: "true",
    STRIKE_ZERO_COST_BILLING_VERIFIED: "true",
  }).productionApproved, true);
});

test("Strike production approval rejects truthy but non-canonical values", () => {
  assert.equal(strikeProbePolicy({
    STRIKE_SOURCE_APPROVED: "1",
    STRIKE_PROVIDER_TERMS_VERIFIED: "yes",
    STRIKE_ZERO_COST_BILLING_VERIFIED: "true",
  }).productionApproved, false);
});

test("provider sequence availability is false when sequence is absent or null", () => {
  assert.equal(strikeProbePolicy({}).allowed, true);
  // The probe must not infer sequence support from undefined !== null.
  assert.equal(providerSequenceAvailable({ sequence: null }), false);
  assert.equal(providerSequenceAvailable({}), false);
  assert.equal(providerSequenceAvailable({ sequence: "0" }), true);
  assert.equal(providerSequenceAvailable({ sequenceAvailable: false, sequence: "1" }), false);
  assert.equal(providerSequenceAvailable({ sequenceAvailable: true, sequence: null }), true);
});

test("provider approval diagnostics identify an internal DEZZTA gate, not provider rejection", () => {
  const result = providerApprovalGateStatus({
    STRIKE_SOURCE_APPROVED: "false",
    STRIKE_PROVIDER_TERMS_VERIFIED: "false",
    STRIKE_ZERO_COST_BILLING_VERIFIED: "false",
  }, "strike_finance");
  assert.equal(result.ready, false);
  assert.equal(result.category, "internal_configuration");
  assert.equal(result.providerRejected, false);
  assert.deepEqual(result.missingFlags, [
    "STRIKE_SOURCE_APPROVED",
    "STRIKE_PROVIDER_TERMS_VERIFIED",
    "STRIKE_ZERO_COST_BILLING_VERIFIED",
  ]);
});
