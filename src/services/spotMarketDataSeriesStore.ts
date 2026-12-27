import { useCallback, useSyncExternalStore } from 'react';
import type { SpotMarketEvent } from './spotWebSocketClient';

export interface SpotSeriesIdentity {
  canonicalInstrumentId: string;
  rawSymbol: string;
}

export interface SpotCandle {
  openTimeMs: number;
  open: string;
  high: string;
  low: string;
  close: string;
  baseVolume: string;
}

export interface SpotTradePrint {
  tradeId: string;
  eventTimeMs: number;
  price: string;
  quantity: string;
  takerSide: 'buy' | 'sell';
}

export interface SpotSeriesSnapshot {
  identity: SpotSeriesIdentity | null;
  candles: readonly SpotCandle[];
  trades: readonly SpotTradePrint[];
  status: 'empty' | 'ready' | 'stale';
  revision: number;
}

const EMPTY_SNAPSHOT: SpotSeriesSnapshot = Object.freeze({
  identity: null,
  candles: Object.freeze([]),
  trades: Object.freeze([]),
  status: 'empty',
  revision: 0,
});

function parseAggregateTradeId(value: unknown): bigint | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? BigInt(value) : null;
  }
  if (typeof value !== "string" || value.length > 20 || !/^[1-9]\d*$/.test(value)) return null;
  try {
    const parsed = BigInt(value);
    return parsed <= 18_446_744_073_709_551_615n ? parsed : null;
  } catch {
    return null;
  }
}

function seriesKey(identity: SpotSeriesIdentity): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity.canonicalInstrumentId) ||
      !/^[A-Z0-9]{5,24}$/.test(identity.rawSymbol)) {
    throw new Error('Spot chart requires a validated canonical instrument identity.');
  }
  return identity.canonicalInstrumentId + ':' + identity.rawSymbol;
}

function toSpotCandle(event: SpotMarketEvent, identity: SpotSeriesIdentity): SpotCandle {
  if (event.type !== 'kline' || event.provider !== 'binance_spot' || event.symbol !== identity.rawSymbol ||
      !Number.isSafeInteger(event.openTimeMs) || Number(event.openTimeMs) < 0) {
    throw new Error('Spot chart rejected a candle with mismatched market identity.');
  }
  const fields = ['open', 'high', 'low', 'close', 'baseVolume'] as const;
  const values = Object.fromEntries(fields.map((field) => {
    const value = event[field];
    if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
      throw new Error('Spot chart rejected a non-numeric provider candle field.');
    }
    return [field, value];
  })) as Pick<SpotCandle, typeof fields[number]>;
  const open = Number(values.open);
  const high = Number(values.high);
  const low = Number(values.low);
  const close = Number(values.close);
  const volume = Number(values.baseVolume);
  if (high < Math.max(open, close, low) || low > Math.min(open, close, high) || volume < 0) {
    throw new Error('Spot chart rejected inconsistent provider OHLC values.');
  }
  return Object.freeze({
    openTimeMs: Number(event.openTimeMs),
    open: values.open,
    high: values.high,
    low: values.low,
    close: values.close,
    baseVolume: values.baseVolume,
  });
}

interface Entry {
  snapshot: SpotSeriesSnapshot;
  listeners: Set<() => void>;
}

export class SpotMarketDataSeriesStore {
  private readonly entries = new Map<string, Entry>();
  private revision = 0;
  private readonly listeners = new Set<() => void>();

  getRevision = (): number => this.revision;

