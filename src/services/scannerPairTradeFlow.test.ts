import { describe, expect, it } from "vitest";
import { isScannerTradeFlowFresh, ScannerPairTradeFlowAccumulator } from "./scannerPairTradeFlow";
import type { SpotMarketEvent } from "./spotWebSocketClient";

const btc = {
  canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  rawSymbol: "BTCUSDT",
};

function trade(overrides: Record<string, unknown> = {}): SpotMarketEvent {
  const receivedAtMs = typeof overrides.receivedAtMs === "number"
    ? overrides.receivedAtMs : 1_800_000_000_000;
  return {
    type: "trade",
    provider: "binance_spot",
    symbol: "BTCUSDT",
    aggregate: true,
    tradeId: 100,
    price: "60000",
    quantity: "0.01",
    takerSide: "buy",
    receivedAtMs,
    eventTimeMs: receivedAtMs - 2,
    ...overrides,
  } as SpotMarketEvent;
}

describe("ScannerPairTradeFlowAccumulator", () => {
  it("computes pair-scoped buy/sell volume and quote-notional CVD from provider aggTrade", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    expect(flow.publish(trade(), btc)).toBe(true);
    expect(flow.publish(trade({
      tradeId: 101, takerSide: "sell", price: "61000", quantity: "0.02",
      receivedAtMs: 1_800_000_000_100,
    }), btc)).toBe(true);

    expect(flow.snapshot()).toMatchObject({
      source: "binance_spot_aggTrade",
      windowMs: 60_000,
      rawSymbol: "BTCUSDT",
      tradeCount: 2,
      buyBaseVolume: 0.01,
      sellBaseVolume: 0.02,
      buyQuoteNotional: 600,
      sellQuoteNotional: 1220,
      cvdBase: -0.01,
      cvdQuote: -620,
      lastTradeId: "101",
    });
  });

  it("accepts decimal aggregate trade IDs supplied as strings without losing ordering", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    expect(flow.publish(trade({ tradeId: "9007199254740993" }), btc)).toBe(true);
    expect(flow.publish(trade({ tradeId: "9007199254740994", receivedAtMs: 1_800_000_000_001 }), btc)).toBe(true);
    expect(flow.snapshot().lastTradeId).toBe("9007199254740994");
  });

  it("rejects duplicates, replays, out-of-order IDs and non-aggregate trade events", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    expect(flow.publish(trade(), btc)).toBe(true);
    expect(flow.publish(trade(), btc)).toBe(false);
    expect(flow.publish(trade({ tradeId: 99 }), btc)).toBe(false);
    expect(flow.publish(trade({ tradeId: 102, aggregate: false }), btc)).toBe(false);
    expect(flow.snapshot().tradeCount).toBe(1);
  });

  it("rejects malformed quantities, price, identity and receive timestamps", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    expect(flow.publish(trade({ quantity: "0" }), btc)).toBe(false);
    expect(flow.publish(trade({ price: "NaN", tradeId: 101 }), btc)).toBe(false);
    expect(flow.publish(trade({ receivedAtMs: Number.NaN, tradeId: 101 }), btc)).toBe(false);
    expect(flow.publish(trade({ symbol: "ETHUSDT", tradeId: 101 }), btc)).toBe(false);
    expect(flow.publish(trade(), { ...btc, canonicalInstrumentId: "invalid" })).toBe(false);
    expect(flow.snapshot()).toMatchObject({
      tradeCount: 0,
      buyBaseVolume: 0,
      sellBaseVolume: 0,
      buyQuoteNotional: 0,
      sellQuoteNotional: 0,
      cvdBase: 0,
      cvdQuote: 0,
    });
  });

  it("resets observations when the selected canonical pair changes", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    flow.publish(trade(), btc);
    const eth = {
      canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
      rawSymbol: "ETHUSDT",
    };
    expect(flow.publish(trade({ symbol: "ETHUSDT", tradeId: 1 }), eth)).toBe(true);
    expect(flow.snapshot().rawSymbol).toBe("ETHUSDT");
    expect(flow.snapshot()).toMatchObject({
      tradeCount: 1,
      buyBaseVolume: 0.01,
      sellBaseVolume: 0,
      buyQuoteNotional: 600,
      sellQuoteNotional: 0,
      cvdBase: 0.01,
      cvdQuote: 600,
    });
  });

  it("keeps a bounded rolling window and advances only accepted trade IDs", () => {
    const flow = new ScannerPairTradeFlowAccumulator(2);
    flow.publish(trade({ tradeId: 1 }), btc);
    flow.publish(trade({ tradeId: 2, takerSide: "sell" }), btc);
    flow.publish(trade({ tradeId: 3, takerSide: "sell" }), btc);
    expect(flow.snapshot().tradeCount).toBe(2);
    expect(flow.snapshot().lastTradeId).toBe("3");
    expect(flow.snapshot()).toMatchObject({
      buyBaseVolume: 0,
      sellBaseVolume: 0.02,
      buyQuoteNotional: 0,
      sellQuoteNotional: 1200,
      cvdBase: -0.02,
      cvdQuote: -1200,
    });
  });

  it("wraps the bounded ring buffer repeatedly without leaking evicted side totals", () => {
    const flow = new ScannerPairTradeFlowAccumulator(3);
    const start = 1_800_000_000_000;
    const events = [
      { takerSide: "buy", quantity: "0.01" },
      { takerSide: "sell", quantity: "0.02" },
      { takerSide: "buy", quantity: "0.03" },
      { takerSide: "sell", quantity: "0.04" },
      { takerSide: "buy", quantity: "0.05" },
      { takerSide: "sell", quantity: "0.06" },
      { takerSide: "buy", quantity: "0.07" },
      { takerSide: "sell", quantity: "0.08" },
      { takerSide: "buy", quantity: "0.09" },
      { takerSide: "sell", quantity: "0.10" },
    ] as const;
    events.forEach((event, index) => {
      expect(flow.publish(trade({
        tradeId: index + 1,
        takerSide: event.takerSide,
        quantity: event.quantity,
        receivedAtMs: start + index * 100,
      }), btc)).toBe(true);
    });

    expect(flow.snapshot()).toMatchObject({
      tradeCount: 3,
      buyBaseVolume: 0.09,
      sellBaseVolume: 0.18,
      buyQuoteNotional: 5_400,
      sellQuoteNotional: 10_800,
      cvdBase: -0.09,
      cvdQuote: -5_400,
      firstReceivedAtMs: start + 700,
      lastReceivedAtMs: start + 900,
      lastTradeId: "10",
    });
  });

  it("expires stale CVD observations after an idle gap even when a new event arrives", () => {
    const flow = new ScannerPairTradeFlowAccumulator(2_000, 60_000);
    const start = 1_800_000_000_000;
    expect(flow.publish(trade({ tradeId: 1, receivedAtMs: start, takerSide: "buy", quantity: "0.01" }), btc)).toBe(true);
    expect(flow.publish(trade({ tradeId: 2, receivedAtMs: start + 100, takerSide: "sell", quantity: "0.02" }), btc)).toBe(true);
    expect(flow.publish(trade({ tradeId: 3, receivedAtMs: start + 60_101, takerSide: "buy", quantity: "0.03" }), btc)).toBe(true);

    expect(flow.snapshot()).toMatchObject({
      windowMs: 60_000,
      tradeCount: 1,
      buyBaseVolume: 0.03,
      sellBaseVolume: 0,
      buyQuoteNotional: 1_800,
      sellQuoteNotional: 0,
      cvdBase: 0.03,
      cvdQuote: 1_800,
      firstReceivedAtMs: start + 60_101,
      lastReceivedAtMs: start + 60_101,
      lastTradeId: "3",
    });
  });

  it("retains an observation exactly on the rolling-window cutoff", () => {
    const flow = new ScannerPairTradeFlowAccumulator(10, 60_000);
    const start = 1_800_000_000_000;
    flow.publish(trade({ tradeId: 1, receivedAtMs: start }), btc);
    flow.publish(trade({ tradeId: 2, receivedAtMs: start + 60_000 }), btc);
    expect(flow.snapshot()).toMatchObject({ tradeCount: 2, firstReceivedAtMs: start });
    flow.publish(trade({ tradeId: 3, receivedAtMs: start + 60_001 }), btc);
    expect(flow.snapshot()).toMatchObject({ tradeCount: 2, firstReceivedAtMs: start + 60_000 });
  });

  it("rejects invalid configured count and time windows", () => {
    expect(() => new ScannerPairTradeFlowAccumulator(0)).toThrow(/capacity is invalid/i);
    expect(() => new ScannerPairTradeFlowAccumulator(10, 0)).toThrow(/time window is invalid/i);
    expect(() => new ScannerPairTradeFlowAccumulator(10, 3_600_001)).toThrow(/time window is invalid/i);
  });
});


