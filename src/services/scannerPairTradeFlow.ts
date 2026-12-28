import type { SpotMarketEvent } from "./spotWebSocketClient";

export interface ScannerTradeFlowIdentity {
  canonicalInstrumentId: string;
  rawSymbol: string;
}

export interface ScannerTradeFlowSnapshot extends ScannerTradeFlowIdentity {
  source: "binance_spot_aggTrade";
  windowMs: number;
  tradeCount: number;
  buyBaseVolume: number;
  sellBaseVolume: number;
  buyQuoteNotional: number;
  sellQuoteNotional: number;
  cvdBase: number;
  cvdQuote: number;
  firstReceivedAtMs: number | null;
  lastReceivedAtMs: number | null;
  lastProviderEventTimeMs: number | null;
  lastIngestAgeMs: number | null;
  lastTradeId: string | null;
  revision: number;
}

interface TradeObservation {
  tradeId: bigint;
  receivedAtMs: number;
  eventTimeMs: number;
  ingestAgeMs: number;
  takerSide: "buy" | "sell";
  baseVolume: number;
  quoteNotional: number;
}

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const DEFAULT_WINDOW = 2_000;
const DEFAULT_WINDOW_MS = 60_000;
const MAX_WINDOW_MS = 3_600_000;
const MAX_AGG_TRADE_ID = 18_446_744_073_709_551_615n;

function parseAggregateTradeId(value: unknown): bigint | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? BigInt(value) : null;
  }
  if (typeof value !== "string" || value.length > 20 || !/^[1-9]\d*$/.test(value)) return null;
  try {
    const parsed = BigInt(value);
    return parsed <= MAX_AGG_TRADE_ID ? parsed : null;
  } catch {
    return null;
  }
}


function validIdentity(identity: ScannerTradeFlowIdentity): boolean {
  return CANONICAL_UUID.test(identity.canonicalInstrumentId) &&
    /^[A-Z0-9]{5,24}$/.test(identity.rawSymbol);
}