  subscribeAll = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private entry(identity: SpotSeriesIdentity): Entry {
    const key = seriesKey(identity);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        snapshot: Object.freeze({
          identity: Object.freeze({ ...identity }),
          candles: Object.freeze([]),
          trades: Object.freeze([]),
          status: 'empty',
          revision: 0,
        }),
        listeners: new Set(),
      };
      this.entries.set(key, entry);
    }
    return entry;
  }

  getSnapshot(identity: SpotSeriesIdentity): SpotSeriesSnapshot {
    return this.entries.get(seriesKey(identity))?.snapshot ?? EMPTY_SNAPSHOT;
  }

  subscribe(identity: SpotSeriesIdentity, listener: () => void): () => void {
    const entry = this.entry(identity);
    entry.listeners.add(listener);
    return () => { entry.listeners.delete(listener); };
  }

  publishSnapshot(identity: SpotSeriesIdentity, events: readonly SpotMarketEvent[]): void {
    if (!Array.isArray(events) || events.length < 1 || events.length > 500) {
      throw new Error('Spot chart snapshot must contain between 1 and 500 real provider candles.');
    }
    const candles = events.map((event) => toSpotCandle(event, identity));
    for (let index = 1; index < candles.length; index += 1) {
      if (candles[index].openTimeMs <= candles[index - 1].openTimeMs) {
        throw new Error('Spot chart snapshot must be strictly chronological.');
      }
    }
    const entry = this.entry(identity);
    entry.snapshot = Object.freeze({
      identity: Object.freeze({ ...identity }),
      candles: Object.freeze(candles),
      // Refreshing HTTP candle history must not erase the live aggTrade tape.
      trades: entry.snapshot.trades,
      status: 'ready',
      revision: entry.snapshot.revision + 1,
    });
    this.emit(entry);
  }

  publishUpdate(identity: SpotSeriesIdentity, event: SpotMarketEvent): void {
    const candle = toSpotCandle(event, identity);
    const entry = this.entry(identity);
    const current = entry.snapshot.candles;
    const next = [...current];
    const index = next.findIndex((item) => item.openTimeMs === candle.openTimeMs);
    if (index >= 0) next[index] = candle;
    else {
      if (next.length > 0 && candle.openTimeMs < next[next.length - 1].openTimeMs) return;
      next.push(candle);
    }
    if (next.length > 500) next.shift();
    entry.snapshot = Object.freeze({
      identity: Object.freeze({ ...identity }),
      candles: Object.freeze(next),
      trades: entry.snapshot.trades,
      status: next.length ? 'ready' : 'empty',
      revision: entry.snapshot.revision + 1,
    });
    this.emit(entry);
  }

  publishTrade(identity: SpotSeriesIdentity, event: SpotMarketEvent): boolean {
    seriesKey(identity);
    const tradeId = parseAggregateTradeId(event.tradeId);
    if (event.type !== 'trade' || event.provider !== 'binance_spot' ||
        event.symbol !== identity.rawSymbol || event.aggregate !== true ||
        tradeId === null ||
        !Number.isSafeInteger(event.eventTimeMs) || Number(event.eventTimeMs) <= 0 ||
        !Number.isSafeInteger(event.receivedAtMs) || Number(event.receivedAtMs) < Number(event.eventTimeMs) ||
        !['buy', 'sell'].includes(String(event.takerSide)) ||
        typeof event.price !== 'string' || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(event.price) ||
        !/[1-9]/.test(event.price) ||
        typeof event.quantity !== 'string' || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(event.quantity) ||
        !/[1-9]/.test(event.quantity)) return false;
    const entry = this.entry(identity);
    const previous = entry.snapshot.trades[entry.snapshot.trades.length - 1];
    if (previous && tradeId <= BigInt(previous.tradeId)) return false;
    if (previous && Number(event.eventTimeMs) < previous.eventTimeMs) return false;
    const trade = Object.freeze({
      tradeId: tradeId.toString(),
      eventTimeMs: Number(event.eventTimeMs),
      price: event.price,
      quantity: event.quantity,
      takerSide: event.takerSide as 'buy' | 'sell',
    });
    const trades = [...entry.snapshot.trades, trade];
    if (trades.length > 5_000) trades.splice(0, trades.length - 5_000);
    entry.snapshot = Object.freeze({
      ...entry.snapshot,
      trades: Object.freeze(trades),
      // A validated aggTrade is itself live provider data. Re-arm stale status
      // on the first accepted event after reconnect, even before the next kline.
      status: entry.snapshot.candles.length || trades.length ? 'ready' : 'empty',
      revision: entry.snapshot.revision + 1,
    });
    this.emit(entry);
    return true;
  }

  markStale(identity: SpotSeriesIdentity): void {
    const entry = this.entries.get(seriesKey(identity));
    if (!entry || entry.snapshot.status === 'stale' ||
        (entry.snapshot.candles.length === 0 && entry.snapshot.trades.length === 0)) return;
    // Retain and stale either provider-backed candle history or aggTrade-only
    // sessions; an empty candle history must not hide an observed live tape.
    entry.snapshot = Object.freeze({ ...entry.snapshot, status: 'stale', revision: entry.snapshot.revision + 1 });
    this.emit(entry);
  }

  private emit(entry: Entry): void {
    this.revision += 1;
    for (const listener of [...entry.listeners]) {
      try { listener(); } catch { /* One chart observer cannot block another. */ }
    }
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* One scanner observer cannot block another. */ }
    }
  }
}

export const spotMarketDataSeriesStore = new SpotMarketDataSeriesStore();

export function useSpotMarketDataSeriesSnapshot(identity: SpotSeriesIdentity): SpotSeriesSnapshot {
  const key = seriesKey(identity);
  const subscribe = useCallback((listener: () => void) =>
    spotMarketDataSeriesStore.subscribe(identity, listener), [key]);
  const getSnapshot = useCallback(() => spotMarketDataSeriesStore.getSnapshot(identity), [key]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}


/** Re-render aggregate views when any pair's provider-backed series changes. */
export function useSpotMarketDataSeriesRevision(): number {
  return useSyncExternalStore(
    spotMarketDataSeriesStore.subscribeAll,
    spotMarketDataSeriesStore.getRevision,
    spotMarketDataSeriesStore.getRevision,
  );
}
