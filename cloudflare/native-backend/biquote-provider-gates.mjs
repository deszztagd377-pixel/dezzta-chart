export function getBiquoteProviderGate(env) {
  const sourceApproved = env?.BIQUOTE_SOURCE_APPROVED === "true";
  const providerTermsVerified = env?.BIQUOTE_PROVIDER_TERMS_VERIFIED === "true";
  const zeroCostBillingVerified = env?.BIQUOTE_ZERO_COST_BILLING_VERIFIED === "true";
  return Object.freeze({
    approved: sourceApproved && providerTermsVerified && zeroCostBillingVerified,
    sourceApproved,
    providerTermsVerified,
    zeroCostBillingVerified,
    sourceApprovalReason: sourceApproved ? null : (env?.BIQUOTE_SOURCE_APPROVAL_REASON || "source_rights_unverified"),
  });
}
