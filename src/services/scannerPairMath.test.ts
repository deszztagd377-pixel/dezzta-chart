import { describe, expect, it } from 'vitest';
import { buildScannerPairCatalogOptions, compareScannerPairs, resolveScannerPairSelection, type ScannerPairBar } from './scannerPairMath';

const BASE = '123e4567-e89b-12d3-a456-426614174000';
const NQ = '123e4567-e89b-12d3-a456-426614174001';
const GC = '123e4567-e89b-12d3-a456-426614174002';
const NOW = 1_800_000_000_000;

function bar(id: string, symbol: string, previous: number, latest: number, ts = NOW - 1_000): ScannerPairBar {
  return {
    canonicalInstrumentId: id, symbol, previousClose: previous, latestClose: latest,
    previousTimestampMs: ts - 60_000, latestTimestampMs: ts,
  };
}
const options = { maxBarAgeMs: 120_000, maxLatestTimeSkewMs: 2_000 };

describe('resolveScannerPairSelection', () => {
  const catalogue = [
    { canonicalInstrumentId: BASE, rawSymbol: 'BTCUSDT' },
    { canonicalInstrumentId: NQ, rawSymbol: 'ETHUSDT' },
  ];

  it('preserves a selected catalogue pair even when it has no fresh candle cache', () => {
    expect(resolveScannerPairSelection(catalogue, NQ)).toBe(NQ);
  });

  it('falls back only when the selected pair is no longer in the catalogue', () => {
    expect(resolveScannerPairSelection(catalogue, GC)).toBe(BASE);
    expect(resolveScannerPairSelection([], GC)).toBe('');
  });

  it('preserves a selected canonical UUID when catalogue casing differs', () => {
    const upperCatalogue = [{ ...catalogue[1], canonicalInstrumentId: NQ.toUpperCase() }];
    expect(resolveScannerPairSelection(upperCatalogue, NQ)).toBe(NQ.toUpperCase());
  });
});

describe('buildScannerPairCatalogOptions', () => {
  it('keeps catalog pairs selectable even when they have no fresh cached candles', () => {
    const options = buildScannerPairCatalogOptions([
      { canonicalInstrumentId: BASE, rawSymbol: 'BTCUSDT' },
      { canonicalInstrumentId: NQ, rawSymbol: 'ETHUSDT' },
      { canonicalInstrumentId: GC, rawSymbol: 'SOLUSDT' },
    ], new Set([BASE]));

    expect(options).toEqual([
      { canonicalInstrumentId: BASE, rawSymbol: 'BTCUSDT', hasFreshBars: true },
      { canonicalInstrumentId: NQ, rawSymbol: 'ETHUSDT', hasFreshBars: false },
      { canonicalInstrumentId: GC, rawSymbol: 'SOLUSDT', hasFreshBars: false },
    ]);
  });
});

