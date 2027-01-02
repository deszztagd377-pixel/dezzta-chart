import type { CanonicalInstrument } from "../types/canonicalInstrument";

export type MarketAssetClass = "crypto" | "fx" | "precious_metal" | "index_cfd" | "other";
export type ProviderTimestampUnit = "seconds" | "milliseconds" | "microseconds" | "nanoseconds";
export type MarketVolumeSemantics = "executed" | "tick" | "quote" | "unknown";
export type MarketDepthSemantics = "L1" | "L2" | "MBO_L3" | "none" | "unknown";

export interface MarketCalibrationProfile {
  pricePrecision?: number;
  quantityPrecision?: number;
  /** Order-entry precision is kept separate from market-data quote precision. */
  orderPricePrecision?: number;
  orderQuantityPrecision?: number;
  /** Lighter display conversion: display price = raw price / divisor. */
  priceDisplayDivisor?: string;
  /** Lighter display conversion: display size = raw size * multiplier. */
  quantityDisplayMultiplier?: string;
  quantityIncrement?: string;
  tickSize?: string;
  lotSize?: string;
  priceEncoding?: "decimal" | "integer_scaled" | "alcor_quote_units_per_lot";
  quantityEncoding?: "decimal" | "integer_scaled" | "alcor_lots";
  priceDecimals?: number;
  sizeDecimals?: number;
  baseDecimals?: number;
  quoteDecimals?: number;
  contractSize?: string;
  contractMultiplier?: string;
  tickValue?: string;
  minPrice?: string;
  maxPrice?: string;
  minQuantity?: string;
  maxQuantity?: string;
  minNotional?: string;
  marketQuantityIncrement?: string;
  marketMinQuantity?: string;
  marketMaxQuantity?: string;
  marketStatus?: string;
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
  /** Exact provider + exchange + broker + canonical instrument override. */
  sourceInstruments?: Record<string, MarketCalibrationProfile>;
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
  resolution: readonly ("asset_class" | "provider" | "exchange" | "broker" | "instrument" | "source_instrument")[];
}

