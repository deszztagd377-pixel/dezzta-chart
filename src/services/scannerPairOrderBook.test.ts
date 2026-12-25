import { describe, expect, it } from 'vitest';
import { analyzeOrderBookSnapshot, describeOrderBookSnapshot, type OrderBookSnapshot } from './scannerPairOrderBook';

const ID = '123e4567-e89b-12d3-a456-426614174000';
const NOW = 1_800_000_000_000;
const options = { nowMs: NOW, maxSnapshotAgeMs: 5_000, maxFutureSkewMs: 250, maxLevelsPerSide: 20 };

function snapshot(overrides: Partial<OrderBookSnapshot> = {}): OrderBookSnapshot {
  return {
    canonicalInstrumentId: ID,
    symbol: 'ES',
    sourceId: 'feed-a',
    venue: 'CME',
    sequence: 10,
    timestampMs: NOW - 100,
    bids: [{ price: 99, size: 2 }, { price: 98, size: 3 }],
    asks: [{ price: 101, size: 1 }, { price: 102, size: 4 }],
    ...overrides,
  };
}

describe('analyzeOrderBookSnapshot', () => {
  it('computes spread, displayed-size depth, imbalance and top-level concentration', () => {
    const result = analyzeOrderBookSnapshot(snapshot(), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spread).toBe(2);
    expect(result.spreadBps).toBeCloseTo((2 / 100) * 10_000);
    expect(result.bidDepth).toBe(5);
    expect(result.askDepth).toBe(5);
    expect(result.depthImbalance).toBeCloseTo((result.bidDepth - result.askDepth) / result.totalDepth);
    expect(result.bidTopLevelConcentration).toBeCloseTo(2 / result.bidDepth);
    expect(result.largestBidLevel).toMatchObject({ price: 98, size: 3, quoteNotional: 294 });
    expect(result.largestAskLevel).toMatchObject({ price: 102, size: 4, quoteNotional: 408 });
  });

  it('ranks the largest visible quote-notional level and reports distance and observed duration', () => {
    const result = analyzeOrderBookSnapshot(snapshot({
      bids: [
        { price: 99.8, size: 2, observedSinceMs: NOW - 1_500 },
        { price: 99.5, size: 10, observedSinceMs: NOW - 2_500 },
      ],
      asks: [
        { price: 100.2, size: 3, observedSinceMs: NOW - 500 },
        { price: 100.5, size: 12, observedSinceMs: NOW - 3_000 },
      ],
    }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.largestBidLevel).toMatchObject({ price: 99.5, size: 10, quoteNotional: 995, observedDurationMs: 2_400 });
    expect(result.largestAskLevel).toMatchObject({ price: 100.5, size: 12, quoteNotional: 1_206, observedDurationMs: 2_900 });
    expect(result.largestBidLevel?.distancePct).toBeCloseTo(0.5);
    expect(result.largestAskLevel?.distancePct).toBeCloseTo(0.5);
  });

  it('withholds midpoint distance for one-sided visible levels', () => {
    const result = analyzeOrderBookSnapshot(snapshot({ asks: [] }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.largestBidLevel?.quoteNotional).toBe(294);
    expect(result.largestBidLevel?.distancePct).toBeNull();
  });

  it('rejects quote-notional overflow instead of displaying infinity', () => {
    expect(analyzeOrderBookSnapshot(snapshot({ bids: [{ price: Number.MAX_VALUE, size: 2 }], asks: [] }), options))
      .toEqual({ ok: false, reason: 'numeric_overflow' });
  });

  it('rejects malformed identity, source metadata and sequence', () => {
    expect(analyzeOrderBookSnapshot(snapshot({ canonicalInstrumentId: 'bad' }), options)).toEqual({ ok: false, reason: 'invalid_identity' });
    expect(analyzeOrderBookSnapshot(snapshot({ sourceId: ' ' }), options)).toEqual({ ok: false, reason: 'invalid_source' });
    expect(analyzeOrderBookSnapshot(snapshot({ sequence: Number.MAX_SAFE_INTEGER + 1 }), options)).toEqual({ ok: false, reason: 'invalid_sequence' });
  });

  it('classifies invalid analysis options separately from bad snapshot timestamps', () => {
    expect(analyzeOrderBookSnapshot(snapshot(), { ...options, maxLevelsPerSide: 0 })).toEqual({
      ok: false,
      reason: 'invalid_options',
    });
    expect(analyzeOrderBookSnapshot(snapshot({ timestampMs: Number.NaN }), options)).toEqual({
      ok: false,
      reason: 'invalid_timestamp',
    });
  });

  it('rejects stale and excessively future snapshots', () => {
    expect(analyzeOrderBookSnapshot(snapshot({ timestampMs: NOW - 5_001 }), options)).toEqual({ ok: false, reason: 'stale_snapshot' });
    expect(analyzeOrderBookSnapshot(snapshot({ timestampMs: NOW + 251 }), options)).toEqual({ ok: false, reason: 'future_snapshot' });
  });

  it('rejects unsorted, duplicate, zero, negative and non-finite levels', () => {
    expect(analyzeOrderBookSnapshot(snapshot({ bids: [{ price: 98, size: 1 }, { price: 99, size: 1 }] }), options)).toEqual({ ok: false, reason: 'invalid_levels' });
    expect(analyzeOrderBookSnapshot(snapshot({ asks: [{ price: 101, size: 1 }, { price: 101, size: 2 }] }), options)).toEqual({ ok: false, reason: 'invalid_levels' });
    expect(analyzeOrderBookSnapshot(snapshot({ bids: [{ price: 99, size: 0 }] }), options)).toEqual({ ok: false, reason: 'invalid_levels' });
    expect(analyzeOrderBookSnapshot(snapshot({ asks: [{ price: Number.NaN, size: 1 }] }), options)).toEqual({ ok: false, reason: 'invalid_levels' });
  });

  it('rejects crossed books and books with no visible levels', () => {
    expect(analyzeOrderBookSnapshot(snapshot({ bids: [{ price: 102, size: 1 }], asks: [{ price: 101, size: 1 }] }), options)).toEqual({ ok: false, reason: 'crossed_book' });
    expect(analyzeOrderBookSnapshot(snapshot({ bids: [], asks: [] }), options)).toEqual({ ok: false, reason: 'empty_book' });
  });

  it('supports a one-sided book without inventing a spread or hiding available-side presence', () => {
    const result = analyzeOrderBookSnapshot(snapshot({
      bids: [{ price: 99, size: 2, observedSinceMs: NOW - 200 }],
      asks: [],
    }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spread).toBeNull();
    expect(result.spreadBps).toBeNull();
    expect(result.depthImbalance).toBeNull();
    expect(result.askDepth).toBe(0);
    expect(result.askTopLevelConcentration).toBe(0);
    expect(result.maxBidLevelPresenceMs).toBe(100);
    expect(result.maxAskLevelPresenceMs).toBeNull();
  });

  it('enforces configured level caps and guards aggregate quantity overflow', () => {
    expect(analyzeOrderBookSnapshot(snapshot({ bids: Array.from({ length: 21 }, (_, i) => ({ price: 100 - i, size: 1 })) }), options)).toEqual({ ok: false, reason: 'invalid_levels' });
    expect(analyzeOrderBookSnapshot(snapshot({ bids: [{ price: 99, size: Number.MAX_VALUE }, { price: 98, size: Number.MAX_VALUE }] }), options)).toEqual({ ok: false, reason: 'numeric_overflow' });
  });

  it('keeps spread basis points finite for very large prices and rejects aggregate quantity overflow', () => {
    const largePrice = analyzeOrderBookSnapshot(snapshot({
      bids: [{ price: 1.6e308, size: 1e-308 }],
      asks: [{ price: 1.7e308, size: 1e-308 }],
    }), options);
    expect(largePrice.ok).toBe(true);
    if (largePrice.ok) expect(Number.isFinite(largePrice.spreadBps)).toBe(true);

    const overflow = analyzeOrderBookSnapshot(snapshot({
      bids: [{ price: 99, size: Number.MAX_VALUE }, { price: 98, size: Number.MAX_VALUE }],
      asks: [],
    }), options);
    expect(overflow).toEqual({ ok: false, reason: 'numeric_overflow' });
  });

  it('normalizes identity and trims display metadata', () => {
    const result = analyzeOrderBookSnapshot(snapshot({ canonicalInstrumentId: ID.toUpperCase(), symbol: ' ES ', sourceId: ' feed-a ' }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.canonicalInstrumentId).toBe(ID);
    expect(result.symbol).toBe('ES');
    expect(result.sourceId).toBe('feed-a');
  });
});


describe('describeOrderBookSnapshot', () => {
  it('explains each pair using its observed bid/ask imbalance and spread', () => {
    const balanced = analyzeOrderBookSnapshot(snapshot(), options);
    expect(balanced.ok).toBe(true);
    expect(describeOrderBookSnapshot(balanced)).toContain('relatif seimbang');
    expect(describeOrderBookSnapshot(balanced)).toContain('200.000 bps');

    const bidHeavy = analyzeOrderBookSnapshot(snapshot({
      bids: [{ price: 99, size: 9 }, { price: 98, size: 1 }],
      asks: [{ price: 101, size: 1 }],
    }), options);
    expect(bidHeavy.ok).toBe(true);
    expect(describeOrderBookSnapshot(bidHeavy)).toContain('Displayed bid lebih tebal');
    expect(describeOrderBookSnapshot(bidHeavy)).not.toBe(describeOrderBookSnapshot(balanced));
  });

  it('distinguishes near-midpoint bid depth from outer ask depth for each pair', () => {
    const result = analyzeOrderBookSnapshot(snapshot({
      bids: [{ price: 99.8, size: 9 }, { price: 95, size: 1 }],
      asks: [{ price: 100.2, size: 1 }, { price: 105, size: 30 }],
    }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const explanation = describeOrderBookSnapshot(result);
    expect(explanation).toContain('ES @ CME');
    expect(explanation).toContain('Struktur depth berlawanan');
    expect(explanation).toContain('band 0.5%');
    expect(explanation).toContain('band 10%');
  });

  it('keeps one-sided depth explicit and does not fabricate a distance profile', () => {
    const result = analyzeOrderBookSnapshot(snapshot({ asks: [] }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const explanation = describeOrderBookSnapshot(result);
    expect(explanation).toContain('Spread dua sisi tidak tersedia');
    expect(explanation).toContain('Profil jarak tidak tersedia');
  });

  it('labels one-sided displayed depth as incomplete and preserves per-side presence', () => {
    const result = analyzeOrderBookSnapshot(snapshot({
      bids: [{ price: 99, size: 2, observedSinceMs: NOW - 300 }],
      asks: [],
    }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const explanation = describeOrderBookSnapshot(result);
    expect(explanation).toContain('Imbalance dua sisi belum dapat dihitung');
    expect(explanation).toContain('bid 0.2s');
    expect(explanation).toContain('ask belum cukup riwayat');
    expect(explanation).toContain('Level agregat terbesar yang terlihat');
    expect(explanation).toContain('quote notional');
  });

  it('labels large visible quote liquidity using the observed notional thresholds', () => {
    const result = analyzeOrderBookSnapshot(snapshot({
      timestampMs: NOW,
      bids: [{ price: 99.9, size: 12_100, observedSinceMs: NOW - 4_000 }],
      asks: [{ price: 100.1, size: 5_900, observedSinceMs: NOW - 2_000 }],
    }), options);
    expect(result.ok).toBe(true);
    const explanation = describeOrderBookSnapshot(result);
    expect(explanation).toContain('large visible liquidity (>=1M quote)');
    expect(explanation).toContain('teramati 4.0s');
  });

  it('does not invent a two-sided spread for a one-sided book', () => {
    const oneSided = analyzeOrderBookSnapshot(snapshot({ asks: [] }), options);
    expect(oneSided.ok).toBe(true);
    expect(describeOrderBookSnapshot(oneSided)).toContain('Spread dua sisi tidak tersedia');
  });
});


describe('distance-banded depth', () => {
  it('calculates cumulative bid/ask depth and imbalance inside 0.5, 1, 2, 5 and 10 percent bands', () => {
    const result = analyzeOrderBookSnapshot(snapshot({
      bids: [
        { price: 99.8, size: 2 },
        { price: 99.2, size: 3 },
        { price: 98, size: 5 },
        { price: 95, size: 7 },
      ],
      asks: [
        { price: 100.2, size: 1 },
        { price: 100.8, size: 4 },
        { price: 102, size: 6 },
        { price: 105, size: 8 },
      ],
    }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.depthBands?.map(band => band.distancePct)).toEqual([0.5, 1, 2, 5, 10]);
    expect(result.depthBands?.[0]).toMatchObject({ bidDepth: 2, askDepth: 1 });
    expect(result.depthBands?.[1]).toMatchObject({ bidDepth: 5, askDepth: 5 });
    expect(result.depthBands?.[2]).toMatchObject({ bidDepth: 10, askDepth: 11 });
    expect(result.depthBands?.[3]).toMatchObject({ bidDepth: 17, askDepth: 19 });
    expect(result.depthBands?.[4]).toMatchObject({ bidDepth: 17, askDepth: 19 });
    expect(result.depthBands?.[0].imbalance).toBeCloseTo(1 / 3);
  });

  it('keeps an empty near band unknown while reporting two-sided outer depth', () => {
    const result = analyzeOrderBookSnapshot(snapshot({
      bids: [{ price: 99.8, size: 4 }],
      asks: [{ price: 110, size: 3 }],
    }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.depthBands?.[0]).toMatchObject({ bidDepth: 0, askDepth: 0, imbalance: null });
    expect(result.depthBands?.[4]).toMatchObject({ bidDepth: 4, askDepth: 3 });
  });

  it('keeps empty distance bands unknown instead of reporting neutral imbalance', () => {
    const result = analyzeOrderBookSnapshot(snapshot({
      bids: [{ price: 99, size: 1 }],
      asks: [{ price: 101, size: 1 }],
    }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.depthBands?.[0]).toMatchObject({ bidDepth: 0, askDepth: 0, imbalance: null });
  });

  it('does not invent distance bands when a two-sided midpoint is unavailable', () => {
    const result = analyzeOrderBookSnapshot(snapshot({ asks: [] }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.depthBands).toBeNull();
  });
});


  it('reports continuous observed level presence without claiming individual order lifetime', () => {
    const result = analyzeOrderBookSnapshot(snapshot({
      timestampMs: NOW,
      bids: [{ price: 99, size: 2, observedSinceMs: NOW - 4_000 }],
      asks: [{ price: 101, size: 3, observedSinceMs: NOW - 1_500 }],
    }), options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.maxBidLevelPresenceMs).toBe(4_000);
    expect(result.maxAskLevelPresenceMs).toBe(1_500);
  });


describe('order-book feed integrity telemetry', () => {
  it('rejects blank and control-character upstream session identities', () => {
    for (const upstreamSessionId of ['   ', '\\t', 'session-\\u0000bad']) {
      const result = analyzeOrderBookSnapshot(snapshot({
        feedIntegrity: {
          upstreamSessionId,
          sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
          ingestAgeMs: 1, receivedAtMs: NOW,
        },
      }), options);
      expect(result).toEqual({ ok: false, reason: 'invalid_feed_integrity' });
    }
  });

  it('accepts well-formed integrity counters and explicit unknown ingest age', () => {
    const result = analyzeOrderBookSnapshot(snapshot({
      feedIntegrity: {
        upstreamSessionId: 'session-1',
        sequenceGaps: 0, duplicateOrReplayFrames: 1, outOfOrderFrames: 0,
        ingestAgeMs: null, receivedAtMs: NOW - 100,
      },
    }), options);
    expect(result.ok).toBe(true);
  });

  it('rejects negative, fractional, unsafe and non-finite integrity counters', () => {
    for (const feedIntegrity of [
      { upstreamSessionId: 'session-1', sequenceGaps: -1, duplicateOrReplayFrames: 0, outOfOrderFrames: 0, ingestAgeMs: 0, receivedAtMs: NOW },
      { upstreamSessionId: 'session-1', sequenceGaps: 0.5, duplicateOrReplayFrames: 0, outOfOrderFrames: 0, ingestAgeMs: 0, receivedAtMs: NOW },
      { upstreamSessionId: 'session-1', sequenceGaps: Number.MAX_SAFE_INTEGER + 1, duplicateOrReplayFrames: 0, outOfOrderFrames: 0, ingestAgeMs: 0, receivedAtMs: NOW },
      { upstreamSessionId: 'session-1', sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: Infinity, ingestAgeMs: 0, receivedAtMs: NOW },
    ]) {
      expect(analyzeOrderBookSnapshot(snapshot({ feedIntegrity }), options)).toEqual({
        ok: false, reason: 'invalid_feed_integrity',
      });
    }
  });

  it('rejects malformed ingest age and receive timestamp telemetry', () => {
    expect(analyzeOrderBookSnapshot(snapshot({
      feedIntegrity: {
        upstreamSessionId: 'session-1',
        sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
        ingestAgeMs: -1, receivedAtMs: NOW,
      },
    }), options)).toEqual({ ok: false, reason: 'invalid_feed_integrity' });
    expect(analyzeOrderBookSnapshot(snapshot({
      feedIntegrity: {
        upstreamSessionId: 'session-1', sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
        ingestAgeMs: null, receivedAtMs: Number.NaN,
      },
    }), options)).toEqual({ ok: false, reason: 'invalid_feed_integrity' });
  });

  it('rejects fractional snapshot and evaluation timestamps', () => {
    expect(analyzeOrderBookSnapshot(snapshot({ timestampMs: NOW + 0.5 }), options)).toEqual({ ok: false, reason: 'invalid_timestamp' });
    expect(analyzeOrderBookSnapshot(snapshot(), { ...options, nowMs: NOW + 0.5 })).toEqual({ ok: false, reason: 'invalid_options' });
  });

  it('rejects integrity telemetry whose receive timestamp does not identify this snapshot', () => {
    expect(analyzeOrderBookSnapshot(snapshot({
      feedIntegrity: {
        upstreamSessionId: 'session-1', sequenceGaps: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0,
        ingestAgeMs: 0, receivedAtMs: NOW,
      },
    }), options)).toEqual({ ok: false, reason: 'invalid_feed_integrity' });
  });

  it('keeps snapshots without integrity telemetry explicitly compatible', () => {
    expect(analyzeOrderBookSnapshot(snapshot({ feedIntegrity: undefined }), options).ok).toBe(true);
    expect(analyzeOrderBookSnapshot(snapshot({ feedIntegrity: null }), options).ok).toBe(true);
  });
});
