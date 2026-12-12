// Cloudflare-native OHLCV protocol v1 contract primitives.
// Kept independent from BIQUOTE quote contracts; no provider or network access.
export const OHLCV_PROTOCOL_VERSION = 1;
export const OHLCV_CURSOR_SCOPE = "global-outbox-filtered-by-exact-series";
export const OHLCV_SERIES_FIELDS = Object.freeze([
  "provider", "dataset", "publisherId", "instrumentId", "seriesType",
  "rawSymbol", "timeframe", "bucketPolicy", "calendarId", "calendarVersion",
  "canonicalInstrumentId",
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$/;
const MAX_I64 = 9223372036854775807n;
const TIMEFRAMES = new Set(["1s","5s","15s","30s","45s","1m","3m","5m","15m","30m","45m","1h","2h","4h","1d","1w","1M","3M"]);
const BUCKETS = new Set(["UTC_LEGACY","UTC_FIXED_V1","CME_SESSION_V1"]);
const COMPLETENESS = new Set(["unknown","open","partial","complete"]);
const ORIGINS = new Set(["provider","derived"]);
const SEQUENCE_ORIGINS = new Set(["local","provider"]);

function decimalParts(value, name) {
  if (typeof value !== "string" || value.length > 128 || !DECIMAL.test(value)) {
    throw new TypeError(`${name} must be a plain decimal string`);
  }
  const negative = value.startsWith("-");
  const raw = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = raw.split(".");
  return { negative, whole: whole.replace(/^0+(?=\\d)/, ""), fraction };
}
function compareDecimal(a, b) {
  const scale = Math.max(a.fraction.length, b.fraction.length);
  const left = BigInt((a.negative ? "-" : "") + a.whole + a.fraction.padEnd(scale, "0"));
  const right = BigInt((b.negative ? "-" : "") + b.whole + b.fraction.padEnd(scale, "0"));
  return left < right ? -1 : left > right ? 1 : 0;
}
function timestamp(value, name, { nullable = false } = {}) {
  if (nullable && value === null) return null;
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(value) || BigInt(value) > MAX_I64) {
    throw new TypeError(`${name} must be a signed-64-bit nanosecond decimal string`);
  }
  return value;
}

export function normalizeOhlcvSeriesIdentity(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Exact OHLCV series identity fields are required");
  }
  const keys = Object.keys(value).sort();
  const expected = [...OHLCV_SERIES_FIELDS].sort();
  const hasSeriesKey = Object.hasOwn(value, "seriesKey");
  if (keys.filter(key => key !== "seriesKey").join(",") !== expected.join(",") ||
      (hasSeriesKey && (typeof value.seriesKey !== "string" ||
        !/^[A-Za-z0-9._:-]{1,128}$/.test(value.seriesKey)))) {
    throw new TypeError("Exact OHLCV series identity fields are required");
  }
  const out = Object.fromEntries(OHLCV_SERIES_FIELDS.map(key => [key, value[key]]));
  if (typeof out.provider !== "string" || !/^[a-z0-9._-]{1,32}$/.test(out.provider)) throw new TypeError("Invalid provider");
  if (typeof out.dataset !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(out.dataset)) throw new TypeError("Invalid dataset");
  for (const field of ["publisherId", "instrumentId"]) {
    if (!Number.isSafeInteger(out[field]) || out[field] <= 0) throw new TypeError(`Invalid ${field}`);
  }
  if (out.seriesType !== "contract") throw new TypeError("Unsupported series type");
  if (typeof out.rawSymbol !== "string" || !out.rawSymbol.trim() || out.rawSymbol.length > 128 || out.rawSymbol !== out.rawSymbol.trim()) throw new TypeError("Invalid raw symbol");
  if (typeof out.timeframe !== "string" || !TIMEFRAMES.has(out.timeframe)) throw new TypeError("Unsupported timeframe");
  if (!BUCKETS.has(out.bucketPolicy)) throw new TypeError("Unsupported bucket policy");
  if (typeof out.calendarId !== "string" || out.calendarId.length > 128 ||
      typeof out.calendarVersion !== "string" || out.calendarVersion.length > 64) throw new TypeError("Invalid calendar identity");
  if (out.bucketPolicy === "CME_SESSION_V1") {
    if (!["1d","1w","1M","3M"].includes(out.timeframe) || !out.calendarId || !out.calendarVersion) throw new TypeError("CME session identity requires a supported timeframe and exact calendar release");
  } else if (out.calendarId || out.calendarVersion) throw new TypeError("UTC bucket identity cannot include a session calendar");
  if (typeof out.canonicalInstrumentId !== "string" || !UUID.test(out.canonicalInstrumentId)) throw new TypeError("Invalid canonical instrument ID");
  out.canonicalInstrumentId = out.canonicalInstrumentId.toLowerCase();
  return Object.freeze(out);
}

export function validateOhlcvBarV1(value, expectedIdentity) {
  const identity = normalizeOhlcvSeriesIdentity(expectedIdentity);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("OHLCV bar must be an object");
  const identityMap = {
    provider: identity.provider, dataset: identity.dataset, publisherId: identity.publisherId,
    instrumentId: identity.instrumentId, rawSymbol: identity.rawSymbol, seriesType: identity.seriesType,
    timeframe: identity.timeframe, bucketPolicy: identity.bucketPolicy,
    calendarId: identity.calendarId, calendarVersion: identity.calendarVersion,
  };
  for (const [key, expected] of Object.entries(identityMap)) if (value[key] !== expected) throw new TypeError(`OHLCV bar series mismatch: ${key}`);
  const tsStartNs = timestamp(value.tsStartNs, "tsStartNs");
  const tsEventNs = timestamp(value.tsEventNs, "tsEventNs");
  const tsReceivedNs = timestamp(value.tsReceivedNs, "tsReceivedNs");
  const tsProviderOutNs = timestamp(value.tsProviderOutNs, "tsProviderOutNs", { nullable: true });
  if (!Number.isSafeInteger(value.sequence) || value.sequence < 0) throw new TypeError("Invalid local sequence");
  if (!SEQUENCE_ORIGINS.has(value.sequenceOrigin)) throw new TypeError("Invalid sequence origin");
  if (!ORIGINS.has(value.origin)) throw new TypeError("Invalid bar origin");
  if (!COMPLETENESS.has(value.completeness)) throw new TypeError("Invalid bar completeness");
  const open = decimalParts(value.open, "open");
  const high = decimalParts(value.high, "high");
  const low = decimalParts(value.low, "low");
  const close = decimalParts(value.close, "close");
  const volume = decimalParts(value.volume, "volume");
  if (volume.negative || compareDecimal(high, low) < 0 ||
      compareDecimal(high, open) < 0 || compareDecimal(high, close) < 0 ||
      compareDecimal(low, open) > 0 || compareDecimal(low, close) > 0) {
    throw new TypeError("OHLCV price/volume invariants failed");
  }
  return Object.freeze({
    ...identityMap, tsStartNs, open: value.open, high: value.high, low: value.low,
    close: value.close, volume: value.volume, tsEventNs, tsReceivedNs,
    tsProviderOutNs, sequence: value.sequence, sequenceOrigin: value.sequenceOrigin,
    origin: value.origin, completeness: value.completeness,
  });
}
