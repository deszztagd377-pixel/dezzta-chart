import { describe, expect, it } from "vitest";
import { explainScannerPairEvidence } from "./scannerPairExplanation";
import { analyzeOrderBookSnapshot } from "./scannerPairOrderBook";
import type { ScannerPairRow } from "./scannerPairMath";

const row: ScannerPairRow = {
  canonicalInstrumentId: "123e4567-e89b-12d3-a456-426614174001",
  symbol: "ETHUSDT",
  returnPct: 1.4,
  deltaVsBasePctPoints: 0.8,
  latestTimestampMs: 1_800_000_000_000,
};
const nowMs = 1_800_000_000_000;

function depth(symbol = "ETHUSDT", canonicalInstrumentId = row.canonicalInstrumentId) {
  return analyzeOrderBookSnapshot({
    canonicalInstrumentId,
    symbol,
    sourceId: "binance-spot",
    venue: "binance",
    sequence: 17,
    timestampMs: nowMs,
    bids: [
      { price: 99.9, size: 12, observedSinceMs: nowMs - 2_000 },
      { price: 99.5, size: 8, observedSinceMs: nowMs - 1_000 },
    ],
    asks: [
      { price: 100.1, size: 5, observedSinceMs: nowMs - 3_000 },
      { price: 100.5, size: 6, observedSinceMs: nowMs - 1_000 },
    ],
  }, {
    nowMs, maxSnapshotAgeMs: 5_000, maxFutureSkewMs: 500, maxLevelsPerSide: 50,
  });
}

