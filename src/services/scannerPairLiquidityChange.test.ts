import { describe, expect, it } from "vitest";
import { ScannerLiquidityChangeAccumulator } from "./scannerPairLiquidityChange";
import type { OrderBookSnapshot } from "./scannerPairOrderBook";

const identity = {
  canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  symbol: "BTCUSDT",
  sourceId: "binance_spot",
  venue: "binance",
};
function snapshot(
  sequence: number,
  timestampMs: number,
  bids = [{ price: 100, size: 2 }],
  asks = [{ price: 101, size: 3 }],
  feedIntegrity: OrderBookSnapshot["feedIntegrity"] = {
    upstreamSessionId: "session-1",
    sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
    ingestAgeMs: 1, receivedAtMs: timestampMs,
  },
): OrderBookSnapshot {
  return { ...identity, sequence, timestampMs, feedIntegrity, bids, asks };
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
    const resumedTimestampMs = 1_800_000_000_500;
    const resumed = {
      ...remapped,
      sequence: 3,
      timestampMs: resumedTimestampMs,
      feedIntegrity: remapped.feedIntegrity
        ? { ...remapped.feedIntegrity, receivedAtMs: resumedTimestampMs }
        : null,
    };
    expect(tracker.publish(resumed)?.state).toBe("observed");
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

  it("restarts the liquidity baseline when any cumulative feed-integrity counter changes", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    tracker.publish(snapshot(10, start));
    const anomalous = snapshot(11, start + 250, undefined, undefined, {
      upstreamSessionId: "session-1",
      sequenceGaps: 1, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      ingestAgeMs: 1, receivedAtMs: start + 250,
    });
    expect(tracker.publish(anomalous)).toMatchObject({ state: "warming_up", previousSequence: null });
    expect(tracker.publish(snapshot(12, start + 500, undefined, undefined, {
      upstreamSessionId: "session-1",
      sequenceGaps: 1, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      ingestAgeMs: 1, receivedAtMs: start + 500,
    }))).toMatchObject({ state: "observed", previousSequence: 11, sequence: 12 });
  });

  it("requires valid, timestamp-aligned feed-integrity telemetry before reporting continuity", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    expect(tracker.publish(snapshot(10, start, undefined, undefined, null))?.state).toBe("warming_up");
    expect(tracker.publish(snapshot(11, start + 250, undefined, undefined, null))?.state).toBe("warming_up");
    expect(tracker.publish(snapshot(12, start + 500))?.state).toBe("warming_up");
    expect(tracker.publish(snapshot(13, start + 750))?.state).toBe("observed");

    const mismatched = new ScannerLiquidityChangeAccumulator();
    mismatched.publish(snapshot(20, start));
    expect(mismatched.publish(snapshot(21, start + 250, undefined, undefined, {
      upstreamSessionId: "session-1",
      sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      ingestAgeMs: 1, receivedAtMs: start + 249,
    }))?.state).toBe("warming_up");
  });

  it("withholds liquidity deltas when provider ingest latency is unknown or exceeds one second", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    tracker.publish(snapshot(10, start));
    expect(tracker.publish(snapshot(11, start + 250, undefined, undefined, {
      upstreamSessionId: "session-1",
      sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      ingestAgeMs: 1_001, receivedAtMs: start + 250,
    }))?.state).toBe("warming_up");
    expect(tracker.publish(snapshot(12, start + 500, undefined, undefined, {
      upstreamSessionId: "session-1",
      sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      ingestAgeMs: null, receivedAtMs: start + 500,
    }))?.state).toBe("warming_up");
    expect(tracker.publish(snapshot(13, start + 750, undefined, undefined, {
      upstreamSessionId: "session-1",
      sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      ingestAgeMs: 3, receivedAtMs: start + 750,
    }))).toMatchObject({ state: "warming_up", previousSequence: null, sequence: 13 });
    expect(tracker.publish(snapshot(14, start + 1_000, undefined, undefined, {
      upstreamSessionId: "session-1",
      sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      ingestAgeMs: 3, receivedAtMs: start + 1_000,
    }))).toMatchObject({ state: "observed", previousSequence: 13, sequence: 14 });
  });

  it("restarts the baseline after an observation gap longer than one second", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    tracker.publish(snapshot(10, start));
    expect(tracker.publish(snapshot(11, start + 1_001))).toMatchObject({
      state: "warming_up", previousSequence: null, sequence: 11,
    });
    expect(tracker.publish(snapshot(12, start + 1_251))).toMatchObject({
      state: "observed", previousSequence: 11, sequence: 12, intervalMs: 250,
    });
  });

  it("rejects blank or control-character upstream session identities", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    tracker.publish(snapshot(10, start));
    for (const [index, upstreamSessionId] of ["   ", "\t", "session-\u0000bad"].entries()) {
      const sequence = 11 + index;
      const timestampMs = start + 250 * (index + 1);
      expect(tracker.publish(snapshot(sequence, timestampMs, undefined, undefined, {
        upstreamSessionId,
        sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
        ingestAgeMs: 1, receivedAtMs: timestampMs,
      }))).toMatchObject({ state: "warming_up", previousSequence: null, sequence });
    }
    expect(tracker.publish(snapshot(14, start + 1_000))).toMatchObject({
      state: "warming_up", previousSequence: null, sequence: 14,
    });
    expect(tracker.publish(snapshot(15, start + 1_250))).toMatchObject({
      state: "observed", previousSequence: 14, sequence: 15,
    });
  });

  it("restarts liquidity observation when the upstream session changes even if counters reset to zero", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    tracker.publish(snapshot(10, start));
    const reconnected = snapshot(11, start + 250, undefined, undefined, {
      upstreamSessionId: "session-2",
      sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      ingestAgeMs: 1, receivedAtMs: start + 250,
    });
    expect(tracker.publish(reconnected)).toMatchObject({
      state: "warming_up", previousSequence: null, sequence: 11,
    });
    expect(tracker.publish(snapshot(12, start + 500, undefined, undefined, {
      upstreamSessionId: "session-2",
      sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
      ingestAgeMs: 1, receivedAtMs: start + 500,
    }))).toMatchObject({
      state: "observed", previousSequence: 11, sequence: 12,
    });
  });

  it("rejects locked and crossed books without advancing the valid liquidity baseline", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    expect(tracker.publish(snapshot(10, start))?.state).toBe("warming_up");
    expect(tracker.publish(snapshot(11, start + 250, [{ price: 101, size: 2 }], [{ price: 101, size: 3 }]))).toBeNull();
    expect(tracker.publish(snapshot(11, start + 500, [{ price: 102, size: 2 }], [{ price: 101, size: 3 }]))).toBeNull();
    expect(tracker.publish(snapshot(11, start + 750))).toMatchObject({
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


describe("ScannerLiquidityChangeAccumulator finite quote totals", () => {
  it("rejects a snapshot whose individually finite levels overflow when aggregated", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const bids = [
      { price: 1e154, size: 1e154 },
      { price: 9e153, size: 1e154 },
    ];
    expect(Number.isFinite(bids[0].price * bids[0].size)).toBe(true);
    expect(Number.isFinite(bids[1].price * bids[1].size)).toBe(true);
    expect(tracker.publish(snapshot(1, 1_800_000_000_000, bids, []))).toBeNull();
  });
});


describe("ScannerLiquidityChangeAccumulator canonical UUID identity", () => {
  it("continues the same depth baseline when the UUID letter case changes", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    const upper = { ...snapshot(10, start), canonicalInstrumentId: identity.canonicalInstrumentId.toUpperCase() };
    expect(tracker.publish(upper)?.state).toBe("warming_up");
    expect(tracker.publish(snapshot(11, start + 250))).toMatchObject({
      state: "observed", previousSequence: 10, sequence: 11, canonicalInstrumentId: identity.canonicalInstrumentId,
    });
    const uppercaseAgain = { ...snapshot(12, start + 500), canonicalInstrumentId: identity.canonicalInstrumentId.toUpperCase() };
    expect(tracker.publish(uppercaseAgain)).toMatchObject({
      state: "observed", previousSequence: 11, sequence: 12, canonicalInstrumentId: identity.canonicalInstrumentId,
    });
  });
});


describe("large aggregate-level disappearance evidence", () => {
  it("records a >=500k visible level removed between contiguous snapshots with observed residence", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    expect(tracker.publish(snapshot(10, start,
      [{ price: 100, size: 6_000, observedSinceMs: start - 1_500 }],
      [{ price: 101, size: 1 }],
    ))?.state).toBe("warming_up");
    const result = tracker.publish(snapshot(11, start + 250, [], [{ price: 101, size: 1 }]));
    expect(result).toMatchObject({ state: "observed", intervalMs: 250 });
    expect(result?.removedLargeLevels).toEqual([{
      side: "bid", price: 100, quoteNotional: 600_000,
      observedDurationMs: 1_500, withdrawalIntervalMs: 250,
    }]);
  });

  it("retains the removal observation but leaves residence unknown when no valid presence clock exists", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    tracker.publish(snapshot(20, start, [{ price: 100, size: 6_000 }], [{ price: 101, size: 1 }]));
    const result = tracker.publish(snapshot(21, start + 100, [], [{ price: 101, size: 1 }]));
    expect(result?.removedLargeLevels).toEqual([{
      side: "bid", price: 100, quoteNotional: 600_000,
      observedDurationMs: null, withdrawalIntervalMs: 100,
    }]);
  });

  it("does not classify sub-threshold levels as large removals", () => {
    const tracker = new ScannerLiquidityChangeAccumulator();
    const start = 1_800_000_000_000;
    tracker.publish(snapshot(30, start, [{ price: 100, size: 4_999 }], [{ price: 101, size: 1 }]));
    const result = tracker.publish(snapshot(31, start + 100, [], [{ price: 101, size: 1 }]));
    expect(result?.removedLargeLevels).toEqual([]);
  });
});
