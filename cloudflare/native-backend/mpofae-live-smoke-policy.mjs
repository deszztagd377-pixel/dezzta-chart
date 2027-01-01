// Public Strike market-data documentation permits unauthenticated read-only
// market streams. This policy controls only a bounded upstream diagnostic; it
// does not approve third-party redistribution or enable production feed gates.
export function strikeProbePolicy(env = {}) {
  const productionApproved = env.STRIKE_SOURCE_APPROVED === "true" &&
    env.STRIKE_PROVIDER_TERMS_VERIFIED === "true" &&
    env.STRIKE_ZERO_COST_BILLING_VERIFIED === "true";
  return Object.freeze({
    allowed: true,
    reason: null,
    scope: "public_read_only_diagnostic",
    productionApproved,
  });
}

export function providerSequenceAvailable(event) {
  return event?.sequenceAvailable ?? (event?.sequence !== undefined && event?.sequence !== null);
}