export interface MarketQuoteCalibration {
  raw: MarketQuoteInput;
  source: Readonly<{ provider: string; venue: string; exchange: string | null; broker: string | null }>;
  status: "valid" | "degraded" | "stale" | "invalid";
  normalized: Readonly<{ bid: string | null; ask: string | null }>;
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

/**
 * Stable source-specific key. A canonical instrument can have different tick,
 * lot and contract specifications on different providers, exchanges or brokers.
 */
export function marketCalibrationSourceKey(identity: MarketCalibrationIdentity): string {
  const assetClass = key(identity.assetClass);
  const provider = key(identity.provider);
  const instrument = key(identity.instrumentId);
  if (!assetClass || !provider || !instrument) {
    throw new TypeError("Calibration source identity requires assetClass, provider and instrumentId");
  }
  return JSON.stringify([assetClass, provider, key(identity.exchange), key(identity.broker), instrument]);
}

export interface SourceInstrumentCalibrationEntry {
  identity: MarketCalibrationIdentity;
  profile: MarketCalibrationProfile;
}

export function buildSourceInstrumentCalibrationRegistry(
  entries: readonly SourceInstrumentCalibrationEntry[],
): MarketCalibrationRegistry {
  const sourceInstruments: Record<string, MarketCalibrationProfile> = {};
  for (const entry of entries) {
    if (!entry || !entry.identity || !entry.profile || typeof entry.profile !== "object" || Array.isArray(entry.profile)) {
      throw new TypeError("Source instrument calibration entry is invalid");
    }
    const sourceKey = marketCalibrationSourceKey(entry.identity);
    if (Object.prototype.hasOwnProperty.call(sourceInstruments, sourceKey)) {
      throw new RangeError("Duplicate source instrument calibration identity");
    }
    const decimalFields: Array<keyof MarketCalibrationProfile> = [
      "tickSize", "quantityIncrement", "lotSize", "contractSize", "contractMultiplier", "tickValue",
      "priceDisplayDivisor", "quantityDisplayMultiplier",
      "minPrice", "maxPrice", "minQuantity", "maxQuantity", "minNotional",
      "marketQuantityIncrement", "marketMinQuantity", "marketMaxQuantity",
    ];
    for (const field of decimalFields) {
      const value = entry.profile[field];
      if (value !== undefined && (typeof value !== "string" || decimalParts(value) === null || finitePositive(value) === null)) {
        throw new RangeError("Invalid exact decimal calibration field: " + field);
      }
    }
    const scaleFields: Array<keyof MarketCalibrationProfile> = [
      "pricePrecision", "quantityPrecision", "orderPricePrecision", "orderQuantityPrecision",
      "priceDecimals", "sizeDecimals", "baseDecimals", "quoteDecimals",
    ];
    for (const field of scaleFields) {
      const value = entry.profile[field];
      if (value !== undefined && !validScale(value as number)) {
        throw new RangeError("Invalid calibration precision field: " + field);
      }
    }
    sourceInstruments[sourceKey] = Object.freeze({ ...entry.profile });
  }
  return Object.freeze({ sourceInstruments: Object.freeze(sourceInstruments) });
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
    ["source_instrument", registry.sourceInstruments?.[marketCalibrationSourceKey(identity)]],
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

function formatScaledInteger(value: bigint, scale: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(scale + 1, "0");
  const whole = scale === 0 ? digits : digits.slice(0, -scale);
  const fraction = scale === 0 ? "" : digits.slice(-scale).replace(/0+$/, "");
  return (negative ? "-" : "") + whole + (fraction ? "." + fraction : "");
}

function greatestCommonDivisor(left: bigint, right: bigint): bigint {
  let a = left < 0n ? -left : left;
  let b = right < 0n ? -right : right;
  while (b !== 0n) { const remainder = a % b; a = b; b = remainder; }
  return a;
}

/** Exact finite-decimal division; repeating decimals fail closed instead of being rounded. */
function divideDecimalExact(value: string, divisor: string): string | null {
  const numeratorParts = decimalParts(value);
  const divisorParts = decimalParts(divisor);
  if (!numeratorParts || !divisorParts || divisorParts.integer <= 0n) return null;
  let numerator = numeratorParts.integer * 10n ** BigInt(divisorParts.scale);
  let denominator = divisorParts.integer * 10n ** BigInt(numeratorParts.scale);
  const gcd = greatestCommonDivisor(numerator, denominator);
  numerator /= gcd;
  denominator /= gcd;
  let twos = 0;
  let fives = 0;
  while (denominator % 2n === 0n) { denominator /= 2n; twos++; }
  while (denominator % 5n === 0n) { denominator /= 5n; fives++; }
  if (denominator !== 1n) return null;
  const scale = Math.max(twos, fives);
  numerator *= 2n ** BigInt(scale - twos);
  numerator *= 5n ** BigInt(scale - fives);
  return formatScaledInteger(numerator, scale);
}

function multiplyDecimalExact(left: string, right: string): string | null {
  const a = decimalParts(left);
  const b = decimalParts(right);
  if (!a || !b) return null;
  return formatScaledInteger(a.integer * b.integer, a.scale + b.scale);
}

function validScale(value: number | undefined): value is number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 && value <= 24;
}

function normalizeAlcorPrice(raw: string, profile: Pick<MarketCalibrationProfile, "lotSize" | "baseDecimals" | "quoteDecimals">): string | null {
  if (!/^(?:0|[1-9]\d*)$/.test(raw) ||
      !profile.lotSize || !/^[1-9]\d*$/.test(profile.lotSize) ||
      !validScale(profile.baseDecimals) || !validScale(profile.quoteDecimals)) return null;
  const denominator = BigInt(profile.lotSize) * 10n ** BigInt(profile.quoteDecimals);
  const numerator = BigInt(raw) * 10n ** BigInt(profile.baseDecimals) * 10n ** 24n;
  return formatScaledInteger((numerator + denominator / 2n) / denominator, 24);
}

export function normalizeMarketPrice(raw: string, profile: MarketCalibrationProfile): string | null {
  if (typeof raw !== "string" || finitePositive(raw) === null) return null;
  const encoding = profile.priceEncoding ?? "decimal";
  let normalized: string | null;
  if (encoding === "decimal") normalized = raw;
  else if (encoding === "integer_scaled") {
    if (!/^[1-9]\d*$/.test(raw) || !validScale(profile.priceDecimals)) return null;
    normalized = formatScaledInteger(BigInt(raw), profile.priceDecimals);
  } else normalized = normalizeAlcorPrice(raw, profile);
  if (normalized === null) return null;
  return profile.priceDisplayDivisor
    ? divideDecimalExact(normalized, profile.priceDisplayDivisor)
    : normalized;
}

export function normalizeMarketQuantity(raw: string, profile: MarketCalibrationProfile): string | null {
  if (typeof raw !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw)) return null;
  const encoding = profile.quantityEncoding ?? "decimal";
  let normalized: string | null;
  if (encoding === "decimal") normalized = raw;
  else if (encoding === "integer_scaled") {
    if (!/^[1-9]\d*$/.test(raw) || !validScale(profile.sizeDecimals)) return null;
    normalized = formatScaledInteger(BigInt(raw), profile.sizeDecimals);
  } else {
    const quantity = decimalParts(raw);
    if (!quantity || !profile.lotSize || !/^[1-9]\d*$/.test(profile.lotSize) ||
        !validScale(profile.baseDecimals)) return null;
    const numerator = quantity.integer * BigInt(profile.lotSize);
    const scale = quantity.scale + profile.baseDecimals;
    normalized = formatScaledInteger(numerator, scale);
  }
  if (normalized === null) return null;
  return profile.quantityDisplayMultiplier
    ? multiplyDecimalExact(normalized, profile.quantityDisplayMultiplier)
    : normalized;
}