describe("explainScannerPairEvidence", () => {
  it("creates a distinct relative-performance explanation when depth is not observed", () => {
    const message = explainScannerPairEvidence(row, "BTCUSDT", null);
    expect(message).toContain("ETHUSDT");
    expect(message).toContain("+0.800 percentage points above BTCUSDT");
    expect(message).toContain("order-book evidence unavailable");
    expect(message).toContain("liquidity imbalance is not inferred");
  });

  it("withholds depth when the snapshot identity does not match the pair", () => {
    const analysis = depth("BTCUSDT");
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis);
    expect(message).toContain("order-book symbol or canonical instrument identity does not match");
    expect(message).not.toContain("spread ");
  });

  it("withholds depth when the canonical instrument identity differs despite a matching symbol", () => {
    const analysis = depth("ETHUSDT", "123e4567-e89b-12d3-a456-426614174099");
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis);
    expect(message).toContain("canonical instrument identity does not match");
    expect(message).not.toContain("spread ");
    expect(message).not.toContain("visible depth imbalance");
  });

  it("combines only matching observed spread, imbalance, near-band and level-presence evidence", () => {
    const analysis = depth();
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis);
    expect(message).toContain("spread ");
    expect(message).toContain("visible depth imbalance");
    expect(message).toContain("0.5% band imbalance");
    expect(message).toContain("aggregate level presence bid/ask");
    expect(message).toContain("largest visible bid level");
    expect(message).toContain("largest visible ask level");
    expect(message).toContain("participant identity");
  });


  it("reports every observed 0.5%, 1%, 2%, 5% and 10% depth band separately", () => {
    const analysis = depth();
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis);
    for (const band of ["0.5%", "1%", "2%", "5%", "10%"]) {
      expect(message).toContain(`${band}:`);
    }
  });

  it("classifies observed large-liquidity levels by quote notional and reports their observed presence", () => {
    const analysis = analyzeOrderBookSnapshot({
      canonicalInstrumentId: row.canonicalInstrumentId,
      symbol: "ETHUSDT", sourceId: "binance-spot", venue: "binance",
      sequence: 19, timestampMs: nowMs,
      bids: [{ price: 99.9, size: 12_100, observedSinceMs: nowMs - 4_000 }],
      asks: [{ price: 100.1, size: 5_900, observedSinceMs: nowMs - 2_000 }],
    }, {
      nowMs, maxSnapshotAgeMs: 5_000, maxFutureSkewMs: 500, maxLevelsPerSide: 50,
    });
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis);
    expect(message).toContain("large visible liquidity (>=1M quote)");
    expect(message).toContain("observed presence 4.0s");
    expect(message).toContain("from midpoint");
  });

  it("does not label a one-sided book as a directional imbalance", () => {
    const oneSided = analyzeOrderBookSnapshot({
      canonicalInstrumentId: row.canonicalInstrumentId,
      symbol: "ETHUSDT", sourceId: "binance-spot", venue: "binance",
      sequence: 18, timestampMs: nowMs,
      bids: [{ price: 99.9, size: 12, observedSinceMs: nowMs - 1000 }],
      asks: [],
    }, {
      nowMs, maxSnapshotAgeMs: 5_000, maxFutureSkewMs: 500, maxLevelsPerSide: 50,
    });
    expect(oneSided.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", oneSided);
    expect(message).toContain("two-sided imbalance incomplete");
    expect(message).toContain("0.5% band one-sided/incomplete");
  });

  it("adds selected-pair CVD and consecutive depth changes only for matching identity", () => {
    const analysis = depth();
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis, {
      tradeFlow: { canonicalInstrumentId: row.canonicalInstrumentId, rawSymbol: row.symbol,
        source: "binance_spot_aggTrade", windowMs: 60_000, tradeCount: 12, buyBaseVolume: 2, sellBaseVolume: 1,
        buyQuoteNotional: 200, sellQuoteNotional: 100, cvdBase: 1, cvdQuote: 100,
        firstReceivedAtMs: nowMs - 900, lastReceivedAtMs: nowMs, lastProviderEventTimeMs: (nowMs) - 35, lastIngestAgeMs: 35, lastTradeId: "9001", revision: 12 },
      liquidityChange: { state: "observed", canonicalInstrumentId: row.canonicalInstrumentId,
        symbol: row.symbol, sourceId: "binance-spot", venue: "binance", previousSequence: 16,
        sequence: 17, intervalMs: 100, timestampMs: nowMs,
        bid: { netQuoteDelta: -50, addedQuote: 0, removedQuote: 25, increasedQuote: 0, decreasedQuote: 25,
          addedLevelCount: 0, removedLevelCount: 1, changedLevelCount: 0, largestIncrease: null, largestDecrease: { price: 99.9, quoteDelta: 25 } },
        ask: { netQuoteDelta: -80, addedQuote: 0, removedQuote: 40, increasedQuote: 0, decreasedQuote: 40,
          addedLevelCount: 0, removedLevelCount: 1, changedLevelCount: 0, largestIncrease: null, largestDecrease: { price: 100.1, quoteDelta: 40 } },
      },
    });
    expect(message).toContain("selected-pair taker flow 12 trades");
    expect(message).toContain("CVD +100.00 quote notional");
    expect(message).toContain("provider event age 35ms");
    expect(message).toContain("consecutive depth snapshots 16→17 over 100ms");
    expect(message).toContain("net taker-buy CVD co-occurred with lower visible ask depth");
    expect(message).toContain("not proof of absorption");
  });

  it("describes negative CVD as net taker-sell flow when visible bid depth also falls", () => {
    const analysis = depth();
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis, {
      tradeFlow: { canonicalInstrumentId: row.canonicalInstrumentId, rawSymbol: row.symbol,
        source: "binance_spot_aggTrade", windowMs: 60_000, tradeCount: 9, buyBaseVolume: 1, sellBaseVolume: 3,
        buyQuoteNotional: 100, sellQuoteNotional: 300, cvdBase: -2, cvdQuote: -200,
        firstReceivedAtMs: nowMs - 900, lastReceivedAtMs: nowMs, lastProviderEventTimeMs: (nowMs) - 35, lastIngestAgeMs: 35, lastTradeId: "9010", revision: 9 },
      liquidityChange: { state: "observed", canonicalInstrumentId: row.canonicalInstrumentId,
        symbol: row.symbol, sourceId: "binance-spot", venue: "binance", previousSequence: 16,
        sequence: 17, intervalMs: 100, timestampMs: nowMs,
        bid: { netQuoteDelta: -70, addedQuote: 0, removedQuote: 35, increasedQuote: 0, decreasedQuote: 35,
          addedLevelCount: 0, removedLevelCount: 1, changedLevelCount: 0, largestIncrease: null, largestDecrease: { price: 99.9, quoteDelta: 35 } },
        ask: { netQuoteDelta: 30, addedQuote: 15, removedQuote: 0, increasedQuote: 15, decreasedQuote: 0,
          addedLevelCount: 1, removedLevelCount: 0, changedLevelCount: 0, largestIncrease: { price: 100.1, quoteDelta: 15 }, largestDecrease: null },
      },
    });
    expect(message).toContain("CVD -200.00 quote notional");
    expect(message).toContain("net taker-sell CVD co-occurred with lower visible bid depth");
    expect(message).not.toContain("negative taker-buy CVD");
  });

  it("withholds selected-pair flow context when canonical identity differs", () => {
    const analysis = depth();
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis, {
      tradeFlow: { canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000", rawSymbol: row.symbol,
        source: "binance_spot_aggTrade", windowMs: 60_000, tradeCount: 12, buyBaseVolume: 2, sellBaseVolume: 1,
        buyQuoteNotional: 200, sellQuoteNotional: 100, cvdBase: 1, cvdQuote: 100,
        firstReceivedAtMs: nowMs - 900, lastReceivedAtMs: nowMs, lastProviderEventTimeMs: (nowMs) - 35, lastIngestAgeMs: 35, lastTradeId: "9001", revision: 12 },
    });
    expect(message).not.toContain("selected-pair taker flow");
    expect(message).not.toContain("CVD +100.00");
  });
  it("withholds internally inconsistent CVD totals instead of presenting malformed flow context", () => {
    const analysis = depth();
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis, {
      tradeFlow: { canonicalInstrumentId: row.canonicalInstrumentId, rawSymbol: row.symbol,
        source: "binance_spot_aggTrade", windowMs: 60_000, tradeCount: 2, buyBaseVolume: 2, sellBaseVolume: 1,
        buyQuoteNotional: 200, sellQuoteNotional: 100, cvdBase: 99, cvdQuote: 100,
        firstReceivedAtMs: nowMs - 900, lastReceivedAtMs: nowMs, lastProviderEventTimeMs: (nowMs) - 35, lastIngestAgeMs: 35, lastTradeId: "9002", revision: 2 },
    });
    expect(message).not.toContain("selected-pair taker flow");
    expect(message).not.toContain("CVD +100.00");
  });

  it("withholds malformed depth-change telemetry with non-finite totals", () => {
    const analysis = depth();
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis, {
      liquidityChange: { state: "observed", canonicalInstrumentId: row.canonicalInstrumentId,
        symbol: row.symbol, sourceId: "binance-spot", venue: "binance", previousSequence: 16,
        sequence: 17, intervalMs: 100, timestampMs: nowMs,
        bid: { netQuoteDelta: Number.NaN, addedQuote: 0, removedQuote: 25, increasedQuote: 0, decreasedQuote: 25,
          addedLevelCount: 0, removedLevelCount: 1, changedLevelCount: 0, largestIncrease: null, largestDecrease: { price: 99.9, quoteDelta: 25 } },
        ask: { netQuoteDelta: 15, addedQuote: 15, removedQuote: 0, increasedQuote: 15, decreasedQuote: 0,
          addedLevelCount: 1, removedLevelCount: 0, changedLevelCount: 0, largestIncrease: { price: 100.1, quoteDelta: 15 }, largestDecrease: null },
      },
    });
    expect(message).not.toContain("consecutive depth snapshots");
    expect(message).not.toContain("visible bid net");
  });

  it("withholds liquidity telemetry when net quote delta contradicts its component changes", () => {
    const analysis = depth();
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis, {
      liquidityChange: {
        state: "observed", canonicalInstrumentId: row.canonicalInstrumentId,
        symbol: row.symbol, sourceId: "binance-spot", venue: "binance",
        previousSequence: 16, sequence: 17, intervalMs: 100, timestampMs: nowMs,
        bid: { netQuoteDelta: -999, addedQuote: 0, removedQuote: 25,
          increasedQuote: 0, decreasedQuote: 0, addedLevelCount: 0,
          removedLevelCount: 1, changedLevelCount: 0, largestIncrease: null,
          largestDecrease: null },
        ask: { netQuoteDelta: -40, addedQuote: 0, removedQuote: 40,
          increasedQuote: 0, decreasedQuote: 0, addedLevelCount: 0,
          removedLevelCount: 1, changedLevelCount: 0, largestIncrease: null,
          largestDecrease: null },
      },
    });
    expect(message).not.toContain("consecutive depth snapshots");
    expect(message).not.toContain("visible bid net");
    expect(message).not.toContain("co-occurred with lower visible");
  });

});


