import type { ScannerPairRow } from "./scannerPairMath";
import type { OrderBookAnalysis } from "./scannerPairOrderBook";
import type { ScannerTradeFlowSnapshot } from "./scannerPairTradeFlow";
import type { ScannerLiquidityChangeSnapshot } from "./scannerPairLiquidityChange";

function sameCanonicalInstrumentId(left: string, right: string): boolean {
  // Provider/runtime payloads can cross an untyped JSON boundary. Treat malformed
  // identity values as non-matching instead of throwing during scanner rendering.
  return typeof left === "string" && typeof right === "string" &&
    left.toLowerCase() === right.toLowerCase();
}

function signed(value: number, digits = 3): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;
}

export interface ScannerPairObservedFlowContext {
  tradeFlow?: ScannerTradeFlowSnapshot | null;
  liquidityChange?: ScannerLiquidityChangeSnapshot | null;
  /** Local receive clock used to suppress stale live context after a feed stops. */
  nowMs?: number;
}

const MAX_LIVE_CONTEXT_AGE_MS = 5_000;
const LARGE_LEVEL_QUOTE_THRESHOLD = 500_000;

function validRemovedLargeLevels(value: unknown, intervalMs: number): boolean {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length > 100) return false;
  return value.every(level => level && typeof level === "object" &&
    (level.side === "bid" || level.side === "ask") &&
    Number.isFinite(level.price) && level.price > 0 &&
    Number.isFinite(level.quoteNotional) && level.quoteNotional >= LARGE_LEVEL_QUOTE_THRESHOLD &&
    (level.observedDurationMs === null ||
      (Number.isSafeInteger(level.observedDurationMs) && level.observedDurationMs >= 0)) &&
    Number.isSafeInteger(level.removalIntervalMs) && level.removalIntervalMs === intervalMs);
}

