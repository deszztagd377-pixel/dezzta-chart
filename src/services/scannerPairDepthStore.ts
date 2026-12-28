import { useSyncExternalStore } from 'react';
import type { SpotMarketEvent } from './spotWebSocketClient';
import type { OrderBookSnapshot } from './scannerPairOrderBook';

export interface ScannerDepthIdentity {
  canonicalInstrumentId: string;
  rawSymbol: string;
  venue: string;
}
export interface ScannerDepthCache {
  revision: number;
  snapshots: readonly OrderBookSnapshot[];
}
const EMPTY: ScannerDepthCache = Object.freeze({ revision: 0, snapshots: Object.freeze([]) });
// Binance depth is normally emitted at 100 ms cadence. A gap longer than this
// means continuous level presence was not observed and its timer must restart.
const MAX_CONTIGUOUS_PRESENCE_GAP_MS = 1_000;

function parseLevels(value: unknown, side: 'bid' | 'ask'): Array<{ price: number; size: number }> | null {
  if (!Array.isArray(value) || value.length > 50) return null;
  const levels: Array<{ price: number; size: number }> = [];
  let previousPrice = side === 'bid' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  for (const row of value) {
    if (!Array.isArray(row) || row.length !== 2) return null;
    const decimal = (value: unknown): number => typeof value === 'string' &&
      /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
    const price = decimal(row[0]);
    const size = decimal(row[1]);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(size) || size <= 0 ||
        !Number.isFinite(price * size) || price * size <= 0 ||
        (side === 'bid' ? price >= previousPrice : price <= previousPrice)) return null;
    levels.push({ price, size });
    previousPrice = price;
  }
  return levels;
}

export class ScannerDepthSnapshotStore {
  private cache: ScannerDepthCache = EMPTY;
  private listeners = new Set<() => void>();

  getSnapshot = (): ScannerDepthCache => this.cache;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  publish(event: SpotMarketEvent, identity: ScannerDepthIdentity): boolean {
    if (!event || typeof event !== 'object' || !identity || typeof identity !== 'object' ||
        event.type !== 'depth_update' || event.provider !== 'binance_spot' ||
        event.symbol !== identity.rawSymbol || !/^[A-Z0-9]{5,24}$/.test(identity.rawSymbol) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity.canonicalInstrumentId) ||
        typeof identity.venue !== 'string' || !identity.venue.trim() ||
        (event as Record<string, unknown>).snapshot !== true) return false;

    const value = event as Record<string, unknown>;
    const sequence = value.finalUpdateId;
    const timestampMs = value.receivedAtMs;
    const eventTimeMs = value.eventTimeMs;
    const telemetry = value.feedIntegrity;
    const telemetryRecord = typeof telemetry === 'object' && telemetry !== null && !Array.isArray(telemetry)
      ? telemetry as Record<string, unknown> : null;
    const upstreamSessionId = telemetryRecord?.upstreamSessionId;
    const feedIntegrity = telemetryRecord !== null &&
      typeof upstreamSessionId === 'string' &&
      upstreamSessionId.trim().length > 0 &&
      upstreamSessionId.length <= 128 &&
      !/[\u0000-\u001f\u007f]/.test(upstreamSessionId) &&
      Number.isSafeInteger(telemetryRecord.sequenceGaps) && Number(telemetryRecord.sequenceGaps) >= 0 &&
      Number.isSafeInteger(telemetryRecord.duplicateOrReplayFrames) && Number(telemetryRecord.duplicateOrReplayFrames) >= 0 &&
      Number.isSafeInteger(telemetryRecord.outOfOrderFrames) && Number(telemetryRecord.outOfOrderFrames) >= 0 &&
      typeof eventTimeMs === 'number' && Number.isSafeInteger(eventTimeMs) && eventTimeMs > 0
      ? Object.freeze({
          upstreamSessionId: upstreamSessionId,
          sequenceGaps: Number(telemetryRecord.sequenceGaps),
          duplicateOrReplayFrames: Number(telemetryRecord.duplicateOrReplayFrames),
          outOfOrderFrames: Number(telemetryRecord.outOfOrderFrames),
          ingestAgeMs: Number(timestampMs) >= eventTimeMs ? Number(timestampMs) - eventTimeMs : null,
          receivedAtMs: Number(timestampMs),
        })
      : null;
    if (typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence < 0 ||
        typeof timestampMs !== 'number' || !Number.isSafeInteger(timestampMs) || timestampMs <= 0 ||
        typeof eventTimeMs !== 'number' || !Number.isSafeInteger(eventTimeMs) ||
        eventTimeMs <= 0 || eventTimeMs > timestampMs) return false;
    // A provider may publish a temporarily one-sided book; only a fully empty book is rejected below.
    const bids = parseLevels(value.bids, 'bid');
    const asks = parseLevels(value.asks, 'ask');
    if (!bids || !asks || (!bids.length && !asks.length)) return false;
    // A locked or crossed two-sided book is invalid provider state; do not cache it
    // or allow it to seed aggregate-level presence and liquidity-change analysis.
    if (bids.length && asks.length && bids[0].price >= asks[0].price) return false;