describe("explainScannerPairEvidence canonical UUID identity", () => {
  it("accepts case-varied UUIDs for matching depth and selected-pair flow", () => {
    const analysis = depth("ETHUSDT", row.canonicalInstrumentId.toUpperCase());
    expect(analysis.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", analysis, {
      tradeFlow: { canonicalInstrumentId: row.canonicalInstrumentId.toUpperCase(), rawSymbol: row.symbol,
        source: "binance_spot_aggTrade", windowMs: 60_000, tradeCount: 2, buyBaseVolume: 2, sellBaseVolume: 1,
        buyQuoteNotional: 200, sellQuoteNotional: 100, cvdBase: 1, cvdQuote: 100,
        firstReceivedAtMs: nowMs - 100, lastReceivedAtMs: nowMs, lastProviderEventTimeMs: (nowMs) - 35, lastIngestAgeMs: 35, lastTradeId: "9002", revision: 2 },
    });
    expect(message).toContain("spread ");
    expect(message).toContain("selected-pair taker flow 2 trades");
  });
});


describe("independent selected-pair trade-flow context", () => {
  const matchingFlow = {
    canonicalInstrumentId: row.canonicalInstrumentId,
    rawSymbol: row.symbol,
    source: "binance_spot_aggTrade" as const,
    windowMs: 60_000,
    tradeCount: 3,
    buyBaseVolume: 2,
    sellBaseVolume: 1,
    buyQuoteNotional: 240,
    sellQuoteNotional: 120,
    cvdBase: 1,
    cvdQuote: 120,
    firstReceivedAtMs: nowMs - 300,
    lastReceivedAtMs: nowMs, lastProviderEventTimeMs: (nowMs) - 35, lastIngestAgeMs: 35, lastTradeId: "9011",
    revision: 3,
  };

  it("retains matching real trade-flow evidence when depth is absent", () => {
    const message = explainScannerPairEvidence(row, "BTCUSDT", null, { tradeFlow: matchingFlow });

    expect(message).toContain("order-book evidence unavailable");
    expect(message).toContain("Independent pair-flow context");
    expect(message).toContain("selected-pair taker flow 3 trades");
    expect(message).toContain("CVD +120.00 quote notional");
    expect(message).not.toContain("visible depth imbalance");
  });

  it("retains matching flow while withholding a depth snapshot from another instrument", () => {
    const wrongDepth = depth("BTCUSDT", "123e4567-e89b-42d3-a456-426614174099");
    expect(wrongDepth.ok).toBe(true);
    const message = explainScannerPairEvidence(row, "BTCUSDT", wrongDepth, { tradeFlow: matchingFlow });

    expect(message).toContain("depth metrics are withheld");
    expect(message).toContain("selected-pair taker flow 3 trades");
    expect(message).toContain("CVD +120.00 quote notional");
    expect(message).not.toContain("spread ");
  });
});


