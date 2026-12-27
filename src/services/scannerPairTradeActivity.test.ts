import { describe, expect, it } from "vitest";
import { ScannerTradeActivityAccumulator } from "./scannerPairTradeActivity";
import type { SpotMarketEvent } from "./spotWebSocketClient";

const btc = {
  canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  rawSymbol: "BTCUSDT",
};
function trade(overrides: Record<string, unknown> = {}): SpotMarketEvent {
  return {
    type: "trade", provider: "binance_spot", symbol: "BTCUSDT",
    aggregate: true, tradeId: 1, price: "60000", quantity: "0.01",
    takerSide: "buy", receivedAtMs: 60_000, ...overrides,
  } as SpotMarketEvent;
}

describe("ScannerTradeActivityAccumulator", () => {
  it("calculates recent observed trade rate, notional rate and executed CVD", () => {
    const activity = new ScannerTradeActivityAccumulator();
    activity.reset(btc);
    expect(activity.publish(trade({ tradeId: 1, receivedAtMs: 56_000 }), btc)).toBe(true);
    expect(activity.publish(trade({ tradeId: 2, takerSide: "sell", quantity: "0.02", receivedAtMs: 58_000 }), btc)).toBe(true);
    expect(activity.snapshot(60_000)).toMatchObject({
      source: "binance_spot_aggTrade", rawSymbol: "BTCUSDT",
      recentTradeCount: 2, tradesPerSecond: 0.4,
      baseVolumePerSecond: 0.006, quoteNotionalPerSecond: 360,
      cvdBase: -0.01, state: "insufficient_baseline",
    });
  });

  it("flags an activity surge only against a populated prior baseline", () => {
    const activity = new ScannerTradeActivityAccumulator();
    activity.reset(btc);
    for (let i = 0; i < 5; i++) {
      expect(activity.publish(trade({ tradeId: i + 1, receivedAtMs: 1_000 + i * 500 }), btc)).toBe(true);
    }
    for (let i = 0; i < 5; i++) {
      expect(activity.publish(trade({ tradeId: i + 6, receivedAtMs: 56_000 + i * 800 }), btc)).toBe(true);
    }
    const snapshot = activity.snapshot(60_000);
    expect(snapshot.state).toBe("surge");
    expect(snapshot.activityMultiple).toBeGreaterThan(2.5);
  });

  it("rejects duplicate, out-of-order, malformed and non-provider events", () => {
    const activity = new ScannerTradeActivityAccumulator();
    activity.reset(btc);
    expect(activity.publish(trade({ tradeId: 1 }), btc)).toBe(true);
    expect(activity.publish(trade({ tradeId: 1 }), btc)).toBe(false);
    expect(activity.publish(trade({ tradeId: 0 }), btc)).toBe(false);
    expect(activity.publish(trade({ tradeId: 2, price: "NaN" }), btc)).toBe(false);
    expect(activity.publish(trade({ tradeId: 2, quantity: "0" }), btc)).toBe(false);
    expect(activity.publish(trade({ tradeId: 2, provider: "other" }), btc)).toBe(false);
    expect(activity.publish(trade({ tradeId: 2, receivedAtMs: 59_999 }), btc)).toBe(false);
    expect(activity.snapshot(60_000).recentTradeCount).toBe(1);
  });

  it("does not clear the active pair window when a different pair event is malformed", () => {
    const activity = new ScannerTradeActivityAccumulator();
    expect(activity.publish(trade({ tradeId: 100, receivedAtMs: 60_000 }), btc)).toBe(true);
    const eth = {
      canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
      rawSymbol: "ETHUSDT",
    };
    expect(activity.publish(trade({
      symbol: "ETHUSDT", tradeId: 1, quantity: "0", receivedAtMs: 60_001,
    }), eth)).toBe(false);
    expect(activity.snapshot(60_001)).toMatchObject({
      rawSymbol: "BTCUSDT", recentTradeCount: 1, lastReceivedAtMs: 60_000,
    });
    expect(activity.publish(trade({
      symbol: "ETHUSDT", tradeId: 1, receivedAtMs: 60_002,
    }), eth)).toBe(true);
    expect(activity.snapshot(60_002)).toMatchObject({
      rawSymbol: "ETHUSDT", recentTradeCount: 1,
    });
  });

  it("resets when selected pair changes and prunes expired observations", () => {
    const activity = new ScannerTradeActivityAccumulator();
    activity.reset(btc);
    activity.publish(trade({ tradeId: 1, receivedAtMs: 1_000 }), btc);
    const eth = {
      canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
      rawSymbol: "ETHUSDT",
    };
    expect(activity.publish(trade({ symbol: "ETHUSDT", tradeId: 1, receivedAtMs: 60_000 }), eth)).toBe(true);
    expect(activity.snapshot(60_000).rawSymbol).toBe("ETHUSDT");
    expect(activity.snapshot(120_001).recentTradeCount).toBe(0);
  });

  it("keeps a bounded event buffer", () => {
    const activity = new ScannerTradeActivityAccumulator(2);
    activity.reset(btc);
    activity.publish(trade({ tradeId: 1, receivedAtMs: 56_000 }), btc);
    activity.publish(trade({ tradeId: 2, receivedAtMs: 57_000 }), btc);
    activity.publish(trade({ tradeId: 3, receivedAtMs: 58_000 }), btc);
    expect(activity.snapshot(60_000).recentTradeCount).toBe(2);
  });

  it("wraps the activity ring buffer repeatedly and computes the recent window in one pass", () => {
    const activity = new ScannerTradeActivityAccumulator(3);
    activity.reset(btc);
    const start = 56_000;
    for (let index = 0; index < 10; index += 1) {
      expect(activity.publish(trade({
        tradeId: index + 1,
        takerSide: index % 2 === 0 ? "buy" : "sell",
        receivedAtMs: start + index * 500,
      }), btc)).toBe(true);
    }

    expect(activity.snapshot(61_000)).toMatchObject({
      recentTradeCount: 3,
      tradesPerSecond: 0.6,
      baseVolumePerSecond: 0.006,
      quoteNotionalPerSecond: 360,
      cvdBase: -0.01,
      lastReceivedAtMs: start + 9 * 500,
      state: "insufficient_baseline",
    });
  });

  it("rejects invalid buffer capacities and clock values", () => {
    expect(() => new ScannerTradeActivityAccumulator(0)).toThrow(/capacity is invalid/i);
    const activity = new ScannerTradeActivityAccumulator();
    expect(() => activity.snapshot(Number.NaN)).toThrow(/clock is invalid/i);
  });
});


