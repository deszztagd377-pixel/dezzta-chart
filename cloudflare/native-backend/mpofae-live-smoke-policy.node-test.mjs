import test from "node:test";
import assert from "node:assert/strict";
import { strikeProbePolicy, strikeRedistributionPolicy, providerSequenceAvailable } from "./mpoftest("Strike public WSS diagnostic is allowed without closed-beta approval", () => {
  assert.deepEqual(strikeProbePolicy({}), {
    allowed: true,
    reason: null,
    basis: "public_documented_unauthenticated_l3",
  });
  assert.equal(strikeProbePolicy({
    STRIKE_BETA_ACCESS_APPROVED: "false",
    STRIKE_PROVIDER_TERMS_VERIFIED: "false",
  }).allowed, true);
});

test("Strike raw-feed redistribution remains a separate explicit rights gate", () => {
  assert.deepEqual(strikeRedistributionPolicy({}), {
    allowed: false,
    reason: "raw_feed_redistribution_not_verified",
  });
  assert.equal(strikeRedistributionPolicy({
    STRIKE_RAW_FEED_REDISTRIBUTION_APPROVED: "true",
  }).allowed, true);
  assert.equal(strikeRedistributionPolicy({
    STRIKE_RAW_FEED_REDISTRIBUTION_APPROVED: "yes",
  }).allowed, false);
});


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