describe("ScannerPairTradeFlowAccumulator receive-time integrity", () => {
  it("rejects a regressing receive timestamp even when aggregate trade IDs increase", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    const start = 1_800_000_000_000;
    expect(flow.publish(trade({ tradeId: 100, receivedAtMs: start }), btc)).toBe(true);
    expect(flow.publish(trade({ tradeId: 101, receivedAtMs: start - 1 }), btc)).toBe(false);
    expect(flow.snapshot()).toMatchObject({ tradeCount: 1, lastTradeId: "100", lastReceivedAtMs: start });
    expect(flow.publish(trade({ tradeId: 101, receivedAtMs: start + 1 }), btc)).toBe(true);
  });

  it("does not clear the active pair window when a different pair event is malformed", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    expect(flow.publish(trade({ tradeId: 100 }), btc)).toBe(true);
    const eth = {
      canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
      rawSymbol: "ETHUSDT",
    };
    expect(flow.publish(trade({ symbol: "ETHUSDT", tradeId: 1, quantity: "0" }), eth)).toBe(false);
    expect(flow.snapshot()).toMatchObject({ rawSymbol: "BTCUSDT", tradeCount: 1, lastTradeId: "100" });
  });
});


describe("ScannerPairTradeFlowAccumulator untrusted boundary inputs", () => {
  it("rejects null and non-object event or identity inputs without throwing", () => {
    const accumulator = new ScannerPairTradeFlowAccumulator();
    expect(accumulator.publish(null as never, btc)).toBe(false);
    expect(accumulator.publish(trade(), null as never)).toBe(false);
    expect(accumulator.snapshot().tradeCount).toBe(0);
  });
});

