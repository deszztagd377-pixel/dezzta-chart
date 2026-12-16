import { describe, expect, it } from "vitest";
import { parseBinanceKlineEvent } from "./binanceKline";

const validEvent = {
  e: "kline",
  s: "BTCUSDT",
  k: {
    s: "BTCUSDT",
    i: "1m",
    t: 1704067200123,
    o: "42000.10",
    h: "42100.50",
    l: "41900.25",
    c: "42050.75",
    v: "12.345",
    x: false,
  },
};

describe("parseBinanceKlineEvent", () => {
  it("normalizes a valid Binance Spot kline into UTC seconds and numeric OHLC", () => {
    expect(parseBinanceKlineEvent(validEvent, "BTCUSDT", "1m")).toEqual({
      time: 1704067200,
      open: 42000.1,
      high: 42100.5,
      low: 41900.25,
      close: 42050.75,
      volume: 12.345,
      isClosed: false,
    });
  });

  it("preserves final-candle state", () => {
    const event = { ...validEvent, k: { ...validEvent.k, x: true } };
    expect(parseBinanceKlineEvent(event, "BTCUSDT")?.isClosed).toBe(true);
  });

  it("rejects a missing final-candle flag", () => {
    const event = { ...validEvent, k: { ...validEvent.k, x: undefined } };
    expect(parseBinanceKlineEvent(event, "BTCUSDT")).toBeNull();
  });

  it("accepts a zero-volume candle", () => {
    const event = {
      ...validEvent,
      k: { ...validEvent.k, v: "0" },
    };
    expect(parseBinanceKlineEvent(event, "BTCUSDT")).not.toBeNull();
  });

  it("rejects a different event type or symbol", () => {
    expect(parseBinanceKlineEvent({ ...validEvent, e: "aggTrade" }, "BTCUSDT")).toBeNull();
    expect(parseBinanceKlineEvent(validEvent, "ETHUSDT")).toBeNull();
  });

  it("rejects a payload whose nested symbol does not match", () => {
    const event = {
      ...validEvent,
      k: { ...validEvent.k, s: "ETHUSDT" },
    };
    expect(parseBinanceKlineEvent(event, "BTCUSDT")).toBeNull();
  });

  it("rejects a different requested interval", () => {
    expect(parseBinanceKlineEvent(validEvent, "BTCUSDT", "5m")).toBeNull();
  });

  it("rejects malformed or unsafe timestamps", () => {
    for (const timestamp of [NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "1704067200000"]) {
      const event = { ...validEvent, k: { ...validEvent.k, t: timestamp } };
      expect(parseBinanceKlineEvent(event, "BTCUSDT")).toBeNull();
    }
  });

  it("rejects non-decimal, non-finite, zero, or negative prices", () => {
    for (const price of ["", "NaN", "Infinity", "-1", "0", " 10", "1e3"]) {
      const event = { ...validEvent, k: { ...validEvent.k, c: price } };
      expect(parseBinanceKlineEvent(event, "BTCUSDT")).toBeNull();
    }
  });

  it("rejects invalid OHLC relationships and negative volume", () => {
    const badHigh = { ...validEvent, k: { ...validEvent.k, h: "42001" } };
    const badLow = { ...validEvent, k: { ...validEvent.k, l: "42060" } };
    const badVolume = { ...validEvent, k: { ...validEvent.k, v: "-1" } };

    expect(parseBinanceKlineEvent(badHigh, "BTCUSDT")).toBeNull();
    expect(parseBinanceKlineEvent(badLow, "BTCUSDT")).toBeNull();
    expect(parseBinanceKlineEvent(badVolume, "BTCUSDT")).toBeNull();
  });

  it("rejects invalid expected symbols and non-object payloads", () => {
    expect(parseBinanceKlineEvent(validEvent, "btc/usdt")).toBeNull();
    expect(parseBinanceKlineEvent(null, "BTCUSDT")).toBeNull();
    expect(parseBinanceKlineEvent([], "BTCUSDT")).toBeNull();
  });
});
