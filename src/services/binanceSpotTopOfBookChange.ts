import type { BinanceSpotPublicScannerRow, BinanceSpotPublicScannerSnapshot } from "./binanceSpotBookTicker";

export interface BinanceSpotTopOfBookChange {
  symbol: string;
  quoteAsset: string;
  intervalMs: number;
  previousReceivedAtMs: number;
  receivedAtMs: number;
  bidNotionalDelta: number;
  askNotionalDelta: number;
  combinedNotionalDelta: number;
  spreadBpsDelta: number;
  imbalanceDelta: number;
  bidPriceDeltaPct: number;
  askPriceDeltaPct: number;
}

export interface BinanceSpotTopOfBookChangeSet {
  state: "observed";
  intervalMs: number;
  previousReceivedAtMs: number;
  receivedAtMs: number;
  comparedPairs: number;
  changes: readonly BinanceSpotTopOfBookChange[];
}

const MAX_COMPARISON_INTERVAL_MS = 120_000;

function validSnapshot(snapshot: BinanceSpotPublicScannerSnapshot): boolean {
  if (!snapshot || snapshot.source !== "binance_spot_public_rest" ||
      !Number.isSafeInteger(snapshot.receivedAtMs) || snapshot.receivedAtMs <= 0 ||
      !Array.isArray(snapshot.rows) || snapshot.rows.length > 3_000) return false;
  const seen = new Set<string>();
  for (const row of snapshot.rows) {
    if (!row || typeof row.ticker?.symbol !== "string" ||
        !/^[A-Z0-9]{5,24}$/.test(row.ticker.symbol) ||
        typeof row.quoteAsset !== "string" || !/^[A-Z0-9]{2,12}$/.test(row.quoteAsset) ||
        row.ticker.symbol.length <= row.quoteAsset.length || !row.ticker.symbol.endsWith(row.quoteAsset) ||
        seen.has(row.ticker.symbol) ||
        ![row.ticker.bidPrice, row.ticker.askPrice, row.metrics?.bidNotional,
          row.metrics?.askNotional, row.metrics?.spreadBps, row.metrics?.imbalance]
          .every(Number.isFinite) ||
        row.ticker.bidPrice <= 0 || row.ticker.askPrice <= row.ticker.bidPrice ||
        row.metrics.bidNotional <= 0 || row.metrics.askNotional <= 0 ||
        row.metrics.spreadBps <= 0 || row.metrics.imbalance < -1 || row.metrics.imbalance > 1 ||
        row.ticker.receivedAtMs !== snapshot.receivedAtMs ||
        !Number.isFinite(row.metrics.spread) || row.metrics.spread <= 0 ||
        !Number.isFinite(row.bestLevelQuoteNotional) || row.bestLevelQuoteNotional <= 0) return false;
    const midpoint = row.ticker.bidPrice / 2 + row.ticker.askPrice / 2;
    const expectedSpread = row.ticker.askPrice - row.ticker.bidPrice;
    const expectedBidNotional = row.ticker.bidPrice * row.ticker.bidQuantity;
    const expectedAskNotional = row.ticker.askPrice * row.ticker.askQuantity;
    const expectedTotal = expectedBidNotional + expectedAskNotional;
    const expectedImbalance = (expectedBidNotional - expectedAskNotional) / expectedTotal;
    const close = (left: number, right: number) =>
      Math.abs(left - right) <= Math.max(1e-9, Math.abs(right) * 1e-9);
    if (![row.ticker.bidQuantity, row.ticker.askQuantity, midpoint, expectedSpread,
      expectedBidNotional, expectedAskNotional, expectedTotal, expectedImbalance].every(Number.isFinite) ||
        row.ticker.bidQuantity <= 0 || row.ticker.askQuantity <= 0 ||
        !close(row.metrics.spread, expectedSpread) ||
        !close(row.metrics.spreadBps, expectedSpread / midpoint * 10_000) ||
        !close(row.metrics.bidNotional, expectedBidNotional) ||
        !close(row.metrics.askNotional, expectedAskNotional) ||
        !close(row.metrics.imbalance, expectedImbalance) ||
        !close(row.bestLevelQuoteNotional, expectedTotal)) return false;
    seen.add(row.ticker.symbol);
  }
  return true;
}

/**
 * Compares two actual Binance REST bookTicker snapshots. It reports only
 * observed Level-1 quote changes for the same symbol and quote denomination.
 * It does not infer full-depth order-book delta, spoofing, absorption or intent.
 */
export function compareBinanceSpotTopOfBookSnapshots(
  previous: BinanceSpotPublicScannerSnapshot | null,
  current: BinanceSpotPublicScannerSnapshot,
): BinanceSpotTopOfBookChangeSet | null {
  if (!previous || !validSnapshot(previous) || !validSnapshot(current)) return null;
  const intervalMs = current.receivedAtMs - previous.receivedAtMs;
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0 || intervalMs > MAX_COMPARISON_INTERVAL_MS) return null;

  const previousBySymbol = new Map<string, BinanceSpotPublicScannerRow>();
  for (const row of previous.rows) previousBySymbol.set(row.ticker.symbol, row);

  const changes: BinanceSpotTopOfBookChange[] = [];
  for (const row of current.rows) {
    const before = previousBySymbol.get(row.ticker.symbol);
    if (!before || before.quoteAsset !== row.quoteAsset) continue;
    const bidNotionalDelta = row.metrics.bidNotional - before.metrics.bidNotional;
    const askNotionalDelta = row.metrics.askNotional - before.metrics.askNotional;
    const combinedNotionalDelta = bidNotionalDelta + askNotionalDelta;
    const spreadBpsDelta = row.metrics.spreadBps - before.metrics.spreadBps;
    const imbalanceDelta = row.metrics.imbalance - before.metrics.imbalance;
    const bidPriceDeltaPct = (row.ticker.bidPrice - before.ticker.bidPrice) / before.ticker.bidPrice * 100;
    const askPriceDeltaPct = (row.ticker.askPrice - before.ticker.askPrice) / before.ticker.askPrice * 100;
    if (![bidNotionalDelta, askNotionalDelta, combinedNotionalDelta, spreadBpsDelta,
      imbalanceDelta, bidPriceDeltaPct, askPriceDeltaPct].every(Number.isFinite)) continue;
    changes.push(Object.freeze({
      symbol: row.ticker.symbol,
      quoteAsset: row.quoteAsset,
      intervalMs,
      previousReceivedAtMs: previous.receivedAtMs,
      receivedAtMs: current.receivedAtMs,
      bidNotionalDelta,
      askNotionalDelta,
      combinedNotionalDelta,
      spreadBpsDelta,
      imbalanceDelta,
      bidPriceDeltaPct,
      askPriceDeltaPct,
    }));
  }

  // Never rank raw notional deltas across different quote denominations.
  changes.sort((left, right) =>
    left.quoteAsset.localeCompare(right.quoteAsset) ||
    left.symbol.localeCompare(right.symbol),
  );
  return Object.freeze({
    state: "observed",
    intervalMs,
    previousReceivedAtMs: previous.receivedAtMs,
    receivedAtMs: current.receivedAtMs,
    comparedPairs: changes.length,
    changes: Object.freeze(changes),
  });
}
