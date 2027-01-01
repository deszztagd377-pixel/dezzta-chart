// Fail closed: Strike Finance documents closed-beta access and requires explicit
// confirmation of both beta eligibility and third-party terms before any WSS probe.
export function strikeProbePolicy(env = {}) {
  const betaAccessApproved = env.STRIKE_BETA_ACCESS_APPROVED === "true";
  const termsVerified = env.STRIKE_PROVIDER_TERMS_VERIFIED === "true";
  return Object.freeze({
    allowed: betaAccessApproved && termsVerified,
    reason: betaAccessApproved
      ? termsVerified ? null : "provider_terms_not_verified"
      : "closed_beta_access_not_approved",
  });
}

export function providerSequenceAvailable(event) {
  return event?.sequenceAvailable ?? (event?.sequence !== undefined && event?.sequence !== null);
}