describe("ScannerTradeActivityAccumulator aggregate trade ID bounds", () => {
  it("accepts the unsigned 64-bit maximum and rejects overflow or unbounded IDs", () => {
    const activity = new ScannerTradeActivityAccumulator();
    activity.reset(btc);
    const maximum = "18446744073709551615";
    expect(activity.publish(trade({ tradeId: maximum, receivedAtMs: 60_000 }), btc)).toBe(true);
    expect(activity.publish(trade({ tradeId: "18446744073709551616", receivedAtMs: 60_001 }), btc)).toBe(false);
    expect(activity.publish(trade({ tradeId: "9".repeat(10_000), receivedAtMs: 60_002 }), btc)).toBe(false);
    expect(activity.publish(trade({ tradeId: Number.MAX_SAFE_INTEGER + 1, receivedAtMs: 60_003 }), btc)).toBe(false);
    expect(activity.snapshot(60_003).recentTradeCount).toBe(1);
  });
});


describe("ScannerTradeActivityAccumulator incremental volume guards", () => {
  it("allows a new finite event after the bounded buffer evicts the prior observation", () => {
    const activity = new ScannerTradeActivityAccumulator(1);
    activity.reset(btc);
    const large = "1" + "0".repeat(308);
    expect(activity.publish(trade({ tradeId: 1, price: "1", quantity: large }), btc)).toBe(true);
    expect(activity.publish(trade({ tradeId: 2, price: "1", quantity: large, receivedAtMs: 60_001 }), btc)).toBe(true);
    expect(activity.snapshot(60_001)).toMatchObject({
      recentTradeCount: 1,
      baseVolumePerSecond: Number(large) / 5,
    });
  });

  it("removes future-timestamp observations from retained overflow totals when the snapshot clock excludes them", () => {
    const activity = new ScannerTradeActivityAccumulator(2);
    activity.reset(btc);
    const large = "1" + "0".repeat(308);
    expect(activity.publish(trade({ tradeId: 1, price: "1", quantity: large, receivedAtMs: 60_000 }), btc)).toBe(true);
    expect(activity.snapshot(59_999).recentTradeCount).toBe(0);
    expect(activity.publish(trade({ tradeId: 2, price: "1", quantity: large, receivedAtMs: 60_001 }), btc)).toBe(true);
    expect(activity.snapshot(60_001).recentTradeCount).toBe(1);
  });
});

describe("ScannerTradeActivityAccumulator finite aggregates", () => {
  it("rejects an event that would overflow the observed activity volume", () => {
    const activity = new ScannerTradeActivityAccumulator();
    activity.reset(btc);
    expect(activity.publish(trade({ tradeId: 1, price: "1", quantity: "1" + "0".repeat(308), receivedAtMs: 60_000 }), btc)).toBe(true);
    expect(activity.publish(trade({ tradeId: 2, price: "1", quantity: "1" + "0".repeat(308), receivedAtMs: 60_001 }), btc)).toBe(false);
    const snapshot = activity.snapshot(60_001);
    expect(snapshot.recentTradeCount).toBe(1);
    expect(Number.isFinite(snapshot.baseVolumePerSecond)).toBe(true);
    expect(Number.isFinite(snapshot.cvdBase)).toBe(true);
  });
});


describe("ScannerTradeActivityAccumulator canonical UUID identity", () => {
  it("keeps one activity window when the same UUID changes letter case", () => {
    const activity = new ScannerTradeActivityAccumulator();
    const upper = { ...btc, canonicalInstrumentId: btc.canonicalInstrumentId.toUpperCase() };
    expect(activity.publish(trade({ tradeId: 1, receivedAtMs: 60_000 }), upper)).toBe(true);
    expect(activity.publish(trade({ tradeId: 2, receivedAtMs: 60_001 }), btc)).toBe(true);
    expect(activity.snapshot(60_001)).toMatchObject({ canonicalInstrumentId: btc.canonicalInstrumentId, recentTradeCount: 2 });
  });
});



describe("ScannerTradeActivityAccumulator unsigned 64-bit provider IDs", () => {
  it("preserves the maximum Binance aggregate-trade ID and rejects overflow", () => {
    const activity = new ScannerTradeActivityAccumulator();
    activity.reset(btc);
    const maximum = "18446744073709551615";
    expect(activity.publish(trade({ tradeId: maximum, receivedAtMs: 60_000 }), btc)).toBe(true);
    expect(activity.publish(trade({ tradeId: "18446744073709551616", receivedAtMs: 60_001 }), btc)).toBe(false);
    expect(activity.snapshot(60_001).recentTradeCount).toBe(1);
  });
});