export function createAlcorCalibrationProfile(spec: {
  lotSize: string;
  tickSize: string;
  baseDecimals: number;
  quoteDecimals: number;
  maxQuoteAgeMs?: number;
}): MarketCalibrationProfile {
  const normalizedTick = normalizeAlcorPrice(spec.tickSize, spec);
  if (!normalizedTick || finitePositive(normalizedTick) === null ||
      !Number.isSafeInteger(spec.baseDecimals) || spec.baseDecimals < 0 || spec.baseDecimals > 24 ||
      !Number.isSafeInteger(spec.quoteDecimals) || spec.quoteDecimals < 0 || spec.quoteDecimals > 24) {
    throw new RangeError("Alcor market metadata is incomplete or invalid");
  }
  return Object.freeze({
    priceEncoding: "alcor_quote_units_per_lot",
    quantityEncoding: "alcor_lots",
    lotSize: spec.lotSize,
    baseDecimals: spec.baseDecimals,
    quoteDecimals: spec.quoteDecimals,
    tickSize: normalizedTick,
    pricePrecision: decimalPrecision(normalizedTick) ?? undefined,
    quantityPrecision: spec.baseDecimals,
    ...(spec.maxQuoteAgeMs === undefined ? {} : { maxQuoteAgeMs: spec.maxQuoteAgeMs }),
  });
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
  const normalizedBid = normalizeMarketPrice(raw.bid, profile);
  const normalizedAsk = normalizeMarketPrice(raw.ask, profile);
  const bid = normalizedBid === null ? null : finitePositive(normalizedBid);
  const ask = normalizedAsk === null ? null : finitePositive(normalizedAsk);
  const crossedBook = bid !== null && ask !== null && bid > ask;
  const precisionValid = profile.pricePrecision === undefined
    ? null
    : normalizedBid !== null && normalizedAsk !== null &&
      decimalPrecision(normalizedBid) !== null && decimalPrecision(normalizedAsk) !== null &&
      decimalPrecision(normalizedBid)! <= profile.pricePrecision &&
      decimalPrecision(normalizedAsk)! <= profile.pricePrecision;
  const tickAligned = profile.tickSize === undefined || normalizedBid === null || normalizedAsk === null
    ? null
    : isTickAligned(normalizedBid, profile.tickSize) === true &&
      isTickAligned(normalizedAsk, profile.tickSize) === true;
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
    normalized: Object.freeze({ bid: normalizedBid, ask: normalizedAsk }),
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
export interface BiQuoteSymbolMetadata {
  name?: string | null;
  type?: string | null;
  digits?: number | null;
  tickSize?: number | string | null;
  tickValue?: number | string | null;
  contractSize?: number | string | null;
}

/**
 * Maps only explicit BiQuote symbol specification fields. Indicative quotes
 * are L1 bid/ask data: this mapping deliberately does not infer trades,
 * volume semantics, market depth, or session calendars.
 */
export function marketCalibrationProfileFromBiQuoteSymbol(
  symbol: BiQuoteSymbolMetadata,
): MarketCalibrationProfile {
  const profile: MarketCalibrationProfile = { depthSemantics: "none" };
  const digits = symbol.digits;
  if (typeof digits === "number" && Number.isSafeInteger(digits) && digits >= 0 && digits <= 24) {
    profile.pricePrecision = digits;
  }
  const decimalText = (value: number | string | null | undefined): string | null => {
    if (typeof value === "number") {
      if (!Number.isFinite(value) || value <= 0) return null;
      const text = String(value);
      return /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text) ? text : null;
    }
    return typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) &&
      finitePositive(value) !== null ? value : null;
  };
  const tickSize = decimalText(symbol.tickSize);
  const tickValue = decimalText(symbol.tickValue);
  const contractSize = decimalText(symbol.contractSize);
  if (tickSize) {
    profile.tickSize = tickSize;
    if (profile.pricePrecision === undefined) profile.pricePrecision = decimalPrecision(tickSize) ?? undefined;
  }
  if (tickValue) profile.tickValue = tickValue;
  if (contractSize) profile.contractSize = contractSize;
  return Object.freeze(profile);
}

