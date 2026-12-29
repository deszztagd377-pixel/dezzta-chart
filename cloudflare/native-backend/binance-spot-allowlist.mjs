import { isValidSpotSymbol } from "./spot-instrument-contract.mjs";

const MAX_BINANCE_SPOT_ALLOWLIST_SYMBOLS = 150;
const ALL_TRADING_SPOT = "ALL_TRADING_SPOT";

/**
 * Parse the owner-configured Binance Spot catalogue allowlist strictly.
 * Invalid, duplicate, blank, lower-case, or oversized entries fail closed;
 * callers must never silently turn a malformed list into a partial allowlist.
 */
export function parseBinanceSpotAllowlist(value) {
  if (typeof value !== "string" || value.length === 0) {
    return { valid: false, symbols: [], reason: "allowlist_missing" };
  }
  if (value === ALL_TRADING_SPOT) {
    return { valid: true, symbols: [], allTradingSpot: true, reason: null };
  }
  const symbols = value.split(",").map(item => item.trim());
  if (symbols.length === 0 || symbols.length > MAX_BINANCE_SPOT_ALLOWLIST_SYMBOLS) {
    return { valid: false, symbols: [], reason: "allowlist_size_invalid" };
  }
  if (symbols.some(symbol => !isValidSpotSymbol(symbol))) {
    return { valid: false, symbols: [], reason: "allowlist_symbol_invalid" };
  }
  if (new Set(symbols).size !== symbols.length) {
    return { valid: false, symbols: [], reason: "allowlist_duplicate_symbol" };
  }
  return { valid: true, symbols, reason: null };
}
