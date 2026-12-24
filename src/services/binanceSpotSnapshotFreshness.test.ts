import { describe, expect, it } from "vitest";
import { assessBinanceSpotSnapshotFreshness } from "./binanceSpotSnapshotFreshness";

describe("Binance Spot scanner snapshot freshness", () => {
  it("keeps a received snapshot fresh through the configured age boundary", () => {
    expect(assessBinanceSpotSnapshotFreshness(10_000, 40_000)).toEqual({
      state: "fresh", ageMs: 30_000,
    });
  });

  it("marks old snapshots stale instead of presenting them as live", () => {
    expect(assessBinanceSpotSnapshotFreshness(10_000, 40_001)).toEqual({
      state: "stale", ageMs: 30_001,
    });
  });

  it("rejects fractional millisecond timestamps instead of treating them as real receive times", () => {
    expect(assessBinanceSpotSnapshotFreshness(10_000.5, 40_000).state).toBe("invalid");
    expect(assessBinanceSpotSnapshotFreshness(10_000, 40_000.5).state).toBe("invalid");
  });

  it("rejects invalid or future receive timestamps", () => {
    expect(assessBinanceSpotSnapshotFreshness(Number.NaN, 40_000).state).toBe("invalid");
    expect(assessBinanceSpotSnapshotFreshness(40_001, 40_000).state).toBe("invalid");
  });
});