    // Carry sequence continuity and observed-level presence only when the full
    // provider identity is unchanged. A remapped symbol/venue must start a new
    // observation window even if its canonical instrument ID is reused.
    const existing = this.cache.snapshots.find(item =>
      item.canonicalInstrumentId === identity.canonicalInstrumentId.toLowerCase() &&
      item.symbol === identity.rawSymbol &&
      item.venue === identity.venue,
    );
    if (existing && (Number(sequence) <= existing.sequence || Number(timestampMs) <= existing.timestampMs)) return false;
    // Feed-integrity counters are cumulative within an upstream session. Carry
    // an observation window only when every counter is valid and unchanged
    // from the preceding snapshot; any newly observed anomaly resets it.
    const integrityCountersUnchanged = Boolean(
      existing?.feedIntegrity && feedIntegrity &&
      existing.feedIntegrity.upstreamSessionId === feedIntegrity.upstreamSessionId &&
      existing.feedIntegrity.sequenceGaps === feedIntegrity.sequenceGaps &&
      existing.feedIntegrity.duplicateOrReplayFrames === feedIntegrity.duplicateOrReplayFrames &&
      existing.feedIntegrity.outOfOrderFrames === feedIntegrity.outOfOrderFrames,
    );
    const observationGapMs = Number(timestampMs) - Number(existing?.timestampMs ?? timestampMs);
    const continuousObservation = Boolean(
      existing && integrityCountersUnchanged &&
      observationGapMs >= 0 && observationGapMs <= MAX_CONTIGUOUS_PRESENCE_GAP_MS,
    );
    const preservePresence = (
      levels: Array<{ price: number; size: number }>,
      previous: readonly { price: number; size: number; observedSinceMs?: number }[] | undefined,
    ) => {
      const previousByPrice = new Map((previous ?? []).map(level => [level.price, level]));
      return levels.map(level => {
        const old = previousByPrice.get(level.price);
        const observedSinceMs = continuousObservation && old &&
          Number.isSafeInteger(old.observedSinceMs) &&
          (old.observedSinceMs as number) <= Number(timestampMs)
          ? old.observedSinceMs as number : Number(timestampMs);
        return Object.freeze({ ...level, observedSinceMs });
      });
    };
    const snapshot: OrderBookSnapshot = Object.freeze({
      canonicalInstrumentId: identity.canonicalInstrumentId.toLowerCase(),
      symbol: identity.rawSymbol,
      // Keep the source ID aligned with the scanner explanation contract.
      sourceId: 'binance-spot',
      venue: identity.venue,
      sequence: Number(sequence),
      timestampMs: Number(timestampMs),
      feedIntegrity,
      bids: Object.freeze(preservePresence(bids, existing?.bids)),
      asks: Object.freeze(preservePresence(asks, existing?.asks)),
    });
    // Keep one current mapping per canonical instrument and venue. A symbol
    // remap on the same venue replaces its prior snapshot, while another
    // venue remains independently observable.
    const snapshots = this.cache.snapshots.filter(item =>
      item.canonicalInstrumentId !== snapshot.canonicalInstrumentId ||
      item.venue !== snapshot.venue,
    );
    snapshots.push(snapshot);
    // Capacity is a recency bound, not an alphabetical-symbol bound. Trim the
    // oldest observations first, then sort the retained rows for stable UI order.
    if (snapshots.length > 150) {
      snapshots.sort((left, right) =>
        right.timestampMs - left.timestampMs ||
        left.canonicalInstrumentId.localeCompare(right.canonicalInstrumentId),
      );
      snapshots.length = 150;
    }
    snapshots.sort((left, right) =>
      left.symbol.localeCompare(right.symbol) ||
      left.canonicalInstrumentId.localeCompare(right.canonicalInstrumentId),
    );
    this.cache = Object.freeze({ revision: this.cache.revision + 1, snapshots: Object.freeze(snapshots) });
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* Isolate observers. */ }
    }
    return true;
  }

  clear(): void {
    if (!this.cache.snapshots.length) return;
    this.cache = Object.freeze({ revision: this.cache.revision + 1, snapshots: Object.freeze([]) });
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* Isolate observers. */ }
    }
  }
}

export const scannerDepthSnapshotStore = new ScannerDepthSnapshotStore();
export function useScannerDepthSnapshotCache(): ScannerDepthCache {
  return useSyncExternalStore(
    scannerDepthSnapshotStore.subscribe,
    scannerDepthSnapshotStore.getSnapshot,
    scannerDepthSnapshotStore.getSnapshot,
  );
}
