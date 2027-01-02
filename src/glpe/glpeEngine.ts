import type {
  MpoFaeInstrumentSnapshot,
  MpoFaeSourceSnapshot,
} from "../services/mpofaeMarketDataStore";
import type { SpotMarketEvent } from "../services/spotWebSocketClient";
import type { BiquoteQuoteEvent } from "../services/biquoteQuoteClient";
import {
  calibrateMarketQuote,
  resolveMarketCalibration,
  type MarketCalibrationRegistry,
} from "./universalMarketCalibration";

export type GlpeMode =
  | "GLOBAL_MODE"
  | "INDONESIA_MODE"
  | "PRECISION_MODE_ENTRY_FOR_INDONESIA";
export type GlpeBias = "BUY BIAS" | "SELL BIAS" | "WAIT";
export type GlpeAssetClass = "crypto" | "fx" | "precious_metal" | "index_cfd" | "other";
export type GlpeSourceScope = "global" | "indonesia_local" | "instrument_local";

export interface GlpeTarget {
  canonicalInstrumentId: string;
  symbol: string;
  assetClass: GlpeAssetClass;
  marketType: string;
  selectedVenue?: string | null;
}

export interface GlpeSourceEvent {
  type: string;
  event: Readonly<Record<string, unknown>>;
  receivedAtMs: number;
  providerTimestampMs: string | number | null;
  sequenceIntegrity: string;
}

export interface GlpeSourceInput {
  canonicalInstrumentId: string;
  provider: string;
  venue: string;
  /** Explicit exchange identity; never inferred from a venue label. */
  exchange?: string | null;
  /** Explicit broker identity; never inferred from a provider or venue label. */
  broker?: string | null;
  /** Optional normalized upstream liquidity-source identity for independence checks. */
  liquiditySourceId?: string | null;
  marketType: string;
  scope: GlpeSourceScope;
  bookState: string;
  lastReceivedAtMs: number | null;
  events: readonly GlpeSourceEvent[];
}

export interface GlpeGlobalReference {
  id: string;
  provider: string;
  venue: string;
  /** Optional normalized upstream liquidity-source identity for independence checks. */
  liquiditySourceId?: string | null;
  symbol: string;
  assetClass: GlpeAssetClass;
  relationship: "macro_context" | "correlated_market";
  bias: Exclude<GlpeBias, "WAIT">;
  strength: number;
  quality: number;
  observedAtMs: number;
}

export interface GlpeEvaluationInput {
  mode: GlpeMode;
  target: GlpeTarget;
  sources: readonly GlpeSourceInput[];
  globalReferences?: readonly GlpeGlobalReference[];
  nowMs?: number;
  maxAgeMs?: number;
  minIndependentSources?: number;
  calibrationRegistry?: MarketCalibrationRegistry;
}

export interface GlpeNormalizedSpread {
  provider: string;
  venue: string;
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  spreadBps: number;
  calibrationStatus?: "valid" | "degraded" | "unverified";
  calibrationLimitations?: readonly string[];
}

export interface GlpeSourceQuality {
  provider: string;
  venue: string;
  ageMs: number | null;
  qualityScore: number;
  state: "good" | "degraded" | "stale" | "invalid";
  sequenceIntegrity: string | null;
  calibrationStatus: "valid" | "degraded" | "unverified" | null;
  calibrationLimitations: readonly string[];
  signal: GlpeBias;
  signalScore: number;
}

export interface GlpeEvaluation {
  mode: GlpeMode;
  target: GlpeTarget;
  decision: {
    bias: GlpeBias;
    confidenceScore: number;
    confidenceKind: "heuristic_not_probability";
    reason: string;
  };
  components: {
    A: { name: "Global Market Intelligence"; bias: GlpeBias; sourceCount: number; referenceCount: number };
    B: { name: "Global Signal Confirmation"; confirmed: boolean; agreeingSources: number; conflictingSources: number; minimumSources: number };
    C: { name: "Local/Instrument-Specific Confirmation"; bias: GlpeBias; sourceCount: number; selectedVenue: string | null };
    D: { name: "Spread and Market Data Normalization"; spreads: readonly GlpeNormalizedSpread[] };
    E: { name: "Market Quality and Venue Analysis"; sources: readonly GlpeSourceQuality[] };
    F: { name: "Precision Entry Analysis"; bias: GlpeBias; confidenceScore: number; invalidators: readonly string[]; evidence: readonly string[] };
  };
}

interface SourceAnalysis {
  input: GlpeSourceInput;
  quality: GlpeSourceQuality;
  spread: GlpeNormalizedSpread | null;
  weight: number;
  crossedBook: boolean;
}

interface Vote {
  id: string;
  independenceKeys: readonly string[];
  score: number;
  weight: number;
}

function independentSourceKeys(source: Pick<GlpeSourceInput, "provider" | "liquiditySourceId">): string[] {
  const provider = source.provider.trim().toLowerCase();
  const liquiditySourceId = typeof source.liquiditySourceId === "string"
    ? source.liquiditySourceId.trim().toLowerCase()
    : "";
  return [
    "provider:" + provider,
    ...(liquiditySourceId ? ["liquidity:" + liquiditySourceId] : []),
  ];
}

