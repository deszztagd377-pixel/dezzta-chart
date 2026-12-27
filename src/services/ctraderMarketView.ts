import type { CtraderMarketEvent } from "./ctraderWebSocketClient";

export interface CtraderDepthLevelView {
  price: string;
  size: string;
  quoteId: string | null;
}
export interface CtraderQuoteObservationView {
  quoteId: string;
  side: "bid" | "ask";
  price: string;
  size: string;
  observedAgeMs: number;
  updateCount: number;
}
export interface CtraderRemovedQuoteView {
  quoteId: string;
  side: "bid" | "ask";
  price: string;
  size: string;
  observedDurationMs: number;
}
export type CtraderMarketView =
  | { kind: "quote"; bid: string | null; ask: string | null; receivedAtMs: number | null }
  | {
      kind: "depth";
      bids: CtraderDepthLevelView[];
      asks: CtraderDepthLevelView[];
      quoteObservations: CtraderQuoteObservationView[];
      depthChanges: { addedCount: number; updatedCount: number; deleted: CtraderRemovedQuoteView[] };
      snapshotComplete: false;
      integrity: "provider_sequence_unavailable";
      receivedAtMs: number | null;
    }
  | { kind: "unavailable" };

function decimalText(value: unknown, positive: boolean): value is string {
  if (typeof value !== "string" || value.length > 80 ||
      !/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value)) return false;
  return !positive || !/^0(?:\.0+)?$/.test(value);
}

function compareDecimalText(left: string, right: string): number {
  const [leftWhole, leftFraction = ""] = left.split(".");
  const [rightWhole, rightFraction = ""] = right.split(".");
  const scale = Math.max(leftFraction.length, rightFraction.length);
  const leftValue = BigInt(leftWhole + leftFraction.padEnd(scale, "0"));
  const rightValue = BigInt(rightWhole + rightFraction.padEnd(scale, "0"));
  return leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0;
}

function receivedAt(value: unknown): number | null {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : null;
}


function readQuoteObservations(value: unknown): CtraderQuoteObservationView[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20_000).flatMap(item => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return [];
    const quote = item as Record<string, unknown>;
    if (typeof quote.quoteId !== "string" || !/^[1-9]\d*$/.test(quote.quoteId) ||
        (quote.side !== "bid" && quote.side !== "ask") ||
        !decimalText(quote.price, true) || !decimalText(quote.size, true) ||
        !Number.isSafeInteger(quote.observedAgeMs) || Number(quote.observedAgeMs) < 0 ||
        !Number.isSafeInteger(quote.updateCount) || Number(quote.updateCount) < 1) return [];
    return [{
      quoteId: quote.quoteId,
      side: quote.side,
      price: quote.price,
      size: quote.size,
      observedAgeMs: Number(quote.observedAgeMs),
      updateCount: Number(quote.updateCount),
    }];
  });
}

function readRemovedQuotes(value: unknown): CtraderRemovedQuoteView[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-10).flatMap(item => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return [];
    const quote = item as Record<string, unknown>;
    if (typeof quote.id !== "string" || !/^[1-9]\d*$/.test(quote.id) ||
        (quote.side !== "bid" && quote.side !== "ask") ||
        !decimalText(quote.price, true) || !decimalText(quote.size, true) ||
        !Number.isSafeInteger(quote.observedDurationMs) || Number(quote.observedDurationMs) < 0) return [];
    return [{
      quoteId: quote.id,
      side: quote.side,
      price: quote.price,
      size: quote.size,
      observedDurationMs: Number(quote.observedDurationMs),
    }];
  });
}

