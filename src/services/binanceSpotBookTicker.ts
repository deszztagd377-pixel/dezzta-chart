export const BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS = 10_000;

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

  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl("https://data-api.binance.vision/api/v3/ticker/bookTicker", {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: options.signal,
  });
  if (!response.ok) {
    throw new Error(response.status === 429
      ? "Binance public REST rate limit reached; wait before refreshing."
      : `Binance public bookTicker request failed (HTTP ${response.status}).`);
  }
  const payload: unknown = await response.json();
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
  const midpoint = (ticker.askPrice + ticker.bidPrice) / 2;
  const bidNotional = ticker.bidPrice * ticker.bidQuantity;
  const askNotional = ticker.askPrice * ticker.askQuantity;
  const totalNotional = bidNotional + askNotional;
  if (![spread, midpoint, bidNotional, askNotional, totalNotional].every(Number.isFinite) ||
      spread <= 0 || midpoint <= 0 || bidNotional <= 0 || askNotional <= 0 || totalNotional <= 0) {
    throw new Error("Top-of-book values are outside the supported numeric range.");
  }
  return {
    spread,
    spreadBps: spread / midpoint * 10_000,
    bidNotional,
    askNotional,
    imbalance: (bidNotional - askNotional) / totalNotional,
  };
}

export const BINANCE_SPOT_SCANNER_MAX_ROWS = 3_000;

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
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(
    "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT",
    {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: options.signal,
    },
  );
  if (!response.ok) {
    throw new Error(response.status === 429
      ? "Binance public REST rate limit reached while reading exchangeInfo."
      : `Binance public exchangeInfo request failed (HTTP ${response.status}).`);
  }

  const payload: unknown = await response.json();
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
      typeof row.quoteAsset !== "string" || !/^[A-Z0-9]{2,12}$/.test(row.quoteAsset)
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

export interface BinanceSpotScannerContext {
  spreadRegime: "tight" | "moderate" | "wide";
  liquiditySide: "bid_heavy" | "balanced" | "ask_heavy";
  explanation: string;
  evidence: {
    spreadBps: number;
    topBidNotional: number;
    topAskNotional: number;
    imbalance: number;
    quoteAsset: string;
  };
  limitation: "top_of_book_only_no_full_depth_or_spoofing_proof";
}

/** Pair-specific interpretation derived only from this row's live L1 values. */
export function describeBinanceSpotScannerContext(
  row: Pick<BinanceSpotPublicScannerRow, "ticker" | "quoteAsset" | "metrics">,
): BinanceSpotScannerContext {
  const { spreadBps, bidNotional, askNotional, imbalance } = row.metrics;
  if (![spreadBps, bidNotional, askNotional, imbalance].every(Number.isFinite) ||
      spreadBps < 0 || bidNotional <= 0 || askNotional <= 0 || imbalance < -1 || imbalance > 1) {
    throw new Error("Scanner context requires validated finite top-of-book metrics.");
  }
  const spreadRegime = spreadBps <= 2 ? "tight" : spreadBps <= 10 ? "moderate" : "wide";
  const liquiditySide = imbalance >= 0.25 ? "bid_heavy" : imbalance <= -0.25 ? "ask_heavy" : "balanced";
  const spreadText = spreadRegime === "tight"
    ? "spread relatif rapat pada top-of-book"
    : spreadRegime === "moderate"
      ? "spread top-of-book berada pada rentang menengah"
      : "spread top-of-book relatif lebar";
  const sideText = liquiditySide === "bid_heavy"
    ? "notional bid terbaik lebih dominan"
    : liquiditySide === "ask_heavy"
      ? "notional ask terbaik lebih dominan"
      : "notional bid dan ask terbaik relatif seimbang";
  return {
    spreadRegime,
    liquiditySide,
    explanation: `${row.ticker.symbol}: ${spreadText} (${spreadBps.toFixed(2)} bps); ${sideText} (imbalance ${(imbalance * 100).toFixed(1)}%). Nilai level terbaik: bid ${bidNotional.toPrecision(5)} dan ask ${askNotional.toPrecision(5)} ${row.quoteAsset}.`,
    evidence: { spreadBps, topBidNotional: bidNotional, topAskNotional: askNotional, imbalance, quoteAsset: row.quoteAsset },
    limitation: "top_of_book_only_no_full_depth_or_spoofing_proof",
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

export interface BinanceSpotPublicScannerResultRow extends BinanceSpotPublicScannerRow {
  context: BinanceSpotScannerContext;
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
  eligibleSymbols: number;
  rejectedRows: number;
  rows: BinanceSpotPublicScannerResultRow[];
}

/**
 * One manual public REST snapshot across the real, owner-synced Binance Spot
 * catalogue. Quote assets come from exchangeInfo-backed instrument metadata;
 * notional ranking is grouped by quote asset to avoid comparing unlike units.
 * It never opens a socket and is capped at 3,000 returned rows.
 */
export async function fetchBinanceSpotPublicScannerSnapshot(options: {
  instruments: readonly { rawSymbol: string; quoteAsset: string }[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<BinanceSpotPublicScannerSnapshot> {
  if (!Array.isArray(options.instruments) || options.instruments.length < 1 || options.instruments.length > BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS) {
    throw new Error(`Scanner catalogue must contain between 1 and ${BINANCE_SPOT_SCANNER_MAX_INSTRUMENTS.toLocaleString("en-US")} instruments.`);
  }
  const quoteAssetBySymbol = new Map<string, string>();
  for (const instrument of options.instruments) {
    if (!instrument || typeof instrument.rawSymbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(instrument.rawSymbol) ||
        typeof instrument.quoteAsset !== "string" || !/^[A-Z0-9]{2,12}$/.test(instrument.quoteAsset)) {
      throw new Error("Scanner catalogue contains invalid Binance Spot instrument metadata.");
    }
    if (quoteAssetBySymbol.has(instrument.rawSymbol)) throw new Error("Scanner catalogue contains a duplicate Binance Spot symbol.");
    quoteAssetBySymbol.set(instrument.rawSymbol, instrument.quoteAsset);
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl("https://data-api.binance.vision/api/v3/ticker/bookTicker", {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: options.signal,
  });
  if (!response.ok) {
    throw new Error(response.status === 429
      ? "Binance public REST rate limit reached; wait before refreshing."
      : "Binance public bookTicker request failed (HTTP " + response.status + ").");
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload) || payload.length > 10_000) {
    throw new Error("Binance public bookTicker response has an invalid shape.");
  }

  const receivedAtMs = Date.now();
  const bySymbol = new Map<string, BinanceSpotPublicScannerRow>();
  const seenSymbols = new Set<string>();
  let rejectedRows = 0;
  for (const entry of payload) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.symbol !== "string" || !quoteAssetBySymbol.has(row.symbol)) continue;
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
    } catch {
      rejectedRows += 1;
    }
  }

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
    eligibleSymbols: bySymbol.size,
    rejectedRows,
    rows: ranked.map(row => ({ ...row, context: describeBinanceSpotScannerContext(row) })),
  };
}
