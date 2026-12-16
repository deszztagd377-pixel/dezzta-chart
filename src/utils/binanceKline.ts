import type { CandlestickData, UTCTimestamp } from "lightweight-charts";

export type BinanceKlineCandle = CandlestickData<UTCTimestamp> & {
  volume: number;
  isClosed: boolean;
};

export interface BinanceKlineEvent {
  e: "kline";
  s: string;
  k: {
    s: string;
    i: string;
    t: number;
    o: string;
    h: string;
    l: string;
    c: string;
    v: string;
    x: boolean;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePositivePrice(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value)) {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseNonNegativeVolume(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value)) {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Convert a Binance Spot kline WebSocket payload into a chart candle.
 * This function is deliberately transport-free: it does not open sockets,
 * request tickets, access account data, or activate a market-data feed.
 */
export function parseBinanceKlineEvent(
  payload: unknown,
  expectedSymbol: string,
  expectedInterval?: string,
): BinanceKlineCandle | null {
  if (!/^[A-Z0-9]{5,24}$/.test(expectedSymbol) || !isRecord(payload)) {
    return null;
  }

  if (payload.e !== "kline" || payload.s !== expectedSymbol || !isRecord(payload.k)) {
    return null;
  }

  const kline = payload.k;
  if (kline.s !== expectedSymbol || typeof kline.i !== "string" || typeof kline.x !== "boolean") {
    return null;
  }
  if (expectedInterval !== undefined && kline.i !== expectedInterval) {
    return null;
  }

  if (typeof kline.t !== "number" || !Number.isSafeInteger(kline.t) || kline.t < 0) {
    return null;
  }

  const open = parsePositivePrice(kline.o);
  const high = parsePositivePrice(kline.h);
  const low = parsePositivePrice(kline.l);
  const close = parsePositivePrice(kline.c);
  const volume = parseNonNegativeVolume(kline.v);

  if (open === null || high === null || low === null || close === null || volume === null) {
    return null;
  }
  if (high < low || high < Math.max(open, close) || low > Math.min(open, close)) {
    return null;
  }

  return {
    time: Math.floor(kline.t / 1000) as UTCTimestamp,
    open,
    high,
    low,
    close,
    volume,
    isClosed: kline.x,
  };
}