type ProviderMetadataRecord = Record<string, unknown>;

function metadataRecord(value: unknown, label: string): ProviderMetadataRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(label + " must be an object");
  }
  return value as ProviderMetadataRecord;
}

function requiredMetadataDecimal(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) || finitePositive(value) === null) {
    throw new RangeError(label + " must be a positive exact decimal string");
  }
  return value;
}

function optionalMetadataDecimal(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) {
    throw new RangeError(label + " must be an exact decimal string");
  }
  return finitePositive(value) === null ? undefined : value;
}

function optionalMetadataScale(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 24) {
    throw new RangeError(label + " must be an integer from 0 to 24");
  }
  return value;
}

function metadataFilter(filters: unknown, filterType: string): ProviderMetadataRecord | undefined {
  if (!Array.isArray(filters)) throw new TypeError("Provider filters must be an array");
  const found = filters.find(item => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return false;
    return (item as ProviderMetadataRecord).filterType === filterType;
  });
  return found ? metadataRecord(found, filterType + " filter") : undefined;
}

/** Binance Spot exchangeInfo filters are symbol-specific trading rules. */
export function marketCalibrationProfileFromBinanceSpotSymbol(symbol: unknown): MarketCalibrationProfile {
  const row = metadataRecord(symbol, "Binance Spot symbol");
  const filters = row.filters;
  const priceFilter = metadataFilter(filters, "PRICE_FILTER");
  const lotFilter = metadataFilter(filters, "LOT_SIZE");
  const marketLotFilter = metadataFilter(filters, "MARKET_LOT_SIZE");
  const notionalFilter = metadataFilter(filters, "NOTIONAL") ?? metadataFilter(filters, "MIN_NOTIONAL");
  if (!priceFilter || !lotFilter) throw new RangeError("Binance Spot PRICE_FILTER and LOT_SIZE are required");
  const tickSize = optionalMetadataDecimal(priceFilter.tickSize, "Binance tickSize");
  const quantityIncrement = requiredMetadataDecimal(lotFilter.stepSize, "Binance LOT_SIZE stepSize");
  const profile: MarketCalibrationProfile = {
    ...(tickSize ? { tickSize, pricePrecision: decimalPrecision(tickSize) ?? undefined } : {}),
    quantityIncrement,
    quantityPrecision: decimalPrecision(quantityIncrement) ?? undefined,
    minPrice: optionalMetadataDecimal(priceFilter.minPrice, "Binance minPrice"),
    maxPrice: optionalMetadataDecimal(priceFilter.maxPrice, "Binance maxPrice"),
    minQuantity: optionalMetadataDecimal(lotFilter.minQty, "Binance minQty"),
    maxQuantity: optionalMetadataDecimal(lotFilter.maxQty, "Binance maxQty"),
    minNotional: optionalMetadataDecimal(notionalFilter?.minNotional ?? notionalFilter?.notional, "Binance minNotional"),
    marketQuantityIncrement: optionalMetadataDecimal(marketLotFilter?.stepSize, "Binance MARKET_LOT_SIZE stepSize"),
    marketMinQuantity: optionalMetadataDecimal(marketLotFilter?.minQty, "Binance MARKET_LOT_SIZE minQty"),
    marketMaxQuantity: optionalMetadataDecimal(marketLotFilter?.maxQty, "Binance MARKET_LOT_SIZE maxQty"),
    marketStatus: typeof row.status === "string" ? row.status : undefined,
    depthSemantics: "L1",
  };
  return Object.freeze(Object.fromEntries(Object.entries(profile).filter(([, value]) => value !== undefined)) as MarketCalibrationProfile);
}

