import { describe, expect, it } from 'vitest';
import { parseOhlcvSnapshot, toChartCandles } from './ohlcvAdapter';

const baseBar = {
  dataset: 'GLBX.MDP3',
  provider: 'databento',
  publisherId: 1,
  instrumentId: 123,
  rawSymbol: 'ESZ6',
  seriesType: 'contract',
  timeframe: '1s',
  tsStartNs: '1793577600000000000',
  open: '6000.125',
  high: '6001.250',
  low: '5999.875',
  close: '6000.750',
  volume: '12',
  tsEventNs: '1793577600999000000',
  tsReceivedNs: '1793577601000000000',
  sequence: 7,
  sequenceOrigin: 'local',
  origin: 'provider',
  completeness: 'complete',
};

const makeSnapshot = (overrides: Record<string, unknown> = {}) => ({
  type: 'market_data.ohlcv.snapshot',
  version: 1,
  state: 'ready',
  feedState: 'live',
  timestampUnit: 'nanoseconds',
  priceRepresentation: 'decimal-string',
  count: 1,
  truncated: false,
  bars: [{ ...baseBar }],
  detail: null,
  ...overrides,
});

const identity = {
  dataset: 'GLBX.MDP3',
  publisherId: 1,
  instrumentId: 123,
  rawSymbol: 'ESZ6',
  timeframe: '1s' as const,
};

describe('parseOhlcvSnapshot', () => {
  it('accepts a valid versioned snapshot while preserving decimal strings', () => {
    const result = parseOhlcvSnapshot(makeSnapshot());
    expect(result.bars[0].open).toBe('6000.125');
    expect(result.bars[0].tsStartNs).toBe('1793577600000000000');
  });

  it('accepts complete Batch 91 durable metadata while keeping legacy snapshots valid', () => {
    const provenance = {
      mode: 'synthetic',
      dataStatus: 'synthetic_only',
      provider: null,
      dataset: 'DEMO',
      asOfNs: '1793577601000000000',
      providerConnected: false,
    };
    const durable = parseOhlcvSnapshot(makeSnapshot({
      generationId: 'synthetic-v1',
      highWaterCursor: '50',
      retentionFloorCursor: '1',
      snapshotDigest: 'a'.repeat(64),
      provenance,
    }));
    expect(durable.generationId).toBe('synthetic-v1');
    expect(durable.highWaterCursor).toBe('50');
    expect(durable.provenance?.dataStatus).toBe('synthetic_only');
    expect(() => parseOhlcvSnapshot(makeSnapshot({
      generationId: 'synthetic-v1',
      highWaterCursor: '50',
      retentionFloorCursor: '51',
      snapshotDigest: 'a'.repeat(64),
      provenance,
    }))).toThrow(/durable metadata/i);
    expect(() => parseOhlcvSnapshot(makeSnapshot({
      generationId: 'synthetic-v1',
      highWaterCursor: '50',
      retentionFloorCursor: '1',
      snapshotDigest: 'A'.repeat(64),
      provenance,
    }))).toThrow(/durable metadata/i);
  });

  it('accepts provider provenance without a durable replay checkpoint for stale local cache', () => {
    const provenance = {
      mode: 'provider',
      dataStatus: 'stale',
      provider: 'databento',
      dataset: 'GLBX.MDP3',
      asOfNs: '1793577601000000000',
      providerConnected: false,
    };
    const cached = parseOhlcvSnapshot(makeSnapshot({
      state: 'degraded',
      feedState: 'disconnected',
      provenance,
    }));
    expect(cached.provenance?.dataStatus).toBe('stale');
    expect(cached.generationId).toBeUndefined();
    expect(cached.highWaterCursor).toBeUndefined();
  });

  it('rejects unsupported message versions', () => {
    expect(() => parseOhlcvSnapshot(makeSnapshot({ version: 2 }))).toThrow(/version/);
  });

  it('rejects malformed decimal values', () => {
    const payload = makeSnapshot({ bars: [{ ...baseBar, close: 'NaN' }] });
    expect(() => parseOhlcvSnapshot(payload)).toThrow(/decimal close/);
  });

  it('rejects invalid OHLC boundaries', () => {
    const payload = makeSnapshot({ bars: [{ ...baseBar, high: '5998' }] });
    expect(() => parseOhlcvSnapshot(payload)).toThrow(/boundaries/);
  });

  it('rejects negative volume', () => {
    const payload = makeSnapshot({ bars: [{ ...baseBar, volume: '-1' }] });
    expect(() => parseOhlcvSnapshot(payload)).toThrow(/boundaries/);
  });

  it('accepts CME session bars only with a supported timeframe and exact calendar identity', () => {
    const cmeBar = {
      ...baseBar,
      timeframe: '1d',
      bucketPolicy: 'CME_SESSION_V1',
      calendarId: 'CME_EQUITY_INDEX',
      calendarVersion: '2026.11.1',
    };
    const snapshot = parseOhlcvSnapshot(makeSnapshot({ bars: [cmeBar] }));
    const cmeIdentity = {
      ...identity,
      timeframe: '1d' as const,
      bucketPolicy: 'CME_SESSION_V1' as const,
      calendarId: 'CME_EQUITY_INDEX',
      calendarVersion: '2026.11.1',
    };
    expect(toChartCandles(snapshot, cmeIdentity)).toHaveLength(1);
    expect(toChartCandles(snapshot, {
      ...cmeIdentity,
      calendarVersion: '2026.11.2',
    })).toHaveLength(0);
    expect(() => parseOhlcvSnapshot(makeSnapshot({
      bars: [{ ...cmeBar, timeframe: '1h' }],
    }))).toThrow(/outside supported session timeframes/);
    expect(() => parseOhlcvSnapshot(makeSnapshot({
      bars: [{ ...cmeBar, calendarVersion: '' }],
    }))).toThrow(/requires calendarId and calendarVersion/);
  });

  it('checks OHLC boundaries without rounding high-precision decimals', () => {
    const payload = makeSnapshot({
      bars: [{
        ...baseBar,
        open: '6000.125000000000000001',
        high: '6000.125000000000000000',
        low: '5999.875',
        close: '6000.100',
      }],
    });
    expect(() => parseOhlcvSnapshot(payload)).toThrow(/boundaries/);
  });

  it('rejects non-chronological and duplicate timestamps', () => {
    const payload = makeSnapshot({
      bars: [
        { ...baseBar },
        { ...baseBar, tsStartNs: '1793577600000000000' },
      ],
    });
    expect(() => parseOhlcvSnapshot(payload)).toThrow(/chronological/);
  });
});

