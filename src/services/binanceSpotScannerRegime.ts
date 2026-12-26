import type { BinanceSpotTopOfBookAnalysis } from "./binanceSpotBookTicker";

export type ScannerSpreadRegime = "tight" | "contained" | "elevated" | "wide";
export type ScannerTopLevelBalance = "balanced" | "bid_dominant" | "ask_dominant" | "mild_asymmetry";
export type ScannerTopLevelNotionalBand = "below_10k" | "10k_to_100k" | "100k_to_1m" | "at_least_1m" | "not_comparable";

export interface BinanceSpotTopOfBookRegime {
  symbol: string;
  quoteAsset: string;
  spreadRegime: ScannerSpreadRegime;
  balance: ScannerTopLevelBalance;
  notionalBand: ScannerTopLevelNotionalBand;
  combinedQuoteNotional: number;
  summary: string;
}

/**
 * Descriptive Level-1 screening buckets for a single observed Binance Spot pair.
 * These fixed thresholds are UI classification boundaries, not exchange rules,
 * trade signals, full-depth liquidity estimates, or evidence of participant intent.
 */
export function classifyBinanceSpotTopOfBookRegime(
  symbol: string,
  metrics: BinanceSpotTopOfBookAnalysis,
  quoteAsset: string,
): BinanceSpotTopOfBookRegime | null {
  if (typeof symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(symbol) ||
      typeof quoteAsset !== "string" || !/^[A-Z0-9]{2,12}$/.test(quoteAsset) ||
      symbol.length <= quoteAsset.length || !symbol.endsWith(quoteAsset) || !metrics ||
      !Number.isFinite(metrics.spread) || metrics.spread <= 0 ||
      !Number.isFinite(metrics.spreadBps) || metrics.spreadBps <= 0 ||
      !Number.isFinite(metrics.bidNotional) || metrics.bidNotional <= 0 ||
      !Number.isFinite(metrics.askNotional) || metrics.askNotional <= 0 ||
      !Number.isFinite(metrics.imbalance) || metrics.imbalance < -1 || metrics.imbalance > 1) return null;

  const combinedQuoteNotional = metrics.bidNotional + metrics.askNotional;
  const expectedImbalance = (metrics.bidNotional - metrics.askNotional) / combinedQuoteNotional;
  if (!Number.isFinite(combinedQuoteNotional) || combinedQuoteNotional <= 0 ||
      !Number.isFinite(expectedImbalance) || Math.abs(expectedImbalance - metrics.imbalance) > 1e-9) return null;

  const spreadRegime: ScannerSpreadRegime = metrics.spreadBps <= 1
    ? "tight"
    : metrics.spreadBps <= 5
      ? "contained"
      : metrics.spreadBps <= 15
        ? "elevated"
        : "wide";
  const balance: ScannerTopLevelBalance = Math.abs(metrics.imbalance) < 0.05
    ? "balanced"
    : metrics.imbalance >= 0.20
      ? "bid_dominant"
      : metrics.imbalance <= -0.20
        ? "ask_dominant"
        : "mild_asymmetry";
  const usdStableQuoteAssets = new Set(["USDT", "USDC", "FDUSD", "TUSD", "USDP", "BUSD", "DAI"]);
  const notionalBand: ScannerTopLevelNotionalBand = !usdStableQuoteAssets.has(quoteAsset)
    ? "not_comparable"
    : combinedQuoteNotional >= 1_000_000
    ? "at_least_1m"
    : combinedQuoteNotional >= 100_000
      ? "100k_to_1m"
      : combinedQuoteNotional >= 10_000
        ? "10k_to_100k"
        : "below_10k";
  const spreadText = spreadRegime === "tight" ? "spread sangat rapat (≤1 bps)"
    : spreadRegime === "contained" ? "spread terkendali (1–5 bps)"
      : spreadRegime === "elevated" ? "spread melebar (5–15 bps)" : "spread lebar (>15 bps)";
  const balanceText = balance === "balanced" ? "notional Level-1 relatif seimbang"
    : balance === "bid_dominant" ? "notional Level-1 didominasi bid"
      : balance === "ask_dominant" ? "notional Level-1 didominasi ask"
        : "terdapat asimetri notional Level-1 ringan";
  const notionalText = notionalBand === "not_comparable"
    ? `USD-equivalent band unavailable for ${quoteAsset} quote units without a conversion price`
    : notionalBand === "at_least_1m" ? `≥1 juta ${quoteAsset}`
      : notionalBand === "100k_to_1m" ? `100 ribu–1 juta ${quoteAsset}`
        : notionalBand === "10k_to_100k" ? `10 ribu–100 ribu ${quoteAsset}` : `<10 ribu ${quoteAsset}`;
  return Object.freeze({
    symbol,
    quoteAsset,
    spreadRegime,
    balance,
    notionalBand,
    combinedQuoteNotional,
    summary: `${symbol}: ${spreadText}; ${balanceText}; gabungan quote notional pada best bid/ask ${notionalText}. Klasifikasi Level-1 saja, bukan full-depth atau sinyal arah.`,
  });
}
