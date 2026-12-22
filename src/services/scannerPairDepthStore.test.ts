import { describe, expect, it } from 'vitest';
import { ScannerDepthSnapshotStore } from './scannerPairDepthStore';
import type { SpotMarketEvent } from './spotWebSocketClient';

const identity = {
  canonicalInstrumentId: '123e4567-e89b-42d3-a456-426614174000',
  rawSymbol: 'BTCUSDT',
  venue: 'BINANCE_SPOT',
};
function depth(sequence: number, overrides: Record<string, unknown> = {}): SpotMarketEvent {
  return {
    type: 'depth_update', provider: 'binance_spot', symbol: 'BTCUSDT',
    snapshot: true, finalUpdateId: sequence, receivedAtMs: 1_800_000_000_000,
    bids: [['100', '2'], ['99', '3']], asks: [['101', '4'], ['102', '5']],
    ...overrides,
  } as SpotMarketEvent;
}
describe('ScannerDepthSnapshotStore', () => {
  it('stores a real provider snapshot and notifies subscribers', () => {
    const store = new ScannerDepthSnapshotStore();
    let notified = 0;
    store.subscribe(() => { notified += 1; });
    expect(store.publish(depth(10), identity)).toBe(true);
    expect(store.getSnapshot().snapshots[0].bids[0]).toEqual({ price: 100, size: 2 });
    expect(notified).toBe(1);
  });
  it('rejects non-snapshot events, wrong symbols and malformed levels', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10, { snapshot: false }), identity)).toBe(false);
    expect(store.publish(depth(10, { symbol: 'ETHUSDT' }), identity)).toBe(false);
    expect(store.publish(depth(10, { bids: [['bad', '2']] }), identity)).toBe(false);
    expect(store.getSnapshot().snapshots).toHaveLength(0);
  });
  it('rejects duplicate and out-of-order sequence updates', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10), identity)).toBe(true);
    expect(store.publish(depth(10), identity)).toBe(false);
    expect(store.publish(depth(9), identity)).toBe(false);
    expect(store.getSnapshot().snapshots[0].sequence).toBe(10);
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