/** Adds executed-flow/depth context only for exact matching pair identity. */
function describeObservedFlowContext(row: ScannerPairRow, context?: ScannerPairObservedFlowContext): string | null {
  const flow = context?.tradeFlow;
  const flowTotalsValid = Boolean(flow &&
    [flow.buyBaseVolume, flow.sellBaseVolume, flow.buyQuoteNotional, flow.sellQuoteNotional]
      .every(value => Number.isFinite(value) && value >= 0) &&
    Number.isFinite(flow.cvdBase) && Number.isFinite(flow.cvdQuote) &&
    Number.isSafeInteger(flow.windowMs) && flow.windowMs > 0 &&
    Number.isSafeInteger(flow.tradeCount) && flow.tradeCount > 0 &&
    Number.isSafeInteger(flow.revision) && flow.revision >= flow.tradeCount &&
    Number.isSafeInteger(flow.firstReceivedAtMs) && Number(flow.firstReceivedAtMs) > 0 &&
    typeof flow.lastReceivedAtMs === "number" && Number.isSafeInteger(flow.lastReceivedAtMs) &&
    flow.lastReceivedAtMs >= Number(flow.firstReceivedAtMs) &&
    typeof flow.lastProviderEventTimeMs === "number" && Number.isSafeInteger(flow.lastProviderEventTimeMs) &&
    flow.lastProviderEventTimeMs > 0 &&
    typeof flow.lastIngestAgeMs === "number" && Number.isSafeInteger(flow.lastIngestAgeMs) &&
    flow.lastIngestAgeMs >= 0 &&
    flow.lastProviderEventTimeMs <= flow.lastReceivedAtMs &&
    flow.lastIngestAgeMs === flow.lastReceivedAtMs - flow.lastProviderEventTimeMs &&
    typeof flow.lastTradeId === "string" && /^[1-9]\d{0,19}$/.test(flow.lastTradeId));
  const flowFresh = Number.isSafeInteger(flow?.lastIngestAgeMs) &&
    Number(flow?.lastIngestAgeMs) <= MAX_LIVE_CONTEXT_AGE_MS &&
    (context?.nowMs === undefined ||
      (Number.isSafeInteger(context.nowMs) && context.nowMs >= 0 &&
        Number.isSafeInteger(flow?.lastReceivedAtMs) &&
        Number(flow?.lastReceivedAtMs) <= context.nowMs &&
        context.nowMs - Number(flow?.lastReceivedAtMs) <= MAX_LIVE_CONTEXT_AGE_MS));
  const flowQuoteDelta = flowTotalsValid && flow
    ? flow.buyQuoteNotional - flow.sellQuoteNotional : Number.NaN;
  const flowBaseDelta = flowTotalsValid && flow
    ? flow.buyBaseVolume - flow.sellBaseVolume : Number.NaN;
  const flowMatches = Boolean(flow && flowFresh && flowTotalsValid &&
    sameCanonicalInstrumentId(flow.canonicalInstrumentId, row.canonicalInstrumentId) &&
    flow.rawSymbol === row.symbol && flow.source === "binance_spot_aggTrade" &&
    Math.abs(flow.cvdQuote - flowQuoteDelta) <= Number.EPSILON * Math.max(1, Math.abs(flowQuoteDelta)) * 8 &&
    Math.abs(flow.cvdBase - flowBaseDelta) <= Number.EPSILON * Math.max(1, Math.abs(flowBaseDelta)) * 8);
  const liquidity = context?.liquidityChange;
  const validLiquiditySide = (side: NonNullable<typeof liquidity>["bid"]): boolean => {
    if (!side || ![side.netQuoteDelta, side.addedQuote, side.removedQuote,
      side.increasedQuote, side.decreasedQuote].every(Number.isFinite) ||
      ![side.addedQuote, side.removedQuote, side.increasedQuote, side.decreasedQuote]
        .every(value => value >= 0) ||
      ![side.addedLevelCount, side.removedLevelCount, side.changedLevelCount]
        .every(value => Number.isSafeInteger(value) && value >= 0)) return false;
    const calculatedNet = side.addedQuote + side.increasedQuote - side.removedQuote - side.decreasedQuote;
    const magnitude = side.addedQuote + side.increasedQuote + side.removedQuote + side.decreasedQuote;
    // Finite inputs can still overflow when aggregated; never let Infinity/NaN
    // pass the consistency tolerance and leak into the rendered explanation.
    if (!Number.isFinite(calculatedNet) || !Number.isFinite(magnitude)) return false;
    const tolerance = Number.EPSILON * Math.max(1, magnitude, Math.abs(side.netQuoteDelta)) * 16;
    if (!Number.isFinite(tolerance) || Math.abs(side.netQuoteDelta - calculatedNet) > tolerance) return false;
    const validLargest = (level: typeof side.largestIncrease, maximum: number): boolean =>
      level === null || Boolean(level && Number.isFinite(level.price) && level.price > 0 &&
        Number.isFinite(level.quoteDelta) && level.quoteDelta > 0 && level.quoteDelta <= maximum + tolerance);
    return validLargest(side.largestIncrease, side.increasedQuote) &&
      validLargest(side.largestDecrease, side.decreasedQuote);
  };
  const liquidityFresh = context?.nowMs === undefined ||
    (Number.isSafeInteger(context.nowMs) && context.nowMs >= 0 &&
      Number.isSafeInteger(liquidity?.timestampMs) &&
      Number(liquidity?.timestampMs) <= context.nowMs &&
      context.nowMs - Number(liquidity?.timestampMs) <= MAX_LIVE_CONTEXT_AGE_MS);
  const liquidityMatches = Boolean(liquidity && liquidityFresh && liquidity.state === "observed" &&
    sameCanonicalInstrumentId(liquidity.canonicalInstrumentId, row.canonicalInstrumentId) && liquidity.symbol === row.symbol &&
    liquidity.sourceId === "binance-spot" && Number.isSafeInteger(liquidity.intervalMs) &&
    (liquidity.intervalMs ?? 0) > 0 && Number.isSafeInteger(liquidity.previousSequence) &&
    Number.isSafeInteger(liquidity.sequence) && liquidity.sequence > liquidity.previousSequence! &&
    Number.isSafeInteger(liquidity.timestampMs) && liquidity.timestampMs > 0 &&
    validLiquiditySide(liquidity.bid) && validLiquiditySide(liquidity.ask) &&
    validRemovedLargeLevels(liquidity.removedLargeLevels, liquidity.intervalMs ?? -1));
  if (!flowMatches && !liquidityMatches) return null;
  const parts: string[] = [];
  if (flowMatches && flow) {
    parts.push("selected-pair taker flow " + flow.tradeCount + " trades over " + (flow.windowMs / 1000).toFixed(0) + "s; CVD " + signed(flow.cvdQuote, 2) +
      " quote notional (buy " + flow.buyQuoteNotional.toFixed(2) + ", sell " + flow.sellQuoteNotional.toFixed(2) +
      "); provider event age " + flow.lastIngestAgeMs + "ms");
  }
  if (liquidityMatches && liquidity?.bid && liquidity.ask) {
    parts.push("consecutive depth snapshots " + liquidity.previousSequence + "→" + liquidity.sequence +
      " over " + liquidity.intervalMs + "ms; visible bid net " + signed(liquidity.bid.netQuoteDelta, 2) +
      " quote and ask net " + signed(liquidity.ask.netQuoteDelta, 2) + " quote");
    const removedLargeLevels = liquidity.removedLargeLevels ?? [];
    if (removedLargeLevels.length > 0) {
      parts.push("large visible aggregate levels removed: " + removedLargeLevels.map(level =>
        level.side + " " + level.price + " (" + level.quoteNotional.toFixed(2) + " quote; observed presence " +
        (level.observedDurationMs === null ? "unknown" : (level.observedDurationMs / 1000).toFixed(2) + "s") +
        "; disappearance interval " + level.removalIntervalMs + "ms",
      ).join("; ") + "; aggregate-level disappearance only—it cannot distinguish cancellation from execution and is not proof of spoofing");
    }
    if (flowMatches && flow) {
      if (flow.cvdQuote > 0 && liquidity.ask.netQuoteDelta < 0) {
        parts.push("net taker-buy CVD co-occurred with lower visible ask depth; this is not proof of absorption");
      } else if (flow.cvdQuote < 0 && liquidity.bid.netQuoteDelta < 0) {
        parts.push("net taker-sell CVD co-occurred with lower visible bid depth; this is not proof of absorption");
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
  if (!row || typeof row !== "object" ||
      typeof row.canonicalInstrumentId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.canonicalInstrumentId) ||
      typeof row.symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(row.symbol) ||
      !Number.isFinite(row.returnPct) || !Number.isFinite(row.deltaVsBasePctPoints) ||
      !Number.isSafeInteger(row.latestTimestampMs) || row.latestTimestampMs <= 0 ||
      typeof baseSymbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(baseSymbol)) {
    return "Scanner observation invalid; pair evidence withheld.";
  }
  const relative = row.deltaVsBasePctPoints;
  const comparison = relative > 0
    ? `return ${signed(relative)} percentage points above ${baseSymbol}`
    : relative < 0
      ? `return ${signed(relative)} percentage points below ${baseSymbol}`
      : `return equal to ${baseSymbol} over the observed candle interval`;

  // Executed trade flow and consecutive depth deltas are independent observations.
  // Preserve a matching pair's flow context even when its current depth snapshot is
  // missing, stale, invalid, or belongs to another instrument.
  const observedFlowContext = describeObservedFlowContext(row, flowContext);
  const flowText = observedFlowContext ? ` Independent pair-flow context: ${observedFlowContext}.` : "";

  if (!depth || !depth.ok) {
    const reason = depth && !depth.ok ? depth.reason.replace(/_/g, " ") : "not received or expired";
    return `${row.symbol}: ${comparison}; order-book evidence unavailable (${reason}), so liquidity imbalance is not inferred.${flowText}`;
  }
  if (depth.symbol !== row.symbol ||
      !sameCanonicalInstrumentId(depth.canonicalInstrumentId, row.canonicalInstrumentId)) {
    return `${row.symbol}: ${comparison}; order-book symbol or canonical instrument identity does not match this pair, so depth metrics are withheld.${flowText}`;
  }

  const imbalance = depth.depthImbalance === null
    ? "two-sided imbalance incomplete"
    : `visible depth imbalance ${signed(depth.depthImbalance * 100, 2)}%`;
  const spread = depth.spreadBps === null ? "spread unavailable" : `spread ${depth.spreadBps.toFixed(3)} bps`;
  const bands = depth.depthBands ?? [];
  const near = bands.find(band => band.distancePct === 0.5);
  const nearText = !near
    ? depth.bidDepth > 0 && depth.askDepth === 0
      ? "0.5% band one-sided/incomplete (bid side only; midpoint unavailable)"
      : depth.askDepth > 0 && depth.bidDepth === 0
        ? "0.5% band one-sided/incomplete (ask side only; midpoint unavailable)"
        : "0.5% band unavailable"
    : near.imbalance === null
      ? `0.5% band one-sided/incomplete (bid ${near.bidDepth}, ask ${near.askDepth})`
      : `0.5% band imbalance ${signed(near.imbalance * 100, 2)}%`;
  const bandProfile = bands.length
    ? `depth bands ${bands.map(band => band.imbalance === null
        ? `${band.distancePct}%:incomplete(bid ${band.bidDepth.toFixed(4)}, ask ${band.askDepth.toFixed(4)})`
        : `${band.distancePct}%:${signed(band.imbalance * 100, 2)}%`
      ).join("; ")}`
    : "depth-band profile unavailable";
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
  return `${row.symbol}: ${comparison}; ${spread}; ${imbalance}; ${nearText}; ${bandProfile}; ${presence}; ${largestLevels}.${flowText} Snapshot observations only—not proof of individual order age, spoofing, iceberg activity, absorption or participant identity.`;
}
