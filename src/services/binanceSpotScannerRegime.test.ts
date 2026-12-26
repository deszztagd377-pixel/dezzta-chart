import { describe, expect, it } from "vitest";
import { classifyBinanceSpotTopOfBookRegime } from "./binanceSpotScannerRegime";
import type { BinanceSpotTopOfBookAnalysis } from "./binanceSpotBookTicker";

function metrics(overrides: Partial<BinanceSpotTopOfBookAnalysis> = {}): BinanceSpotTopOfBookAnalysis {
  return { spread: 0.01, spreadBps: 1, bidNotional: 60_000, askNotional: 40_000, imbalance: 0.2, ...overrides };
}

describe("classifyBinanceSpotTopOfBookRegime", () => {
  it("classifies tight spread, bid dominance and large Level-1 notional independently", () => {
    const result = classifyBinanceSpotTopOfBookRegime("BTCUSDT", metrics({
      bidNotional: 700_000, askNotional: 400_000,
      imbalance: 300_000 / 1_100_000,
    }), "USDT");
    expect(result).toMatchObject({
      symbol: "BTCUSDT", spreadRegime: "tight", balance: "bid_dominant", notionalBand: "at_least_1m",
      combinedQuoteNotional: 1_100_000,
    });
    expect(result?.summary).toContain("best bid/ask");
  });

  it("classifies wide spread, ask dominance and low visible notional for a different pair", () => {
    const result = classifyBinanceSpotTopOfBookRegime("ALTUSDT", metrics({
      spreadBps: 18, bidNotional: 2_000, askNotional: 7_000, imbalance: -5_000 / 9_000,
    }), "USDT");
    expect(result).toMatchObject({ spreadRegime: "wide", balance: "ask_dominant", notionalBand: "below_10k" });
    expect(result?.summary).toContain("spread lebar");
    expect(result?.summary).toContain("didominasi ask");
  });

  it("keeps balanced and mild-asymmetry cases distinct", () => {
    expect(classifyBinanceSpotTopOfBookRegime("ETHUSDT", metrics({
      bidNotional: 50_000, askNotional: 50_000, imbalance: 0,
    }), "USDT")?.balance).toBe("balanced");
    expect(classifyBinanceSpotTopOfBookRegime("SOLUSDT", metrics({
      bidNotional: 54_000, askNotional: 46_000, imbalance: 0.08,
    }), "USDT")?.balance).toBe("mild_asymmetry");
  });

  it("covers contained and elevated spread boundaries and intermediate notional bands", () => {
    expect(classifyBinanceSpotTopOfBookRegime("AAAUSDT", metrics({ spreadBps: 5 }), "USDT")?.spreadRegime).toBe("contained");
    expect(classifyBinanceSpotTopOfBookRegime("BBBUSDT", metrics({ spreadBps: 5.01 }), "USDT")?.spreadRegime).toBe("elevated");
    expect(classifyBinanceSpotTopOfBookRegime("CCCUSDT", metrics({ bidNotional: 40_000, askNotional: 40_000, imbalance: 0 }), "USDT")?.notionalBand).toBe("10k_to_100k");
    expect(classifyBinanceSpotTopOfBookRegime("DDDUSDT", metrics({ bidNotional: 60_000, askNotional: 60_000, imbalance: 0 }), "USDT")?.notionalBand).toBe("100k_to_1m");
  });

  it("does not apply USD-sized notional bands to BTC-quoted pairs", () => {
    const result = classifyBinanceSpotTopOfBookRegime("ETHBTC", metrics({
      bidNotional: 0.7, askNotional: 0.4, imbalance: 0.3 / 1.1,
    }), "BTC");
    expect(result).toMatchObject({ quoteAsset: "BTC", notionalBand: "not_comparable" });
    expect(result?.summary).toContain("USD-equivalent band unavailable");
  });

  it("rejects a quote asset that is not the symbol suffix", () => {
    expect(classifyBinanceSpotTopOfBookRegime("BTCUSDT", metrics(), "BTC")).toBeNull();
    expect(classifyBinanceSpotTopOfBookRegime("BTCUSDT", metrics(), "USDT")).not.toBeNull();
  });

  it("rejects malformed identity, non-finite values and inconsistent imbalance", () => {
    expect(classifyBinanceSpotTopOfBookRegime("bad-symbol", metrics(), "USDT")).toBeNull();
    expect(classifyBinanceSpotTopOfBookRegime("BTCUSDT", metrics({ spreadBps: Number.NaN }), "USDT")).toBeNull();
    expect(classifyBinanceSpotTopOfBookRegime("BTCUSDT", metrics({ spread: Number.NaN }), "USDT")).toBeNull();
    expect(classifyBinanceSpotTopOfBookRegime("BTCUSDT", metrics({ spread: -0.01 }), "USDT")).toBeNull();
    expect(classifyBinanceSpotTopOfBookRegime("BTCUSDT", metrics({ bidNotional: Number.MAX_VALUE, askNotional: Number.MAX_VALUE }), "USDT")).toBeNull();
    expect(classifyBinanceSpotTopOfBookRegime("BTCUSDT", metrics({ imbalance: -0.5 }), "USDT")).toBeNull();
  });
});
