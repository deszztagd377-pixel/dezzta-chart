export const BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS = 10_000;
export const BINANCE_PUBLIC_REST_TIMEOUT_MS = 12_000;
export const BINANCE_PUBLIC_REST_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

async function readBoundedJson(response: Response): Promise<unknown> {
  const declaredLength = response.headers?.get("content-length");
  if (declaredLength && /^\d+$/.test(declaredLength) &&
      Number(declaredLength) > BINANCE_PUBLIC_REST_MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("Binance public REST response exceeds the 8 MiB safety limit.");
  }

  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > BINANCE_PUBLIC_REST_MAX_RESPONSE_BYTES) {
      throw new Error("Binance public REST response exceeds the 8 MiB safety limit.");
    }
    return JSON.parse(text);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > BINANCE_PUBLIC_REST_MAX_RESPONSE_BYTES) {
        await reader.cancel("Binance public REST response exceeded the byte limit.");
        throw new Error("Binance public REST response exceeds the 8 MiB safety limit.");
      }
      chunks.push(value);
    }

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    try { await reader.cancel(error); } catch {}
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function fetchBinancePublicJson(
  url: string,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<{ response: Response; payload: unknown }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  let timedOut = false;
  const forwardAbort = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) forwardAbort();
  else options.signal?.addEventListener("abort", forwardAbort, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("Binance public REST request timed out."));
  }, BINANCE_PUBLIC_REST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: controller.signal,
    });
    let payload: unknown = null;
    if (response.ok) payload = await readBoundedJson(response);
    else await response.body?.cancel();
    return { response, payload };
  } catch (error) {
    if (timedOut) {
      throw new Error(`Binance public REST request timed out after ${BINANCE_PUBLIC_REST_TIMEOUT_MS} ms.`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", forwardAbort);
  }
}

export interface BinanceSpotBookTicker {
  symbol: string;
  bidPrice: number;
  bidQuantity: number;
  askPrice: number;
  askQuantity: number;
  receivedAtMs: number;
}

export interface BinanceSpotBookTickerSnapshot {
  source: "binance_spot_public_rest";
  requestCount: 1;
  receivedAtMs: number;
  requestedSymbols: number;
  returnedSymbols: number;
  missingSymbols: string[];
  tickers: BinanceSpotBookTicker[];
}

export interface BinanceSpotTopOfBookAnalysis {
  spread: number;
  spreadBps: number;
  bidNotional: number;
  askNotional: number;
  imbalance: number;
}

function positiveNumber(value: unknown): number | null {
  // Binance returns canonical decimal strings. Reject whitespace, signs,
  // exponent notation and leading-zero variants instead of coercing them.
  if (typeof value !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Fetches one public all-symbol bookTicker snapshot and filters it to the
 * already-authorized app catalogue. This is REST polling on explicit user
 * action, not a WebSocket subscription and not a full-depth order book.
 */
export async function fetchBinanceSpotBookTickerSnapshot(options: {
  instruments: readonly { rawSymbol: string }[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<BinanceSpotBookTickerSnapshot> {
  if (!Array.isArray(options.instruments) || options.instruments.length < 1 ||
      options.instruments.length > BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS) {
    throw new Error(`Scanner catalogue must contain between 1 and ${BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS.toLocaleString("en-US")} instruments.`);
  }
  const symbols = options.instruments.map(item => item?.rawSymbol);
  if (symbols.some(symbol => typeof symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(symbol))) {
    throw new Error("Scanner catalogue contains an invalid Binance Spot symbol.");
  }
  const requested = new Set(symbols as string[]);
  if (requested.size !== symbols.length) {
    throw new Error("Scanner catalogue contains duplicate Binance Spot symbols.");
  }

  const { response, payload } = await fetchBinancePublicJson(
    "https://data-api.binance.vision/api/v3/ticker/bookTicker", options,
  );
  if (!response.ok) {
    throw new Error(response.status === 429
      ? "Binance public REST rate limit reached; wait before refreshing."
      : `Binance public bookTicker request failed (HTTP ${response.status}).`);
  }
  if (!Array.isArray(payload) || payload.length > 10_000) {
    throw new Error("Binance public bookTicker response has an invalid shape.");
  }

  const receivedAtMs = Date.now();
  const bySymbol = new Map<string, BinanceSpotBookTicker>();
  for (const entry of payload) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.symbol !== "string" || !requested.has(row.symbol)) continue;
    if (bySymbol.has(row.symbol)) throw new Error("Binance bookTicker response contains a duplicate symbol.");
    const bidPrice = positiveNumber(row.bidPrice);
    const bidQuantity = positiveNumber(row.bidQty);
    const askPrice = positiveNumber(row.askPrice);
    const askQuantity = positiveNumber(row.askQty);
    if (bidPrice === null || bidQuantity === null || askPrice === null || askQuantity === null ||
        bidPrice >= askPrice) {
      throw new Error(`Binance bookTicker data failed validation for ${row.symbol}.`);
    }
    bySymbol.set(row.symbol, {
      symbol: row.symbol, bidPrice, bidQuantity, askPrice, askQuantity, receivedAtMs,
    });
  }

  const tickers = symbols.flatMap(symbol => {
    const ticker = bySymbol.get(symbol as string);
    return ticker ? [ticker] : [];
  });
  return {
    source: "binance_spot_public_rest",
    requestCount: 1,
    receivedAtMs,
    requestedSymbols: symbols.length,
    returnedSymbols: tickers.length,
    missingSymbols: symbols.filter(symbol => !bySymbol.has(symbol as string)) as string[],
    tickers,
  };
}

/** Quote-notional imbalance at the best bid and best ask only, not full depth. */
export function analyzeBinanceSpotTopOfBook(
  ticker: BinanceSpotBookTicker,
): BinanceSpotTopOfBookAnalysis {
  const spread = ticker.askPrice - ticker.bidPrice;
  // Halve before adding so valid high-magnitude prices do not overflow midpoint.
  const midpoint = ticker.askPrice / 2 + ticker.bidPrice / 2;
  const bidNotional = ticker.bidPrice * ticker.bidQuantity;
  const askNotional = ticker.askPrice * ticker.askQuantity;
  const totalNotional = bidNotional + askNotional;
  const spreadBps = spread / midpoint * 10_000;
  if (![spread, midpoint, bidNotional, askNotional, totalNotional, spreadBps].every(Number.isFinite) ||
      spread <= 0 || midpoint <= 0 || bidNotional <= 0 || askNotional <= 0 || totalNotional <= 0 ||
      spreadBps <= 0) {
    throw new Error("Top-of-book values are outside the supported numeric range.");
  }
  return {
    spread,
    spreadBps,
    bidNotional,
    askNotional,
    imbalance: (bidNotional - askNotional) / totalNotional,
  };
}

export const BINANCE_SPOT_SCANNER_MAX_ROWS = BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS;

export interface BinanceSpotPublicCatalogInstrument {
  rawSymbol: string;
  baseAsset: string;
  quoteAsset: string;
}

export interface BinanceSpotPublicCatalogSnapshot {
  source: "binance_public_exchange_info";
  requestCount: 1;
  receivedAtMs: number;
  scannedSymbols: number;
  eligibleSymbols: number;
  rejectedRows: number;
  instruments: BinanceSpotPublicCatalogInstrument[];
}

/**
 * Read the real public Binance Spot catalogue without creating app/D1 identities.
 * This fallback is only for Level-1 REST scanning; canonical D1 instruments are
 * still required for selected-pair depth streams and cached candle comparisons.
 */
export async function fetchBinanceSpotPublicCatalog(options: {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
} = {}): Promise<BinanceSpotPublicCatalogSnapshot> {
  const { response, payload } = await fetchBinancePublicJson(
    "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false", options,
  );
  if (!response.ok) {
    throw new Error(response.status === 429
      ? "Binance public REST rate limit reached while reading exchangeInfo."
      : `Binance public exchangeInfo request failed (HTTP ${response.status}).`);
  }

  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("Binance public exchangeInfo response has an invalid shape.");
  }
  const symbols = (payload as Record<string, unknown>).symbols;
  if (!Array.isArray(symbols) || symbols.length > BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS) {
    throw new Error("Binance public exchangeInfo symbol list is invalid or exceeds the supported cap.");
  }

  const seen = new Set<string>();
  const instruments: BinanceSpotPublicCatalogInstrument[] = [];
  let rejectedRows = 0;
  for (const entry of symbols) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      rejectedRows += 1;
      continue;
    }
    const row = entry as Record<string, unknown>;
    if (row.status !== "TRADING" || row.isSpotTradingAllowed !== true) continue;

    if (
      typeof row.symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(row.symbol) ||
      typeof row.baseAsset !== "string" || !/^[A-Z0-9]{2,12}$/.test(row.baseAsset) ||
      typeof row.quoteAsset !== "string" || !/^[A-Z0-9]{2,12}$/.test(row.quoteAsset) ||
      row.baseAsset === row.quoteAsset || row.symbol !== row.baseAsset + row.quoteAsset
    ) {
      rejectedRows += 1;
      continue;
    }
    if (seen.has(row.symbol)) {
      throw new Error("Binance public exchangeInfo contains a duplicate active Spot symbol.");
    }
    seen.add(row.symbol);
    instruments.push({
      rawSymbol: row.symbol,
      baseAsset: row.baseAsset,
      quoteAsset: row.quoteAsset,
    });
  }

  instruments.sort((left, right) => left.rawSymbol.localeCompare(right.rawSymbol));
  if (instruments.length === 0) {
    throw new Error("Binance public exchangeInfo returned no valid active Spot symbols.");
  }
  return {
    source: "binance_public_exchange_info",
    requestCount: 1,
    receivedAtMs: Date.now(),
    scannedSymbols: symbols.length,
    eligibleSymbols: instruments.length,
    rejectedRows,
    instruments,
  };
}

export interface BinanceSpotPublicScannerRow {
  rank: number;
  ticker: BinanceSpotBookTicker;
  quoteAsset: string;
  metrics: BinanceSpotTopOfBookAnalysis;
  /** Denominated in quoteAsset; compare only within the same quote asset. */
  bestLevelQuoteNotional: number;
}

function scannerMetricMatches(actual: number, expected: number): boolean {
  return Number.isFinite(actual) && Number.isFinite(expected) &&
    Math.abs(actual - expected) <= Number.EPSILON * Math.max(1, Math.abs(actual), Math.abs(expected)) * 16;
}

/** Reject untrusted/inconsistent Level-1 rows before they can enter rankings. */
function assertRankableScannerRows(rows: readonly BinanceSpotPublicScannerRow[]): void {
  // The provider catalogue may contain up to 10,000 eligible instruments;
  // the public snapshot applies the stricter 3,000-row display cap afterward.
  if (!Array.isArray(rows) || rows.length > BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS) {
    throw new Error("Scanner ranking input exceeds the supported row limit.");
  }
  const seen = new Set<string>();
  for (const row of rows) {
    const ticker = row?.ticker;
    if (!row || typeof row !== "object" || !ticker || typeof ticker !== "object" ||
        typeof ticker.symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(ticker.symbol) ||
        typeof row.quoteAsset !== "string" || !/^[A-Z0-9]{2,12}$/.test(row.quoteAsset) ||
        ticker.symbol.length <= row.quoteAsset.length ||
        !ticker.symbol.endsWith(row.quoteAsset) ||
        !Number.isSafeInteger(ticker.receivedAtMs) || ticker.receivedAtMs <= 0 ||
        seen.has(ticker.symbol)) {
      throw new Error("Scanner ranking input contains invalid or duplicate pair identity.");
    }
    seen.add(ticker.symbol);
    let expected: BinanceSpotTopOfBookAnalysis;
    try {
      expected = analyzeBinanceSpotTopOfBook(ticker);
    } catch {
      throw new Error("Scanner ranking input contains invalid best bid/ask values.");
    }
    if (!row.metrics || !scannerMetricMatches(row.metrics.spread, expected.spread) ||
        !scannerMetricMatches(row.metrics.spreadBps, expected.spreadBps) ||
        !scannerMetricMatches(row.metrics.bidNotional, expected.bidNotional) ||
        !scannerMetricMatches(row.metrics.askNotional, expected.askNotional) ||
        !scannerMetricMatches(row.metrics.imbalance, expected.imbalance) ||
        !scannerMetricMatches(row.bestLevelQuoteNotional, expected.bidNotional + expected.askNotional)) {
      throw new Error("Scanner ranking metrics do not match the observed best bid/ask.");
    }
  }
}

/** Re-ranks only validated observed Level 1 rows; no full-depth or directional inference. */
export function rankBinanceSpotScannerRows(
  rows: readonly BinanceSpotPublicScannerRow[],
  mode: BinanceSpotScannerRankingMode,
): BinanceSpotPublicScannerRow[] {
  if (mode !== "quote_notional" && mode !== "spread" && mode !== "imbalance") {
    throw new Error("Scanner ranking mode is unsupported.");
  }
  assertRankableScannerRows(rows);
  const sorted = [...rows].sort((left, right) => {
    if (mode === "spread") {
      return right.metrics.spreadBps - left.metrics.spreadBps ||
        left.quoteAsset.localeCompare(right.quoteAsset) ||
        right.bestLevelQuoteNotional - left.bestLevelQuoteNotional ||
        left.ticker.symbol.localeCompare(right.ticker.symbol);
    }
    if (mode === "imbalance") {
      return Math.abs(right.metrics.imbalance) - Math.abs(left.metrics.imbalance) ||
        left.quoteAsset.localeCompare(right.quoteAsset) ||
        right.bestLevelQuoteNotional - left.bestLevelQuoteNotional ||
        left.ticker.symbol.localeCompare(right.ticker.symbol);
    }
    return left.quoteAsset.localeCompare(right.quoteAsset) ||
      right.bestLevelQuoteNotional - left.bestLevelQuoteNotional ||
      left.metrics.spreadBps - right.metrics.spreadBps ||
      left.ticker.symbol.localeCompare(right.ticker.symbol);
  });
  return sorted.map((row, index) => ({ ...row, rank: index + 1 }));
}

export type BinanceSpotScannerRankingMode = "quote_notional" | "spread" | "imbalance";

export interface BinanceSpotPublicScannerSnapshot {
  source: "binance_spot_public_rest";
  requestCount: 1;
  receivedAtMs: number;
  scannedSymbols: number;
  /** Number of instruments in the authoritative catalogue supplied to this scan. */
  catalogSymbols: number;
  eligibleSymbols: number;
  /** Catalogue symbols without an accepted, validated provider row; never inferred or filled. */
  missingSymbols: string[];
  rejectedRows: number;
  rows: BinanceSpotPublicScannerRow[];
}

/**
 * One manual public REST snapshot across the real, owner-synced Binance Spot
 * catalogue. Quote assets come from exchangeInfo-backed instrument metadata;
 * notional ranking is grouped by quote asset to avoid comparing unlike units.
 * It never opens a socket and is capped at 10,000 returned rows.
 */
export async function fetchBinanceSpotPublicScannerSnapshot(options: {
  instruments: readonly { rawSymbol: string; baseAsset: string; quoteAsset: string }[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<BinanceSpotPublicScannerSnapshot> {
  if (!Array.isArray(options.instruments) || options.instruments.length < 1 || options.instruments.length > BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS) {
    throw new Error(`Scanner catalogue must contain between 1 and ${BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS.toLocaleString("en-US")} instruments.`);
  }
  const quoteAssetBySymbol = new Map<string, string>();
  for (const instrument of options.instruments) {
    if (!instrument || typeof instrument.rawSymbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(instrument.rawSymbol) ||
        typeof instrument.baseAsset !== "string" || !/^[A-Z0-9]{2,12}$/.test(instrument.baseAsset) ||
        typeof instrument.quoteAsset !== "string" || !/^[A-Z0-9]{2,12}$/.test(instrument.quoteAsset) ||
        instrument.baseAsset === instrument.quoteAsset ||
        instrument.rawSymbol !== instrument.baseAsset + instrument.quoteAsset) {
      throw new Error("Scanner catalogue contains invalid Binance Spot instrument metadata.");
    }
    if (quoteAssetBySymbol.has(instrument.rawSymbol)) throw new Error("Scanner catalogue contains a duplicate Binance Spot symbol.");
    quoteAssetBySymbol.set(instrument.rawSymbol, instrument.quoteAsset);
  }
  const { response, payload } = await fetchBinancePublicJson(
    "https://data-api.binance.vision/api/v3/ticker/bookTicker", options,
  );
  if (!response.ok) {
    throw new Error(response.status === 429
      ? "Binance public REST rate limit reached; wait before refreshing."
      : "Binance public bookTicker request failed (HTTP " + response.status + ").");
  }

  if (!Array.isArray(payload) || payload.length > 10_000) {
    throw new Error("Binance public bookTicker response has an invalid shape.");
  }

  const receivedAtMs = Date.now();
  const bySymbol = new Map<string, BinanceSpotPublicScannerRow>();
  const seenSymbols = new Set<string>();
  const acceptedSymbols = new Set<string>();
  let rejectedRows = 0;
  for (const entry of payload) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      rejectedRows += 1;
      continue;
    }
    const row = entry as Record<string, unknown>;
    if (typeof row.symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(row.symbol)) {
      rejectedRows += 1;
      continue;
    }
    // Valid but uncatalogued exchange symbols are intentionally ignored; malformed
    // rows are counted separately so provider quality is not silently overstated.
    if (!quoteAssetBySymbol.has(row.symbol)) continue;
    if (seenSymbols.has(row.symbol)) {
      throw new Error("Binance public bookTicker response contains a duplicate catalogue symbol.");
    }
    seenSymbols.add(row.symbol);

    const bidPrice = positiveNumber(row.bidPrice);
    const bidQuantity = positiveNumber(row.bidQty);
    const askPrice = positiveNumber(row.askPrice);
    const askQuantity = positiveNumber(row.askQty);
    if (bidPrice === null || bidQuantity === null || askPrice === null || askQuantity === null ||
        bidPrice >= askPrice) {
      rejectedRows += 1;
      continue;
    }

    const ticker: BinanceSpotBookTicker = {
      symbol: row.symbol,
      bidPrice,
      bidQuantity,
      askPrice,
      askQuantity,
      receivedAtMs,
    };
    try {
      const metrics = analyzeBinanceSpotTopOfBook(ticker);
      const bestLevelQuoteNotional = metrics.bidNotional + metrics.askNotional;
      if (!Number.isFinite(bestLevelQuoteNotional) || bestLevelQuoteNotional <= 0) {
        rejectedRows += 1;
        continue;
      }
      bySymbol.set(row.symbol, { rank: 0, ticker, quoteAsset: quoteAssetBySymbol.get(row.symbol)!, metrics, bestLevelQuoteNotional });
      acceptedSymbols.add(row.symbol);
    } catch {
      rejectedRows += 1;
    }
  }

  const missingSymbols = [...quoteAssetBySymbol.keys()].filter(symbol => !acceptedSymbols.has(symbol));
  const ranked = rankBinanceSpotScannerRows(
    [...bySymbol.values()],
    "quote_notional",
  ).slice(0, BINANCE_SPOT_SCANNER_MAX_ROWS).map((row, index) => ({ ...row, rank: index + 1 }));

  if (ranked.length === 0) {
    throw new Error("Binance public REST returned no valid live catalogue Spot top-of-book rows.");
  }

  return {
    source: "binance_spot_public_rest",
    requestCount: 1,
    receivedAtMs,
    scannedSymbols: payload.length,
    catalogSymbols: quoteAssetBySymbol.size,
    eligibleSymbols: bySymbol.size,
    missingSymbols,
    rejectedRows,
    rows: ranked,
  };
}