describe('compareScannerPairs', () => {
  it('computes close-to-close return and delta in percentage points', () => {
    const result = compareScannerPairs([
      bar(BASE, 'ES', 100, 101), bar(NQ, 'NQ', 200, 204),
    ], BASE, NOW, options);
    expect(result?.baseReturnPct).toBeCloseTo(1);
    expect(result?.rows[0].returnPct).toBeCloseTo(2);
    expect(result?.rows[0].deltaVsBasePctPoints).toBeCloseTo(1);
  });

  it('returns null when the base series is absent, duplicated or invalid', () => {
    expect(compareScannerPairs([bar(NQ, 'NQ', 200, 201)], BASE, NOW, options)).toBeNull();
    expect(compareScannerPairs([bar(BASE, 'ES', 100, 101), bar(BASE, 'ES', 101, 102)], BASE, NOW, options)).toBeNull();
    expect(compareScannerPairs([bar(BASE, 'ES', 0, 101)], BASE, NOW, options)).toBeNull();
  });

  it('excludes zero, negative, and non-finite prices instead of emitting zero returns', () => {
    const result = compareScannerPairs([
      bar(BASE, 'ES', 100, 101), bar(NQ, 'NQ', 0, 200), bar(GC, 'GC', 200, Number.NaN),
    ], BASE, NOW, options);
    expect(result?.rows).toHaveLength(0);
    expect(result?.excluded.map(x => x.reason)).toEqual(['invalid_price', 'invalid_price']);
  });

  it('excludes stale, future, reversed, and time-skewed bars', () => {
    const stale = bar(NQ, 'NQ', 100, 101, NOW - 500_000);
    const skewed = bar(GC, 'GC', 100, 101, NOW - 10_000);
    const future = { ...bar('123e4567-e89b-12d3-a456-426614174003', 'RTY', 100, 101), latestTimestampMs: NOW + 1 };
    const reversed = { ...bar('123e4567-e89b-12d3-a456-426614174004', 'YM', 100, 101), previousTimestampMs: NOW };
    const result = compareScannerPairs([bar(BASE, 'ES', 100, 101), stale, skewed, future, reversed], BASE, NOW, options);
    expect(result?.rows).toHaveLength(0);
    expect(result?.excluded.map(x => x.reason)).toEqual(['stale_bar', 'time_skew', 'invalid_timestamp', 'invalid_timestamp']);
  });

  it('rejects malformed identity, invalid symbols and invalid option bounds', () => {
    const result = compareScannerPairs([
      bar(BASE, 'ES', 100, 101), bar('not-a-uuid', 'BAD', 100, 110),
      bar(NQ, '   ', 100, 110),
    ], BASE, NOW, options);
    expect(result?.excluded.map(x => x.reason)).toEqual(['invalid_symbol', 'invalid_identity']);
    expect(compareScannerPairs([], BASE, NOW, { ...options, maxBarAgeMs: -1 })).toBeNull();
    expect(compareScannerPairs([], BASE, NOW + 0.5, options)).toBeNull();
    expect(compareScannerPairs([], BASE, NOW, { ...options, maxLatestTimeSkewMs: 0.5 })).toBeNull();
  });

  it('excludes every row sharing a duplicate canonical identity', () => {
    const result = compareScannerPairs([
      bar(BASE, 'ES', 100, 101), bar(NQ, 'NQ-A', 100, 102), bar(NQ, 'NQ-B', 100, 103),
    ], BASE, NOW, options);
    expect(result?.rows).toHaveLength(0);
    expect(result?.excluded).toEqual([{ canonicalInstrumentId: NQ, reason: 'duplicate_identity' }]);
  });


  it('normalizes UUID case before duplicate detection and base lookup', () => {
    const upperBase = BASE.toUpperCase();
    const upperNq = NQ.toUpperCase();
    const result = compareScannerPairs([
      bar(upperBase, 'ES', 100, 101),
      bar(NQ, 'NQ', 100, 102),
      bar(upperNq, 'NQ-duplicate', 100, 103),
    ], upperBase, NOW, options);
    expect(result?.baseInstrumentId).toBe(BASE);
    expect(result?.rows).toHaveLength(0);
    expect(result?.excluded).toEqual([
      { canonicalInstrumentId: NQ, reason: 'duplicate_identity' },
    ]);
  });

  it('sorts by absolute relative-performance difference with stable identity tie-break', () => {
    const result = compareScannerPairs([
      bar(BASE, 'ES', 100, 100), bar(NQ, 'NQ', 100, 102), bar(GC, 'GC', 100, 102),
    ], BASE, NOW, options);
    expect(result?.rows.map(x => x.canonicalInstrumentId)).toEqual([GC, NQ]);
  });

  it('excludes arithmetic overflow rather than emitting non-finite relative returns', () => {
    const result = compareScannerPairs([
      bar(BASE, 'ES', 100, 101),
      bar(NQ, 'NQ', Number.MIN_VALUE, Number.MAX_VALUE),
    ], BASE, NOW, options);
    expect(result?.rows).toHaveLength(0);
    expect(result?.excluded).toEqual([
      { canonicalInstrumentId: NQ, reason: 'invalid_price' },
    ]);
  });

  it('rejects fractional provider candle timestamps instead of comparing sub-millisecond data', () => {
    const fractional = { ...bar(NQ, 'NQ', 100, 101), latestTimestampMs: NOW - 999.5 };
    const result = compareScannerPairs([bar(BASE, 'ES', 100, 101), fractional], BASE, NOW, options);
    expect(result?.rows).toHaveLength(0);
    expect(result?.excluded).toEqual([{ canonicalInstrumentId: NQ, reason: 'invalid_timestamp' }]);
  });

  it('preserves valid negative relative returns as descriptive observations', () => {
    const result = compareScannerPairs([
      bar(BASE, 'ES', 100, 100),
      bar(NQ, 'NQ', 100, 97),
    ], BASE, NOW, options);
    expect(result?.rows[0].returnPct).toBeCloseTo(-3);
    expect(result?.rows[0].deltaVsBasePctPoints).toBeCloseTo(-3);
  });
});
