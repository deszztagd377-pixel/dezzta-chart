import test from "node:test";
import assert from "node:assert/strict";
import { strikeProbePolicy, providerSequenceAvailable } from "./mpofae-live-smoke-policy.mjs";

test("Strike WSS diagnostic is blocked by default", () => {
  assert.deepEqual(strikeProbePolicy({}), {
    allowed: false,
    reason: "closed_beta_access_not_approved",
  });
});

test("Strike WSS diagnostic requires both beta access and terms approval", () => {
  assert.equal(strikeProbePolicy({ STRIKE_BETA_ACCESS_APPROVED: "true" }).allowed, false);
  assert.equal(strikeProbePolicy({ STRIKE_PROVIDER_TERMS_VERIFIED: "true" }).allowed, false);
  assert.deepEqual(strikeProbePolicy({
    STRIKE_BETA_ACCESS_APPROVED: "true",
    STRIKE_PROVIDER_TERMS_VERIFIED: "true",
  }), { allowed: true, reason: null });
});

test("Strike WSS diagnostic rejects truthy but non-canonical approval values", () => {
  assert.equal(strikeProbePolicy({
    STRIKE_BETA_ACCESS_APPROVED: "1",
    STRIKE_PROVIDER_TERMS_VERIFIED: "yes",
  }).allowed, false);
});

test("provider sequence availability is false when sequence is absent or null", () => {
  assert.equal(strikeProbePolicy({}).allowed, false);
  // The probe must not infer sequence support from undefined !== null.
  assert.equal(providerSequenceAvailable({ sequence: null }), false);
  assert.equal(providerSequenceAvailable({}), false);
  assert.equal(providerSequenceAvailable({ sequence: "0" }), true);
  assert.equal(providerSequenceAvailable({ sequenceAvailable: false, sequence: "1" }), false);
  assert.equal(providerSequenceAvailable({ sequenceAvailable: true, sequence: null }), true);
});
