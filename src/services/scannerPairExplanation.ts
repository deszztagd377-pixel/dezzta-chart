import type { ScannerPairRow } from "./scannerPairMath";
import type { OrderBookAnalysis } from "./scannerPairOrderBook";
import type { ScannerTradeFlowSnapshot } from "./scannerPairTradeFlow";
import type { ScannerLiquidityChangeSnapshot } from "./scannerPairLiquidityChange";

function signed(value: number, digits = 3): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;
}

export interface ScannerPairObservedFlowContext {
  tradeFlow?: ScannerTradeFlowSnapshot | null;
  liquidityChange?: ScannerLiquidityChangeSnapshot | null;
}

/** Adds executed-flow/depth context only for exact matching pair identity. */
function describeObservedFlowContext(row: ScannerPairRow, context?: ScannerPairObservedFlowContext): string | null {
  const flow = context?.tradeFlow;
  const flowMatches = Boolean(flow && flow.canonicalInstrumentId === row.canonicalInstrumentId &&
    flow.rawSymbol === row.symbol && flow.source === "binance_spot_aggTrade" &&
    Number.isSafeInteger(flow.tradeCount) && flow.tradeCount > 0 && Number.isFinite(flow.cvdQuote) &&
    Number.isFinite(flow.buyQuoteNotional) && Number.isFinite(flow.sellQuoteNotional));
  const liquidity = context?.liquidityChange;
  const liquidityMatches = Boolean(liquidity && liquidity.state === "observed" &&
    liquidity.canonicalInstrumentId === row.canonicalInstrumentId && liquidity.symbol === row.symbol &&
    liquidity.sourceId === "binance_spot" && Number.isSafeInteger(liquidity.intervalMs) &&
    (liquidity.intervalMs ?? 0) > 0 && liquidity.bid && liquidity.ask &&
    Number.isFinite(liquidity.bid.netQuoteDelta) && Number.isFinite(liquidity.ask.netQuoteDelta));
  if (!flowMatches && !liquidityMatches) return null;
  const parts: string[] = [];
  if (flowMatches && flow) {
    parts.push("selected-pair taker flow " + flow.tradeCount + " trades; CVD " + signed(flow.cvdQuote, 2) +
      " quote notional (buy " + flow.buyQuoteNotional.toFixed(2) + ", sell " + flow.sellQuoteNotional.toFixed(2) + ")");
  }
  if (liquidityMatches && liquidity?.bid && liquidity.ask) {
    parts.push("consecutive depth snapshots " + liquidity.previousSequence + "→" + liquidity.sequence +
      " over " + liquidity.intervalMs + "ms; visible bid net " + signed(liquidity.bid.netQuoteDelta, 2) +
      " quote and ask net " + signed(liquidity.ask.netQuoteDelta, 2) + " quote");
    if (flowMatches && flow) {
      if (flow.cvdQuote > 0 && liquidity.ask.netQuoteDelta < 0) {
        parts.push("positive taker-buy CVD co-occurred with lower visible ask depth; this is not proof of absorption");
      } else if (flow.cvdQuote < 0 && liquidity.bid.netQuoteDelta < 0) {
        parts.push("negative taker-buy CVD co-occurred with lower visible bid depth; this is not proof of absorption");
      } else {
        parts.push("executed-flow and visible-depth changes are reported independently; no absorption inference is made");
      }
    }
  }
  return parts.join("; ");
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
  flowContext?: ScannerPairObservedFlowContext,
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
  const observedFlowContext = describeObservedFlowContext(row, flowContext);
  const flowText = observedFlowContext ? ` ${observedFlowContext}.` : "";
  return `${row.symbol}: ${comparison}; ${spread}; ${imbalance}; ${nearText}; ${presence}; ${largestLevels}.${flowText} Snapshot observations only—not proof of individual order age, spoofing, iceberg activity, absorption or participant identity.`;
}