describe("explainScannerPairEvidence live-context freshness", () => {
  const freshFlow = {
    canonicalInstrumentId: row.canonicalInstrumentId,
    rawSymbol: row.symbol,
    source: "binance_spot_aggTrade" as const,
    windowMs: 60_000,
    tradeCount: 2,
    buyBaseVolume: 2,
    sellBaseVolume: 1,
    buyQuoteNotional: 200,
    sellQuoteNotional: 100,
    cvdBase: 1,
    cvdQuote: 100,
    firstReceivedAtMs: nowMs - 100,
    lastReceivedAtMs: nowMs - 100, lastProviderEventTimeMs: (nowMs - 100) - 35, lastIngestAgeMs: 35, lastTradeId: "9020",
    revision: 2,
  };

  it("withholds CVD when its configured rolling window is invalid", () => {
    const message = explainScannerPairEvidence(row, "BTCUSDT", null, {
      tradeFlow: { ...freshFlow, windowMs: 0 },
      nowMs,
    });
    expect(message).not.toContain("selected-pair taker flow");
    expect(message).not.toContain("CVD +100.00");
  });

  it("withholds CVD when the last real trade is older than the live freshness window", () => {
    const message = explainScannerPairEvidence(row, "BTCUSDT", null, {
      tradeFlow: freshFlow,
      nowMs: nowMs + 5_001,
    });
    expect(message).toContain("order-book evidence unavailable");
    expect(message).not.toContain("selected-pair taker flow");
    expect(message).not.toContain("CVD +100.00");
  });

  it("withholds CVD when provider-to-receive event age exceeds the live freshness window", () => {
    const message = explainScannerPairEvidence(row, "BTCUSDT", null, {
      tradeFlow: { ...freshFlow, lastProviderEventTimeMs: nowMs - 5_001, lastIngestAgeMs: 5_001 },
      nowMs,
    });
    expect(message).not.toContain("selected-pair taker flow");
    expect(message).not.toContain("CVD +100.00");
  });

  it("withholds consecutive-depth change context when its last snapshot is stale", () => {
    const message = explainScannerPairEvidence(row, "BTCUSDT", null, {
      liquidityChange: {
        state: "observed",
        canonicalInstrumentId: row.canonicalInstrumentId,
        symbol: row.symbol,
        sourceId: "binance-spot",
        venue: "binance",
        previousSequence: 16,
        sequence: 17,
        intervalMs: 100,
        timestampMs: nowMs - 5_001,
        bid: { netQuoteDelta: -25, addedQuote: 0, removedQuote: 25, increasedQuote: 0, decreasedQuote: 0,
          addedLevelCount: 0, removedLevelCount: 1, changedLevelCount: 0, largestIncrease: null, largestDecrease: { price: 99.9, quoteDelta: 25 } },
        ask: { netQuoteDelta: 15, addedQuote: 15, removedQuote: 0, increasedQuote: 0, decreasedQuote: 0,
          addedLevelCount: 1, removedLevelCount: 0, changedLevelCount: 0, largestIncrease: { price: 100.1, quoteDelta: 15 }, largestDecrease: null },
      },
      nowMs,
    });
    expect(message).not.toContain("consecutive depth snapshots");
    expect(message).not.toContain("visible bid net");
  });

  it("rejects future-dated flow and depth context against the local receive clock", () => {
    const message = explainScannerPairEvidence(row, "BTCUSDT", null, {
      tradeFlow: { ...freshFlow, lastReceivedAtMs: nowMs + 1, firstReceivedAtMs: nowMs + 1 },
      liquidityChange: {
        state: "observed",
        canonicalInstrumentId: row.canonicalInstrumentId,
        symbol: row.symbol,
        sourceId: "binance-spot",
        venue: "binance",
        previousSequence: 16,
        sequence: 17,
        intervalMs: 100,
        timestampMs: nowMs + 1,
        bid: { netQuoteDelta: -25, addedQuote: 0, removedQuote: 25, increasedQuote: 0, decreasedQuote: 0,
          addedLevelCount: 0, removedLevelCount: 1, changedLevelCount: 0, largestIncrease: null, largestDecrease: { price: 99.9, quoteDelta: 25 } },
        ask: { netQuoteDelta: 15, addedQuote: 15, removedQuote: 0, increasedQuote: 0, decreasedQuote: 0,
          addedLevelCount: 1, removedLevelCount: 0, changedLevelCount: 0, largestIncrease: { price: 100.1, quoteDelta: 15 }, largestDecrease: null },
      },
      nowMs,
    });
    expect(message).not.toContain("selected-pair taker flow");
    expect(message).not.toContain("consecutive depth snapshots");
  });
});