/**
 * Lighter's supported_*_decimals describe supported order precision; price_decimals
 * and size_decimals are order integer-scaling metadata. Market-data frames carry
 * decimal strings, so this mapper keeps them decimal, applies the documented display
 * multiplier separately, and deliberately does not infer a tick size.
 */
export function marketCalibrationProfileFromLighterMarket(detail: unknown): MarketCalibrationProfile {
  const row = metadataRecord(detail, "Lighter market detail");
  const orderPricePrecision = optionalMetadataScale(row.supported_price_decimals, "Lighter supported_price_decimals");
  const orderQuantityPrecision = optionalMetadataScale(row.supported_size_decimals, "Lighter supported_size_decimals");
  const multiplier = optionalMetadataDecimal(row.multiplier, "Lighter multiplier");
  return Object.freeze({
    ...(orderPricePrecision === undefined ? {} : { orderPricePrecision }),
    ...(orderQuantityPrecision === undefined ? {} : { orderQuantityPrecision }),
    ...(multiplier === undefined ? {} : {
      priceDisplayDivisor: multiplier,
      quantityDisplayMultiplier: multiplier,
    }),
    ...(typeof row.status === "string" ? { marketStatus: row.status } : {}),
    depthSemantics: "L2",
  });
}

/** Strike market rules may be supplied by /v2/markets and /v2/exchangeInfo. */
export function marketCalibrationProfileFromStrikeMarket(
  market: unknown,
  exchangeInfoSymbol?: unknown,
): MarketCalibrationProfile {
  const row = metadataRecord(market, "Strike market");
  const info = exchangeInfoSymbol === undefined ? {} : metadataRecord(exchangeInfoSymbol, "Strike exchangeInfo symbol");
  const filters = info.filters;
  const priceFilter = filters === undefined ? undefined : metadataFilter(filters, "PRICE_FILTER");
  const lotFilter = filters === undefined ? undefined : metadataFilter(filters, "LOT_SIZE");
  const marketLotFilter = filters === undefined ? undefined : metadataFilter(filters, "MARKET_LOT_SIZE");
  const notionalFilter = filters === undefined ? undefined : metadataFilter(filters, "MIN_NOTIONAL");
  const tickSize = optionalMetadataDecimal(row.order_tick_price, "Strike order_tick_price") ??
    optionalMetadataDecimal(priceFilter?.tickSize, "Strike PRICE_FILTER tickSize");
  const quantityIncrement = optionalMetadataDecimal(row.order_limit_step_size, "Strike order_limit_step_size") ??
    optionalMetadataDecimal(lotFilter?.stepSize, "Strike LOT_SIZE stepSize");
  if (!tickSize || !quantityIncrement) throw new RangeError("Strike tick size and limit step size are required");
  const profile: MarketCalibrationProfile = {
    tickSize,
    pricePrecision: optionalMetadataScale(info.pricePrecision, "Strike pricePrecision") ?? decimalPrecision(tickSize) ?? undefined,
    quantityIncrement,
    quantityPrecision: optionalMetadataScale(info.quantityPrecision, "Strike quantityPrecision") ?? decimalPrecision(quantityIncrement) ?? undefined,
    minPrice: optionalMetadataDecimal(priceFilter?.minPrice, "Strike minPrice"),
    maxPrice: optionalMetadataDecimal(priceFilter?.maxPrice, "Strike maxPrice"),
    minQuantity: optionalMetadataDecimal(row.order_limit_min_size ?? lotFilter?.minQty, "Strike minimum limit quantity"),
    maxQuantity: optionalMetadataDecimal(row.order_limit_max_size ?? lotFilter?.maxQty, "Strike maximum limit quantity"),
    minNotional: optionalMetadataDecimal(row.order_min_notional ?? notionalFilter?.notional, "Strike min notional"),
    marketQuantityIncrement: optionalMetadataDecimal(row.order_market_step_size ?? marketLotFilter?.stepSize, "Strike market step size"),
    marketMinQuantity: optionalMetadataDecimal(row.order_market_min_size ?? marketLotFilter?.minQty, "Strike market min size"),
    marketMaxQuantity: optionalMetadataDecimal(row.order_market_max_size ?? marketLotFilter?.maxQty, "Strike market max size"),
    marketStatus: typeof row.status === "string" ? row.status : undefined,
  };
  return Object.freeze(Object.fromEntries(Object.entries(profile).filter(([, value]) => value !== undefined)) as MarketCalibrationProfile);
}

