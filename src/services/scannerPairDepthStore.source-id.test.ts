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
    feedIntegrity: { sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 },
    bids: [['100', '2'], ['99', '3']], asks: [['101', '4'], ['102', '5']],
    ...overrides,
  } as SpotMarketEvent;
}

describe('ScannerDepthSnapshotStore source identity contract', () => {
  it('emits the canonical source ID accepted by pair-specific liquidity explanations', () => {
    const store = new ScannerDepthSnapshotStore();
    expect(store.publish(depth(10), identity)).toBe(true);
    expect(store.getSnapshot().snapshots[0].sourceId).toBe('binance-spot');
  });
});