describe("explainScannerPairEvidence malformed runtime identity", () => {
  it("withholds malformed depth identity without throwing", () => {
    const malformed = depth() as unknown as { ok: true; symbol: string; canonicalInstrumentId: unknown };
    malformed.canonicalInstrumentId = null;
    expect(() => explainScannerPairEvidence(row, "BTCUSDT", malformed as never)).not.toThrow();
    const message = explainScannerPairEvidence(row, "BTCUSDT", malformed as never);
    expect(message).toContain("canonical instrument identity does not match");
    expect(message).not.toContain("visible depth imbalance");
  });

  it("withholds malformed flow and liquidity identities without throwing", () => {
    const malformedFlow = {
      canonicalInstrumentId: 17, rawSymbol: row.symbol, source: "binance_spot_aggTrade",
      windowMs: 60_000, tradeCount: 2, buyBaseVolume: 2, sellBaseVolume: 1,
      buyQuoteNotional: 200, sellQuoteNotional: 100, cvdBase: 1, cvdQuote: 100,
      firstReceivedAtMs: nowMs - 100, lastReceivedAtMs: nowMs, lastProviderEventTimeMs: (nowMs) - 35, lastIngestAgeMs: 35, lastTradeId: "9001", revision: 2,
    };
    const malformedLiquidity = {
      state: "observed", canonicalInstrumentId: null, symbol: row.symbol,
      sourceId: "binance-spot", venue: "binance", previousSequence: 16,
      sequence: 17, intervalMs: 100, timestampMs: nowMs,
      bid: null, ask: null,
    };
    expect(() => explainScannerPairEvidence(row, "BTCUSDT", null, {
      tradeFlow: malformedFlow as never,
      liquidityChange: malformedLiquidity as never,
      nowMs,
    })).not.toThrow();
    const message = explainScannerPairEvidence(row, "BTCUSDT", null, {
      tradeFlow: malformedFlow as never,
      liquidityChange: malformedLiquidity as never,
      nowMs,
    });
    expect(message).not.toContain("selected-pair taker flow");
    expect(message).not.toContain("consecutive depth snapshots");
  });
});


