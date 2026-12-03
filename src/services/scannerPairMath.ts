/**
 * Deterministic, descriptive pair comparison.
 * This module does not infer liquidity, predict direction, or emit trade signals.
 */
export interface ScannerPairBar {
  canonicalInstrumentId: string;
  symbol: string;
  previousClose: number;
  latestClose: number;
  previousTimestampMs: number;
  latestTimestampMs: number;
}

export interface ScannerPairRow {
  canonicalInstrumentId: string;
  symbol: string;
  returnPct: number;
  deltaVsBasePctPoints: number;
  latestTimestampMs: number;
}

export interface ScannerPairResult {
  baseInstrumentId: string;
  baseReturnPct: number;
  rows: ScannerPairRow[];
  excluded: Array<{ canonicalInstrumentId: string; reason: 'invalid_identity' | 'invalid_price' | 'invalid_timestamp' | 'stale_bar' | 'time_skew' }>;
}

export interface ScannerPairOptions {
  maxBarAgeMs: number;
  maxLatestTimeSkewMs: number;
}

/**
 * Compare each series' latest close-to-close return against a selected base.
 * A return is (latest / previous - 1) * 100; delta is expressed in percentage points.
 * Invalid or non-comparable series are excluded, never silently replaced with zero.
 */
export function compareScannerPairs(
  bars: readonly ScannerPairBar[],
  baseInstrumentId: string,
  nowMs: number,
  options: ScannerPairOptions,
): ScannerPairResult | null {
  if (!Number.isFinite(nowMs) ||
      !Number.isFinite(options.maxBarAgeMs) || options.maxBarAgeMs < 0 ||
      !Number.isFinite(options.maxLatestTimeSkewMs) || options.maxLatestTimeSkewMs < 0 ||
      typeof baseInstrumentId !== 'string' || !baseInstrumentId.trim()) return null;

  const byId = new Map<string, ScannerPairBar>();
  for (const bar of bars) {
    if (bar && typeof bar.canonicalInstrumentId === 'string' &&
        bar.canonicalInstrumentId.trim() && !byId.has(bar.canonicalInstrumentId)) {
      byId.set(bar.canonicalInstrumentId, bar);
    }
  }
  const base = byId.get(baseInstrumentId);
  if (!base) return null;

  const excluded: ScannerPairResult['excluded'] = [];
  const valid = new Map<string, { bar: ScannerPairBar; returnPct: number }>();

  for (const [id, bar] of byId) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      excluded.push({ canonicalInstrumentId: id, reason: 'invalid_identity' });
      continue;
    }
    if (!Number.isFinite(bar.previousClose) || !Number.isFinite(bar.latestClose) ||
        bar.previousClose <= 0 || bar.latestClose <= 0) {
      excluded.push({ canonicalInstrumentId: id, reason: 'invalid_price' });
      continue;
    }
    if (!Number.isFinite(bar.previousTimestampMs) || !Number.isFinite(bar.latestTimestampMs) ||
        bar.previousTimestampMs <= 0 || bar.latestTimestampMs < bar.previousTimestampMs ||
        bar.latestTimestampMs > nowMs) {
      excluded.push({ canonicalInstrumentId: id, reason: 'invalid_timestamp' });
      continue;
    }
    if (nowMs - bar.latestTimestampMs > options.maxBarAgeMs) {
      excluded.push({ canonicalInstrumentId: id, reason: 'stale_bar' });
      continue;
    }
    const returnPct = (bar.latestClose / bar.previousClose - 1) * 100;
    if (!Number.isFinite(returnPct)) {
      excluded.push({ canonicalInstrumentId: id, reason: 'invalid_price' });
      continue;
    }
    valid.set(id, { bar, returnPct });
  }

  const validBase = valid.get(baseInstrumentId);
  if (!validBase) return null;

  const rows: ScannerPairRow[] = [];
  for (const [id, item] of valid) {
    if (id === baseInstrumentId) continue;
    if (Math.abs(item.bar.latestTimestampMs - validBase.bar.latestTimestampMs) >
        options.maxLatestTimeSkewMs) {
      excluded.push({ canonicalInstrumentId: id, reason: 'time_skew' });
      continue;
    }
    rows.push({
      canonicalInstrumentId: id,
      symbol: item.bar.symbol,
      returnPct: item.returnPct,
      deltaVsBasePctPoints: item.returnPct - validBase.returnPct,
      latestTimestampMs: item.bar.latestTimestampMs,
    });
  }

  rows.sort((a, b) =>
    Math.abs(b.deltaVsBasePctPoints) - Math.abs(a.deltaVsBasePctPoints) ||
    a.symbol.localeCompare(b.symbol)
  );

  return {
    baseInstrumentId,
    baseReturnPct: validBase.returnPct,
    rows,
    excluded,
  };
}
