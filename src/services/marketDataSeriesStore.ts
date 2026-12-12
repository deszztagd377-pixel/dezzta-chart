import type { ChartData } from '../types';
import {
  getMarketSeriesIdentityKey,
  MAX_MARKET_DATA_BARS_PER_SERIES,
  validateMarketDataBars,
  validateMarketSeriesIdentity,
  type MarketDataSnapshot,
  type MarketDataStatus,
  type MarketSeriesIdentity,
} from './marketDataStore';

interface SeriesEntry {
  snapshot: MarketDataSnapshot;
  listeners: Set<() => void>;
}

const EMPTY_UNREGISTERED_SERIES_SNAPSHOT: MarketDataSnapshot = Object.freeze({
  identity: null,
  status: 'loading',
  source: 'none',
  bars: Object.freeze([]),
  detail: 'The series has not been registered by a subscriber yet.',
  revision: 0,
  lastChange: Object.freeze({ type: 'snapshot' }),
});

export interface PublishSeriesSnapshotInput {
  identity: MarketSeriesIdentity;
  status: MarketDataStatus;
  bars?: readonly ChartData[];
  source?: 'backend' | 'cache';
  detail?: string | null;
}

/**
 * Keyed immutable snapshot store for independent chart panels.
 *
 * This store is deliberately transport-agnostic: it does not open sockets,
 * acquire provider subscriptions, or imply upstream provider demand. A future
 * supervisor can publish validated per-series events here without allowing
 * one chart's selection or cleanup to overwrite another chart's snapshot.
 */
export class MarketDataSeriesStore {
  private readonly entries = new Map<string, SeriesEntry>();

  private readonly maxSeriesEntries: number;

  private readonly maxBarsPerSeries: number;

  constructor(maxSeriesEntries = 32, maxBarsPerSeries = MAX_MARKET_DATA_BARS_PER_SERIES) {
    if (!Number.isSafeInteger(maxSeriesEntries) || maxSeriesEntries < 1) {
      throw new Error('Market-data series store capacity must be a positive safe integer.');
    }
    if (
      !Number.isSafeInteger(maxBarsPerSeries) ||
      maxBarsPerSeries < 1 ||
      maxBarsPerSeries > MAX_MARKET_DATA_BARS_PER_SERIES
    ) {
      throw new Error(`Per-series bar capacity must be between 1 and ${MAX_MARKET_DATA_BARS_PER_SERIES}.`);
    }
    this.maxSeriesEntries = maxSeriesEntries;
    this.maxBarsPerSeries = maxBarsPerSeries;
  }

  private getEntry(identity: MarketSeriesIdentity): SeriesEntry {
    validateMarketSeriesIdentity(identity);
    const key = getMarketSeriesIdentityKey(identity);
    let entry = this.entries.get(key);
    if (entry) {
      // Map insertion order is the deterministic least-recently-used order.
      this.entries.delete(key);
      this.entries.set(key, entry);
      return entry;
    }

    if (this.entries.size >= this.maxSeriesEntries) {
      const evictable = [...this.entries.entries()].find(([, candidate]) => candidate.listeners.size === 0);
      if (!evictable) {
        throw new Error('Market-data series store capacity is exhausted by active chart subscribers.');
      }
      this.entries.delete(evictable[0]);
    }

    if (!entry) {
      const frozenIdentity = Object.freeze({ ...identity });
      const snapshot: MarketDataSnapshot = Object.freeze({
        identity: frozenIdentity,
        status: 'loading',
        source: 'none',
        bars: Object.freeze([]),
        detail: 'No snapshot has been published for this series.',
        revision: 0,
        lastChange: Object.freeze({ type: 'snapshot' }),
      });
      entry = { snapshot, listeners: new Set() };
      this.entries.set(key, entry);
    }
    return entry;
  }

  getSnapshot(identity: MarketSeriesIdentity): MarketDataSnapshot {
    return this.getEntry(identity).snapshot;
  }

  /**
   * Pure read for React useSyncExternalStore. Unlike getSnapshot(), this does
   * not create an entry or change LRU order during React render/consistency checks.
   * subscribe() registers the entry after commit; React then rechecks the snapshot.
   */
  peekSnapshot(identity: MarketSeriesIdentity): MarketDataSnapshot {
    validateMarketSeriesIdentity(identity);
    return this.entries.get(getMarketSeriesIdentityKey(identity))?.snapshot
      ?? EMPTY_UNREGISTERED_SERIES_SNAPSHOT;
  }

  subscribe(identity: MarketSeriesIdentity, listener: () => void): () => void {
    const entry = this.getEntry(identity);
    entry.listeners.add(listener);
    let subscribed = true;
    return () => {
      if (!subscribed) return;
      subscribed = false;
      entry.listeners.delete(listener);
    };
  }