/** Alcor price/tick units are quote-minimal-units per lot; quantities are lots. */
export function marketCalibrationProfileFromAlcorMarket(market: unknown): MarketCalibrationProfile {
  const row = metadataRecord(market, "Alcor market");
  const base = metadataRecord(row.base, "Alcor base token");
  const quote = metadataRecord(row.quote, "Alcor quote token");
  const lotSize = requiredMetadataDecimal(row.lot_size, "Alcor lot_size");
  const tickSize = requiredMetadataDecimal(row.tick_size, "Alcor tick_size");
  const baseDecimals = optionalMetadataScale(base.precision, "Alcor base precision");
  const quoteDecimals = optionalMetadataScale(quote.precision, "Alcor quote precision");
  if (baseDecimals === undefined || quoteDecimals === undefined) {
    throw new RangeError("Alcor base and quote token precision are required");
  }
  const profile = createAlcorCalibrationProfile({ lotSize, tickSize, baseDecimals, quoteDecimals });
  const minNotionalRaw = optionalMetadataDecimal(row.min_notional, "Alcor min_notional");
  const minNotional = minNotionalRaw
    ? normalizeMarketPrice(minNotionalRaw, { priceEncoding: "integer_scaled", priceDecimals: quoteDecimals }) ?? undefined
    : undefined;
  return Object.freeze({
    ...profile,
    ...(minNotional ? { minNotional } : {}),
    ...(row.paused === 0 || row.paused === false ? { marketStatus: "active" } :
      row.paused === 1 || row.paused === true ? { marketStatus: "paused" } : {}),
    depthSemantics: "MBO_L3",
  });
}

