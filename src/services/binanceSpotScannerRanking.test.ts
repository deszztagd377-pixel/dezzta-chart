import { describe, expect, it } from "vitest";
import {
  analyzeBinanceSpotTopOfBook,
  rankBinanceSpotScannerRows,
  type BinanceSpotBookTicker,
  type BinanceSpotPublicScannerRow,
} from "./binanceSpotBookTicker";

function row(
  symbol: string,
  bidPrice: number,
  bidQuantity: number,
  askPrice: number,
  askQuantity: number,
  quoteAsset = "USDT",
): BinanceSpotPublicScannerRow {
  const ticker: BinanceSpotBookTicker = {
    symbol, bidPrice, bidQuantity, askPrice, askQuantity, receivedAtMs: 1_800_000_000_000,
  };
  const metrics = analyzeBinanceSpotTopOfBook(ticker);
  return {
    rank: 0,
    ticker,
    quoteAsset,
    metrics,
    bestLevelQuoteNotional: metrics.bidNotional + metrics.askNotional,
  };
}

const rows = [
  row("BTCUSDT", 100, 1, 101, 1),
  row("ETHUSDT", 100, 10, 101, 1),
  row("XRPUSDT", 100, 1, 105, 1),
];

describe("Binance Spot scanner ranking modes", () => {
  it("ranks by largest observed Level 1 quote notional", () => {
    const ranked = rankBinanceSpotScannerRows(rows, "quote_notional");
    expect(ranked.map(item => item.ticker.symbol)).toEqual(["ETHUSDT", "XRPUSDT", "BTCUSDT"]);
    expect(ranked.map(item => item.rank)).toEqual([1, 2, 3]);
  });

  it("ranks widest observed spread first", () => {
    const ranked = rankBinanceSpotScannerRows(rows, "spread");
    expect(ranked.map(item => item.ticker.symbol)).toEqual(["XRPUSDT", "ETHUSDT", "BTCUSDT"]);
  });

  it("keeps cross-quote notional values in separate ranking groups", () => {
    const crossQuoteRows = [
      row("BTCUSDT", 100, 100, 101, 100, "USDT"),
      row("ETHBTC", 0.01, 1, 0.011, 1, "BTC"),
    ];
    const ranked = rankBinanceSpotScannerRows(crossQuoteRows, "spread");
    expect(ranked.map(item => item.quoteAsset)).toEqual(["BTC", "USDT"]);
  });

  it("ranks the largest absolute Level 1 notional imbalance first", () => {
    const ranked = rankBinanceSpotScannerRows(rows, "imbalance");
    expect(ranked.map(item => item.ticker.symbol)).toEqual(["ETHUSDT", "XRPUSDT", "BTCUSDT"]);
    expect(ranked[0].metrics.imbalance).toBeGreaterThan(0);
  });

  it("rejects inconsistent metrics rather than ranking forged scanner observations", () => {
    const forged = { ...rows[0], metrics: { ...rows[0].metrics, bidNotional: 999_999 } };
    expect(() => rankBinanceSpotScannerRows([forged], "quote_notional"))
      .toThrow("do not match the observed best bid/ask");
  });

  it("rejects duplicate symbols, invalid receive timestamps and unsupported modes", () => {
    expect(() => rankBinanceSpotScannerRows([rows[0], rows[0]], "spread"))
      .toThrow("invalid or duplicate pair identity");
    const invalidTimestamp = {
      ...rows[0],
      ticker: { ...rows[0].ticker, receivedAtMs: Number.NaN },
    };
    expect(() => rankBinanceSpotScannerRows([invalidTimestamp], "spread"))
      .toThrow("invalid or duplicate pair identity");
    expect(() => rankBinanceSpotScannerRows(rows, "unsupported" as never))
      .toThrow("ranking mode is unsupported");
  });

  it("rejects quote-asset identities that do not match the provider symbol suffix", () => {
    const mismatchedQuoteAsset = { ...rows[0], quoteAsset: "BTC" };
    expect(() => rankBinanceSpotScannerRows([mismatchedQuoteAsset], "spread"))
      .toThrow("invalid or duplicate pair identity");
  });

  it("rejects crossed books and row counts above the scanner cap", () => {
    const crossed = {
      ...rows[0],
      ticker: { ...rows[0].ticker, askPrice: rows[0].ticker.bidPrice },
    };
    expect(() => rankBinanceSpotScannerRows([crossed], "spread"))
      .toThrow("invalid best bid/ask values");
    expect(() => rankBinanceSpotScannerRows(
      Array.from({ length: 10_001 }, (_, index) => row("PAIR" + String(index).padStart(5, "0"), 100, 1, 101, 1)),
      "spread",
    )).toThrow("supported row limit");
  });
});
