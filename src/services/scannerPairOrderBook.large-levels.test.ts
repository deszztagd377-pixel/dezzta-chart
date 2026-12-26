import { describe, expect, it } from "vitest";
import {
  analyzeOrderBookSnapshot,
  describeOrderBookSnapshot,
  type OrderBookSnapshot,
} from "./scannerPairOrderBook";

const NOW = 1_800_000_000_000;
const options = {
  nowMs: NOW,
  maxSnapshotAgeMs: 5_000,
  maxFutureSkewMs: 250,
  maxLevelsPerSide: 50,
};
const ID = "123e4567-e89b-12d3-a456-426614174000";

function snapshot(overrides: Partial<OrderBookSnapshot> = {}): OrderBookSnapshot {
  return {
    canonicalInstrumentId: ID,
    symbol: "BTCUSDT",
    sourceId: "binance-spot",
    venue: "binance_spot",
    sequence: 900,
    timestampMs: NOW,
    bids: [
      { price: 99.9, size: 6_000, observedSinceMs: NOW - 2_500 },
      { price: 99.8, size: 1_000, observedSinceMs: NOW - 1_000 },
    ],
    asks: [
      { price: 100.1, size: 6_000, observedSinceMs: NOW - 1_500 },
      { price: 100.2, size: 1_000, observedSinceMs: NOW - 500 },
    ],
    ...overrides,
  };
}

describe("Scanner Pair large visible depth levels", () => {
  it("returns every observed >=500k quote level with side, distance and aggregate-level residence", () => {
    const analysis = analyzeOrderBookSnapshot(snapshot(), options);
    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;
    expect(analysis.largeVisibleLevels).toHaveLength(2);
    expect(analysis.largeVisibleLevels[0]).toMatchObject({
      side: "ask",
      price: 100.1,
      quoteNotional: 600_600,
      threshold: ">=500k quote",
      observedDurationMs: 1_500,
    });
    expect(analysis.largeVisibleLevels[1]).toMatchObject({
      side: "bid",
      price: 99.9,
      quoteNotional: 599_400,
      threshold: ">=500k quote",
      observedDurationMs: 2_500,
    });
    expect(analysis.largeVisibleLevels.every(level => level.distancePct !== null)).toBe(true);
  });

  it("labels >=1M quote levels separately and never invents residence when history is absent", () => {
    const analysis = analyzeOrderBookSnapshot(snapshot({
      bids: [{ price: 99.9, size: 12_000 }],
      asks: [{ price: 100.1, size: 6_000 }],
    }), options);
    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;
    expect(analysis.largeVisibleLevels[0]).toMatchObject({
      side: "bid",
      threshold: ">=1M quote",
      observedDurationMs: null,
    });
    expect(analysis.largeVisibleLevels[1].observedDurationMs).toBeNull();
  });

  it("feeds pair-specific large-level evidence into the existing Scanner Pair interpretation", () => {
    const analysis = analyzeOrderBookSnapshot(snapshot(), options);
    expect(analysis.ok).toBe(true);
    const explanation = describeOrderBookSnapshot(analysis);
    expect(explanation).toContain("BTCUSDT @ binance_spot");
    expect(explanation).toContain("Large visible price levels (>=500k quote");
    expect(explanation).toContain("ask 100.1 × 6000");
    expect(explanation).toContain("bid 99.9 × 6000");
    expect(explanation).toContain("observed 1.5s");
    expect(explanation).toContain("not individual orders");
  });

  it("reports no threshold-qualified levels without converting a small book into a wall", () => {
    const analysis = analyzeOrderBookSnapshot(snapshot({
      bids: [{ price: 99.9, size: 10 }],
      asks: [{ price: 100.1, size: 10 }],
    }), options);
    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;
    expect(analysis.largeVisibleLevels).toEqual([]);
    expect(describeOrderBookSnapshot(analysis)).toContain(
      "No displayed price level reaches the >=500k quote observation threshold",
    );
  });
});