/** Hibachi public exchange-info contract fields are decimal strings. */
export function marketCalibrationProfileFromHibachiContract(contract: unknown): MarketCalibrationProfile {
  const row = metadataRecord(contract, "Hibachi contract");
  const tickSize = requiredMetadataDecimal(row.tick_size, "Hibachi tick_size");
  const quantityIncrement = requiredMetadataDecimal(row.step_size, "Hibachi step_size");
  const underlyingDecimals = optionalMetadataScale(row.underlying_decimals, "Hibachi underlying_decimals");
  const profile: MarketCalibrationProfile = {
    tickSize,
    pricePrecision: decimalPrecision(tickSize) ?? undefined,
    quantityIncrement,
    quantityPrecision: underlyingDecimals ?? decimalPrecision(quantityIncrement) ?? undefined,
    minQuantity: optionalMetadataDecimal(row.min_order_size, "Hibachi min_order_size"),
    minNotional: optionalMetadataDecimal(row.min_notional, "Hibachi min_notional"),
    marketStatus: typeof row.status === "string" ? row.status : undefined,
    depthSemantics: "L2",
  };
  return Object.freeze(Object.fromEntries(Object.entries(profile).filter(([, value]) => value !== undefined)) as MarketCalibrationProfile);
}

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
    if (typeof instrument.pricePrecision === "number" && validScale(instrument.pricePrecision)) profile.pricePrecision = instrument.pricePrecision;
    if (typeof instrument.quantityIncrement === "string" &&
        finitePositive(instrument.quantityIncrement) !== null) {
      profile.quantityIncrement = instrument.quantityIncrement;
      profile.quantityPrecision = decimalPrecision(instrument.quantityIncrement) ?? undefined;
    }
    if (typeof instrument.quantityPrecision === "number" && validScale(instrument.quantityPrecision)) profile.quantityPrecision = instrument.quantityPrecision;
    if (typeof instrument.contractMultiplier === "string" &&
        finitePositive(instrument.contractMultiplier) !== null) {
      profile.contractMultiplier = instrument.contractMultiplier;
    }
    if (typeof instrument.contractSize === "string" && finitePositive(instrument.contractSize) !== null) {
      profile.contractSize = instrument.contractSize;
    }
    if (typeof instrument.tickValue === "string" && finitePositive(instrument.tickValue) !== null) {
      profile.tickValue = instrument.tickValue;
    }
    if (typeof instrument.lotSize === "string" && finitePositive(instrument.lotSize) !== null) {
      profile.lotSize = instrument.lotSize;
    }
    if (typeof instrument.sessionCalendarId === "string" && instrument.sessionCalendarId.trim()) {
      profile.marketSession = instrument.sessionCalendarId;
    }
    profiles[instrument.canonicalId] = Object.freeze(profile);
  }
  return Object.freeze({ instruments: Object.freeze(profiles) });
}


export {
  rollingMedian,
  rollingMad,
  normalizeByRollingVolatility,
  calibrateConfidence,
} from "./marketCalibrationStatistics";

export type {
  RollingVolatilityObservation,
  ConfidenceObservation,
  ConfidenceCalibrationBin,
  CalibratedConfidenceSample,
  ConfidenceCalibrationResult,
  ConfidenceCalibrationOptions,
} from "./marketCalibrationStatistics";
