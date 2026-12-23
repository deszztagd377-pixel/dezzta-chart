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
});
