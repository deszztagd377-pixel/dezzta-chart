import { describe, expect, it } from "vitest";
import { analyzeBinanceSpotDepth } from "./binanceSpotDepthScanner";

const book = {
  status: "ready" as const,
  symbol: "BTCUSDT",
  updateId: 900,
  partialDepth: true,
  bids: [
    ["100", "6000"],
    ["99.8", "10"],
    ["99", "20"],
    ["95", "30"],
  ] as const,
  asks: [
    ["100.2", "6000"],
    ["100.5", "12"],
    ["101", "20"],
    ["105", "30"],
  ] as const,
};

describe("real Binance Spot depth scanner analytics", () => {
  it("calculates spread, five depth bands, quote notional and imbalance from observed levels", () => {
    const result = analyzeBinanceSpotDepth(book, {
      quoteAsset: "USDT",
      receivedAtMs: 10_000,
      wallThresholdQuoteNotional: 500_000,
    });
    expect(result.source).toBe("binance_spot_depth_book");
    expect(result.symbol).toBe("BTCUSDT");
    expect(result.spreadBps).toBeCloseTo(19.98, 2);
    expect(result.bands.map(band => band.distancePct)).toEqual([0.5, 1, 2, 5, 10]);
    expect(result.bands[0].bidQuoteNotional).toBeGreaterThan(600_000);
    expect(result.bands[0].askQuoteNotional).toBeGreaterThan(600_000);
    expect(result.bands[0].imbalance).toBeCloseTo(0, 5);
  });

  it("detects large resting levels and reports distance without claiming spoofing", () => {
    const result = analyzeBinanceSpotDepth(book, {
      quoteAsset: "USDT", receivedAtMs: 10_000, wallThresholdQuoteNotional: 500_000,
    });
    expect(result.walls).toHaveLength(2);
    expect(result.walls.map(wall => wall.side).sort()).toEqual(["ask", "bid"]);
    expect(result.walls.every(wall => wall.observation === "new")).toBe(true);
    expect(result.walls.every(wall => wall.observedForMs === 0)).toBe(true);
  });

  it("tracks time-in-book over consecutive snapshots and advances the last-observed time", () => {
    const first = analyzeBinanceSpotDepth(book, {
      quoteAsset: "USDT", receivedAtMs: 10_000, wallThresholdQuoteNotional: 500_000,
    });
    const second = analyzeBinanceSpotDepth({ ...book, updateId: 901 }, {
      quoteAsset: "USDT", receivedAtMs: 12_500, wallThresholdQuoteNotional: 500_000,
      previousWallObservations: first.nextWallObservations,
    });
    const third = analyzeBinanceSpotDepth({ ...book, updateId: 902 }, {
      quoteAsset: "USDT", receivedAtMs: 17_000, wallThresholdQuoteNotional: 500_000,
      previousWallObservations: second.nextWallObservations,
    });
    expect(second.walls.every(wall => wall.observation === "continuing" && wall.observedForMs === 2_500)).toBe(true);
    expect(third.walls.every(wall => wall.observation === "continuing" && wall.observedForMs === 7_000)).toBe(true);
  });

  it("resets wall residence after a missed observation interval", () => {
    const first = analyzeBinanceSpotDepth(book, {
      quoteAsset: "USDT", receivedAtMs: 10_000, wallThresholdQuoteNotional: 500_000,
    });
    const later = analyzeBinanceSpotDepth({ ...book, updateId: 902 }, {
      quoteAsset: "USDT", receivedAtMs: 20_000, wallThresholdQuoteNotional: 500_000,
      previousWallObservations: first.nextWallObservations, maxObservationGapMs: 5_000,
    });
    expect(later.walls.every(wall => wall.observation === "new" && wall.observedForMs === 0)).toBe(true);
  });

  it("rejects non-ready, mismatched, crossed, unsorted and malformed books", () => {
    expect(() => analyzeBinanceSpotDepth({ ...book, status: "syncing" } as never, {
      quoteAsset: "USDT", receivedAtMs: 10_000,
    })).toThrow(/ready/);
    expect(() => analyzeBinanceSpotDepth({ ...book, symbol: "ETHBTC" }, {
      quoteAsset: "USDT", receivedAtMs: 10_000,
    })).toThrow(/quote asset/);
    expect(() => analyzeBinanceSpotDepth({ ...book, asks: [["99", "1"]] } as never, {
      quoteAsset: "USDT", receivedAtMs: 10_000,
    })).toThrow(/crossed or locked/);
    expect(() => analyzeBinanceSpotDepth({ ...book, bids: [["99", "1"], ["100", "1"]] } as never, {
      quoteAsset: "USDT", receivedAtMs: 10_000,
    })).toThrow(/sorted best-first/);
    expect(() => analyzeBinanceSpotDepth({ ...book, bids: [["NaN", "1"]] } as never, {
      quoteAsset: "USDT", receivedAtMs: 10_000,
    })).toThrow(/decimal/);
  });

  it("rejects quote denomination mismatch and invalid prior observations", () => {
    expect(() => analyzeBinanceSpotDepth(book, {
      quoteAsset: "BTC", receivedAtMs: 10_000,
    })).toThrow(/quote asset/);
    expect(() => analyzeBinanceSpotDepth(book, {
      quoteAsset: "USDT", receivedAtMs: 10_000,
      previousWallObservations: [{
        side: "bid", price: "100", quoteNotional: 600_000,
        firstObservedAtMs: 11_000, lastObservedAtMs: 11_000,
      }],
    })).toThrow(/prior wall observation/);
  });
});
