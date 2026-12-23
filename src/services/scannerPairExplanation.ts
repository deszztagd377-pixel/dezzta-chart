import type { ScannerPairRow } from "./scannerPairMath";
import type { OrderBookAnalysis } from "./scannerPairOrderBook";

function signed(value: number, digits = 3): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;
}

/**
 * Builds a pair-specific explanation from observed candle returns and, only
 * when identity matches, a fresh validated order-book snapshot.
 * It does not infer spoofing, iceberg intent, or future price direction.
 */
export function explainScannerPairEvidence(
  row: ScannerPairRow,
  baseSymbol: string,
  depth: OrderBookAnalysis | null,
): string {
  const relative = row.deltaVsBasePctPoints;
  const comparison = relative > 0
    ? `return ${signed(relative)} percentage points above ${baseSymbol}`
    : relative < 0
      ? `return ${signed(relative)} percentage points below ${baseSymbol}`
      : `return equal to ${baseSymbol} over the observed candle interval`;

  if (!depth || !depth.ok) {
    const reason = depth && !depth.ok ? depth.reason.replace(/_/g, " ") : "not received or expired";
    return `${row.symbol}: ${comparison}; order-book evidence unavailable (${reason}), so liquidity imbalance is not inferred.`;
  }
  if (depth.symbol !== row.symbol ||
      depth.canonicalInstrumentId !== row.canonicalInstrumentId) {
    return `${row.symbol}: ${comparison}; order-book symbol or canonical instrument identity does not match this pair, so depth metrics are withheld.`;
  }

  const imbalance = depth.depthImbalance === null
    ? "two-sided imbalance incomplete"
    : `visible depth imbalance ${signed(depth.depthImbalance * 100, 2)}%`;
  const spread = depth.spreadBps === null ? "spread unavailable" : `spread ${depth.spreadBps.toFixed(3)} bps`;
  const near = depth.depthBands?.find(band => band.distancePct === 0.5);
  const nearText = !near
    ? depth.bidDepth > 0 && depth.askDepth === 0
      ? "0.5% band one-sided/incomplete (bid side only; midpoint unavailable)"
      : depth.askDepth > 0 && depth.bidDepth === 0
        ? "0.5% band one-sided/incomplete (ask side only; midpoint unavailable)"
        : "0.5% band unavailable"
    : near.imbalance === null
      ? `0.5% band one-sided/incomplete (bid ${near.bidDepth}, ask ${near.askDepth})`
      : `0.5% band imbalance ${signed(near.imbalance * 100, 2)}%`;
  const presence = depth.maxBidLevelPresenceMs === null || depth.maxAskLevelPresenceMs === null
    ? "aggregate level-presence duration incomplete"
    : `aggregate level presence bid/ask ${(depth.maxBidLevelPresenceMs / 1000).toFixed(1)}/${(depth.maxAskLevelPresenceMs / 1000).toFixed(1)}s`;
  const largest = (side: "bid" | "ask", level: typeof depth.largestBidLevel) => {
    if (!level) return `${side} visible level unavailable`;
    const sizeClass = level.quoteNotional >= 1_000_000
      ? "large visible liquidity (>=1M quote)"
      : level.quoteNotional >= 500_000
        ? "notable visible liquidity (>=500k quote)"
        : "below 500k observation threshold";
    const distance = level.distancePct === null ? "distance unavailable" : `${level.distancePct.toFixed(2)}% from midpoint`;
    const presence = level.observedDurationMs === null
      ? "observed presence unavailable"
      : `observed presence ${(level.observedDurationMs / 1000).toFixed(1)}s`;
    return `largest visible ${side} level ${level.quoteNotional.toPrecision(6)} quote notional; ${sizeClass}; ${distance}; ${presence}`;
  };
  const largestLevels = `${largest("bid", depth.largestBidLevel)}; ${largest("ask", depth.largestAskLevel)}`;
  return `${row.symbol}: ${comparison}; ${spread}; ${imbalance}; ${nearText}; ${presence}; ${largestLevels}. Snapshot observations only—not proof of individual order age, spoofing, iceberg activity or participant identity.`;
}
