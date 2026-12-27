import { describe, expect, it } from "vitest";
import { SpotMarketDataSeriesStore, type SpotSeriesIdentity } from "./spotMarketDataSeriesStore";
import type { SpotMarketEvent } from "./spotWebSocketClient";

const identity: SpotSeriesIdentity = {
  canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  rawSymbol: "BTCUSDT",
};

function candle(openTimeMs: number, close: string): SpotMarketEvent {
  return {
    type: "kline",
    provider: "binance_spot",
    symbol: "BTCUSDT",
    openTimeMs,
    open: "100",
    high: "103",
    low: "99",
    close,
    baseVolume: "12.5",
  };
}

describe("canonical Spot market-data series store", () => {
  it("publishes only real, ordered provider candles under the canonical Spot identity", () => {
    const store = new SpotMarketDataSeriesStore();
    store.publishSnapshot(identity, [candle(1_700_000_040_000, "101"), candle(1_700_000_100_000, "102")]);
    const snapshot = store.getSnapshot(identity);
    expect(snapshot.status).toBe("ready");
    expect(snapshot.candles).toHaveLength(2);
    expect(snapshot.candles[1].close).toBe("102");
    expect(snapshot.identity?.canonicalInstrumentId).toBe(identity.canonicalInstrumentId);
  });

  it("preserves the live aggTrade tape when refreshed candle history is published", () => {
    const store = new SpotMarketDataSeriesStore();
    const eventTimeMs = 1_700_000_041_000;
    const trade: SpotMarketEvent = {
      type: "trade", provider: "binance_spot", symbol: "BTCUSDT", aggregate: true,
      tradeId: "10", firstTradeId: "10", lastTradeId: "10",
      price: "101.25", quantity: "0.125", eventTimeMs, receivedAtMs: eventTimeMs + 10,
      takerSide: "buy", buyerIsMaker: false,
    };
    store.publishSnapshot(identity, [candle(1_700_000_040_000, "101")]);
    expect(store.publishTrade(identity, trade)).toBe(true);
    store.publishSnapshot(identity, [
      candle(1_700_000_040_000, "101.5"),
      candle(1_700_000_100_000, "102"),
    ]);
    const snapshot = store.getSnapshot(identity);
    expect(snapshot.candles).toHaveLength(2);
    expect(snapshot.candles[0].close).toBe("101.5");
    expect(snapshot.trades).toHaveLength(1);
    expect(snapshot.trades[0]).toMatchObject({ tradeId: "10", price: "101.25", quantity: "0.125" });
  });

  it("replaces the active candle and appends a newer real provider candle", () => {
    const store = new SpotMarketDataSeriesStore();
    store.publishSnapshot(identity, [candle(1_700_000_040_000, "101")]);
    store.publishUpdate(identity, candle(1_700_000_040_000, "101.5"));
    store.publishUpdate(identity, candle(1_700_000_100_000, "102"));
    const snapshot = store.getSnapshot(identity);
    expect(snapshot.candles).toHaveLength(2);
    expect(snapshot.candles[0].close).toBe("101.5");
    expect(snapshot.candles[1].close).toBe("102");
  });

  it("rejects a cross-symbol event and out-of-order historical snapshot", () => {
    const store = new SpotMarketDataSeriesStore();
    expect(() => store.publishSnapshot(identity, [
      candle(1_700_000_040_000, "101"),
      { ...candle(1_700_000_100_000, "102"), symbol: "ETHUSDT" },
    ])).toThrow(/mismatched market identity/);
    expect(() => store.publishSnapshot(identity, [
      candle(1_700_000_100_000, "102"),
      candle(1_700_000_040_000, "101"),
    ])).toThrow(/strictly chronological/);
  });

  it("marks retained verified candles stale when the stream stops", () => {
    const store = new SpotMarketDataSeriesStore();
    store.publishSnapshot(identity, [candle(1_700_000_040_000, "101")]);
    store.markStale(identity);
    expect(store.getSnapshot(identity).status).toBe("stale");
    expect(store.getSnapshot(identity).candles).toHaveLength(1);
  });
  it("notifies aggregate subscribers when any pair series changes", () => {
    const store = new SpotMarketDataSeriesStore();
    let notifications = 0;
    store.subscribeAll(() => { notifications += 1; });
    expect(store.getRevision()).toBe(0);
    store.publishSnapshot(identity, [candle(1_700_000_040_000, "101")]);
    expect(store.getRevision()).toBe(1);
    store.publishUpdate(identity, candle(1_700_000_100_000, "102"));
    expect(store.getRevision()).toBe(2);
    store.markStale(identity);
    expect(store.getRevision()).toBe(3);
    expect(notifications).toBe(3);
  });

  it("marks aggTrade-only sessions stale on OFF and re-arms readiness on the next accepted live event", () => {
    const store = new SpotMarketDataSeriesStore();
    const trade = (tradeId: string, eventTimeMs: number): SpotMarketEvent => ({
      type: "trade", provider: "binance_spot", symbol: "BTCUSDT", aggregate: true,
      tradeId, firstTradeId: tradeId, lastTradeId: tradeId,
      price: "101.25", quantity: "0.125", eventTimeMs, receivedAtMs: eventTimeMs + 10,
      takerSide: "buy", buyerIsMaker: false,
    });

    expect(store.publishTrade(identity, trade("10", 1_700_000_041_000))).toBe(true);
    expect(store.getSnapshot(identity).status).toBe("ready");
    expect(store.getSnapshot(identity).candles).toHaveLength(0);

    store.markStale(identity);
    expect(store.getSnapshot(identity).status).toBe("stale");
    expect(store.getSnapshot(identity).trades).toHaveLength(1);

    expect(store.publishTrade(identity, trade("11", 1_700_000_042_000))).toBe(true);
    expect(store.getSnapshot(identity).status).toBe("ready");
    expect(store.getSnapshot(identity).trades).toHaveLength(2);
  });

  it("aggregates only validated monotonic Binance aggTrades by exact execution price and keeps a bounded tape", () => {
    const store = new SpotMarketDataSeriesStore();
    store.publishSnapshot(identity, [candle(1_700_000_040_000, "101")]);
    const trade = (tradeId: string, takerSide: "buy" | "sell", offset: number, price = "101") => ({
      type: "trade", provider: "binance_spot", symbol: "BTCUSDT", aggregate: true,
      tradeId, firstTradeId: tradeId, lastTradeId: tradeId, price, quantity: "0.5",
      eventTimeMs: 1_700_000_041_000 + offset, receivedAtMs: 1_700_000_041_010 + offset,
      takerSide, buyerIsMaker: takerSide === "sell",
    } as SpotMarketEvent);
    expect(store.publishTrade(identity, trade("10", "buy", 1))).toBe(true);
    expect(store.publishTrade(identity, trade("11", "sell", 2))).toBe(true);
    expect(store.publishTrade(identity, trade("9007199254740993", "buy", 3))).toBe(true);
    expect(store.publishTrade(identity, trade("9007199254740993", "sell", 4))).toBe(false);
    expect(store.publishTrade(identity, { ...trade("9007199254740994", "buy", 5), symbol: "ETHUSDT" })).toBe(false);
    expect(store.getSnapshot(identity).trades).toHaveLength(3);
    expect(store.getSnapshot(identity).trades[2].tradeId).toBe("9007199254740993");
    expect(store.getSnapshot(identity).trades.map(item => item.takerSide)).toEqual(["buy", "sell", "buy"]);
  });

});