describe("ScannerPairTradeFlowAccumulator aggregate trade ID bounds", () => {
  it("accepts the unsigned 64-bit maximum and rejects values beyond it or unbounded strings", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    const maximum = "18446744073709551615";
    expect(flow.publish(trade({ tradeId: maximum }), btc)).toBe(true);
    expect(flow.publish(trade({ tradeId: "18446744073709551616", receivedAtMs: 1_800_000_000_001 }), btc)).toBe(false);
    expect(flow.publish(trade({ tradeId: "9".repeat(10_000), receivedAtMs: 1_800_000_000_002 }), btc)).toBe(false);
    expect(flow.publish(trade({ tradeId: Number.MAX_SAFE_INTEGER + 1, receivedAtMs: 1_800_000_000_003 }), btc)).toBe(false);
    expect(flow.snapshot()).toMatchObject({ tradeCount: 1, lastTradeId: maximum });
  });
});


describe("ScannerPairTradeFlowAccumulator finite aggregates", () => {
  it("rejects an event that would overflow a rolling CVD volume aggregate", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    expect(flow.publish(trade({ tradeId: 1, price: "1", quantity: "1" + "0".repeat(308) }), btc)).toBe(true);
    expect(flow.publish(trade({ tradeId: 2, price: "1", quantity: "1" + "0".repeat(308), receivedAtMs: 1_800_000_000_001 }), btc)).toBe(false);
    const snapshot = flow.snapshot();
    expect(snapshot.tradeCount).toBe(1);
    expect(Number.isFinite(snapshot.buyBaseVolume)).toBe(true);
    expect(Number.isFinite(snapshot.cvdBase)).toBe(true);
  });
});


