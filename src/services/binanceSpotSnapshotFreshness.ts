export type BinanceSpotSnapshotFreshnessState = "fresh" | "stale" | "invalid";

export interface BinanceSpotSnapshotFreshness {
  state: BinanceSpotSnapshotFreshnessState;
  ageMs: number | null;
}

/** Local receive-time freshness only; this is not exchange/network latency. */
export function assessBinanceSpotSnapshotFreshness(
  receivedAtMs: number,
  nowMs: number,
  maxAgeMs = 30_000,
): BinanceSpotSnapshotFreshness {
  if (!Number.isFinite(receivedAtMs) || receivedAtMs < 0 ||
      !Number.isFinite(nowMs) || nowMs < 0 ||
      !Number.isFinite(maxAgeMs) || maxAgeMs < 0 ||
      receivedAtMs > nowMs) {
    return { state: "invalid", ageMs: null };
  }
  const ageMs = nowMs - receivedAtMs;
  return { state: ageMs <= maxAgeMs ? "fresh" : "stale", ageMs };
}
