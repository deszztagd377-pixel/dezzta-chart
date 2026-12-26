import { describe, expect, it } from "vitest";
import type { BinanceSpotPublicScannerSnapshot } from "./binanceSpotBookTicker";
import { compareBinanceSpotTopOfBookSnapshots } from "./binanceSpotTopOfBookChange";

function snapshot(receivedAtMs: number, overrides: Partial<BinanceSpotPublicScannerSnapshot> = {}): BinanceSpotPublicScannerSnapshot {
  const row = (symbol: string, quoteAsset: string, bidNotional: number, askNotional: number,
    bidPrice: number, askPrice: number) => ({
    rank: 1,
    ticker: { symbol, bidPrice, bidQuantity: bidNotional / bidPrice,
      askPrice, askQuantity: askNotional / askPrice, receivedAtMs },
    quoteAsset,
    metrics: { spread: askPrice - bidPrice, spreadBps: (askPrice - bidPrice) / ((askPrice + bidPrice) / 2) * 10_000,
      bidNotional, askNotional, imbalance: (bidNotional - askNotional) / (bidNotional + askNotional) },
    bestLevelQuoteNotional: bidNotional + askNotional,
  });
  return {
    source: "binance_spot_public_rest",
    requestCount: 1,
    receivedAtMs,
    scannedSymbols: 2,
    eligibleSymbols: 2,
    rejectedRows: 0,
    rows: [
      row("BTCUSDT", "USDT", 60_000, 40_000, 100, 100.01),
      row("ETHBTC", "BTC", 0.8, 0.6, 0.04, 0.040016),
    ],
    ...overrides,
  };
}

describe("compareBinanceSpotTopOfBookSnapshots", () => {
  it("reports observed per-pair Level-1 changes only across matching quote units", () => {
    const previous = snapshot(1_800_000_000_000);
    const current = snapshot(1_800_000_015_000, {
      rows: [
        { ...previous.rows[0], ticker: { ...previous.rows[0].ticker, bidPrice: 101, bidQuantity: 70_000 / 101,
          askPrice: 101.0202020202, askQuantity: 35_000 / 101.0202020202, receivedAtMs: 1_800_000_015_000 },
          metrics: { spread: 101.0202020202 - 101, spreadBps: 2,
            bidNotional: 70_000, askNotional: 35_000, imbalance: 1 / 3 },
          bestLevelQuoteNotional: 105_000 },
        { ...previous.rows[1], quoteAsset: "USDT", ticker: { ...previous.rows[1].ticker, receivedAtMs: 1_800_000_015_000 } },
      ],
    });
    const result = compareBinanceSpotTopOfBookSnapshots(previous, current);
    expect(result).toMatchObject({ state: "observed", intervalMs: 15_000, comparedPairs: 1 });
    expect(result?.changes[0]).toMatchObject({
      symbol: "BTCUSDT", quoteAsset: "USDT", bidNotionalDelta: 10_000,
      askNotionalDelta: -5_000, combinedNotionalDelta: 5_000,
      bidPriceDeltaPct: 1,
    });
    expect(result?.changes[0].spreadBpsDelta).toBeCloseTo(1, 3);
  });

  it("returns a baseline state when no previous observation exists", () => {
    expect(compareBinanceSpotTopOfBookSnapshots(null, snapshot(1_800_000_000_000))).toBeNull();
  });

  it("rejects stale, reversed and overlong comparison intervals", () => {
    const previous = snapshot(1_800_000_000_000);
    expect(compareBinanceSpotTopOfBookSnapshots(previous, snapshot(previous.receivedAtMs))).toBeNull();
    expect(compareBinanceSpotTopOfBookSnapshots(snapshot(previous.receivedAtMs + 1), previous)).toBeNull();
    expect(compareBinanceSpotTopOfBookSnapshots(previous, snapshot(previous.receivedAtMs + 120_001))).toBeNull();
  });

  it("rejects duplicate symbols and malformed snapshot metrics", () => {
    const previous = snapshot(1_800_000_000_000);
    const duplicate = snapshot(previous.receivedAtMs + 1, {
      rows: [previous.rows[0], previous.rows[0]],
    });
    expect(compareBinanceSpotTopOfBookSnapshots(previous, duplicate)).toBeNull();
    const invalid = snapshot(previous.receivedAtMs + 1, {
      rows: [{ ...previous.rows[0], metrics: { ...previous.rows[0].metrics, bidNotional: Number.NaN } }],
    });
    expect(compareBinanceSpotTopOfBookSnapshots(previous, invalid)).toBeNull();
    const wrongReceiveTime = snapshot(previous.receivedAtMs + 1, {
      rows: [{ ...previous.rows[0], ticker: { ...previous.rows[0].ticker, receivedAtMs: previous.receivedAtMs } }],
    });
    expect(compareBinanceSpotTopOfBookSnapshots(previous, wrongReceiveTime)).toBeNull();
    const inconsistentMetrics = snapshot(previous.receivedAtMs + 1, {
      rows: [{ ...previous.rows[0], metrics: { ...previous.rows[0].metrics, spreadBps: 99 } }],
    });
    expect(compareBinanceSpotTopOfBookSnapshots(previous, inconsistentMetrics)).toBeNull();
  });

  it("rejects a quote asset that is not the symbol suffix before comparing deltas", () => {
    const previous = snapshot(1_800_000_000_000);
    const receivedAtMs = previous.receivedAtMs + 1_000;
    const mismatched = snapshot(receivedAtMs, {
      rows: [{ ...previous.rows[0], quoteAsset: "BTC",
        ticker: { ...previous.rows[0].ticker, receivedAtMs } }],
    });
    expect(compareBinanceSpotTopOfBookSnapshots(previous, mismatched)).toBeNull();
  });

  it("keeps changes grouped by quote denomination instead of ranking unlike units", () => {
    const previous = snapshot(1_800_000_000_000);
    const current = snapshot(previous.receivedAtMs + 1_000, {
      rows: [
        { ...previous.rows[0], ticker: { ...previous.rows[0].ticker, receivedAtMs: previous.receivedAtMs + 1_000, bidQuantity: 61_000 / previous.rows[0].ticker.bidPrice },
          metrics: { ...previous.rows[0].metrics, bidNotional: 61_000,
            imbalance: (61_000 - previous.rows[0].metrics.askNotional) / (61_000 + previous.rows[0].metrics.askNotional) },
          bestLevelQuoteNotional: 61_000 + previous.rows[0].metrics.askNotional },
        { ...previous.rows[1], ticker: { ...previous.rows[1].ticker, receivedAtMs: previous.receivedAtMs + 1_000, askQuantity: 20 / previous.rows[1].ticker.askPrice },
          metrics: { ...previous.rows[1].metrics, askNotional: 20,
            imbalance: (previous.rows[1].metrics.bidNotional - 20) / (previous.rows[1].metrics.bidNotional + 20) },
          bestLevelQuoteNotional: previous.rows[1].metrics.bidNotional + 20 },
      ],
    });
    const result = compareBinanceSpotTopOfBookSnapshots(previous, current);
    expect(result?.changes.map(change => change.symbol)).toEqual(["ETHBTC", "BTCUSDT"]);
  });
});