function parsePositiveDecimal(value: unknown): number | null {
  if (typeof value !== "string" || !DECIMAL.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Rolling, pair-scoped CVD from actual Binance aggregate trades.
 * Buyer-maker=false means taker buy; buyer-maker=true means taker sell.
 * This is executed flow, not resting liquidity or proof of participant identity.
 */
export class ScannerPairTradeFlowAccumulator {
  private identity: ScannerTradeFlowIdentity | null = null;
  private observations: Array<TradeObservation | undefined> = [];
  private observationStart = 0;
  private observationCount = 0;
  private lastTradeId: bigint | null = null;
  private lastReceivedAtMs: number | null = null;
  private lastProviderEventTimeMs: number | null = null;
  private buyBaseVolume = 0;
  private sellBaseVolume = 0;
  private buyQuoteNotional = 0;
  private sellQuoteNotional = 0;
  private revision = 0;

  constructor(
    private readonly capacity = DEFAULT_WINDOW,
    private readonly windowMs = DEFAULT_WINDOW_MS,
  ) {
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 20_000) {
      throw new Error("Scanner trade-flow window capacity is invalid.");
    }
    if (!Number.isSafeInteger(windowMs) || windowMs < 1 || windowMs > MAX_WINDOW_MS) {
      throw new Error("Scanner trade-flow time window is invalid.");
    }
  }

  reset(identity: ScannerTradeFlowIdentity): void {
    if (!validIdentity(identity)) throw new Error("Scanner trade-flow identity is invalid.");
    this.identity = Object.freeze({ ...identity, canonicalInstrumentId: identity.canonicalInstrumentId.toLowerCase() });
    this.observations = [];
    this.observationStart = 0;
    this.observationCount = 0;
    this.lastTradeId = null;
    this.lastReceivedAtMs = null;
    this.lastProviderEventTimeMs = null;
    this.buyBaseVolume = 0;
    this.sellBaseVolume = 0;
    this.buyQuoteNotional = 0;
    this.sellQuoteNotional = 0;
    this.revision += 1;
  }

  publish(event: SpotMarketEvent, identity: ScannerTradeFlowIdentity): boolean {
    if (!event || typeof event !== "object" || !identity || typeof identity !== "object" ||
        !validIdentity(identity) || event.type !== "trade" ||
        event.provider !== "binance_spot" || event.symbol !== identity.rawSymbol) return false;

    const value = event as Record<string, unknown>;
    if (value.aggregate !== true || (value.takerSide !== "buy" && value.takerSide !== "sell") ||
        !Number.isSafeInteger(value.receivedAtMs) || Number(value.receivedAtMs) <= 0 ||
        !Number.isSafeInteger(value.eventTimeMs) || Number(value.eventTimeMs) <= 0 ||
        Number(value.eventTimeMs) > Number(value.receivedAtMs)) return false;
    const tradeId = parseAggregateTradeId(value.tradeId);
    if (tradeId === null) return false;
    const price = parsePositiveDecimal(value.price);
    const baseVolume = parsePositiveDecimal(value.quantity);
    if (price === null || baseVolume === null) return false;
    const quoteNotional = price * baseVolume;
    if (!Number.isFinite(quoteNotional) || quoteNotional <= 0) return false;

    const sameIdentity = this.identity !== null &&
      this.identity.canonicalInstrumentId === identity.canonicalInstrumentId.toLowerCase() &&
      this.identity.rawSymbol === identity.rawSymbol;
    if (sameIdentity && (
      (this.lastTradeId !== null && tradeId <= this.lastTradeId) ||
      (this.lastReceivedAtMs !== null && Number(value.receivedAtMs) < this.lastReceivedAtMs) ||
      (this.lastProviderEventTimeMs !== null && Number(value.eventTimeMs) < this.lastProviderEventTimeMs)
    )) return false;

    const receivedAtMs = Number(value.receivedAtMs);
    if (!sameIdentity) this.reset(identity);

    // CVD is bounded by both count and receive time. Without time expiry, one
    // new trade after a long idle period could revive stale flow from the
    // previous session while its newest event still passed the UI freshness gate.
    const cutoffMs = receivedAtMs - this.windowMs;
    while (this.observationCount > 0) {
      const oldest = this.observations[this.observationStart] ?? null;
      if (oldest && oldest.receivedAtMs >= cutoffMs) break;
      if (oldest?.takerSide === "buy") {
        this.buyBaseVolume = Math.max(0, this.buyBaseVolume - oldest.baseVolume);
        this.buyQuoteNotional = Math.max(0, this.buyQuoteNotional - oldest.quoteNotional);
      } else if (oldest?.takerSide === "sell") {
        this.sellBaseVolume = Math.max(0, this.sellBaseVolume - oldest.baseVolume);
        this.sellQuoteNotional = Math.max(0, this.sellQuoteNotional - oldest.quoteNotional);
      }
      this.observations[this.observationStart] = undefined;
      this.observationStart = (this.observationStart + 1) % this.capacity;
      this.observationCount -= 1;
    }

    // Maintain rolling side totals incrementally; ordinary event ingestion is
    // O(1), with work proportional only to observations expiring at this event.
    const evicted = this.observationCount >= this.capacity
      ? this.observations[this.observationStart] ?? null : null;
    const retainedBuyBase = Math.max(0, (sameIdentity ? this.buyBaseVolume : 0) -
      (evicted?.takerSide === "buy" ? evicted.baseVolume : 0));
    const retainedSellBase = Math.max(0, (sameIdentity ? this.sellBaseVolume : 0) -
      (evicted?.takerSide === "sell" ? evicted.baseVolume : 0));
    const retainedBuyQuote = Math.max(0, (sameIdentity ? this.buyQuoteNotional : 0) -
      (evicted?.takerSide === "buy" ? evicted.quoteNotional : 0));
    const retainedSellQuote = Math.max(0, (sameIdentity ? this.sellQuoteNotional : 0) -
      (evicted?.takerSide === "sell" ? evicted.quoteNotional : 0));
    const nextBuyBase = retainedBuyBase + (value.takerSide === "buy" ? baseVolume : 0);
    const nextSellBase = retainedSellBase + (value.takerSide === "sell" ? baseVolume : 0);
    const nextBuyQuote = retainedBuyQuote + (value.takerSide === "buy" ? quoteNotional : 0);
    const nextSellQuote = retainedSellQuote + (value.takerSide === "sell" ? quoteNotional : 0);
    if (![nextBuyBase, nextSellBase, nextBuyQuote, nextSellQuote].every(Number.isFinite)) return false;

    const observation: TradeObservation = {
      tradeId,
      receivedAtMs,
      eventTimeMs: Number(value.eventTimeMs),
      ingestAgeMs: receivedAtMs - Number(value.eventTimeMs),
      takerSide: value.takerSide,
      baseVolume,
      quoteNotional,
    };
    if (this.observationCount >= this.capacity) {
      // Overwrite the oldest slot and advance the head: no Array.shift() or
      // full-window element movement on a hot aggregate-trade stream.
      this.observations[this.observationStart] = observation;
      this.observationStart = (this.observationStart + 1) % this.capacity;
    } else {
      const index = (this.observationStart + this.observationCount) % this.capacity;
      this.observations[index] = observation;
      this.observationCount += 1;
    }
    this.buyBaseVolume = nextBuyBase;
    this.sellBaseVolume = nextSellBase;
    this.buyQuoteNotional = nextBuyQuote;
    this.sellQuoteNotional = nextSellQuote;
    this.lastTradeId = tradeId;
    this.lastReceivedAtMs = Number(value.receivedAtMs);
    this.lastProviderEventTimeMs = Number(value.eventTimeMs);
    this.revision += 1;
    return true;
  }

  snapshot(): ScannerTradeFlowSnapshot {
    const firstObservation = this.observationCount > 0
      ? this.observations[this.observationStart] ?? null : null;
    const lastIndex = (this.observationStart + this.observationCount - 1 + this.capacity) % this.capacity;
    const lastObservation = this.observationCount > 0 ? this.observations[lastIndex] ?? null : null;
    return {
      ...(this.identity ?? { canonicalInstrumentId: "", rawSymbol: "" }),
      source: "binance_spot_aggTrade",
      windowMs: this.windowMs,
      tradeCount: this.observationCount,
      buyBaseVolume: this.buyBaseVolume,
      sellBaseVolume: this.sellBaseVolume,
      buyQuoteNotional: this.buyQuoteNotional,
      sellQuoteNotional: this.sellQuoteNotional,
      cvdBase: this.buyBaseVolume - this.sellBaseVolume,
      cvdQuote: this.buyQuoteNotional - this.sellQuoteNotional,
      firstReceivedAtMs: firstObservation?.receivedAtMs ?? null,
      lastReceivedAtMs: lastObservation?.receivedAtMs ?? null,
      lastProviderEventTimeMs: lastObservation?.eventTimeMs ?? null,
      lastIngestAgeMs: lastObservation?.ingestAgeMs ?? null,
      lastTradeId: this.lastTradeId?.toString() ?? null,
      revision: this.revision,
    };
  }
}


/** Suppress old CVD snapshots when a quiet or disconnected stream stops publishing. */
export const SCANNER_TRADE_FLOW_FRESHNESS_MS = 5_000;

export function isScannerTradeFlowFresh(
  snapshot: ScannerTradeFlowSnapshot | null | undefined,
  nowMs: number,
  maxAgeMs = SCANNER_TRADE_FLOW_FRESHNESS_MS,
  expectedIdentity?: ScannerTradeFlowIdentity,
): boolean {
  if (!snapshot ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 ||
      snapshot.source !== "binance_spot_aggTrade" ||
      !CANONICAL_UUID.test(snapshot.canonicalInstrumentId) ||
      !/^[A-Z0-9]{5,24}$/.test(snapshot.rawSymbol) ||
      !Number.isSafeInteger(snapshot.tradeCount) || snapshot.tradeCount < 1 ||
      !Number.isSafeInteger(snapshot.lastReceivedAtMs) || Number(snapshot.lastReceivedAtMs) <= 0 ||
      Number(snapshot.lastReceivedAtMs) > nowMs ||
      !Number.isSafeInteger(snapshot.lastProviderEventTimeMs) || Number(snapshot.lastProviderEventTimeMs) <= 0 ||
      Number(snapshot.lastProviderEventTimeMs) > Number(snapshot.lastReceivedAtMs) ||
      !Number.isSafeInteger(snapshot.lastIngestAgeMs) || Number(snapshot.lastIngestAgeMs) < 0 ||
      Number(snapshot.lastIngestAgeMs) !== Number(snapshot.lastReceivedAtMs) - Number(snapshot.lastProviderEventTimeMs) ||
      Number(snapshot.lastIngestAgeMs) > maxAgeMs ||
      !Number.isSafeInteger(snapshot.revision) || snapshot.revision < snapshot.tradeCount ||
      typeof snapshot.lastTradeId !== "string" || !/^[1-9]\d{0,19}$/.test(snapshot.lastTradeId)) {
    return false;
  }
  if (expectedIdentity && (
      !CANONICAL_UUID.test(expectedIdentity.canonicalInstrumentId) ||
      !/^[A-Z0-9]{5,24}$/.test(expectedIdentity.rawSymbol) ||
      snapshot.canonicalInstrumentId.toLowerCase() !== expectedIdentity.canonicalInstrumentId.toLowerCase() ||
      snapshot.rawSymbol !== expectedIdentity.rawSymbol
  )) return false;
  return nowMs - Number(snapshot.lastReceivedAtMs) <= maxAgeMs;
}