  publishSnapshot(input: PublishSeriesSnapshotInput): void {
    validateMarketSeriesIdentity(input.identity);
    const bars = input.bars ?? [];
    const backendState = input.status === 'ready' || input.status === 'degraded';

    if (backendState && bars.length === 0) {
      throw new Error('Backend market data cannot be ready without validated bars.');
    }
    if (bars.length > this.maxBarsPerSeries) {
      throw new Error(`Market-data snapshot exceeds the ${this.maxBarsPerSeries}-bar per-series retention limit.`);
    }
    if (!backendState && bars.length > 0) {
      throw new Error('Non-ready market-data states cannot publish indicator bars.');
    }
    if (backendState) validateMarketDataBars(bars);
    if (input.source === 'cache' && (input.status !== 'degraded' || bars.length === 0)) {
      throw new Error('Local SQLite cache snapshots must be non-empty and marked degraded.');
    }
    if (input.source === 'backend' && !backendState) {
      throw new Error('Backend market-data source requires ready or degraded validated bars.');
    }

    // Validate first: a rejected publication must not evict a valid cached series.
    const entry = this.getEntry(input.identity);
    const immutableBars = Object.freeze(
      bars.map((bar) => Object.freeze({ ...bar })),
    );
    entry.snapshot = Object.freeze({
      identity: Object.freeze({ ...input.identity }),
      status: input.status,
      source: input.source ?? (backendState ? 'backend' : input.status === 'demo' ? 'demo' : 'none'),
      bars: immutableBars,
      detail: input.detail ?? null,
      revision: entry.snapshot.revision + 1,
      lastChange: Object.freeze({ type: 'snapshot' }),
    });
    this.emit(entry);
  }

  publishUpdate(input: { identity: MarketSeriesIdentity; bar: ChartData }): void {
    validateMarketSeriesIdentity(input.identity);
    validateMarketDataBars([input.bar]);
    const key = getMarketSeriesIdentityKey(input.identity);
    const entry = this.entries.get(key);
    if (!entry) {
      throw new Error('Incremental updates require an active backend snapshot for this series.');
    }
    const current = entry.snapshot;
    if (
      current.source !== 'backend' ||
      (current.status !== 'ready' && current.status !== 'degraded')
    ) {
      throw new Error('Incremental updates require an active backend snapshot for this series.');
    }

    this.entries.delete(key);
    this.entries.set(key, entry);
    const nextBars = [...current.bars];
    let low = 0;
    let high = nextBars.length;
    while (low < high) {
      const middle = low + Math.floor((high - low) / 2);
      if (nextBars[middle].timestamp < input.bar.timestamp) low = middle + 1;
      else high = middle;
    }

    const isReplacement = low < nextBars.length &&
      nextBars[low].timestamp === input.bar.timestamp;
    const immutableBar = Object.freeze({ ...input.bar });
    if (isReplacement) {
      nextBars[low] = immutableBar;
    } else {
      if (nextBars.length >= this.maxBarsPerSeries && low === 0) {
        throw new Error('Market-data update is older than the retained per-series bar window.');
      }
      nextBars.splice(low, 0, immutableBar);
      if (nextBars.length > this.maxBarsPerSeries) nextBars.shift();
    }
    validateMarketDataBars(nextBars);

    entry.snapshot = Object.freeze({
      ...current,
      // Existing bars are already frozen; reuse their object references.
      bars: Object.freeze(nextBars),
      revision: current.revision + 1,
      lastChange: Object.freeze({
        type: 'update',
        bar: immutableBar,
      }),
    });
    this.emit(entry);
  }

  reset(identity: MarketSeriesIdentity, status: MarketDataStatus, detail: string | null): void {
    this.publishSnapshot({ identity, status, bars: [], detail });
  }

  hasSeries(identity: MarketSeriesIdentity): boolean {
    validateMarketSeriesIdentity(identity);
    return this.entries.has(getMarketSeriesIdentityKey(identity));
  }

  getSeriesCount(): number {
    return this.entries.size;
  }

  getCapacity(): number {
    return this.maxSeriesEntries;
  }

  getBarCapacity(): number {
    return this.maxBarsPerSeries;
  }

  getSubscriberCount(identity: MarketSeriesIdentity): number {
    return this.getEntry(identity).listeners.size;
  }

  private emit(entry: SeriesEntry): void {
    for (const listener of [...entry.listeners]) {
      try {
        listener();
      } catch {
        // One chart observer must not prevent other panels receiving updates.
      }
    }
  }
}

/** Shared keyed store; legacy single-chart consumers remain on marketDataStore until migrated. */
export const marketDataSeriesStore = new MarketDataSeriesStore();
