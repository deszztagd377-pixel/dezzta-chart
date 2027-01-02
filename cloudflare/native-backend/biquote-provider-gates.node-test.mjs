import test from "node:test";
import assert from "node:assert/strict";
import { getBiquoteProviderGate } from "./biquote-provider-gates.mjs";

test("BiQuote activation requires source rights, provider terms and zero-cost gates", () => {
  assert.equal(getBiquoteProviderGate({
    BIQUOTE_SOURCE_APPROVED: "true",
    BIQUOTE_PROVIDER_TERMS_VERIFIED: "true",
    BIQUOTE_ZERO_COST_BILLING_VERIFIED: "true",
  }).approved, true);
  for (const env of [
    { BIQUOTE_SOURCE_APPROVED: "false", BIQUOTE_PROVIDER_TERMS_VERIFIED: "true", BIQUOTE_ZERO_COST_BILLING_VERIFIED: "true" },
    { BIQUOTE_SOURCE_APPROVED: "true", BIQUOTE_PROVIDER_TERMS_VERIFIED: "false", BIQUOTE_ZERO_COST_BILLING_VERIFIED: "true" },
    { BIQUOTE_SOURCE_APPROVED: "true", BIQUOTE_PROVIDER_TERMS_VERIFIED: "true", BIQUOTE_ZERO_COST_BILLING_VERIFIED: "false" },
    { BIQUOTE_SOURCE_APPROVED: "true", BIQUOTE_PROVIDER_TERMS_VERIFIED: "true" },
  ]) assert.equal(getBiquoteProviderGate(env).approved, false);
});

test("BiQuote production manifest keeps upstream source approval disabled", () => {
  assert.deepEqual(getBiquoteProviderGate({
    BIQUOTE_SOURCE_APPROVED: "false",
    BIQUOTE_PROVIDER_TERMS_VERIFIED: "true",
    BIQUOTE_ZERO_COST_BILLING_VERIFIED: "true",
    BIQUOTE_SOURCE_APPROVAL_REASON: "upstream_rights_unverified",
  }), {
    approved: false,
    sourceApproved: false,
    providerTermsVerified: true,
    zeroCostBillingVerified: true,
    sourceApprovalReason: "upstream_rights_unverified",
  });
});
