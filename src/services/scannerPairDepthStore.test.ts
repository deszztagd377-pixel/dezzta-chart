import { describe, expect, it } from 'vitest';
import { ScannerDepthSnapshotStore } from './scannerPairDepthStore';
import type { SpotMarketEvent } from './spotWebSocketClient';

const identity = {
  canonicalInstrumentId: '123e4567-e89b-42d3-a456-426614174000',
  rawSymbol: 'BTCUSDT',
  venue: 'BINANCE_SPOT',
};
function depth(sequence: number, overrides: Record<string, unknown> = {}): SpotMarketEvent {
  const receivedAtMs = typeof overrides.receivedAtMs === 'number'
    ? overrides.receivedAtMs : 1_800_000_000_000;
  return {
    type: 'depth_update', provider: 'binance_spot', symbol: 'BTCUSDT',
    snapshot: true, finalUpdateId: sequence, receivedAtMs,
    eventTimeMs: receivedAtMs - 1,
    feedIntegrity: { upstreamSessionId: 'session-1', sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 },
    bids: [['100', '2'], ['99', '3']], asks: [['101', '4'], ['102', '5']],
    ...overrides,
  } as SpotMarketEvent;
}
describe('ScannerDepthSnapshotStore', () => {
  it('rejects null and non-object boundary inputs without throwing or mutating cache', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(null as never, identity)).toBe(false);
    expect(store.publish(depth(1), null as never)).toBe(false);
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });

  it('rejects provider depth events with missing, invalid, or future event time', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(1, { eventTimeMs: undefined }), identity)).toBe(false);
    expect(store.publish(depth(1, { eventTimeMs: -1 }), identity)).toBe(false);
    expect(store.publish(depth(1, { eventTimeMs: 0 }), identity)).toBe(false);
    expect(store.publish(depth(1, { eventTimeMs: 1_800_000_000_001 }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });

  it('stores a real provider snapshot and notifies subscribers', () => {
    const store = new ScannerDepthSnapshotStore();
    let notified = 0;
    store.subscribe(() => { notified += 1; });
    expect(store.publish(depth(10), identity)).toBe(true);
    expect(store.getSnapshot().snapshots[0].bids[0]).toEqual({ price: 100, size: 2, observedSinceMs: 1_800_000_000_000 });
    expect(notified).toBe(1);
  });
  it('preserves validated upstream sequence counters and computes event ingest age', () => {
    const store = new ScannerDepthSnapshotStore();
    const receivedAtMs = 1_800_000_000_000;
    expect(store.publish(depth(10, {
      receivedAtMs,
      eventTimeMs: receivedAtMs - 125,
      feedIntegrity: { upstreamSessionId: 'session-1', sequenceGaps: 1, duplicateOrReplayFrames: 2, outOfOrderFrames: 3 },
    }), identity)).toBe(true);
    expect(store.getSnapshot().snapshots[0].feedIntegrity).toEqual({
      upstreamSessionId: 'session-1', sequenceGaps: 1, duplicateOrReplayFrames: 2, outOfOrderFrames: 3,
      ingestAgeMs: 125, receivedAtMs,
    });
  });
  it('rejects provider depth events whose event clock is ahead of Worker receive time', () => {
    const store = new ScannerDepthSnapshotStore();
    const receivedAtMs = 1_800_000_000_000;
    expect(store.publish(depth(10, {
      receivedAtMs,
      eventTimeMs: receivedAtMs + 25,
      feedIntegrity: { upstreamSessionId: 'session-1', sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 },
    }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });
  it('withholds malformed or missing feed-integrity counters without discarding valid depth', () => {
    const malformed = new ScannerDepthSnapshotStore();
    expect(malformed.publish(depth(10, {
      feedIntegrity: { sequenceGaps: -1, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 },
    }), identity)).toBe(true);
    expect(malformed.getSnapshot().snapshots[0].feedIntegrity).toBeNull();

    const missing = new ScannerDepthSnapshotStore();
    expect(missing.publish(depth(10, { feedIntegrity: undefined }), identity)).toBe(true);
    expect(missing.getSnapshot().snapshots[0].feedIntegrity).toBeNull();
  });
  it('rejects non-snapshot events, wrong symbols and malformed levels', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, { snapshot: false }), identity)).toBe(false);
    expect(store.publish(depth(10, { symbol: 'ETHUSDT' }), identity)).toBe(false);
    expect(store.publish(depth(10, { bids: [['bad', '2']] }), identity)).toBe(false);
    expect(store.publish(depth(10, { bids: [['99', '2'], ['100', '3']] }), identity)).toBe(false);
    expect(store.publish(depth(10, { bids: [['100', '2'], ['100', '3']] }), identity)).toBe(false);
    expect(store.publish(depth(10, { asks: [['102', '2'], ['101', '3']] }), identity)).toBe(false);
    expect(store.publish(depth(10, { asks: [['101', '2'], ['101', '3']] }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });
  it('rejects locked and crossed two-sided books without mutating the cache', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, { bids: [['101', '2']], asks: [['101', '3']] }), identity)).toBe(false);
    expect(store.publish(depth(10, { bids: [['102', '2']], asks: [['101', '3']] }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });

  it('rejects price-size products that overflow quote notional before caching the snapshot', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, {
      bids: [['2', '1' + '0'.repeat(308)]],
    }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });

  it('rejects provider depth levels with unexpected extra fields', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, {
      bids: [['100', '2', 'unexpected']],
    }), identity)).toBe(false);
    expect(store.publish(depth(10, {
      asks: [['101', '2', null]],
    }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });

  it('rejects exponent notation and whitespace in provider decimal levels', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, { bids: [['1e2', '2']] }), identity)).toBe(false);
    expect(store.publish(depth(10, { bids: [[' 100', '2']] }), identity)).toBe(false);
    expect(store.publish(depth(10, { asks: [['101', '2e0']] }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });

  it('accepts a valid bid-only provider snapshot without fabricating asks', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, { asks: [] }), identity)).toBe(true);
    const snapshot = store.getSnapshot().snapshots[0];
    expect(snapshot.bids).toHaveLength(2);
    expect(snapshot.asks).toHaveLength(0);
  });
  it('accepts a valid ask-only provider snapshot without fabricating bids', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, { bids: [] }), identity)).toBe(true);
    const snapshot = store.getSnapshot().snapshots[0];
    expect(snapshot.bids).toHaveLength(0);
    expect(snapshot.asks).toHaveLength(2);
  });
  it('preserves one-sided provider depth without inventing the missing side', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, { asks: [] }), identity)).toBe(true);
    const snapshot = store.getSnapshot().snapshots[0];
    expect(snapshot.bids.length).toBeGreaterThan(0);
    expect(snapshot.asks).toEqual([]);
  });
  it('rejects a provider snapshot with both sides empty', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, { bids: [], asks: [] }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });
  it('rejects duplicate and out-of-order sequence updates', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10), identity)).toBe(true);
    expect(store.publish(depth(10), identity)).toBe(false);
    expect(store.publish(depth(9), identity)).toBe(false);
    expect(store.getSnapshot().snapshots[0].sequence).toBe(10);
  });
  it('retains the newest 150 observations instead of evicting by alphabetical symbol order', () => {
    const store = new ScannerDepthSnapshotStore();
    const start = 1_800_000_000_000;

    for (let index = 0; index < 150; index += 1) {
      const rawSymbol = `COIN${String(index).padStart(3, '0')}`;
      const canonicalInstrumentId = `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
      expect(store.publish(depth(index + 1, {
        symbol: rawSymbol,
        receivedAtMs: start + index,
      }), {
        ...identity,
        canonicalInstrumentId,
        rawSymbol,
      })).toBe(true);
    }

    // This newest symbol sorts before every existing symbol. It must survive
    // the capacity trim even though an alphabetical tail slice would drop it.
    expect(store.publish(depth(1, {
      symbol: 'AAAUSDT',
      receivedAtMs: start + 150,
    }), {
      ...identity,
      canonicalInstrumentId: '00000000-0000-4000-8000-000000000151',
      rawSymbol: 'AAAUSDT',
    })).toBe(true);

    const snapshots = store.getSnapshot().snapshots;
    expect(snapshots).toHaveLength(150);
    expect(snapshots.some(item => item.symbol === 'AAAUSDT')).toBe(true);
    expect(snapshots.some(item => item.symbol === 'COIN000')).toBe(false);
    expect(snapshots.map(item => item.symbol)).toEqual(
      [...snapshots].map(item => item.symbol).sort((left, right) => left.localeCompare(right)),
    );
  });

  it('retains separate venue snapshots for the same canonical instrument', () => {
    const store = new ScannerDepthSnapshotStore();
    const secondVenue = { ...identity, venue: 'BINANCE_SPOT_SECONDARY' };
    expect(store.publish(depth(10), identity)).toBe(true);
    expect(store.publish(depth(11), secondVenue)).toBe(true);
    const snapshots = store.getSnapshot().snapshots;
    expect(snapshots).toHaveLength(2);
    expect(snapshots.map(snapshot => snapshot.venue).sort()).toEqual([
      'BINANCE_SPOT', 'BINANCE_SPOT_SECONDARY',
    ]);
  });

  it('keeps distinct instruments isolated and clears only on explicit clear', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10), identity)).toBe(true);
    expect(store.publish({ ...depth(3), symbol: 'ETHUSDT' }, {
      ...identity, canonicalInstrumentId: '123e4567-e89b-42d3-a456-426614174001', rawSymbol: 'ETHUSDT',
    })).toBe(true);
    expect(store.getSnapshot().snapshots).toHaveLength(2);
    store.clear();
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });
});


describe('observed aggregate-level presence', () => {
  it('preserves continuous price-level presence across fresh snapshots and resets after disappearance', () => {
    const store = new ScannerDepthSnapshotStore();
    const start = 1_800_000_000_000;
    expect(store.publish(depth(10, { receivedAtMs: start }), identity)).toBe(true);
    let current = store.getSnapshot().snapshots[0];
    expect(current.bids[0].observedSinceMs).toBe(start);

    expect(store.publish(depth(11, {
      receivedAtMs: start + 250,
      bids: [['100', '8'], ['99', '3']],
    }), identity)).toBe(true);
    current = store.getSnapshot().snapshots[0];
    expect(current.bids[0].size).toBe(8);
    expect(current.bids[0].observedSinceMs).toBe(start);
    expect(current.asks[0].observedSinceMs).toBe(start);

    expect(store.publish(depth(12, {
      receivedAtMs: start + 500,
      bids: [['99', '3']],
    }), identity)).toBe(true);
    expect(store.publish(depth(13, {
      receivedAtMs: start + 750,
      bids: [['100', '2'], ['99', '3']],
    }), identity)).toBe(true);
    current = store.getSnapshot().snapshots[0];
    expect(current.bids[0].observedSinceMs).toBe(start + 750);
    expect(current.bids[1].observedSinceMs).toBe(start);
  });

  it('restarts aggregate-level presence when the upstream reconnects into a new session', () => {
    const store = new ScannerDepthSnapshotStore();
    const start = 1_800_000_000_000;
    expect(store.publish(depth(10, { receivedAtMs: start }), identity)).toBe(true);
    expect(store.publish(depth(11, {
      receivedAtMs: start + 250,
      feedIntegrity: {
        upstreamSessionId: 'session-2',
        sequenceGaps: 0,
        duplicateOrReplayFrames: 0,
        outOfOrderFrames: 0,
      },
    }), identity)).toBe(true);
    const current = store.getSnapshot().snapshots[0];
    expect(current.bids[0].observedSinceMs).toBe(start + 250);
    expect(current.asks[0].observedSinceMs).toBe(start + 250);
  });

  it('restarts aggregate-level presence when cumulative sequence-gap, replay or out-of-order counters increase', () => {
    const cases = [
      { upstreamSessionId: 'session-1', sequenceGaps: 1, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 },
      { upstreamSessionId: 'session-1', sequenceGaps: 0, duplicateOrReplayFrames: 1, outOfOrderFrames: 0 },
      { upstreamSessionId: 'session-1', sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 1 },
    ];
    for (const changedCounters of cases) {
      const store = new ScannerDepthSnapshotStore();
      const start = 1_800_000_000_000;
      expect(store.publish(depth(10, { receivedAtMs: start }), identity)).toBe(true);
      expect(store.publish(depth(11, {
        receivedAtMs: start + 250,
        feedIntegrity: changedCounters,
      }), identity)).toBe(true);
      let current = store.getSnapshot().snapshots[0];
      expect(current.bids[0].observedSinceMs).toBe(start + 250);
      expect(current.asks[0].observedSinceMs).toBe(start + 250);

      expect(store.publish(depth(12, {
        receivedAtMs: start + 500,
        feedIntegrity: changedCounters,
      }), identity)).toBe(true);
      current = store.getSnapshot().snapshots[0];
      expect(current.bids[0].observedSinceMs).toBe(start + 250);
      expect(current.asks[0].observedSinceMs).toBe(start + 250);
    }
  });

  it('restarts aggregate-level presence when integrity telemetry is missing or invalid', () => {
    for (const telemetry of [
      undefined,
      { upstreamSessionId: '   ', sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 },
      { upstreamSessionId: '\t', sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 },
      { upstreamSessionId: 'session-\u0000bad', sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 },
      { upstreamSessionId: 'session-1', sequenceGaps: -1, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 },
    ]) {
      const store = new ScannerDepthSnapshotStore();
      const start = 1_800_000_000_000;
      expect(store.publish(depth(10, { receivedAtMs: start }), identity)).toBe(true);
      expect(store.publish(depth(11, {
        receivedAtMs: start + 250,
        feedIntegrity: telemetry,
      }), identity)).toBe(true);
      expect(store.getSnapshot().snapshots[0].bids[0].observedSinceMs).toBe(start + 250);
    }
  });

  it('restarts aggregate-level presence after an observation gap longer than one second', () => {
    const store = new ScannerDepthSnapshotStore();
    const start = 1_800_000_000_000;
    expect(store.publish(depth(10, { receivedAtMs: start }), identity)).toBe(true);
    expect(store.publish(depth(11, { receivedAtMs: start + 1_001 }), identity)).toBe(true);
    const current = store.getSnapshot().snapshots[0];
    expect(current.bids[0].observedSinceMs).toBe(start + 1_001);
    expect(current.asks[0].observedSinceMs).toBe(start + 1_001);
  });


  it('resets sequence and aggregate-level presence when a canonical instrument is remapped to another provider symbol', () => {
    const store = new ScannerDepthSnapshotStore();
    const start = 1_800_000_000_000;
    expect(store.publish(depth(10, { receivedAtMs: start }), identity)).toBe(true);

    const remappedIdentity = { ...identity, rawSymbol: 'ETHUSDT' };
    expect(store.publish(depth(2, {
      symbol: 'ETHUSDT',
      receivedAtMs: start + 250,
      bids: [['100', '4']],
    }), remappedIdentity)).toBe(true);

    const snapshots = store.getSnapshot().snapshots;
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].symbol).toBe('ETHUSDT');
    expect(snapshots[0].sequence).toBe(2);
    expect(snapshots[0].bids[0].observedSinceMs).toBe(start + 250);
  });


  it('rejects equal receive timestamps when provider sequence increases', () => {
    const store = new ScannerDepthSnapshotStore();
    const receivedAtMs = 1_800_000_000_100;
    expect(store.publish(depth(10, { receivedAtMs }), identity)).toBe(true);
    expect(store.publish(depth(11, { receivedAtMs }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots[0].sequence).toBe(10);
    expect(store.getSnapshot().snapshots[0].timestampMs).toBe(receivedAtMs);
  });

  it('rejects a timestamp regression even when provider sequence increases', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, { receivedAtMs: 1_800_000_000_100 }), identity)).toBe(true);
    expect(store.publish(depth(11, { receivedAtMs: 1_800_000_000_099 }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots[0].sequence).toBe(10);
  });
});

