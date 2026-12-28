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

export type ScannerPairExclusionReason =
  | 'invalid_identity'
  | 'duplicate_identity'
  | 'invalid_symbol'
  | 'invalid_price'
  | 'invalid_timestamp'
  | 'stale_bar'
  | 'time_skew';

export interface ScannerPairResult {
  baseInstrumentId: string;
  baseReturnPct: number;
  rows: ScannerPairRow[];
  excluded: Array<{ canonicalInstrumentId: string; reason: ScannerPairExclusionReason }>;
}

export interface ScannerPairOptions {
  maxBarAgeMs: number;
  maxLatestTimeSkewMs: number;
}

export interface ScannerPairCatalogInstrument {
  canonicalInstrumentId: string;
  rawSymbol: string;
}

export interface ScannerPairCatalogOption extends ScannerPairCatalogInstrument {
  hasFreshBars: boolean;
}

/** Preserve a valid user selection; fall back only when it leaves the catalogue. */
export function resolveScannerPairSelection(
  instruments: readonly ScannerPairCatalogInstrument[],
  selectedInstrumentId: string,
): string {
  const normalizedSelection = selectedInstrumentId.toLowerCase();
  const selected = instruments.find(instrument =>
    instrument.canonicalInstrumentId.toLowerCase() === normalizedSelection,
  );
  return selected?.canonicalInstrumentId ?? instruments[0]?.canonicalInstrumentId ?? "";
}

/**
 * Keep every catalog instrument selectable. Fresh cached candles determine
 * comparison eligibility, not whether a user can select and start that pair.
 */
export function buildScannerPairCatalogOptions(
  instruments: readonly ScannerPairCatalogInstrument[],
  freshInstrumentIds: ReadonlySet<string>,
): ScannerPairCatalogOption[] {
  return instruments.map(instrument => ({
    canonicalInstrumentId: instrument.canonicalInstrumentId,
    rawSymbol: instrument.rawSymbol,
    hasFreshBars: freshInstrumentIds.has(instrument.canonicalInstrumentId),
  }));
}

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Compare each series' latest close-to-close return against a selected base.
 * Return = (latest / previous - 1) * 100; delta is in percentage points.
 * Invalid, duplicate, stale or non-comparable series are excluded explicitly.
 */
export function compareScannerPairs(
  bars: readonly ScannerPairBar[],
  baseInstrumentId: string,
  nowMs: number,
  options: ScannerPairOptions,
): ScannerPairResult | null {
  if (!Array.isArray(bars) ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !options ||
      !Number.isSafeInteger(options.maxBarAgeMs) || options.maxBarAgeMs < 0 ||
      !Number.isSafeInteger(options.maxLatestTimeSkewMs) || options.maxLatestTimeSkewMs < 0 ||
      typeof baseInstrumentId !== 'string' || !CANONICAL_UUID.test(baseInstrumentId)) {
    return null;
  }

  const normalizedBaseInstrumentId = baseInstrumentId.toLowerCase();
  const counts = new Map<string, number>();
  for (const bar of bars) {
    const id = bar?.canonicalInstrumentId;
    if (typeof id === 'string' && CANONICAL_UUID.test(id)) {
      const normalizedId = id.toLowerCase();
      counts.set(normalizedId, (counts.get(normalizedId) ?? 0) + 1);
    }
  }

  const excluded: ScannerPairResult['excluded'] = [];
  const reportedDuplicateIds = new Set<string>();
  const byId = new Map<string, ScannerPairBar>();
  for (const bar of bars) {
    const rawId = bar?.canonicalInstrumentId;
    if (typeof rawId !== 'string' || !rawId.trim()) {
      excluded.push({ canonicalInstrumentId: '', reason: 'invalid_identity' });
      continue;
    }
    if (!CANONICAL_UUID.test(rawId)) {
      excluded.push({ canonicalInstrumentId: rawId, reason: 'invalid_identity' });
      continue;
    }
    const id = rawId.toLowerCase();
    if ((counts.get(id) ?? 0) > 1) {
      if (!reportedDuplicateIds.has(id)) {
        excluded.push({ canonicalInstrumentId: id, reason: 'duplicate_identity' });
        reportedDuplicateIds.add(id);
      }
      continue;
    }
    byId.set(id, { ...bar, canonicalInstrumentId: id });
  }

  const base = byId.get(normalizedBaseInstrumentId);
  if (!base) return null;

  const valid = new Map<string, { bar: ScannerPairBar; returnPct: number }>();
  for (const [id, bar] of byId) {
    if (typeof bar.symbol !== 'string' || !bar.symbol.trim() || bar.symbol.trim().length > 64) {
      excluded.push({ canonicalInstrumentId: id, reason: 'invalid_symbol' });
      continue;
    }
    if (!Number.isFinite(bar.previousClose) || !Number.isFinite(bar.latestClose) ||
        bar.previousClose <= 0 || bar.latestClose <= 0) {
      excluded.push({ canonicalInstrumentId: id, reason: 'invalid_price' });
      continue;
    }
    if (!Number.isSafeInteger(bar.previousTimestampMs) || !Number.isSafeInteger(bar.latestTimestampMs) ||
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

  const validBase = valid.get(normalizedBaseInstrumentId);
  if (!validBase) return null;

  const rows: ScannerPairRow[] = [];
  for (const [id, item] of valid) {
    if (id === normalizedBaseInstrumentId) continue;
    if (Math.abs(item.bar.latestTimestampMs - validBase.bar.latestTimestampMs) >
        options.maxLatestTimeSkewMs) {
      excluded.push({ canonicalInstrumentId: id, reason: 'time_skew' });
      continue;
    }
    rows.push({
      canonicalInstrumentId: id,
      symbol: item.bar.symbol.trim(),
      returnPct: item.returnPct,
      deltaVsBasePctPoints: item.returnPct - validBase.returnPct,
      latestTimestampMs: item.bar.latestTimestampMs,
    });
  }

  rows.sort((a, b) =>
    Math.abs(b.deltaVsBasePctPoints) - Math.abs(a.deltaVsBasePctPoints) ||
    a.symbol.localeCompare(b.symbol) ||
    a.canonicalInstrumentId.localeCompare(b.canonicalInstrumentId)
  );

  excluded.sort((a, b) =>
    a.canonicalInstrumentId.localeCompare(b.canonicalInstrumentId) ||
    a.reason.localeCompare(b.reason)
  );

  return {
    baseInstrumentId: normalizedBaseInstrumentId,
    baseReturnPct: validBase.returnPct,
    rows,
    excluded,
  };
}
