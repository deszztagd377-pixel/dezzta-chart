import type { SpotMarketEvent } from "./spotWebSocketClient";

export interface ScannerTradeFlowIdentity {
  canonicalInstrumentId: string;
  rawSymbol: string;
}

export interface ScannerTradeFlowSnapshot extends ScannerTradeFlowIdentity {
  source: "binance_spot_aggTrade";
  tradeCount: number;
  buyBaseVolume: number;
  sellBaseVolume: number;
  buyQuoteNotional: number;
  sellQuoteNotional: number;
  cvdBase: number;
  cvdQuote: number;
  firstReceivedAtMs: number | null;
  lastReceivedAtMs: number | null;
  lastTradeId: string | null;
  revision: number;
}

interface TradeObservation {
  tradeId: bigint;
  receivedAtMs: number;
  takerSide: "buy" | "sell";
  baseVolume: number;
  quoteNotional: number;
}

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const DEFAULT_WINDOW = 2_000;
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
  private observations: TradeObservation[] = [];
  private lastTradeId: bigint | null = null;
  private lastReceivedAtMs: number | null = null;
  private revision = 0;

  constructor(private readonly capacity = DEFAULT_WINDOW) {
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 20_000) {
      throw new Error("Scanner trade-flow window capacity is invalid.");
    }
  }

  reset(identity: ScannerTradeFlowIdentity): void {
    if (!validIdentity(identity)) throw new Error("Scanner trade-flow identity is invalid.");
    this.identity = Object.freeze({ ...identity });
    this.observations = [];
    this.lastTradeId = null;
    this.lastReceivedAtMs = null;
    this.revision += 1;
  }

  publish(event: SpotMarketEvent, identity: ScannerTradeFlowIdentity): boolean {
    if (!validIdentity(identity) || event.type !== "trade" ||
        event.provider !== "binance_spot" || event.symbol !== identity.rawSymbol) return false;

    const value = event as Record<string, unknown>;
    if (value.aggregate !== true || (value.takerSide !== "buy" && value.takerSide !== "sell") ||
        !Number.isSafeInteger(value.receivedAtMs) || Number(value.receivedAtMs) <= 0) return false;
    const tradeId = parseAggregateTradeId(value.tradeId);
    if (tradeId === null) return false;
    const price = parsePositiveDecimal(value.price);
    const baseVolume = parsePositiveDecimal(value.quantity);
    if (price === null || baseVolume === null) return false;
    const quoteNotional = price * baseVolume;
    if (!Number.isFinite(quoteNotional) || quoteNotional <= 0) return false;

    const sameIdentity = this.identity !== null &&
      this.identity.canonicalInstrumentId === identity.canonicalInstrumentId &&
      this.identity.rawSymbol === identity.rawSymbol;
    if (sameIdentity && (
      (this.lastTradeId !== null && tradeId <= this.lastTradeId) ||
      (this.lastReceivedAtMs !== null && Number(value.receivedAtMs) < this.lastReceivedAtMs)
    )) return false;

    // Keep every rolling aggregate finite before accepting the event. Exclude
    // the observation that the bounded buffer would evict.
    const retained = sameIdentity
      ? this.observations.slice(this.observations.length >= this.capacity ? 1 : 0)
      : [];
    const retainedBase = retained.reduce((sum, item) => sum + item.baseVolume, 0);
    const retainedQuote = retained.reduce((sum, item) => sum + item.quoteNotional, 0);
    if (!Number.isFinite(retainedBase + baseVolume) ||
        !Number.isFinite(retainedQuote + quoteNotional)) return false;

    if (!sameIdentity) this.reset(identity);

    this.observations.push({
      tradeId,
      receivedAtMs: Number(value.receivedAtMs),
      takerSide: value.takerSide,
      baseVolume,
      quoteNotional,
    });
    if (this.observations.length > this.capacity) this.observations.shift();
    this.lastTradeId = tradeId;
    this.lastReceivedAtMs = Number(value.receivedAtMs);
    this.revision += 1;
    return true;
  }

  snapshot(): ScannerTradeFlowSnapshot {
    const buy = this.observations.filter(item => item.takerSide === "buy");
    const sell = this.observations.filter(item => item.takerSide === "sell");
    const buyBaseVolume = buy.reduce((total, item) => total + item.baseVolume, 0);
    const sellBaseVolume = sell.reduce((total, item) => total + item.baseVolume, 0);
    const buyQuoteNotional = buy.reduce((total, item) => total + item.quoteNotional, 0);
    const sellQuoteNotional = sell.reduce((total, item) => total + item.quoteNotional, 0);
    return {
      ...(this.identity ?? { canonicalInstrumentId: "", rawSymbol: "" }),
      source: "binance_spot_aggTrade",
      tradeCount: this.observations.length,
      buyBaseVolume,
      sellBaseVolume,
      buyQuoteNotional,
      sellQuoteNotional,
      cvdBase: buyBaseVolume - sellBaseVolume,
      cvdQuote: buyQuoteNotional - sellQuoteNotional,
      firstReceivedAtMs: this.observations[0]?.receivedAtMs ?? null,
      lastReceivedAtMs: this.observations.length ? this.observations[this.observations.length - 1].receivedAtMs : null,
      lastTradeId: this.lastTradeId?.toString() ?? null,
      revision: this.revision,
    };
  }
}