describe("ScannerPairTradeFlowAccumulator provider event-time integrity", () => {
  it("rejects future and regressing provider event timestamps without advancing CVD", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    const start = 1_800_000_000_000;
    expect(flow.publish(trade({ tradeId: 100, receivedAtMs: start, eventTimeMs: start - 2 }), btc)).toBe(true);
    expect(flow.publish(trade({ tradeId: 101, receivedAtMs: start + 10, eventTimeMs: start + 11 }), btc)).toBe(false);
    expect(flow.publish(trade({ tradeId: 101, receivedAtMs: start + 20, eventTimeMs: start - 3 }), btc)).toBe(false);
    expect(flow.snapshot()).toMatchObject({
      tradeCount: 1, lastTradeId: "100", lastProviderEventTimeMs: start - 2, lastIngestAgeMs: 2,
    });
    expect(flow.publish(trade({ tradeId: 101, receivedAtMs: start + 30, eventTimeMs: start + 28 }), btc)).toBe(true);
    expect(flow.snapshot()).toMatchObject({
      tradeCount: 2, lastTradeId: "101", lastProviderEventTimeMs: start + 28, lastIngestAgeMs: 2,
    });
  });
});

describe("ScannerPairTradeFlowAccumulator canonical UUID identity", () => {
  it("keeps one rolling window when the same UUID changes letter case", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    const upper = { ...btc, canonicalInstrumentId: btc.canonicalInstrumentId.toUpperCase() };
    expect(flow.publish(trade({ tradeId: 100 }), upper)).toBe(true);
    expect(flow.publish(trade({ tradeId: 101, receivedAtMs: 1_800_000_000_001 }), btc)).toBe(true);
    expect(flow.snapshot()).toMatchObject({ canonicalInstrumentId: btc.canonicalInstrumentId, tradeCount: 2, lastTradeId: "101" });
  });
});



describe("ScannerPairTradeFlowAccumulator unsigned 64-bit provider IDs", () => {
  it("preserves the maximum Binance aggregate-trade ID and rejects overflow", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    const maximum = "18446744073709551615";
    expect(flow.publish(trade({ tradeId: maximum, receivedAtMs: 1_800_000_000_000 }), btc)).toBe(true);
    expect(flow.snapshot().lastTradeId).toBe(maximum);
    expect(flow.publish(trade({ tradeId: "18446744073709551616", receivedAtMs: 1_800_000_000_001 }), btc)).toBe(false);
    expect(flow.snapshot()).toMatchObject({ tradeCount: 1, lastTradeId: maximum });
  });
});


describe("ScannerPairTradeFlow freshness", () => {
  it("keeps the latest accepted event fresh through the exact local-age boundary", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    const receivedAtMs = 1_800_000_000_000;
    expect(flow.publish(trade({ receivedAtMs }), btc)).toBe(true);
    expect(isScannerTradeFlowFresh(flow.snapshot(), receivedAtMs + 5_000)).toBe(true);
  });

  it("marks an idle stream stale even when no later event arrives to evict its ring buffer", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    const receivedAtMs = 1_800_000_000_000;
    expect(flow.publish(trade({ receivedAtMs }), btc)).toBe(true);
    expect(isScannerTradeFlowFresh(flow.snapshot(), receivedAtMs + 5_001)).toBe(false);
  });

  it("rejects future, missing, inconsistent and over-age provider timestamps", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    const receivedAtMs = 1_800_000_000_000;
    expect(flow.publish(trade({ receivedAtMs }), btc)).toBe(true);
    const snapshot = flow.snapshot();
    expect(isScannerTradeFlowFresh(snapshot, receivedAtMs - 1)).toBe(false);
    expect(isScannerTradeFlowFresh(null, receivedAtMs)).toBe(false);
    expect(isScannerTradeFlowFresh({ ...snapshot, lastIngestAgeMs: 99 }, receivedAtMs)).toBe(false);
    expect(isScannerTradeFlowFresh({ ...snapshot, lastProviderEventTimeMs: receivedAtMs + 1 }, receivedAtMs)).toBe(false);
  });
});


describe("ScannerPairTradeFlow selected identity freshness", () => {
  it("does not expose the previous pair's still-fresh CVD after a pair switch", () => {
    const flow = new ScannerPairTradeFlowAccumulator();
    const receivedAtMs = 1_800_000_000_000;
    expect(flow.publish(trade({ receivedAtMs }), btc)).toBe(true);
    const eth = {
      canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
      rawSymbol: "ETHUSDT",
    };
    expect(isScannerTradeFlowFresh(flow.snapshot(), receivedAtMs + 100, undefined, btc)).toBe(true);
    expect(isScannerTradeFlowFresh(flow.snapshot(), receivedAtMs + 100, undefined, eth)).toBe(false);
  });
});