const DEFAULT_MAX_AGE_MS = 30_000;
const DEFAULT_MIN_SOURCES = 2;
const DIRECTION_THRESHOLD = 0.15;
const CONSENSUS_THRESHOLD = 0.2;
const MAX_FUTURE_SKEW_MS = 5_000;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function positiveNumber(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "string" && !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function nonNegativeNumber(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "string" && !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function timestamp(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !/^\d{1,16}$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function sumOrderSizes(level: Record<string, unknown>): number | null {
  if (!Array.isArray(level.orders)) return null;
  let total = 0;
  for (const raw of level.orders) {
    const order = record(raw);
    const size = order ? positiveNumber(order.size) : null;
    if (size === null) return null;
    total += size;
  }
  return Number.isFinite(total) && total > 0 ? total : null;
}

function levelsFromSnapshot(event: Record<string, unknown>): {
  bids: Array<{ price: number; size: number }>;
  asks: Array<{ price: number; size: number }>;
} | null {
  if (Array.isArray(event.orders)) {
    const bids: Array<{ price: number; size: number }> = [];
    const asks: Array<{ price: number; size: number }> = [];
    for (const raw of event.orders) {
      const order = record(raw);
      if (!order) return null;
      const price = positiveNumber(order.price);
      const size = positiveNumber(order.remainingQuantity ?? order.remaining_quantity ?? order.qty_rem);
      const side = order.side;
      if (price === null || size === null || (side !== "buy" && side !== "sell")) return null;
      (side === "buy" ? bids : asks).push({ price, size });
    }
    return { bids, asks };
  }

  const readSide = (value: unknown): Array<{ price: number; size: number }> | null => {
    if (!Array.isArray(value)) return null;
    const output: Array<{ price: number; size: number }> = [];
    for (const raw of value) {
      const level = record(raw);
      if (!level) return null;
      const price = positiveNumber(level.price);
      const size = nonNegativeNumber(level.quantity ?? level.size) ?? sumOrderSizes(level);
      if (price === null || size === null) return null;
      if (size > 0) output.push({ price, size });
    }
    return output;
  };
  const bids = readSide(event.bids);
  const asks = readSide(event.asks);
  return bids && asks ? { bids, asks } : null;
}

function compareDecimalText(left: string, right: string): number {
  const split = (value: string) => {
    const [whole, fraction = ""] = value.split(".");
    return [whole.replace(/^0+(?=\d)/, ""), fraction] as const;
  };
  const [leftWhole, leftFraction] = split(left);
  const [rightWhole, rightFraction] = split(right);
  if (leftWhole.length !== rightWhole.length) return leftWhole.length < rightWhole.length ? -1 : 1;
  if (leftWhole !== rightWhole) return leftWhole < rightWhole ? -1 : 1;
  const width = Math.max(leftFraction.length, rightFraction.length);
  const a = leftFraction.padEnd(width, "0");
  const b = rightFraction.padEnd(width, "0");
  return a === b ? 0 : a < b ? -1 : 1;
}

function readHibachiSide(value: unknown): Array<{ price: string; quantity: string }> | null {
  if (value === null) return [];
  const side = record(value);
  if (!side || !Array.isArray(side.levels) ||
      positiveNumber(side.startPrice) === null || positiveNumber(side.endPrice) === null) return null;
  const start = String(side.startPrice);
  const end = String(side.endPrice);
  if (compareDecimalText(start, end) > 0) return null;
  const levels: Array<{ price: string; quantity: string }> = [];
  for (const raw of side.levels) {
    const level = record(raw);
    const price = level ? positiveNumber(level.price) : null;
    const quantity = level ? nonNegativeNumber(level.quantity) : null;
    if (price === null || quantity === null ||
        compareDecimalText(String(level?.price), start) < 0 ||
        compareDecimalText(String(level?.price), end) > 0) return null;
    if (quantity > 0) levels.push({ price: String(level?.price), quantity: String(level?.quantity) });
  }
  return levels;
}

function applyLighterSide(
  previous: Array<{ price: number; size: number }>,
  update: unknown,
): Array<{ price: number; size: number }> | null {
  if (!Array.isArray(update)) return null;
  const levels = new Map(previous.map(level => [String(level.price), level.size]));
  for (const raw of update) {
    const level = record(raw);
    const price = level ? positiveNumber(level.price) : null;
    const quantity = level ? nonNegativeNumber(level.quantity ?? level.size) : null;
    if (price === null || quantity === null) return null;
    if (quantity === 0) levels.delete(String(level?.price));
    else levels.set(String(level?.price), quantity);
  }
  return [...levels].map(([price, size]) => ({ price: Number(price), size }))
    .sort((a, b) => b.price - a.price);
}

function applyHibachiSide(
  previous: Array<{ price: number; size: number }>,
  update: unknown,
): Array<{ price: number; size: number }> | null {
  const side = record(update);
  if (update === null) return [];
  if (!side || !Array.isArray(side.levels) ||
      positiveNumber(side.startPrice) === null || positiveNumber(side.endPrice) === null) return null;
  const start = String(side.startPrice);
  const end = String(side.endPrice);
  if (compareDecimalText(start, end) > 0) return null;
  const levels = new Map(previous.map(level => [String(level.price), level.size]));
  for (const price of [...levels.keys()]) {
    if (compareDecimalText(price, start) < 0 || compareDecimalText(price, end) > 0) levels.delete(price);
  }
  for (const raw of side.levels) {
    const level = record(raw);
    const price = level ? positiveNumber(level.price) : null;
    const quantity = level ? nonNegativeNumber(level.quantity) : null;
    if (price === null || quantity === null ||
        compareDecimalText(String(level?.price), start) < 0 ||
        compareDecimalText(String(level?.price), end) > 0) return null;
    if (quantity === 0) levels.delete(String(level?.price));
    else levels.set(String(level?.price), quantity);
  }
  return [...levels].map(([price, size]) => ({ price: Number(price), size }));
}

function materializedBookSnapshot(source: GlpeSourceInput): GlpeSourceEvent | null {
  if (source.bookState !== "snapshot_observed" && source.bookState !== "snapshot_plus_deltas") return null;
  if (source.provider !== "lighter" && source.provider !== "hibachi") return null;
  let book: { bids: Array<{ price: number; size: number }>; asks: Array<{ price: number; size: number }> } | null = null;
  let latestBookEvent: GlpeSourceEvent | null = null;
  for (const item of source.events) {
    if (item.type === "book_reset" || item.type === "mbo_order_event") {
      book = null;
      latestBookEvent = item;
      continue;
    }
    if (item.type === "book_snapshot") {
      const event = record(item.event);
      if (!event) return null;
      if (source.provider === "lighter") {
        book = levelsFromSnapshot(event);
      } else {
        const bids = readHibachiSide(event.bids);
        const asks = readHibachiSide(event.asks);
        book = bids && asks ? {
          bids: bids.map(level => ({ price: Number(level.price), size: Number(level.quantity) })),
          asks: asks.map(level => ({ price: Number(level.price), size: Number(level.quantity) })),
        } : null;
      }
      if (!book) return null;
      latestBookEvent = item;
      continue;
    }
    if (item.type !== "book_delta") continue;
    if (!book) return null;
    const event = record(item.event);
    if (!event) return null;
    if (source.provider === "lighter") {
      if (item.sequenceIntegrity !== "sequence_validated") return null;
      const bids = applyLighterSide(book.bids, event.bids);
      const asks = applyLighterSide(book.asks, event.asks);
      if (!bids || !asks) return null;
      book = { bids, asks };
    } else {
      const bids = applyHibachiSide(book.bids, event.bids);
      const asks = applyHibachiSide(book.asks, event.asks);
      if (!bids || !asks) return null;
      book = { bids, asks };
    }
    latestBookEvent = item;
  }
  if (!book || !latestBookEvent || !["book_snapshot", "book_delta"].includes(latestBookEvent.type)) return null;
  return {
    type: "book_snapshot",
    event: Object.freeze({
      type: "book_snapshot",
      bids: Object.freeze(book.bids.map(level => Object.freeze({ price: String(level.price), quantity: String(level.size) }))),
      asks: Object.freeze(book.asks.map(level => Object.freeze({ price: String(level.price), quantity: String(level.size) }))),
    }),
    receivedAtMs: latestBookEvent.receivedAtMs,
    providerTimestampMs: latestBookEvent.providerTimestampMs,
    sequenceIntegrity: latestBookEvent.sequenceIntegrity,
  };
}

function latestBookSnapshotEvent(source: GlpeSourceInput): GlpeSourceEvent | null {
  if (source.bookState === "snapshot_observed") {
    for (let index = source.events.length - 1; index >= 0; index -= 1) {
      const item = source.events[index];
      if (["book_snapshot", "book_delta", "mbo_order_event", "book_reset"].includes(item.type)) {
        return item.type === "book_snapshot" ? item : null;
      }
    }
  }
  return materializedBookSnapshot(source);
}

function latestQuoteEvent(source: GlpeSourceInput): GlpeSourceEvent | null {
  let quote: GlpeSourceEvent | null = null;
  for (const item of source.events) if (item.type === "quote") quote = item;
  return quote;
}

function eventIsFresh(event: GlpeSourceEvent | null, nowMs: number, maxAgeMs: number): boolean {
  return event !== null && Number.isSafeInteger(event.receivedAtMs) &&
    nowMs >= event.receivedAtMs && nowMs - event.receivedAtMs <= maxAgeMs;
}

function latestBookSnapshot(
  source: GlpeSourceInput,
  nowMs: number,
  maxAgeMs: number,
): Record<string, unknown> | null {
  const event = latestBookSnapshotEvent(source);
  return eventIsFresh(event, nowMs, maxAgeMs) ? record(event?.event) : null;
}

function bestPrices(
  source: GlpeSourceInput,
  nowMs: number,
  maxAgeMs: number,
): { bid: number; ask: number } | null {
  const quoteEvent = latestQuoteEvent(source);
  const bookEvent = latestBookSnapshotEvent(source);
  const selected = quoteEvent && bookEvent
    ? (quoteEvent.receivedAtMs >= bookEvent.receivedAtMs ? quoteEvent : bookEvent)
    : quoteEvent ?? bookEvent;
  if (!eventIsFresh(selected, nowMs, maxAgeMs)) return null;
  if (selected === quoteEvent && quoteEvent) {
    const quote = record(quoteEvent.event);
    const bid = positiveNumber(quote?.bid);
    const ask = positiveNumber(quote?.ask);
    return bid !== null && ask !== null ? { bid, ask } : null;
  }
  const snapshot = record(bookEvent?.event);
  if (!snapshot) return null;
  const levels = levelsFromSnapshot(snapshot);
  if (!levels || levels.bids.length === 0 || levels.asks.length === 0) return null;
  const bid = levels.bids.reduce((best, level) => level.price > best ? level.price : best, 0);
  const ask = levels.asks.reduce((best, level) => level.price < best ? level.price : best, Number.POSITIVE_INFINITY);
  return Number.isFinite(ask) && bid > 0 ? { bid, ask } : null;
}

function rawBestPricesFromSnapshot(event: Record<string, unknown>): { bid: string; ask: string } | null {
  if (!levelsFromSnapshot(event)) return null;
  const readPrices = (side: "buy" | "sell"): string[] | null => {
    const candidates: unknown[] = Array.isArray(event.orders)
      ? event.orders
      : Array.isArray(event[side === "buy" ? "bids" : "asks"])
        ? event[side === "buy" ? "bids" : "asks"] as unknown[]
        : [];
    const prices: string[] = [];
    for (const raw of candidates) {
      const level = record(raw);
      if (!level || typeof level.price !== "string" ||
          !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(level.price) ||
          positiveNumber(level.price) === null) return null;
      if (Array.isArray(event.orders)) {
        if (level.side !== side) continue;
        if (positiveNumber(level.remainingQuantity ?? level.remaining_quantity ?? level.qty_rem) === null) return null;
      } else if (positiveNumber(level.quantity ?? level.size) === null &&
                 sumOrderSizes(level) === null) {
        return null;
      }
      prices.push(level.price);
    }
    return prices;
  };
  const bids = readPrices("buy");
  const asks = readPrices("sell");
  if (!bids || !asks || bids.length === 0 || asks.length === 0) return null;
  const bid = bids.reduce((best, price) => compareDecimalText(price, best) > 0 ? price : best);
  const ask = asks.reduce((best, price) => compareDecimalText(price, best) < 0 ? price : best);
  return compareDecimalText(bid, ask) <= 0 ? { bid, ask } : null;
}

function normalizedSpread(
  source: GlpeSourceInput,
  nowMs: number,
  maxAgeMs: number,
  target: GlpeTarget,
  registry: MarketCalibrationRegistry,
): GlpeNormalizedSpread | null {
  const quoteEvent = latestQuoteEvent(source);
  const bookEvent = latestBookSnapshotEvent(source);
  const selectedEvent = quoteEvent && bookEvent
    ? (quoteEvent.receivedAtMs >= bookEvent.receivedAtMs ? quoteEvent : bookEvent)
    : quoteEvent ?? bookEvent;
  if (!eventIsFresh(selectedEvent, nowMs, maxAgeMs)) return null;
  const event = record(selectedEvent?.event);
  const providerTimestampMs = timestamp(selectedEvent?.providerTimestampMs);
  if (!selectedEvent || !event || providerTimestampMs === null) return null;

  const prices = selectedEvent === quoteEvent
    ? (positiveNumber(event.bid) !== null && positiveNumber(event.ask) !== null
      ? { bid: String(event.bid), ask: String(event.ask) }
      : null)
    : rawBestPricesFromSnapshot(event);
  if (!prices) return null;

  const calibrationIdentity = {
    assetClass: target.assetClass,
    provider: source.provider,
    exchange: source.exchange ?? undefined,
    broker: source.broker ?? undefined,
    instrumentId: source.canonicalInstrumentId,
  };
  const profile = resolveMarketCalibration(calibrationIdentity, registry);
  const calibrated = calibrateMarketQuote({
    ...calibrationIdentity,
    venue: source.venue,
    canonicalInstrumentId: source.canonicalInstrumentId,
    symbol: typeof event.symbol === "string" ? event.symbol : target.symbol,
    marketType: source.marketType,
    bid: prices.bid,
    ask: prices.ask,
    providerTimestampMs,
    receivedAtMs: selectedEvent.receivedAtMs,
  }, { ...profile, maxQuoteAgeMs: profile.maxQuoteAgeMs ?? maxAgeMs }, nowMs);
  if (calibrated.status === "invalid" || calibrated.status === "stale" ||
      calibrated.normalized.bid === null || calibrated.normalized.ask === null ||
      !Number.isFinite(Number(calibrated.normalized.bid)) || !Number.isFinite(Number(calibrated.normalized.ask)) ||
      calibrated.metrics.mid === null || calibrated.metrics.spread === null || calibrated.metrics.spreadBps === null) return null;
  const missingCoreSpecification = profile.tickSize === undefined || profile.pricePrecision === undefined;
  const calibrationStatus = calibrated.status === "valid" && missingCoreSpecification
    ? "unverified" : calibrated.status;
  return Object.freeze({
    provider: source.provider,
    venue: source.venue,
    bid: Number(calibrated.normalized.bid),
    ask: Number(calibrated.normalized.ask),
    mid: calibrated.metrics.mid!,
    spread: calibrated.metrics.spread!,
    spreadBps: calibrated.metrics.spreadBps!,
    calibrationStatus,
    calibrationLimitations: calibrated.limitations,
  });
}
function tradeFlowScore(source: GlpeSourceInput, nowMs: number, maxAgeMs: number): number | null {
  let buy = 0;
  let sell = 0;
  for (const observation of source.events) {
    if (observation.type !== "trade" || !eventIsFresh(observation, nowMs, maxAgeMs)) continue;
    const event = observation.event;
    // Only provider-normalized takerSide is accepted. Maker-side fields and
    // venue order-side fields are not silently reinterpreted as aggressor flow.
    if (event.takerSide !== "buy" && event.takerSide !== "sell") continue;
    const quantity = positiveNumber(event.quantity ?? event.size);
    if (quantity === null) continue;
    if (event.takerSide === "buy") buy += quantity;
    else sell += quantity;
  }
  const total = buy + sell;
  return Number.isFinite(total) && total > 0 ? (buy - sell) / total : null;
}

function quoteImbalance(source: GlpeSourceInput, nowMs: number, maxAgeMs: number): number | null {
  const event = latestQuoteEvent(source);
  if (!eventIsFresh(event, nowMs, maxAgeMs)) return null;
  const quote = record(event?.event);
  if (!quote) return null;
  const bidSize = nonNegativeNumber(quote.bidQuantity);
  const askSize = nonNegativeNumber(quote.askQuantity);
  if (bidSize === null || askSize === null || bidSize + askSize <= 0) return null;
  return (bidSize - askSize) / (bidSize + askSize);
}

function bookImbalance(
  source: GlpeSourceInput,
  quote: { bid: number; ask: number } | null,
  nowMs: number,
  maxAgeMs: number,
): number | null {
  if (!quote || quote.ask < quote.bid) return null;
  const snapshot = latestBookSnapshot(source, nowMs, maxAgeMs);
  if (!snapshot) return null;
  const levels = levelsFromSnapshot(snapshot);
  if (!levels) return null;
  const bids = [...levels.bids].sort((a, b) => b.price - a.price).slice(0, 5);
  const asks = [...levels.asks].sort((a, b) => a.price - b.price).slice(0, 5);
  const bidSize = bids.reduce((sum, level) => sum + level.size, 0);
  const askSize = asks.reduce((sum, level) => sum + level.size, 0);
  const total = bidSize + askSize;
  return Number.isFinite(total) && total > 0 ? (bidSize - askSize) / total : null;
}

function biasFromScore(score: number): GlpeBias {
  if (score >= CONSENSUS_THRESHOLD) return "BUY BIAS";
  if (score <= -CONSENSUS_THRESHOLD) return "SELL BIAS";
  return "WAIT";
}

function sourceAnalysis(
  source: GlpeSourceInput,
  nowMs: number,
  maxAgeMs: number,
  target: GlpeTarget,
  calibrationRegistry: MarketCalibrationRegistry,
): SourceAnalysis {
  const receivedAt = source.lastReceivedAtMs;
  const ageMs = receivedAt === null ? null : nowMs - receivedAt;
  const latestEvent = source.events[source.events.length - 1] ?? null;
  const providerTime = latestEvent ? timestamp(latestEvent.providerTimestampMs) : null;
  const invalidFutureTime = providerTime !== null && receivedAt !== null &&
    providerTime > receivedAt + MAX_FUTURE_SKEW_MS;
  const fresh = ageMs !== null && ageMs >= 0 && ageMs <= maxAgeMs;
  const stale = !fresh;
  const bookQuote = bestPrices(source, nowMs, maxAgeMs);
  const tradeScore = tradeFlowScore(source, nowMs, maxAgeMs);
  const imbalance = bookImbalance(source, bookQuote, nowMs, maxAgeMs);
  const topOfBookImbalance = quoteImbalance(source, nowMs, maxAgeMs);
  const signalParts = [tradeScore, imbalance, topOfBookImbalance]
    .filter((value): value is number => value !== null);
  const score = signalParts.length === 0 ? 0 :
    signalParts.reduce((sum, value) => sum + value, 0) / signalParts.length;
  const spread = normalizedSpread(source, nowMs, maxAgeMs, target, calibrationRegistry);
  const calibrationPenalty = spread === null ? 0
    : spread.calibrationStatus === "unverified" ? 25
      : spread.calibrationStatus === "degraded" ? 10 : 0;
  const sequence = latestEvent?.sequenceIntegrity ?? null;
  const sequenceGood = sequence === "sequence_validated" ||
    sequence === "snapshot_seeded" || sequence === "provider_trade_id_deduplicated" ||
    sequence === "quote_timestamp_validated" || sequence === "quote_update_id_validated";
  const sequenceDegraded = sequence === "provider_sequence_unavailable" ||
    sequence === "trade_deduplication_unavailable";
  const hasUsableInput = signalParts.length > 0 || bookQuote !== null;
  const crossedBook = bookQuote !== null && bookQuote.ask < bookQuote.bid;
  const invalidSourceIdentity = typeof source.provider !== "string" || !source.provider.trim() ||
    typeof source.venue !== "string" || !source.venue.trim();
  const qualityScore = invalidFutureTime || invalidSourceIdentity ? 0 : Math.max(0,
    (fresh ? 40 : 0) + (sequenceGood ? 30 : sequenceDegraded ? 10 : 0) +
    (hasUsableInput ? 30 : 0) - (crossedBook ? 30 : 0) - calibrationPenalty);
  const state = invalidFutureTime || invalidSourceIdentity
    ? "invalid" : stale ? "stale" : qualityScore >= 80 ? "good" : "degraded";
  const signal = state === "invalid" || state === "stale" ? "WAIT" : biasFromScore(score);
  return {
    input: source,
    weight: qualityScore / 100,
    spread,
    crossedBook,
    quality: Object.freeze({
      provider: source.provider,
      venue: source.venue,
      ageMs,
      qualityScore,
      state,
      sequenceIntegrity: sequence,
      calibrationStatus: spread?.calibrationStatus ?? null,
      calibrationLimitations: spread?.calibrationLimitations ?? Object.freeze([]),
      signal,
      signalScore: score,
    }),
  };
}

function consensus(votes: readonly Vote[], minimumSources: number) {
  const ordered = votes
    .filter(vote => Number.isFinite(vote.score) && Number.isFinite(vote.weight) && vote.weight > 0)
    .sort((left, right) => right.weight - left.weight || left.id.localeCompare(right.id));
  const seenIndependenceKeys = new Set<string>();
  const valid: Vote[] = [];
  for (const vote of ordered) {
    const keys = vote.independenceKeys.length > 0 ? vote.independenceKeys : [vote.id];
    if (keys.some(key => seenIndependenceKeys.has(key))) continue;
    keys.forEach(key => seenIndependenceKeys.add(key));
    valid.push(vote);
  }
  const totalWeight = valid.reduce((sum, vote) => sum + vote.weight, 0);
  const score = totalWeight > 0
    ? valid.reduce((sum, vote) => sum + vote.score * vote.weight, 0) / totalWeight : 0;
  const directional = valid.filter(vote => Math.abs(vote.score) >= DIRECTION_THRESHOLD);
  const positive = directional.filter(vote => vote.score > 0).length;
  const negative = directional.filter(vote => vote.score < 0).length;
  const bias = directional.length >= minimumSources ? biasFromScore(score) : "WAIT";
  const corroboration = Math.min(1, directional.length / Math.max(1, minimumSources + 1));
  const confidenceScore = bias === "WAIT" ? 0 :
    Math.round(Math.min(1, Math.abs(score)) * corroboration * 100);
  return {
    bias,
    score,
    confidenceScore,
    sourceCount: directional.length,
    agreeingSources: Math.max(positive, negative),
    conflictingSources: Math.min(positive, negative),
  };
}

function referenceVotes(
  references: readonly GlpeGlobalReference[],
  target: GlpeTarget,
  nowMs: number,
  maxAgeMs: number,
): Vote[] {
  return references.filter(reference =>
    (reference.bias === "BUY BIAS" || reference.bias === "SELL BIAS") &&
    typeof reference.id === "string" && reference.id.trim().length > 0 &&
    typeof reference.provider === "string" && reference.provider.trim().length > 0 &&
    typeof reference.venue === "string" && reference.venue.trim().length > 0 &&
    Number.isFinite(reference.strength) && reference.strength > 0 && reference.strength <= 1 &&
    Number.isFinite(reference.quality) && reference.quality > 0 && reference.quality <= 100 &&
    Number.isSafeInteger(reference.observedAtMs) &&
    nowMs >= reference.observedAtMs &&
    nowMs - reference.observedAtMs <= maxAgeMs &&
    (reference.relationship === "macro_context" || reference.relationship === "correlated_market") &&
    (reference.assetClass === target.assetClass || reference.relationship === "macro_context")
  ).map(reference => ({
    id: reference.provider.trim().toLowerCase() + "|" + reference.venue.trim().toLowerCase(),
    independenceKeys: independentSourceKeys(reference),
    score: (reference.bias === "BUY BIAS" ? 1 : -1) * reference.strength,
    weight: reference.quality / 100,
  }));
}

export function glpeSourcesFromMpoFae(
  snapshot: MpoFaeInstrumentSnapshot,
  scope: GlpeSourceScope = "global",
): GlpeSourceInput[] {
  return snapshot.sources.map((source: MpoFaeSourceSnapshot) => ({
    canonicalInstrumentId: source.canonicalInstrumentId,
    provider: source.provider,
    venue: source.venue,
    marketType: source.marketType,
    scope,
    bookState: source.bookState,
    lastReceivedAtMs: source.lastReceivedAtMs,
    events: [
      ...source.recentEvents.filter(event =>
        !["book_snapshot", "book_delta", "mbo_order_event", "book_reset"].includes(event.type)),
      ...(source.bookSnapshot ? [source.bookSnapshot] : []),
      ...source.bookEventsSinceSnapshot,
    ].sort((left, right) => left.receivedAtMs - right.receivedAtMs).map(event => ({
      type: event.type,
      event: event.event,
      receivedAtMs: event.receivedAtMs,
      providerTimestampMs: event.providerTimestampMs,
      sequenceIntegrity: event.sequenceIntegrity,
    })),
  }));
}

export function glpeSourceFromBinanceSpotEvents(
  canonicalInstrumentId: string,
  venue: string,
  expectedSymbol: string,
  events: readonly SpotMarketEvent[],
  scope: GlpeSourceScope = "global",
): GlpeSourceInput {
  if (!canonicalInstrumentId || !venue || !/^[A-Z0-9]{5,24}$/.test(expectedSymbol) || !Array.isArray(events)) {
    throw new TypeError("Binance Spot GLPE source identity is incomplete");
  }
  const seenTradeIds = new Set<string>();
  const normalized: GlpeSourceEvent[] = [];
  for (const event of events) {
    if (!event || event.provider !== "binance_spot") continue;
    if (event.symbol !== expectedSymbol) {
      throw new TypeError("Binance Spot GLPE source received a mismatched instrument symbol");
    }
    if (typeof event.receivedAtMs !== "number" || !Number.isSafeInteger(event.receivedAtMs) ||
        event.receivedAtMs <= 0) continue;
    if (event.type === "trade") {
      const tradeId = String(event.tradeId ?? "");
      if (!tradeId || seenTradeIds.has(tradeId) ||
          (event.takerSide !== "buy" && event.takerSide !== "sell") ||
          positiveNumber(event.quantity) === null) continue;
      seenTradeIds.add(tradeId);
      normalized.push({
        type: "trade",
        event: Object.freeze({
          type: "trade", provider: "binance_spot", symbol: event.symbol,
          tradeId, price: event.price, quantity: event.quantity, takerSide: event.takerSide,
        }),
        receivedAtMs: event.receivedAtMs,
        providerTimestampMs: typeof event.eventTimeMs === "number" ? event.eventTimeMs : null,
        sequenceIntegrity: "provider_trade_id_deduplicated",
      });
    } else if (event.type === "book_ticker") {
      normalized.push({
        type: "quote",
        event: Object.freeze({
          type: "quote", provider: "binance_spot", symbol: event.symbol,
          bid: event.bidPrice, ask: event.askPrice,
          bidQuantity: event.bidQuantity, askQuantity: event.askQuantity,
          updateId: event.updateId,
        }),
        receivedAtMs: event.receivedAtMs,
        providerTimestampMs: typeof event.eventTimeMs === "number" ? event.eventTimeMs : null,
        sequenceIntegrity: "quote_update_id_validated",
      });
    }
  }
  normalized.sort((a, b) => a.receivedAtMs - b.receivedAtMs);
  return {
    canonicalInstrumentId,
    provider: "binance_spot",
    venue,
    marketType: "spot",
    scope,
    bookState: "not_observed",
    lastReceivedAtMs: normalized.reduce((latest, event) => Math.max(latest, event.receivedAtMs), 0) || null,
    events: Object.freeze(normalized),
  };
}

export function glpeSourceFromBiquoteQuote(
  quote: BiquoteQuoteEvent,
  scope: GlpeSourceScope = "global",
): GlpeSourceInput {
  if (!quote || quote.type !== "market_data.quote.tick" || quote.provider !== "biquote" ||
      quote.dataset !== "INDICATIVE" || quote.quoteType !== "indicative" ||
      !quote.canonicalInstrumentId || !quote.venue ||
      positiveNumber(quote.bid) === null || positiveNumber(quote.ask) === null ||
      !Number.isSafeInteger(quote.providerTimestampSeconds) || quote.providerTimestampSeconds <= 0 ||
      typeof quote.receivedAtNs !== "string" || !/^\d{1,24}$/.test(quote.receivedAtNs)) {
    throw new TypeError("BIQUOTE indicative quote failed GLPE source validation");
  }
  const receivedAtMs = Number(BigInt(quote.receivedAtNs) / 1_000_000n);
  const providerTimestampMs = quote.providerTimestampSeconds * 1_000;
  if (!Number.isSafeInteger(receivedAtMs) || receivedAtMs <= 0 ||
      !Number.isSafeInteger(providerTimestampMs) || providerTimestampMs > receivedAtMs + MAX_FUTURE_SKEW_MS) {
    throw new TypeError("BIQUOTE quote timestamps failed GLPE validation");
  }
  return {
    canonicalInstrumentId: quote.canonicalInstrumentId,
    provider: "biquote",
    venue: quote.venue,
    marketType: "indicative",
    scope,
    bookState: "not_observed",
    lastReceivedAtMs: receivedAtMs,
    events: Object.freeze([{
      type: "quote",
      event: Object.freeze({
        type: "quote", provider: "biquote", venue: quote.venue,
        quoteType: "indicative", bid: quote.bid, ask: quote.ask, mid: quote.mid,
      }),
      receivedAtMs,
      providerTimestampMs,
      sequenceIntegrity: "quote_timestamp_validated",
    }]),
  };
}

export function evaluateGlpe(input: GlpeEvaluationInput): GlpeEvaluation {
  const nowMs = input.nowMs ?? Date.now();
  const maxAgeMs = input.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const minimumSources = input.minIndependentSources ?? DEFAULT_MIN_SOURCES;
  if (!Number.isSafeInteger(nowMs) || nowMs <= 0) throw new TypeError("GLPE nowMs must be a positive safe integer");
  if (!Number.isSafeInteger(maxAgeMs) || maxAgeMs < 1 || maxAgeMs > 86_400_000) throw new TypeError("GLPE maxAgeMs is invalid");
  if (!Number.isSafeInteger(minimumSources) || minimumSources < 1 || minimumSources > 10) throw new TypeError("GLPE minimum source count is invalid");
  if (!input.target.canonicalInstrumentId || !input.target.symbol || !input.target.marketType) {
    throw new TypeError("GLPE target instrument identity is incomplete");
  }

  const sameInstrument = (source: GlpeSourceInput) =>
    source.canonicalInstrumentId.toLowerCase() === input.target.canonicalInstrumentId.toLowerCase();
  const matching = input.sources.filter(source =>
    sameInstrument(source) && source.marketType === input.target.marketType);
  // BIQUOTE INDICATIVE is a quote-only auxiliary feed for FX spread normalization.
  // It must never become a traded-flow, directional, or independent-venue vote.
  const indicativeSpreadSources = input.mode === "PRECISION_MODE_ENTRY_FOR_INDONESIA" &&
    input.target.assetClass === "fx" && input.target.selectedVenue
    ? input.sources.filter(source => sameInstrument(source) &&
        source.provider === "biquote" && source.marketType === "indicative" &&
        source.venue === input.target.selectedVenue &&
        source.events.some(event => event.type === "quote"))
    : [];
  const calibrationRegistry = input.calibrationRegistry ?? {};
  const analyses = matching.map(source => sourceAnalysis(source, nowMs, maxAgeMs, input.target, calibrationRegistry));
  const indicativeSpreadAnalyses = indicativeSpreadSources.map(source =>
    sourceAnalysis(source, nowMs, maxAgeMs, input.target, calibrationRegistry));
  const globalCandidates = analyses.filter(source => source.input.scope === "global");
  const localCandidates = analyses.filter(source => {
    if (input.mode === "INDONESIA_MODE") return source.input.scope === "indonesia_local";
    if (input.mode === "PRECISION_MODE_ENTRY_FOR_INDONESIA") {
      const localScope = source.input.scope === "instrument_local" ||
        (input.target.assetClass === "crypto" && source.input.scope === "indonesia_local");
      return localScope && Boolean(input.target.selectedVenue) &&
        source.input.venue === input.target.selectedVenue;
    }
    return false;
  });
  const globalAnalyses = globalCandidates.filter(source =>
    source.quality.state !== "stale" && source.quality.state !== "invalid");
  const references = referenceVotes(input.globalReferences ?? [], input.target, nowMs, maxAgeMs);
  const globalIndependenceKeys = new Set([
    ...globalAnalyses.flatMap(source => independentSourceKeys(source.input)),
    ...references.flatMap(reference => reference.independenceKeys),
  ]);
  const independentLocalCandidates = localCandidates.filter(source =>
    input.mode !== "PRECISION_MODE_ENTRY_FOR_INDONESIA" ||
    !independentSourceKeys(source.input).some(key => globalIndependenceKeys.has(key)));
  const localAnalyses = independentLocalCandidates.filter(source =>
    source.quality.state !== "stale" && source.quality.state !== "invalid");
  const relevantCandidates = input.mode === "GLOBAL_MODE" ? globalCandidates :
    input.mode === "INDONESIA_MODE" ? localCandidates : [...globalCandidates, ...independentLocalCandidates];

  const globalVotes: Vote[] = [
    ...globalAnalyses.map(source => ({
      id: source.input.provider + "|" + source.input.venue,
      independenceKeys: independentSourceKeys(source.input),
      score: source.quality.signalScore,
      weight: source.weight,
    })),
    ...references,
  ];
  const localVotes: Vote[] = localAnalyses.map(source => ({
    id: source.input.provider + "|" + source.input.venue,
    independenceKeys: independentSourceKeys(source.input),
    score: source.quality.signalScore,
    weight: source.weight,
  }));
  const global = consensus(globalVotes, minimumSources);
  const local = consensus(localVotes, input.mode === "INDONESIA_MODE" ? minimumSources : 1);
  const spreadAnalyses = input.mode === "GLOBAL_MODE" ? globalAnalyses :
    input.mode === "INDONESIA_MODE" ? localAnalyses : [...globalAnalyses, ...localAnalyses];
  const allSpreadAnalyses = [...spreadAnalyses, ...indicativeSpreadAnalyses];
  const allSpreads = allSpreadAnalyses.flatMap(source => source.spread ? [source.spread] : []);
  const selectedSpread = localAnalyses.find(source =>
    source.input.venue === input.target.selectedVenue && source.spread !== null)?.spread ??
    indicativeSpreadAnalyses.find(source =>
      source.input.venue === input.target.selectedVenue && source.spread !== null)?.spread ?? null;
  const invalidators: string[] = [];
  const evidence: string[] = [];

  if (matching.length === 0) invalidators.push("no_mpoFae_or_external_source_for_target");
  if (relevantCandidates.some(source => source.quality.state === "stale")) invalidators.push("one_or_more_sources_stale");
  if (relevantCandidates.some(source => source.quality.state === "invalid")) invalidators.push("invalid_provider_timestamp_or_identity");
  if (relevantCandidates.some(source => source.crossedBook)) invalidators.push("crossed_or_invalid_book");
  if (input.mode === "INDONESIA_MODE" && input.target.assetClass !== "crypto") {
    invalidators.push("indonesia_mode_is_crypto_only");
  }
  if (input.mode === "PRECISION_MODE_ENTRY_FOR_INDONESIA" && !input.target.selectedVenue) {
    invalidators.push("selected_local_venue_required");
  }
  if (input.mode === "PRECISION_MODE_ENTRY_FOR_INDONESIA" && !selectedSpread) {
    invalidators.push("selected_venue_spread_unavailable");
  }

  let bias: GlpeBias = "WAIT";
  let confidenceScore = 0;
  let reason = "insufficient_fresh_independent_market_evidence";
  if (input.mode === "GLOBAL_MODE") {
    bias = global.bias;
    confidenceScore = global.confidenceScore;
    reason = bias === "WAIT" ? "global_confirmation_not_met" : "global_sources_confirmed_directional_bias";
    if (global.sourceCount < minimumSources) invalidators.push("insufficient_independent_global_sources");
  } else if (input.mode === "INDONESIA_MODE") {
    if (input.target.assetClass === "crypto") {
      bias = local.bias;
      confidenceScore = local.confidenceScore;
      reason = bias === "WAIT" ? "indonesia_local_confirmation_not_met" : "indonesia_local_sources_confirmed_bias";
      if (local.sourceCount < minimumSources) invalidators.push("insufficient_independent_indonesia_sources");
    } else {
      reason = "indonesia_mode_does_not_apply_to_non_crypto_instruments";
    }
  } else {
    if (global.bias !== "WAIT" && local.bias !== "WAIT" && global.bias === local.bias && selectedSpread) {
      bias = global.bias;
      confidenceScore = Math.min(global.confidenceScore, local.confidenceScore);
      reason = "global_and_selected_venue_confirmation_aligned";
    } else {
      reason = global.bias !== "WAIT" && local.bias !== "WAIT" && global.bias !== local.bias
        ? "global_local_signal_conflict" : "global_or_selected_venue_confirmation_missing";
      if (global.bias !== "WAIT" && local.bias !== "WAIT" && global.bias !== local.bias) {
        invalidators.push("global_local_signal_conflict");
      }
    }
    if (global.sourceCount < minimumSources) invalidators.push("insufficient_independent_global_sources");
    if (local.sourceCount < 1) invalidators.push("selected_venue_has_no_directional_confirmation");
  }

  if (bias === "WAIT" && invalidators.length === 0) invalidators.push("decision_threshold_not_met");
  if (global.bias !== "WAIT") evidence.push("global:" + global.bias + ":" + global.sourceCount + "_independent_sources");
  if (local.bias !== "WAIT") evidence.push("local:" + local.bias + ":" + local.sourceCount + "_independent_sources");
  for (const spread of allSpreads) {
    evidence.push("spread:" + spread.venue + ":" + spread.spreadBps.toFixed(2) + "_bps");
  }
  if (references.length > 0) evidence.push("global_macro_or_correlation_references:" + references.length);

  const qualityRows = analyses.map(source => source.quality);
  return Object.freeze({
    mode: input.mode,
    target: Object.freeze({ ...input.target }),
    decision: Object.freeze({
      bias,
      confidenceScore,
      confidenceKind: "heuristic_not_probability",
      reason,
    }),
    components: Object.freeze({
      A: Object.freeze({
        name: "Global Market Intelligence",
        bias: global.bias,
        sourceCount: global.sourceCount,
        referenceCount: references.length,
      }),
      B: Object.freeze({
        name: "Global Signal Confirmation",
        confirmed: global.bias !== "WAIT",
        agreeingSources: global.agreeingSources,
        conflictingSources: global.conflictingSources,
        minimumSources,
      }),
      C: Object.freeze({
        name: "Local/Instrument-Specific Confirmation",
        bias: local.bias,
        sourceCount: local.sourceCount,
        selectedVenue: input.target.selectedVenue ?? null,
      }),
      D: Object.freeze({ name: "Spread and Market Data Normalization", spreads: Object.freeze(allSpreads) }),
      E: Object.freeze({ name: "Market Quality and Venue Analysis", sources: Object.freeze(qualityRows) }),
      F: Object.freeze({
        name: "Precision Entry Analysis",
        bias,
        confidenceScore,
        invalidators: Object.freeze([...new Set(invalidators)]),
        evidence: Object.freeze(evidence),
      }),
    }),
  });
}
