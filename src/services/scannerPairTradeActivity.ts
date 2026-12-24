import type { SpotMarketEvent } from "./spotWebSocketClient";

export interface ScannerTradeActivityIdentity {
  canonicalInstrumentId: string;
  rawSymbol: string;
}

export interface ScannerTradeActivitySnapshot extends ScannerTradeActivityIdentity {
  source: "binance_spot_aggTrade";
  windowMs: number;
  recentTradeCount: number;
  tradesPerSecond: number;
  baseVolumePerSecond: number;
  quoteNotionalPerSecond: number;
  cvdBase: number;
  baselineTradesPerSecond: number;
  activityMultiple: number | null;
  state: "insufficient_baseline" | "normal" | "surge";
  lastReceivedAtMs: number | null;
}

interface Observation {
  tradeId: bigint;
  receivedAtMs: number;
  takerSide: "buy" | "sell";
  baseVolume: number;
  quoteNotional: number;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const RECENT_WINDOW_MS = 5_000;
const BASELINE_WINDOW_MS = 55_000;
const RETENTION_MS = RECENT_WINDOW_MS + BASELINE_WINDOW_MS;
const MIN_BASELINE_TRADES = 5;
const SURGE_MULTIPLE = 2.5;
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


function validIdentity(value: ScannerTradeActivityIdentity): boolean {
  return ID.test(value.canonicalInstrumentId) && /^[A-Z0-9]{5,24}$/.test(value.rawSymbol);
}
function positiveDecimal(value: unknown): number | null {
  if (typeof value !== "string" || !DECIMAL.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Measures observed Binance aggTrade activity; it does not infer price direction or future movement. */
export class ScannerTradeActivityAccumulator {
  private identity: ScannerTradeActivityIdentity | null = null;
  private observations: Array<Observation | undefined> = [];
  private observationStart = 0;
  private observationCount = 0;
  private lastTradeId: bigint | null = null;
  private lastReceivedAtMs: number | null = null;
  private retainedBaseVolume = 0;
  private retainedQuoteNotional = 0;

  constructor(private readonly capacity = 5_000) {
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 20_000) {
      throw new Error("Scanner trade-activity capacity is invalid.");
    }
  }

  reset(identity: ScannerTradeActivityIdentity): void {
    if (!validIdentity(identity)) throw new Error("Scanner trade-activity identity is invalid.");
    this.identity = Object.freeze({ ...identity, canonicalInstrumentId: identity.canonicalInstrumentId.toLowerCase() });
    this.observations = new Array(this.capacity);
    this.observationStart = 0;
    this.observationCount = 0;
    this.lastTradeId = null;
    this.lastReceivedAtMs = null;
    this.retainedBaseVolume = 0;
    this.retainedQuoteNotional = 0;
  }

  publish(event: SpotMarketEvent, identity: ScannerTradeActivityIdentity): boolean {
    if (!validIdentity(identity) || event.type !== "trade" || event.provider !== "binance_spot" ||
        event.symbol !== identity.rawSymbol) return false;
    const value = event as Record<string, unknown>;
    if (value.aggregate !== true || (value.takerSide !== "buy" && value.takerSide !== "sell") ||
        !Number.isSafeInteger(value.receivedAtMs) || Number(value.receivedAtMs) <= 0) return false;
    const tradeId = parseAggregateTradeId(value.tradeId);
    const price = positiveDecimal(value.price);
    const quantity = positiveDecimal(value.quantity);
    if (tradeId === null || price === null || quantity === null) return false;
    const quoteNotional = price * quantity;
    if (!Number.isFinite(quoteNotional) || quoteNotional <= 0) return false;

    const sameIdentity = this.identity !== null &&
      this.identity.canonicalInstrumentId === identity.canonicalInstrumentId.toLowerCase() &&
      this.identity.rawSymbol === identity.rawSymbol;
    if (sameIdentity && (
      (this.lastTradeId !== null && tradeId <= this.lastTradeId) ||
      (this.lastReceivedAtMs !== null && Number(value.receivedAtMs) < this.lastReceivedAtMs)
    )) return false;

    // Maintain bounded side-independent totals and overwrite the oldest slot
    // in place. This avoids Array.shift() moving up to 5,000 observations on
    // every full-window aggTrade frame.
    const evicted = sameIdentity && this.observationCount >= this.capacity
      ? this.observations[this.observationStart] ?? null : null;
    const retainedBase = Math.max(0, (sameIdentity ? this.retainedBaseVolume : 0) -
      (evicted?.baseVolume ?? 0));
    const retainedQuote = Math.max(0, (sameIdentity ? this.retainedQuoteNotional : 0) -
      (evicted?.quoteNotional ?? 0));
    if (!Number.isFinite(retainedBase + quantity) ||
        !Number.isFinite(retainedQuote + quoteNotional)) return false;

    if (!sameIdentity) this.reset(identity);

    const observation: Observation = {
      tradeId,
      receivedAtMs: Number(value.receivedAtMs),
      takerSide: value.takerSide,
      baseVolume: quantity,
      quoteNotional,
    };
    if (this.observationCount >= this.capacity) {
      this.observations[this.observationStart] = observation;
      this.observationStart = (this.observationStart + 1) % this.capacity;
    } else {
      const index = (this.observationStart + this.observationCount) % this.capacity;
      this.observations[index] = observation;
      this.observationCount += 1;
    }
    this.lastTradeId = tradeId;
    this.lastReceivedAtMs = Number(value.receivedAtMs);
    this.retainedBaseVolume = retainedBase + quantity;
    this.retainedQuoteNotional = retainedQuote + quoteNotional;
    return true;
  }

  snapshot(nowMs: number): ScannerTradeActivitySnapshot {
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new Error("Scanner trade-activity clock is invalid.");
    if (!this.identity) {
      return {
        canonicalInstrumentId: "",
        rawSymbol: "",
        source: "binance_spot_aggTrade",
        windowMs: RECENT_WINDOW_MS,
        recentTradeCount: 0,
        tradesPerSecond: 0,
        baseVolumePerSecond: 0,
        quoteNotionalPerSecond: 0,
        cvdBase: 0,
        baselineTradesPerSecond: 0,
        activityMultiple: null,
        state: "insufficient_baseline",
        lastReceivedAtMs: null,
      };
    }

    // One pass computes retention, recent-window flow and baseline count.
    // Avoid allocating separate retained/recent/baseline arrays and reducing
    // the recent window three times for each UI snapshot.
    const cutoff = nowMs - RETENTION_MS;
    const recentStart = nowMs - RECENT_WINDOW_MS;
    const retained: Observation[] = [];
    let recentTradeCount = 0;
    let baselineTradeCount = 0;
    let recentBaseVolume = 0;
    let recentQuoteNotional = 0;
    let recentCvdBase = 0;
    let lastRecentReceivedAtMs: number | null = null;

    for (let offset = 0; offset < this.observationCount; offset += 1) {
      const index = (this.observationStart + offset) % this.capacity;
      const item = this.observations[index];
      if (!item) continue;
      if (item.receivedAtMs < cutoff || item.receivedAtMs > nowMs) {
        this.retainedBaseVolume = Math.max(0, this.retainedBaseVolume - item.baseVolume);
        this.retainedQuoteNotional = Math.max(0, this.retainedQuoteNotional - item.quoteNotional);
        continue;
      }
      retained.push(item);
      if (item.receivedAtMs > recentStart) {
        recentTradeCount += 1;
        recentBaseVolume += item.baseVolume;
        recentQuoteNotional += item.quoteNotional;
        recentCvdBase += item.takerSide === "buy" ? item.baseVolume : -item.baseVolume;
        lastRecentReceivedAtMs = item.receivedAtMs;
      } else {
        baselineTradeCount += 1;
      }
    }

    if (retained.length !== this.observationCount) {
      this.observations = new Array(this.capacity);
      retained.forEach((item, index) => { this.observations[index] = item; });
      this.observationStart = 0;
      this.observationCount = retained.length;
    }

    const tradesPerSecond = recentTradeCount / (RECENT_WINDOW_MS / 1000);
    const baselineTradesPerSecond = baselineTradeCount / (BASELINE_WINDOW_MS / 1000);
    const activityMultiple = baselineTradeCount >= MIN_BASELINE_TRADES && baselineTradesPerSecond > 0
      ? tradesPerSecond / baselineTradesPerSecond : null;
    const state = activityMultiple === null
      ? "insufficient_baseline"
      : activityMultiple >= SURGE_MULTIPLE && tradesPerSecond >= 1
        ? "surge" : "normal";
    return {
      ...this.identity,
      source: "binance_spot_aggTrade",
      windowMs: RECENT_WINDOW_MS,
      recentTradeCount,
      tradesPerSecond,
      baseVolumePerSecond: recentBaseVolume / (RECENT_WINDOW_MS / 1000),
      quoteNotionalPerSecond: recentQuoteNotional / (RECENT_WINDOW_MS / 1000),
      cvdBase: recentCvdBase,
      baselineTradesPerSecond,
      activityMultiple,
      state,
      lastReceivedAtMs: lastRecentReceivedAtMs,
    };
  }
}
