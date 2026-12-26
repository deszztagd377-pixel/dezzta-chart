import type { BinanceSpotBookTicker, BinanceSpotTopOfBookAnalysis } from "./binanceSpotBookTicker";

function amount(value: number): string {
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 6,
    maximumSignificantDigits: 8,
  }).format(value);
}

function signedPercent(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

/**
 * Pair-specific description of the actual Binance best bid/ask snapshot.
 * Uses only observed level-one quote quantities and prices; it does not
 * infer full-depth liquidity, wall persistence, absorption, spoofing or intent.
 */
export function explainBinanceSpotTopOfBookPair(
  ticker: BinanceSpotBookTicker,
  metrics: BinanceSpotTopOfBookAnalysis,
  quoteAsset: string,
): string {
  const quoteUnit = typeof quoteAsset === "string" && /^[A-Z0-9]{2,12}$/.test(quoteAsset) &&
    ticker.symbol.length > quoteAsset.length && ticker.symbol.endsWith(quoteAsset)
    ? quoteAsset : "unverified quote asset";
  const bidNotional = amount(metrics.bidNotional);
  const askNotional = amount(metrics.askNotional);
  const imbalance = signedPercent(metrics.imbalance * 100);
  const bidSharePct = (1 + metrics.imbalance) * 50;
  const askSharePct = (1 - metrics.imbalance) * 50;
  const dominantSide = Math.abs(metrics.imbalance) < 0.05
    ? "near-balanced best-level notional"
    : metrics.imbalance > 0
      ? "bid-side best-level notional dominance"
      : "ask-side best-level notional dominance";
  return `${ticker.symbol}: best bid ${amount(ticker.bidPrice)} × ${amount(ticker.bidQuantity)} (${bidNotional} ${quoteUnit} quote notional) versus best ask ${amount(ticker.askPrice)} × ${amount(ticker.askQuantity)} (${askNotional} ${quoteUnit} quote notional); spread ${metrics.spreadBps.toFixed(3)} bps; ${dominantSide} with bid/ask shares ${bidSharePct.toFixed(1)}%/${askSharePct.toFixed(1)}% of combined Level-1 quote notional (imbalance ${imbalance}); combined observed quote notional ${amount(metrics.bidNotional + metrics.askNotional)} ${quoteUnit}. Best level only—not full depth, a persistent wall, absorption, spoofing or iceberg evidence.`;
}
