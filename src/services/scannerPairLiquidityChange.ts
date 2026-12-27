import type { OrderBookLevel, OrderBookSnapshot } from "./scannerPairOrderBook";

export interface ScannerLiquidityLevelChange {
  price: number;
  quoteDelta: number;
}

export interface ScannerLiquiditySideChange {
  netQuoteDelta: number;
  addedQuote: number;
  removedQuote: number;
  increasedQuote: number;
  decreasedQuote: number;
  addedLevelCount: number;
  removedLevelCount: number;
  changedLevelCount: number;
  largestIncrease: ScannerLiquidityLevelChange | null;
  largestDecrease: ScannerLiquidityLevelChange | null;
}

export interface ScannerRemovedLargeLevel {
  side: "bid" | "ask";
  price: number;
  quoteNotional: number;
  observedDurationMs: number | null;
  withdrawalIntervalMs: number;
}

export interface ScannerLiquidityChangeSnapshot {
  state: "warming_up" | "observed";
  canonicalInstrumentId: string;
  symbol: string;
  sourceId: string;
  venue: string;
  previousSequence: number | null;
  sequence: number;
  intervalMs: number | null;
  timestampMs: number;
  bid: ScannerLiquiditySideChange | null;
  ask: ScannerLiquiditySideChange | null;
  /** Aggregate price levels that disappeared between contiguous provider snapshots. */
  removedLargeLevels?: readonly ScannerRemovedLargeLevel[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SYMBOL = /^[A-Z0-9]{5,24}$/;
const MAX_CONTIGUOUS_SNAPSHOT_GAP_MS = 1_000;
const LARGE_LEVEL_QUOTE_THRESHOLD = 500_000;

type VerifiedFeedIntegrity = NonNullable<OrderBookSnapshot["feedIntegrity"]>;

function readFeedIntegrity(snapshot: OrderBookSnapshot): VerifiedFeedIntegrity | null {
  const integrity = snapshot.feedIntegrity;
  if (!integrity ||
      typeof integrity.upstreamSessionId !== "string" ||
      integrity.upstreamSessionId.trim().length === 0 ||
      integrity.upstreamSessionId.length > 128 ||
      /[\u0000-\u001f\u007f]/.test(integrity.upstreamSessionId) ||
      !Number.isSafeInteger(integrity.sequenceGaps) || integrity.sequenceGaps < 0 ||
      !Number.isSafeInteger(integrity.duplicateOrReplayFrames) || integrity.duplicateOrReplayFrames < 0 ||
      !Number.isSafeInteger(integrity.outOfOrderFrames) || integrity.outOfOrderFrames < 0 ||
      integrity.receivedAtMs !== snapshot.timestampMs ||
      (integrity.ingestAgeMs === null ||
        !Number.isSafeInteger(integrity.ingestAgeMs) || integrity.ingestAgeMs < 0 ||
        integrity.ingestAgeMs > MAX_CONTIGUOUS_SNAPSHOT_GAP_MS)) return null;
  return integrity;
}

function warmingUp(snapshot: OrderBookSnapshot): ScannerLiquidityChangeSnapshot {
  return Object.freeze({
    state: "warming_up",
    canonicalInstrumentId: snapshot.canonicalInstrumentId.toLowerCase(),
    symbol: snapshot.symbol,
    sourceId: snapshot.sourceId,
    venue: snapshot.venue,
    previousSequence: null,
    sequence: snapshot.sequence,
    intervalMs: null,
    timestampMs: snapshot.timestampMs,
    bid: null,
    ask: null,
    removedLargeLevels: Object.freeze([]),
  });
}

function validLevels(levels: readonly OrderBookLevel[], side: "bid" | "ask"): boolean {
  if (!Array.isArray(levels) || levels.length > 50) return false;
  let previousPrice = side === "bid" ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  for (const level of levels) {
    if (!level || !Number.isFinite(level.price) || level.price <= 0 ||
        !Number.isFinite(level.size) || level.size <= 0 ||
        !Number.isFinite(level.price * level.size) || level.price * level.size <= 0 ||
        (side === "bid" ? level.price >= previousPrice : level.price <= previousPrice)) return false;
    previousPrice = level.price;
  }
  return true;
}

function totalQuote(levels: readonly OrderBookLevel[]): number {
  return levels.reduce((sum, level) => sum + level.price * level.size, 0);
}

function compareSide(previous: readonly OrderBookLevel[], current: readonly OrderBookLevel[]): ScannerLiquiditySideChange {
  const before = new Map(previous.map(level => [level.price, level.price * level.size]));
  const after = new Map(current.map(level => [level.price, level.price * level.size]));
  let addedQuote = 0;
  let removedQuote = 0;
  let increasedQuote = 0;
  let decreasedQuote = 0;
  let addedLevelCount = 0;
  let removedLevelCount = 0;
  let changedLevelCount = 0;
  let largestIncrease: ScannerLiquidityLevelChange | null = null;
  let largestDecrease: ScannerLiquidityLevelChange | null = null;

  for (const [price, quote] of after) {
    const oldQuote = before.get(price);
    if (oldQuote === undefined) {
      addedQuote += quote;
      addedLevelCount += 1;
      continue;
    }
    const delta = quote - oldQuote;
    if (delta > 0) {
      increasedQuote += delta;
      changedLevelCount += 1;
      if (!largestIncrease || delta > largestIncrease.quoteDelta) largestIncrease = { price, quoteDelta: delta };
    } else if (delta < 0) {
      decreasedQuote += -delta;
      changedLevelCount += 1;
      if (!largestDecrease || -delta > largestDecrease.quoteDelta) largestDecrease = { price, quoteDelta: -delta };
    }
  }
  for (const [price, quote] of before) {
    if (!after.has(price)) {
      removedQuote += quote;
      removedLevelCount += 1;
    }
  }
  const netQuoteDelta = totalQuote(current) - totalQuote(previous);
  return Object.freeze({
    netQuoteDelta, addedQuote, removedQuote, increasedQuote, decreasedQuote,
    addedLevelCount, removedLevelCount, changedLevelCount,
    largestIncrease, largestDecrease,
  });
}

function findRemovedLargeLevels(
  previous: OrderBookSnapshot,
  current: OrderBookSnapshot,
  intervalMs: number,
): readonly ScannerRemovedLargeLevel[] {
  const removed: ScannerRemovedLargeLevel[] = [];
  const collect = (before: readonly OrderBookLevel[], after: readonly OrderBookLevel[], side: "bid" | "ask") => {
    const currentPrices = new Set(after.map(level => level.price));
    for (const level of before) {
      if (currentPrices.has(level.price)) continue;
      const quoteNotional = level.price * level.size;
      if (!Number.isFinite(quoteNotional) || quoteNotional < LARGE_LEVEL_QUOTE_THRESHOLD) continue;
      const observedSinceMs = level.observedSinceMs;
      const observedDurationMs = Number.isSafeInteger(observedSinceMs) &&
        (observedSinceMs as number) >= 0 && (observedSinceMs as number) <= previous.timestampMs
        ? previous.timestampMs - (observedSinceMs as number)
        : null;
      removed.push(Object.freeze({ side, price: level.price, quoteNotional, observedDurationMs, withdrawalIntervalMs: intervalMs }));
    }
  };
  collect(previous.bids, current.bids, "bid");
  collect(previous.asks, current.asks, "ask");
  removed.sort((left, right) => right.quoteNotional - left.quoteNotional || left.side.localeCompare(right.side) || left.price - right.price);
  return Object.freeze(removed);
}

/**
 * Compares consecutive, validated provider depth snapshots for one selected pair.
 * It measures displayed aggregate liquidity changes only; it cannot identify
 * individual orders or infer spoofing, iceberg intent, or participant identity.
 */
export class ScannerLiquidityChangeAccumulator {
  private previous: OrderBookSnapshot | null = null;

  reset(): void {
    this.previous = null;
  }

  publish(snapshot: OrderBookSnapshot): ScannerLiquidityChangeSnapshot | null {
    if (!snapshot || typeof snapshot !== "object" ||
        typeof snapshot.canonicalInstrumentId !== "string" || !UUID.test(snapshot.canonicalInstrumentId) ||
        typeof snapshot.symbol !== "string" || !SYMBOL.test(snapshot.symbol) ||
        typeof snapshot.sourceId !== "string" || !snapshot.sourceId.trim() ||
        typeof snapshot.venue !== "string" || !snapshot.venue.trim() ||
        !Number.isSafeInteger(snapshot.sequence) || snapshot.sequence < 0 ||
        !Number.isSafeInteger(snapshot.timestampMs) || snapshot.timestampMs <= 0 ||
        !validLevels(snapshot.bids, "bid") || !validLevels(snapshot.asks, "ask") ||
        (!snapshot.bids.length && !snapshot.asks.length)) return null;
    const bestBid = snapshot.bids[0]?.price;
    const bestAsk = snapshot.asks[0]?.price;
    if (bestBid !== undefined && bestAsk !== undefined && bestBid >= bestAsk) return null;

    // Individual price × size values can be finite while their aggregate is not.
    // Reject such snapshots before they enter the consecutive-depth baseline.
    const bidQuoteTotal = totalQuote(snapshot.bids);
    const askQuoteTotal = totalQuote(snapshot.asks);
    if (!Number.isFinite(bidQuoteTotal) || !Number.isFinite(askQuoteTotal)) return null;

    const previous = this.previous;
    const sameIdentity = previous &&
      previous.canonicalInstrumentId.toLowerCase() === snapshot.canonicalInstrumentId.toLowerCase() &&
      previous.symbol === snapshot.symbol &&
      previous.sourceId === snapshot.sourceId &&
      previous.venue === snapshot.venue;
    if (!sameIdentity) {
      this.previous = { ...snapshot, canonicalInstrumentId: snapshot.canonicalInstrumentId.toLowerCase() };
      return warmingUp(snapshot);
    }
    if (snapshot.sequence <= previous.sequence || snapshot.timestampMs <= previous.timestampMs) return null;

    const previousIntegrity = readFeedIntegrity(previous);
    const currentIntegrity = readFeedIntegrity(snapshot);
    const intervalMs = snapshot.timestampMs - previous.timestampMs;
    const continuityVerified = previousIntegrity !== null && currentIntegrity !== null &&
      previousIntegrity.upstreamSessionId === currentIntegrity.upstreamSessionId &&
      previousIntegrity.sequenceGaps === currentIntegrity.sequenceGaps &&
      previousIntegrity.duplicateOrReplayFrames === currentIntegrity.duplicateOrReplayFrames &&
      previousIntegrity.outOfOrderFrames === currentIntegrity.outOfOrderFrames &&
      intervalMs <= MAX_CONTIGUOUS_SNAPSHOT_GAP_MS;
    if (!continuityVerified) {
      // Never present changes across an integrity anomaly, missing telemetry or
      // an observation gap as continuously observed liquidity movement.
      this.previous = { ...snapshot, canonicalInstrumentId: snapshot.canonicalInstrumentId.toLowerCase() };
      return warmingUp(snapshot);
    }

    const result: ScannerLiquidityChangeSnapshot = Object.freeze({
      state: "observed",
      canonicalInstrumentId: snapshot.canonicalInstrumentId.toLowerCase(),
      symbol: snapshot.symbol,
      sourceId: snapshot.sourceId,
      venue: snapshot.venue,
      previousSequence: previous.sequence,
      sequence: snapshot.sequence,
      intervalMs,
      timestampMs: snapshot.timestampMs,
      bid: compareSide(previous.bids, snapshot.bids),
      ask: compareSide(previous.asks, snapshot.asks),
      removedLargeLevels: findRemovedLargeLevels(previous, snapshot, intervalMs),
    });
    this.previous = { ...snapshot, canonicalInstrumentId: snapshot.canonicalInstrumentId.toLowerCase() };
    return result;
  }
}