describe('toChartCandles', () => {
  it('converts nanoseconds and decimals only at the chart boundary', () => {
    const snapshot = parseOhlcvSnapshot(makeSnapshot());
    const candles = toChartCandles(snapshot, identity);
    expect(candles).toEqual([{
      timestamp: 1793577600,
      open: 6000.125,
      high: 6001.25,
      low: 5999.875,
      close: 6000.75,
      volume: 12,
    }]);
  });

  it('does not mix bars from another provider or series type', () => {
    const payload = makeSnapshot({
      bars: [
        { ...baseBar },
        { ...baseBar, provider: 'other-provider' },
        { ...baseBar, seriesType: 'continuous' },
      ],
    });
    const snapshot = parseOhlcvSnapshot(payload);
    expect(toChartCandles(snapshot, identity)).toHaveLength(1);
    expect(toChartCandles(snapshot, { ...identity, seriesType: 'continuous' })).toHaveLength(1);
  });

  it('does not mix bars from another instrument or timeframe', () => {
    const payload = makeSnapshot({
      bars: [
        { ...baseBar },
        { ...baseBar, instrumentId: 456 },
        { ...baseBar, timeframe: '5s' },
      ],
    });
    const snapshot = parseOhlcvSnapshot(payload);
    expect(toChartCandles(snapshot, identity)).toHaveLength(1);
  });

  it('keeps identical timestamps isolated across bucket policies', () => {
    const fixedBar = { ...baseBar, bucketPolicy: 'UTC_FIXED_V1' };
    const legacyBar = { ...baseBar, bucketPolicy: 'UTC_LEGACY' };
    const snapshot = parseOhlcvSnapshot(makeSnapshot({
      bars: [legacyBar, fixedBar],
    }));
    expect(toChartCandles(snapshot, identity)).toHaveLength(1);
    expect(toChartCandles(snapshot, { ...identity, bucketPolicy: 'UTC_FIXED_V1' })).toHaveLength(1);
  });

  it('rejects nanosecond timestamps outside the chart engine safe-integer range', () => {
    const snapshot = parseOhlcvSnapshot(makeSnapshot({
      bars: [{
        ...baseBar,
        tsStartNs: '9007199254740992000000000',
        tsEventNs: '9007199254740992000000000',
        tsReceivedNs: '9007199254740992000000000',
      }],
    }));

    expect(() => toChartCandles(snapshot, identity)).toThrow(/outside chart range/i);
  });

  it('returns no candles for an unavailable snapshot', () => {
    const snapshot = parseOhlcvSnapshot(makeSnapshot({
      state: 'unavailable',
      bars: [],
      count: 0,
    }));
    expect(toChartCandles(snapshot, identity)).toEqual([]);
  });
});
