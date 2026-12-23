import { describe, expect, it } from "vitest";
import { ScannerLiquidityChangeAccumulator } from "./scannerPairLiquidityChange";
import type { OrderBookSnapshot } from "./scannerPairOrderBook";

const identity = {
  canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  symbol: "BTCUSDT",
  sourceId: "binance_spot",
  venue: "binance",
};
function snapshot(sequence: number, timestampMs: number, bids = [{ price: 100, size: 2 }], asks = [{ price: 101, size: 3 }]): OrderBookSnapshot {
  return { ...identity, sequence, timestampMs, bids, asks };
}

describe("ScannerLiquidityChangeAccumulator", () => {
  it("warms on the first real snapshot and compares consecutive visible levels", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    expect(tracker.publish(snapshot(10, 1_800_000_000_000, [{ price: 100, size: 2 }], [{ price: 101, size: 3 }, { price: 102, size: 1 }]))?.state).toBe("warming_up");
    const result = tracker.publish(snapshot(11, 1_800_000_000_250,
      [{ price: 100, size: 3 }, { price: 99, size: 2 }],
      [{ price: 101, size: 2 }],
    ));
    expect(result).toMatchObject({
      state: "observed", previousSequence: 10, sequence: 11, intervalMs: 250,
      bid: {
        netQuoteDelta: 298, addedQuote: 198, increasedQuote: 100,
        removedQuote: 0, decreasedQuote: 0, addedLevelCount: 1, changedLevelCount: 1,
      },
      ask: {
        netQuoteDelta: -203, removedQuote: 102, decreasedQuote: 101,
        addedQuote: 0, removedLevelCount: 1, changedLevelCount: 1,
      },
    });
    expect(result?.bid?.largestIncrease).toEqual({ price: 100, quoteDelta: 100 });
    expect(result?.ask?.largestDecrease).toEqual({ price: 101, quoteDelta: 101 });
  });

  it("rejects duplicate, out-of-order, invalid and non-monotonic snapshots without advancing state", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    tracker.publish(snapshot(10, 1_800_000_000_000));
    expect(tracker.publish(snapshot(10, 1_800_000_000_250))).toBeNull();
    expect(tracker.publish(snapshot(9, 1_800_000_000_250))).toBeNull();
    expect(tracker.publish(snapshot(11, 1_800_000_000_000))).toBeNull();
    expect(tracker.publish(snapshot(11, 1_800_000_000_250, [{ price: 100, size: Number.NaN }]))).toBeNull();
    expect(tracker.publish(snapshot(11, 1_800_000_000_500))?.previousSequence).toBe(10);
  });

  it("resets the baseline when provider identity or selected symbol changes", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    tracker.publish(snapshot(10, 1_800_000_000_000));
    const remapped = { ...snapshot(2, 1_800_000_000_250), symbol: "ETHUSDT" };
    expect(tracker.publish(remapped)).toMatchObject({ state: "warming_up", previousSequence: null });
    expect(tracker.publish({ ...remapped, sequence: 3, timestampMs: 1_800_000_000_500 })?.state).toBe("observed");
  });

  it("rejects malformed runtime metadata without throwing or advancing the baseline", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    tracker.publish(snapshot(10, 1_800_000_000_000));
    const malformed = [
      { ...snapshot(11, 1_800_000_000_250), sourceId: null },
      { ...snapshot(11, 1_800_000_000_250), venue: 42 },
      { ...snapshot(11, 1_800_000_000_250), symbol: null },
      { ...snapshot(11, 1_800_000_000_250), canonicalInstrumentId: null },
    ];
    for (const value of malformed) {
      expect(() => tracker.publish(value as unknown as OrderBookSnapshot)).not.toThrow();
      expect(tracker.publish(value as unknown as OrderBookSnapshot)).toBeNull();
    }
    expect(tracker.publish(snapshot(11, 1_800_000_000_500))).toMatchObject({
      state: "observed", previousSequence: 10, sequence: 11,
    });
  });

  it("rejects duplicate or unsorted price levels before comparing", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    tracker.publish(snapshot(10, 1_800_000_000_000));
    expect(tracker.publish(snapshot(11, 1_800_000_000_250, [
      { price: 100, size: 1 }, { price: 100, size: 2 },
    ]))).toBeNull();
    expect(tracker.publish(snapshot(11, 1_800_000_000_250, [
      { price: 99, size: 1 }, { price: 100, size: 2 },
    ]))).toBeNull();
    expect(tracker.publish(snapshot(11, 1_800_000_000_250))).toMatchObject({
      state: "observed", previousSequence: 10, sequence: 11,
    });
  });

  it("clears its baseline when the selected pair is reset", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    tracker.publish(snapshot(10, 1_800_000_000_000));
    tracker.reset();
    expect(tracker.publish(snapshot(1, 1_800_000_000_250))?.state).toBe("warming_up");
  });
});