function readLevels(value: unknown, side: "bid" | "ask"): CtraderDepthLevelView[] | null {
  // A malformed provider level invalidates the whole side. Silently dropping
  // one row would display a partial book as though it were the full observed side.
  if (!Array.isArray(value) || value.length > 10) return null;
  const seenQuoteIds = new Set<string>();
  const levels: CtraderDepthLevelView[] = [];
  let previousPrice: string | null = null;
  for (const level of value) {
    if (!Array.isArray(level) || (level.length !== 2 && level.length !== 3)) return null;
    const price = level[0];
    const size = level[1];
    const rawQuoteId = level[2];
    if (!decimalText(price, true) || !decimalText(size, true) ||
        (rawQuoteId !== undefined &&
          (typeof rawQuoteId !== "string" || !/^[1-9]\d*$/.test(rawQuoteId) ||
            seenQuoteIds.has(rawQuoteId)))) return null;
    if (previousPrice !== null) {
      const ordering = compareDecimalText(previousPrice, price);
      if (side === "bid" ? ordering <= 0 : ordering >= 0) return null;
    }
    previousPrice = price;
    if (typeof rawQuoteId === "string") seenQuoteIds.add(rawQuoteId);
    levels.push({
      price,
      size,
      quoteId: typeof rawQuoteId === "string" ? rawQuoteId : null,
    });
  }
  return levels;
}

/** Converts only provider-supplied cTrader events into display rows. */
export function readCtraderMarketView(event: CtraderMarketEvent | null): CtraderMarketView {
  if (!event || event.provider !== "ctrader_open_api") return { kind: "unavailable" };
  const raw = event as Record<string, unknown>;
  if (event.type === "spot_quote") {
    const bidValue = raw.bid;
    const askValue = raw.ask;
    const bid = decimalText(bidValue, true) ? bidValue : null;
    const ask = decimalText(askValue, true) ? askValue : null;
    return bid !== null || ask !== null
      ? { kind: "quote", bid, ask, receivedAtMs: receivedAt(raw.receivedAtMs) }
      : { kind: "unavailable" };
  }
  if (event.type === "depth_delta") {
    const depth = raw.depth;
    if (typeof depth !== "object" || depth === null || Array.isArray(depth)) return { kind: "unavailable" };
    const book = depth as Record<string, unknown>;
    if (book.snapshotComplete !== false || book.sequenceAvailable !== false || book.integrity !== "provider_sequence_unavailable") {
      return { kind: "unavailable" };
    }
    const changes = typeof raw.depthChanges === "object" && raw.depthChanges !== null && !Array.isArray(raw.depthChanges)
      ? raw.depthChanges as Record<string, unknown> : {};
    const bids = readLevels(book.bids, "bid");
    const asks = readLevels(book.asks, "ask");
    if (bids === null || asks === null) return { kind: "unavailable" };
    const quoteIds = [...bids, ...asks].flatMap(level => level.quoteId === null ? [] : [level.quoteId]);
    if (new Set(quoteIds).size !== quoteIds.length) return { kind: "unavailable" };
    return {
      kind: "depth",
      bids,
      asks,
      quoteObservations: readQuoteObservations(book.quoteObservations),
      depthChanges: {
        addedCount: Array.isArray(changes.added) ? changes.added.length : 0,
        updatedCount: Array.isArray(changes.updated) ? changes.updated.length : 0,
        deleted: readRemovedQuotes(changes.deleted),
      },
      snapshotComplete: false,
      integrity: "provider_sequence_unavailable",
      receivedAtMs: receivedAt(raw.receivedAtMs),
    };
  }
  return { kind: "unavailable" };
}


/**
 * Pair-specific evidence from cTrader provider observations.
 * cTrader depth has no provider sequence/snapshot-complete marker in this feed;
 * this summary never presents accumulated deltas as a verified full book.
 */