describe("explainScannerPairEvidence overflowed liquidity aggregates", () => {
  it("withholds finite components whose aggregate arithmetic overflows", () => {
    const message = explainScannerPairEvidence(row, "BTCUSDT", null, {
      liquidityChange: {
        state: "observed",
        canonicalInstrumentId: row.canonicalInstrumentId,
        symbol: row.symbol,
        sourceId: "binance-spot",
        venue: "binance",
        previousSequence: 16,
        sequence: 17,
        intervalMs: 100,
        timestampMs: nowMs,
        bid: {
          netQuoteDelta: 0,
          addedQuote: Number.MAX_VALUE,
          removedQuote: 0,
          increasedQuote: Number.MAX_VALUE,
          decreasedQuote: 0,
          addedLevelCount: 1,
          removedLevelCount: 0,
          changedLevelCount: 1,
          largestIncrease: null,
          largestDecrease: null,
        },
        ask: {
          netQuoteDelta: 0,
          addedQuote: 0,
          removedQuote: 0,
          increasedQuote: 0,
          decreasedQuote: 0,
          addedLevelCount: 0,
          removedLevelCount: 0,
          changedLevelCount: 0,
          largestIncrease: null,
          largestDecrease: null,
        },
      },
      nowMs,
    });
    expect(message).not.toContain("consecutive depth snapshots");
    expect(message).not.toContain("visible bid net");
  });
});


describe("ScannerPair explanation input boundary", () => {
  it("withholds malformed return and timestamp observations instead of describing them as equal", () => {
    expect(explainScannerPairEvidence({ ...row, deltaVsBasePctPoints: Number.NaN }, "BTCUSDT", depth()))
      .toBe("Scanner observation invalid; pair evidence withheld.");
    expect(explainScannerPairEvidence({ ...row, returnPct: Number.POSITIVE_INFINITY }, "BTCUSDT", depth()))
      .toBe("Scanner observation invalid; pair evidence withheld.");
    expect(explainScannerPairEvidence({ ...row, latestTimestampMs: nowMs + 0.5 }, "BTCUSDT", depth()))
      .toBe("Scanner observation invalid; pair evidence withheld.");
  });
});

describe("large aggregate price-level removal explanation", () => {
  const observedChange = (removedLargeLevels: unknown) => ({
    state: "observed" as const,
    canonicalInstrumentId: row.canonicalInstrumentId,
    symbol: row.symbol,
    sourceId: "binance-spot",
    venue: "binance",
    previousSequence: 16,
    sequence: 17,
    intervalMs: 100,
    timestampMs: nowMs,
    bid: { netQuoteDelta: -50, addedQuote: 0, removedQuote: 25, increasedQuote: 0, decreasedQuote: 25,
      addedLevelCount: 0, removedLevelCount: 1, changedLevelCount: 0, largestIncrease: null, largestDecrease: { price: 99.9, quoteDelta: 25 } },
    ask: { netQuoteDelta: -80, addedQuote: 0, removedQuote: 40, increasedQuote: 0, decreasedQuote: 40,
      addedLevelCount: 0, removedLevelCount: 1, changedLevelCount: 0, largestIncrease: null, largestDecrease: { price: 100.1, quoteDelta: 40 } },
    removedLargeLevels,
  });

  it("reports a large level's side, notional and observed residence without calling it spoofing", () => {
    const message = explainScannerPairEvidence(row, "BTCUSDT", depth(), {
      liquidityChange: observedChange([{
        side: "ask", price: 100.1, quoteNotional: 600_600,
        observedDurationMs: 1_500, removalIntervalMs: 100,
      }]) as never,
      nowMs,
    });
    expect(message).toContain("large visible aggregate levels removed");
    expect(message).toContain("ask 100.1 (600600.00 quote; observed presence 1.50s");
    expect(message).toContain("cannot distinguish cancellation from execution");
    expect(message).toContain("not proof of spoofing");
  });

  it("withholds malformed removal evidence whose interval conflicts with the verified snapshot interval", () => {
    const message = explainScannerPairEvidence(row, "BTCUSDT", depth(), {
      liquidityChange: observedChange([{
        side: "ask", price: 100.1, quoteNotional: 600_600,
        observedDurationMs: 1_500, removalIntervalMs: 101,
      }]) as never,
      nowMs,
    });
    expect(message).not.toContain("large visible aggregate levels removed");
    expect(message).not.toContain("consecutive depth snapshots");
  });
});
