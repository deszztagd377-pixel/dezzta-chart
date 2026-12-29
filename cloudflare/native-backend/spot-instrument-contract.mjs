// Independent canonical identity contract for Binance Spot instruments.
// Deliberately separate from OHLCV derivatives series (seriesType=contract).
export const SPOT_PROTOCOL_VERSION = 1;
export const SPOT_PROVIDER = "binance_spot";
export const SPOT_DATASET = "SPOT";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SYMBOL = /^[\p{Lu}\p{Lt}\p{Lo}\p{N}]{2,24}$/u;
const CURRENCY = /^[\p{Lu}\p{Lt}\p{Lo}\p{N}]{1,16}$/u;

export function isValidSpotSymbol(value) { return typeof value === "string" && SYMBOL.test(value); }
export function isValidSpotAsset(value) { return typeof value === "string" && CURRENCY.test(value); }

export function normalizeSpotInstrumentIdentity(value, { allowedSymbols } = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Spot instrument identity is required");
  }
  const expected = ["provider", "dataset", "marketType", "symbol", "baseAsset", "quoteAsset", "canonicalInstrumentId"];
  const keys = Object.keys(value).sort();
  if (keys.join(",") !== [...expected].sort().join(",")) {
    throw new TypeError("Exact Spot instrument identity fields are required");
  }
  if (value.provider !== SPOT_PROVIDER || value.dataset !== SPOT_DATASET || value.marketType !== "spot") {
    throw new TypeError("Unsupported provider, dataset, or market type");
  }
  if (typeof value.symbol !== "string" || !SYMBOL.test(value.symbol) ||
      !(allowedSymbols instanceof Set) || !allowedSymbols.has(value.symbol)) {
    throw new TypeError("Spot symbol is not in the explicit allow-list");
  }
  if (typeof value.baseAsset !== "string" || !CURRENCY.test(value.baseAsset) ||
      typeof value.quoteAsset !== "string" || !CURRENCY.test(value.quoteAsset) ||
      value.baseAsset === value.quoteAsset) {
    throw new TypeError("Invalid Spot base/quote asset identity");
  }
  if (value.symbol !== value.baseAsset + value.quoteAsset) {
    throw new TypeError("Spot symbol does not match base/quote assets");
  }
  if (typeof value.canonicalInstrumentId !== "string" || !UUID.test(value.canonicalInstrumentId)) {
    throw new TypeError("Invalid canonical Spot instrument ID");
  }
  return Object.freeze({
    provider: SPOT_PROVIDER,
    dataset: SPOT_DATASET,
    marketType: "spot",
    symbol: value.symbol,
    baseAsset: value.baseAsset,
    quoteAsset: value.quoteAsset,
    canonicalInstrumentId: value.canonicalInstrumentId.toLowerCase(),
  });
}

export function createSpotProviderMapping(identity, {
  allowedSymbols,
  validFromNs,
  createdAtMs,
} = {}) {
  const normalized = normalizeSpotInstrumentIdentity(identity, { allowedSymbols });
  if (typeof validFromNs !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(validFromNs) ||
      BigInt(validFromNs) > 9223372036854775807n) {
    throw new TypeError("Spot mapping validFromNs must be an integer nanosecond string");
  }
  if (!Number.isSafeInteger(createdAtMs) || createdAtMs < 0) {
    throw new TypeError("Spot mapping createdAtMs must be a non-negative safe integer");
  }
  return Object.freeze({
    provider: normalized.provider,
    dataset: normalized.dataset,
    marketType: normalized.marketType,
    symbol: normalized.symbol,
    baseAsset: normalized.baseAsset,
    quoteAsset: normalized.quoteAsset,
    canonicalInstrumentId: normalized.canonicalInstrumentId,
    validFromNs,
    validToNs: null,
    createdAtMs,
  });
}

const SPOT_EVENT_TYPES = new Set(["trade", "kline", "book_ticker", "depth_update"]);

export function bindSpotMarketEventToInstrument(event, identity, { allowedSymbols } = {}) {
  const normalized = normalizeSpotInstrumentIdentity(identity, { allowedSymbols });
  if (!event || typeof event !== "object" || Array.isArray(event) ||
      event.provider !== SPOT_PROVIDER ||
      !SPOT_EVENT_TYPES.has(event.type) ||
      event.symbol !== normalized.symbol) {
    throw new TypeError("Market event does not match the canonical Spot instrument");
  }
  return Object.freeze({
    ...event,
    provider: SPOT_PROVIDER,
    dataset: SPOT_DATASET,
    marketType: "spot",
    canonicalInstrumentId: normalized.canonicalInstrumentId,
  });
}
