import test from "node:test";
import assert from "node:assert/strict";
import { strikeProbePolicy } from "./mpofae-live-smoke-policy.mjs";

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
