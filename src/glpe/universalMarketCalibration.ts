import type { CanonicalInstrument } from "../types/canonicalInstrument";

export type MarketAssetClass = "crypto" | "fx" | "precious_metal" | "index_cfd" | "other";
export type ProviderTimestampUnit = "seconds" | "milliseconds" | "microseconds" | "nanoseconds";
export type MarketVolumeSemantics = "executed" | "tick" | "quote" | "unknown";
export type MarketDepthSemantics = "L1" | "L2" | "MBO_L3" | "none" | "unknown";

export interface MarketCalibrationProfile {
  pricePrecision?: number;
  quantityPrecision?: number;
  quantityIncrement?: string;
  tickSize?: string;
  lotSize?: string;
  contractSize?: string;
  contractMultiplier?: string;
  timestampUnit?: ProviderTimestampUnit;
  maxQuoteAgeMs?: number;
  maxFutureSkewMs?: number;
  expectedUpdateIntervalMs?: number;
  volumeSemantics?: MarketVolumeSemantics;
  depthSemantics?: MarketDepthSemantics;
  timezone?: string;
  marketSession?: string;
}

export interface MarketCalibrationRegistry {
  assetClasses?: Partial<Record<MarketAssetClass, MarketCalibrationProfile>>;
  providers?: Record<string, MarketCalibrationProfile>;
  exchanges?: Record<string, MarketCalibrationProfile>;
  brokers?: Record<string, MarketCalibrationProfile>;
  instruments?: Record<string, MarketCalibrationProfile>;
}

export interface MarketCalibrationIdentity {
  assetClass: MarketAssetClass;
  provider: string;
  exchange?: string | null;
  broker?: string | null;
  instrumentId: string;
}

export interface MarketQuoteInput extends MarketCalibrationIdentity {
  venue: string;
  canonicalInstrumentId: string;
  symbol: string;
  marketType: string;
  baseCurrency?: string | null;
  quoteCurrency?: string | null;
  contractSize?: string | null;
  contractMultiplier?: string | null;
  lotSize?: string | null;
  bid: string;
  ask: string;
  providerTimestampMs: number;
  receivedAtMs: number;
}

export interface ResolvedMarketCalibration extends MarketCalibrationProfile {
  resolution: readonly ("asset_class" | "provider" | "exchange" | "broker" | "instrument")[];
}

export interface MarketQuoteCalibration {
  raw: MarketQuoteInput;
  source: Readonly<{ provider: string; venue: string; exchange: string | null; broker: string | null }>;
  status: "valid" | "degraded" | "stale" | "invalid";
  normalized: Readonly<{ bid: string; ask: string }>;
  metrics: Readonly<{
    mid: number | null;
    spread: number | null;
    spreadPercent: number | null;
    spreadBps: number | null;
    ageMs: number | null;
    transportLatencyMs: number | null;
  }>;
  validation: Readonly<{
    crossedBook: boolean;
    precisionValid: boolean | null;
    tickAligned: boolean | null;
    timestampValid: boolean;
    freshnessValid: boolean;
  }>;
  limitations: readonly string[];
}

export interface RobustNormalization {
  median: number;
  mad: number;
  modifiedZScore: number | null;
  normalizedValue: number | null;
  outlier: boolean;
  sampleCount: number;
}

