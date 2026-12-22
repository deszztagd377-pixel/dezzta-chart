import { describe, expect, it } from "vitest";
import { analyzeBinanceSpotTopOfBook } from "./binanceSpotBookTicker";
import { explainBinanceSpotTopOfBookPair } from "./binanceSpotScannerExplanation";

function row(symbol: string, bidPrice: number, bidQuantity: number, askPrice: number, askQuantity: number) {
  const ticker = { symbol, bidPrice, bidQuantity, askPrice, askQuantity, receivedAtMs: 1_800_000_000_000 };
  return { ticker, metrics: analyzeBinanceSpotTopOfBook(ticker) };
}

describe("pair-specific Binance Spot top-of-book explanation", () => {
  it("includes the observed symbol, quote notionals, spread and imbalance", () => {
    const { ticker, metrics } = row("ETHUSDT", 3000, 2, 3001, 1);
    const explanation = explainBinanceSpotTopOfBookPair(ticker, metrics);
    expect(explanation).toContain("ETHUSDT");
    expect(explanation).toContain("6,000 USDT quote notional");
    expect(explanation).toContain("3,001 USDT quote notional");
    expect(explanation).toContain("spread");
    expect(explanation).toContain("level-one bid/ask notional imbalance");
    expect(explanation).toContain("not full depth");
  });

  it("produces pair-specific values rather than reusing one generic direction label", () => {
    const eth = row("ETHUSDT", 3000, 2, 3001, 1);
    const btc = row("BTCUSDT", 90000, 0.1, 90010, 0.2);
    const ethText = explainBinanceSpotTopOfBookPair(eth.ticker, eth.metrics);
    const btcText = explainBinanceSpotTopOfBookPair(btc.ticker, btc.metrics);
    expect(ethText).not.toBe(btcText);
    expect(ethText).toContain("ETHUSDT");
    expect(btcText).toContain("BTCUSDT");
    expect(ethText).not.toContain("BTCUSDT");
  });
});