function finitePositiveNumber(value: string): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function sumVisibleNotional(levels: readonly CtraderDepthLevelView[]): number | null {
  let total = 0;
  for (const level of levels) {
    const price = finitePositiveNumber(level.price);
    const size = Number(level.size);
    if (price === null || !Number.isFinite(size) || size < 0) return null;
    const notional = price * size;
    if (!Number.isFinite(notional) || notional < 0) return null;
    total += notional;
    if (!Number.isFinite(total)) return null;
  }
  return total;
}
export function explainCtraderMarketEvidence(event: CtraderMarketEvent | null): string {
  const view = readCtraderMarketView(event);
  if (!event || view.kind === "unavailable") return "cTrader: market-data evidence is unavailable or failed validation.";
  if (view.kind === "quote") {
    if (view.bid === null || view.ask === null) {
      return `${event.symbol}: one-sided spot quote; spread and bid/ask balance are unavailable.`;
    }
    const bid = finitePositiveNumber(view.bid);
    const ask = finitePositiveNumber(view.ask);
    if (bid === null || ask === null || ask <= bid) {
      return `${event.symbol}: quote is crossed or outside the supported numeric range; spread evidence withheld.`;
    }
    const spread = ask - bid;
    const midpoint = ask / 2 + bid / 2;
    const spreadBps = spread / midpoint * 10_000;
    if (![spread, midpoint, spreadBps].every(Number.isFinite) || spread <= 0 || midpoint <= 0 || spreadBps <= 0) {
      return `${event.symbol}: quote arithmetic exceeded the supported numeric range; spread evidence withheld.`;
    }
    return `${event.symbol}: provider spot quote bid ${view.bid} / ask ${view.ask}; spread ${spread.toPrecision(8)} (${spreadBps.toFixed(3)} bps). Quote only; no depth or sequence integrity is inferred.`;
  }

  const bidNotional = sumVisibleNotional(view.bids);
  const askNotional = sumVisibleNotional(view.asks);
  if (bidNotional === null || askNotional === null) {
    return `${event.symbol}: ${view.bids.length} bid and ${view.asks.length} ask levels currently observed; displayed notional and imbalance are unavailable because provider decimal values exceed the supported numeric range. Accumulated provider deltas only—not a complete snapshot, sequence-verified book, spoofing or iceberg proof.`;
  }
  const total = bidNotional + askNotional;
  const imbalance = total > 0 && Number.isFinite(total)
    ? (bidNotional - askNotional) / total * 100 : null;
  const maxAge = view.quoteObservations.reduce((maximum, quote) => Math.max(maximum, quote.observedAgeMs), 0);
  const maxUpdates = view.quoteObservations.reduce((maximum, quote) => Math.max(maximum, quote.updateCount), 0);
  const maxRemovedDuration = view.depthChanges.deleted.reduce((maximum, quote) => Math.max(maximum, quote.observedDurationMs), 0);
  const balance = imbalance === null
    ? "two-sided displayed notional unavailable"
    : `observed bid/ask displayed notional ${bidNotional.toPrecision(8)}/${askNotional.toPrecision(8)}; imbalance ${imbalance.toFixed(2)}%`;
  return `${event.symbol}: ${view.bids.length} bid and ${view.asks.length} ask levels currently observed; ${balance}; oldest current quote observation ${maxAge} ms; maximum quote update count ${maxUpdates}; longest removed-quote observation ${maxRemovedDuration} ms. Accumulated provider deltas only—not a complete snapshot, sequence-verified book, spoofing or iceberg proof.`;
}


export type CtraderObservationFreshness =
  | { status: "unavailable" }
  | { status: "invalid" }
  | { status: "fresh"; ageMs: number }
  | { status: "stale"; ageMs: number };

/** Local receive-time freshness; this is not provider or one-way network latency. */
export function assessCtraderObservationFreshness(
  event: CtraderMarketEvent | null,
  nowMs: number,
  maxAgeMs = 5_000,
): CtraderObservationFreshness {
  if (!event) return { status: "unavailable" };
  const receivedAtMs = (event as Record<string, unknown>).receivedAtMs;
  if (!Number.isSafeInteger(receivedAtMs) || Number(receivedAtMs) <= 0 ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 1 || maxAgeMs > 60_000 ||
      Number(receivedAtMs) > nowMs) return { status: "invalid" };
  const ageMs = nowMs - Number(receivedAtMs);
  return ageMs <= maxAgeMs ? { status: "fresh", ageMs } : { status: "stale", ageMs };
}
