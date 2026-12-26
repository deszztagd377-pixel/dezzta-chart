import { describe, expect, it } from "vitest";
import { applyCtraderDepthDelta } from "./ctrader-openapi-adapter.mjs";

const previous = Object.freeze({
  provider: "ctrader_open_api",
  ctidTraderAccountId: "123456",
  symbolId: "42",
  symbol: "EURUSD",
  quotes: Object.freeze([
    Object.freeze({ id: "7001", side: "bid", price: "1.08000", size: "2500" }),
    Object.freeze({ id: "7002", side: "ask", price: "1.08010", size: "1500" }),
  ]),
  bids: Object.freeze([{ price: "1.08000", size: "2500" }]),
  asks: Object.freeze([{ price: "1.08010", size: "1500" }]),
  bookStatus: "delta_accumulating",
  snapshotComplete: false,
  receivedAtMs: 1000,
});

function delta(overrides = {}) {
  return {
    type: "depth_delta",
    provider: "ctrader_open_api",
    ctidTraderAccountId: "123456",
    symbolId: "42",
    symbol: "EURUSD",
    newQuotes: [],
    deletedQuotes: [],
    receivedAtMs: 1100,
    ...overrides,
  };
}

describe("cTrader depth delta integrity", () => {
  it("rejects a delete for a quote absent from the locally observed book", () => {
    expect(() => applyCtraderDepthDelta(previous, delta({ deletedQuotes: ["7999"] })))
      .toThrow("cTrader depth delete references an unknown quote ID");
  });

  it("removes a quote only when its ID exists in the observed book", () => {
    const next = applyCtraderDepthDelta(previous, delta({ deletedQuotes: ["7001"] }));
    expect(next.quotes.map(quote => quote.id)).toEqual(["7002"]);
    expect(next.bids).toEqual([]);
    expect(next.asks).toEqual([{ price: "1.08010", size: "1500" }]);
    expect(next.snapshotComplete).toBe(false);
  });

  it("keeps the prior book immutable when a provider delete is invalid", () => {
    expect(() => applyCtraderDepthDelta(previous, delta({ deletedQuotes: ["7999"] }))).toThrow();
    expect(previous.quotes.map(quote => quote.id)).toEqual(["7001", "7002"]);
  });
});