function key(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function profileAt(
  source: Record<string, MarketCalibrationProfile> | undefined,
  identity: string | null | undefined,
): MarketCalibrationProfile | undefined {
  const wanted = key(identity);
  if (!source || !wanted) return undefined;
  for (const [candidate, profile] of Object.entries(source)) {
    if (key(candidate) === wanted) return profile;
  }
  return undefined;
}

export function resolveMarketCalibration(
  identity: MarketCalibrationIdentity,
  registry: MarketCalibrationRegistry,
): ResolvedMarketCalibration {
  const layers: Array<[ResolvedMarketCalibration["resolution"][number], MarketCalibrationProfile | undefined]> = [
    ["asset_class", registry.assetClasses?.[identity.assetClass]],
    ["provider", profileAt(registry.providers, identity.provider)],
    ["exchange", profileAt(registry.exchanges, identity.exchange)],
    ["broker", profileAt(registry.brokers, identity.broker)],
    ["instrument", profileAt(registry.instruments, identity.instrumentId)],
  ];
  const resolved: MarketCalibrationProfile = {};
  const resolution: ResolvedMarketCalibration["resolution"][number][] = [];
  for (const [scope, profile] of layers) {
    if (!profile) continue;
    Object.assign(resolved, profile);
    resolution.push(scope);
  }
  return Object.freeze({ ...resolved, resolution: Object.freeze(resolution) });
}

function decimalParts(value: string): { integer: bigint; scale: number } | null {
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return { integer: BigInt(whole + fraction), scale: fraction.length };
}

function scaledInteger(value: string, scale: number): bigint | null {
  const parsed = decimalParts(value);
  if (!parsed || parsed.scale > scale) return null;
  return parsed.integer * 10n ** BigInt(scale - parsed.scale);
}

function isTickAligned(value: string, tickSize: string): boolean | null {
  const valueParts = decimalParts(value);
  const tickParts = decimalParts(tickSize);
  if (!valueParts || !tickParts || tickParts.integer <= 0n) return null;
  const scale = Math.max(valueParts.scale, tickParts.scale);
  const price = scaledInteger(value, scale);
  const tick = scaledInteger(tickSize, scale);
  return price !== null && tick !== null ? price % tick === 0n : null;
}

function decimalPrecision(value: string): number | null {
  const parsed = decimalParts(value);
  return parsed?.scale ?? null;
}

function finitePositive(value: string): number | null {
  const parsed = decimalParts(value);
  if (!parsed || parsed.integer <= 0n) return null;
  const result = Number(value);
  return Number.isFinite(result) && result > 0 ? result : null;
}

export function normalizeProviderTimestamp(
  value: string | number,
  unit: ProviderTimestampUnit,
): number {
  if (!/^(?:0|[1-9]\d*)$/.test(String(value))) throw new TypeError("Invalid provider timestamp");
  const timestamp = BigInt(String(value));
  const divisor = unit === "seconds" ? 1n
    : unit === "milliseconds" ? 1n
      : unit === "microseconds" ? 1_000n : 1_000_000n;
  const multiplier = unit === "seconds" ? 1_000n : 1n;
  const milliseconds = timestamp * multiplier / divisor;
  if (milliseconds <= 0n || milliseconds > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Provider timestamp is outside the safe millisecond range");
  }
  return Number(milliseconds);
}

export function calibrateMarketQuote(
  raw: MarketQuoteInput,
  profile: MarketCalibrationProfile,
  nowMs: number,
): MarketQuoteCalibration {
  const bid = finitePositive(raw.bid);
  const ask = finitePositive(raw.ask);
  const crossedBook = bid !== null && ask !== null && bid > ask;
  const precisionValid = profile.pricePrecision === undefined
    ? null
    : decimalPrecision(raw.bid) !== null && decimalPrecision(raw.ask) !== null &&
      decimalPrecision(raw.bid)! <= profile.pricePrecision &&
      decimalPrecision(raw.ask)! <= profile.pricePrecision;
  const tickAligned = profile.tickSize === undefined
    ? null
    : isTickAligned(raw.bid, profile.tickSize) === true &&
      isTickAligned(raw.ask, profile.tickSize) === true;
  const ageMs = Number.isSafeInteger(raw.providerTimestampMs)
    ? nowMs - raw.providerTimestampMs : null;
  const transportLatencyMs = Number.isSafeInteger(raw.receivedAtMs) &&
    Number.isSafeInteger(raw.providerTimestampMs)
    ? raw.receivedAtMs - raw.providerTimestampMs : null;
  const maxFutureSkewMs = profile.maxFutureSkewMs ?? 5_000;
  const timestampValid = ageMs !== null && transportLatencyMs !== null &&
    Number.isSafeInteger(nowMs) && nowMs > 0 &&
    raw.providerTimestampMs > 0 && raw.receivedAtMs > 0 &&
    transportLatencyMs >= -maxFutureSkewMs &&
    raw.receivedAtMs <= nowMs + maxFutureSkewMs &&
    raw.providerTimestampMs <= nowMs + maxFutureSkewMs;
  const freshnessValid = ageMs !== null && ageMs >= -maxFutureSkewMs &&
    (profile.maxQuoteAgeMs === undefined || ageMs <= profile.maxQuoteAgeMs);
  const mid = bid !== null && ask !== null && !crossedBook ? (bid + ask) / 2 : null;
  const spread = bid !== null && ask !== null && !crossedBook ? ask - bid : null;
  const spreadPercent = spread !== null && mid !== null && mid > 0 ? spread / mid * 100 : null;
  const spreadBps = spreadPercent === null ? null : spreadPercent * 100;
  const limitations: string[] = [];
  if (profile.tickSize === undefined) limitations.push("tick_size_unverified");
  if (profile.pricePrecision === undefined) limitations.push("price_precision_unverified");
  if (profile.quantityPrecision === undefined) limitations.push("quantity_precision_unverified");
  if (profile.volumeSemantics === undefined || profile.volumeSemantics === "unknown") limitations.push("volume_semantics_unverified");
  if (profile.depthSemantics === undefined || profile.depthSemantics === "unknown") limitations.push("depth_semantics_unverified");
  if (profile.contractSize === undefined) limitations.push("contract_size_unverified");
  if (profile.contractMultiplier === undefined) limitations.push("contract_multiplier_unverified");
  if (profile.timezone === undefined || profile.marketSession === undefined) limitations.push("market_session_unverified");

  const invalid = bid === null || ask === null || crossedBook ||
    precisionValid === false || !timestampValid;
  const stale = !invalid && !freshnessValid;
  const degraded = !invalid && !stale && tickAligned === false;
  return Object.freeze({
    raw,
    source: Object.freeze({
      provider: raw.provider,
      venue: raw.venue,
      exchange: raw.exchange ?? null,
      broker: raw.broker ?? null,
    }),
    status: invalid ? "invalid" : stale ? "stale" : degraded ? "degraded" : "valid",
    normalized: Object.freeze({ bid: raw.bid, ask: raw.ask }),
    metrics: Object.freeze({
      mid, spread, spreadPercent, spreadBps, ageMs, transportLatencyMs,
    }),
    validation: Object.freeze({
      crossedBook, precisionValid, tickAligned, timestampValid, freshnessValid,
    }),
    limitations: Object.freeze(limitations),
  });
}

export function compareInstrumentEquivalence(
  left: MarketQuoteInput,
  right: MarketQuoteInput,
): Readonly<{ comparable: boolean; differences: readonly string[] }> {
  const fields: Array<[string, unknown, unknown]> = [
    ["canonical_instrument", key(left.canonicalInstrumentId), key(right.canonicalInstrumentId)],
    ["asset_class", left.assetClass, right.assetClass],
    ["market_type", key(left.marketType), key(right.marketType)],
    ["base_currency", key(left.baseCurrency), key(right.baseCurrency)],
    ["quote_currency", key(left.quoteCurrency), key(right.quoteCurrency)],
    ["contract_size", left.contractSize ?? null, right.contractSize ?? null],
    ["contract_multiplier", left.contractMultiplier ?? null, right.contractMultiplier ?? null],
    ["lot_size", left.lotSize ?? null, right.lotSize ?? null],
  ];
  const differences = fields.filter(([, a, b]) => a !== b).map(([name]) => name);
  if (!key(left.canonicalInstrumentId) || !key(right.canonicalInstrumentId)) {
    differences.push("canonical_instrument_unverified");
  }
  if (!key(left.baseCurrency) || !key(right.baseCurrency)) {
    differences.push("base_currency_unverified");
  }
  if (!key(left.quoteCurrency) || !key(right.quoteCurrency)) {
    differences.push("quote_currency_unverified");
  }
  const derivativeMarket = /perpetual|future|futures|cfd|option/i.test(left.marketType) ||
    /perpetual|future|futures|cfd|option/i.test(right.marketType);
  if (derivativeMarket &&
      (!left.contractSize || !right.contractSize ||
       !left.contractMultiplier || !right.contractMultiplier)) {
    differences.push("contract_spec_unverified");
  }
  return Object.freeze({ comparable: differences.length === 0, differences: Object.freeze(differences) });
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

export function robustNormalize(
  observations: readonly number[],
  value: number = observations[observations.length - 1],
  threshold = 3.5,
): RobustNormalization {
  const finite = observations.filter(Number.isFinite);
  if (finite.length === 0 || !Number.isFinite(value) || !Number.isFinite(threshold) || threshold <= 0) {
    throw new RangeError("Robust normalization requires finite observations, value and positive threshold");
  }
  const center = median(finite);
  const deviations = finite.map(item => Math.abs(item - center));
  const mad = median(deviations);
  const modifiedZScore = mad === 0 ? null : 0.67448975 * (value - center) / mad;
  return Object.freeze({
    median: center,
    mad,
    modifiedZScore,
    normalizedValue: modifiedZScore,
    outlier: mad === 0 ? value !== center : modifiedZScore !== null && Math.abs(modifiedZScore) > threshold,
    sampleCount: finite.length,
  });
}

export function detectCalibrationDrift(
  observations: readonly number[],
  windowSize = 20,
  threshold = 3.5,
): Readonly<{ drift: boolean; baselineMedian: number | null; recentMedian: number | null; score: number | null }> {
  if (!Number.isSafeInteger(windowSize) || windowSize < 2) throw new RangeError("windowSize must be at least 2");
  const finite = observations.filter(Number.isFinite);
  if (finite.length < windowSize * 2) {
    return Object.freeze({ drift: false, baselineMedian: null, recentMedian: null, score: null });
  }
  const baseline = finite.slice(0, -windowSize);
  const recent = finite.slice(-windowSize);
  const baselineMedian = median(baseline);
  const mad = median(baseline.map(item => Math.abs(item - baselineMedian)));
  const recentMedian = median(recent);
  const score = mad === 0
    ? (recentMedian === baselineMedian ? 0 : null)
    : 0.67448975 * (recentMedian - baselineMedian) / mad;
  return Object.freeze({
    drift: mad === 0 ? recentMedian !== baselineMedian : score !== null && Math.abs(score) > threshold,
    baselineMedian,
    recentMedian,
    score,
  });
}


/**
 * Build instrument-level profiles only from fields present in the canonical
 * registry. Missing broker/provider semantics remain absent and therefore
 * UNVERIFIED; this mapper never guesses contract size, timezone or volume type.
 */
export function buildMarketCalibrationRegistry(
  instruments: readonly CanonicalInstrument[],
): MarketCalibrationRegistry {
  const profiles: Record<string, MarketCalibrationProfile> = {};
  for (const instrument of instruments) {
    if (!instrument.isActive || !instrument.canonicalId.trim()) continue;
    const profile: MarketCalibrationProfile = {};
    if (typeof instrument.tickSize === "string" && finitePositive(instrument.tickSize) !== null) {
      profile.tickSize = instrument.tickSize;
      profile.pricePrecision = decimalPrecision(instrument.tickSize) ?? undefined;
    }
    if (typeof instrument.quantityIncrement === "string" &&
        finitePositive(instrument.quantityIncrement) !== null) {
      profile.quantityIncrement = instrument.quantityIncrement;
      profile.quantityPrecision = decimalPrecision(instrument.quantityIncrement) ?? undefined;
    }
    if (typeof instrument.contractMultiplier === "string" &&
        finitePositive(instrument.contractMultiplier) !== null) {
      profile.contractMultiplier = instrument.contractMultiplier;
    }
    if (typeof instrument.sessionCalendarId === "string" && instrument.sessionCalendarId.trim()) {
      profile.marketSession = instrument.sessionCalendarId;
    }
    profiles[instrument.canonicalId] = Object.freeze(profile);
  }
  return Object.freeze({ instruments: Object.freeze(profiles) });
}
