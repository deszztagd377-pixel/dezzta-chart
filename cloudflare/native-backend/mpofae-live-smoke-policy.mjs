// Strike's current public L3 documentation describes unauthenticated market-data
// access and does not require closed-beta approval. This policy authorizes only a
// bounded, read-only technical probe; it does not grant raw-feed redistribution rights.
export function strikeProbePolicy() {
  return Object.freeze({
    allowed: true,
    reason: null,
    basis: "public_documented_unauthenticated_l3",
  });
}

// Keep raw-feed redistribution as a separate rights gate. A successful public WSS
// probe must never be interpreted as a redistribution licence.
export function strikeRedistributionPolicy(env = {}) {
  const approved = env.STRIKE_RAW_FEED_REDISTRIBUTION_APPROVED === "true";
  return Object.freeze({
    allowed: approved,
    reason: approved ? null : "raw_feed_redistribution_not_verified",
  });
}

export function providerSequenceAvailable(event) {
  return event?.sequenceAvailable ?? (event?.sequence !== undefined && event?.sequence !== null);
}
