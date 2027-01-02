import { describe, expect, it } from "vitest";
import {
  buildMarketCalibrationRegistry,
  marketCalibrationProfileFromBiQuoteSymbol,
  calibrateMarketQuote,
  compareInstrumentEquivalence,
  detectCalibrationDrift,
  normalizeMarketPrice,
  normalizeMarketQuantity,
  createAlcorCalibrationProfile,
  normalizeProviderTimestamp,
  resolveMarketCalibration,
  robustNormalize,
  type MarketCalibrationRegistry,
  type MarketQuoteInput,
} from "./universalMarketCalibration";

const registry: MarketCalibrationRegistry = {
  assetClasses: { fx: { maxQuoteAgeMs: 5_000, pricePrecision: 5 } },
  providers: { biquote: { maxQuoteAgeMs: 2_000 } },
  exchanges: { binance: { pricePrecision: 8 } },
  brokers: { broker_a: { tickSize: "0.0001" } },
  instruments: { "eurusd.fx": { tickSize: "0.00001", quantityPrecision: 2 } },
};

const quote: MarketQuoteInput = {
  provider: "BiQuote",
  venue: "broker-a",
  exchange: "binance",
  broker: "broker_a",
  canonicalInstrumentId: "EURUSD.FX",
  symbol: "EURUSD",
  assetClass: "fx",
  marketType: "spot_fx",
  baseCurrency: "EUR",
  quoteCurrency: "USD",
  bid: "1.08451",
  ask: "1.08461",
  providerTimestampMs: 10_000,
  receivedAtMs: 10_050,
};

describe("universal market configuration", () => {
  it("resolves profiles from broad to instrument-specific precedence", () => {
    const resolved = resolveMarketCalibration({
      assetClass: "fx", provider: "BIQUOTE", exchange: "BINANCE",
      broker: "Broker_A", instrumentId: "EURUSD.FX",
    }, registry);
    expect(resolved.maxQuoteAgeMs).toBe(2_000);
    expect(resolved.pricePrecision).toBe(8);
    expect(resolved.tickSize).toBe("0.00001");
    expect(resolved.quantityPrecision).toBe(2);
  });
});

describe("universal quote calibration", () => {
  it("preserves raw quote values and computes venue-attributed spread metrics", () => {
    const result = calibrateMarketQuote(quote, resolveMarketCalibration({
      assetClass: "fx", provider: "biquote", exchange: "binance",
      broker: "broker_a", instrumentId: "eurusd.fx",
    }, registry), 10_100);
    expect(result.raw).toBe(quote);
    expect(result.source.provider).toBe("BiQuote");
    expect(result.metrics.spread).toBeCloseTo(0.0001, 10);
    expect(result.metrics.spreadBps).toBeGreaterThan(0);
    expect(result.status).toBe("valid");
    expect(result.validation.tickAligned).toBe(true);
  });

  it("marks stale and future-dated quotes without rewriting their timestamps", () => {
    const stale = calibrateMarketQuote(quote, { maxQuoteAgeMs: 25 }, 10_100);
    expect(stale.status).toBe("stale");
    const future = calibrateMarketQuote({ ...quote, providerTimestampMs: 20_000 }, {}, 10_100);
    expect(future.status).toBe("invalid");
    expect(future.raw.providerTimestampMs).toBe(20_000);
  });

  it("rejects crossed books and precision violations", () => {
    expect(calibrateMarketQuote({ ...quote, bid: "1.08500" }, {}, 10_100).status).toBe("invalid");
    expect(calibrateMarketQuote({ ...quote, bid: "1.084511" }, { pricePrecision: 5 }, 10_100).status).toBe("invalid");
  });

  it("reports tick misalignment as degraded rather than silently rounding prices", () => {
    const raw = { ...quote, bid: "1.08453" };
    const result = calibrateMarketQuote(raw, { tickSize: "0.0001" }, 10_100);
    expect(result.status).toBe("degraded");
    expect(result.validation.tickAligned).toBe(false);
    expect(result.raw.bid).toBe("1.08453");
    expect(result.normalized.bid).toBe("1.08453");
  });
});

describe("market equivalence", () => {
  it("compares only matching canonical instrument and contract semantics", () => {
    expect(compareInstrumentEquivalence(quote, { ...quote, provider: "other", venue: "other-venue" }).comparable).toBe(true);
    expect(compareInstrumentEquivalence(quote, { ...quote, marketType: "perpetual" }).comparable).toBe(false);
    expect(compareInstrumentEquivalence(quote, { ...quote, quoteCurrency: "USDT" }).comparable).toBe(false);
    expect(compareInstrumentEquivalence(quote, { ...quote, contractMultiplier: "10" }).comparable).toBe(false);
    expect(compareInstrumentEquivalence(
      { ...quote, marketType: "perpetual", contractSize: null, contractMultiplier: null },
      { ...quote, marketType: "perpetual", contractSize: null, contractMultiplier: null },
    ).comparable).toBe(false);
    expect(compareInstrumentEquivalence(
      { ...quote, baseCurrency: null },
      { ...quote, baseCurrency: null },
    ).comparable).toBe(false);
  });
});

describe("robust adaptive statistics", () => {
  it("uses median and MAD so one outlier does not dominate the baseline", () => {
    const result = robustNormalize([10, 10, 11, 10, 1000]);
    expect(result.median).toBe(10);
    expect(result.mad).toBe(0);
    expect(result.modifiedZScore).toBeNull();
    expect(result.outlier).toBe(true);
  });

  it("normalizes observations when the robust dispersion is non-zero", () => {
    const result = robustNormalize([1, 2, 3, 4, 100], 100);
    expect(result.median).toBe(3);
    expect(result.mad).toBe(1);
    expect(result.modifiedZScore).not.toBeNull();
    expect(result.outlier).toBe(true);
  });
});

describe("provider timestamp normalization", () => {
  it.each([
    ["seconds", 1_700_000_000, 1_700_000_000_000],
    ["milliseconds", 1_700_000_000_000, 1_700_000_000_000],
    ["microseconds", "1700000000000000", 1_700_000_000_000],
    ["nanoseconds", "1700000000000000000", 1_700_000_000_000],
  ] as const)("normalizes %s to milliseconds", (unit, input, expected) => {
    expect(normalizeProviderTimestamp(input, unit)).toBe(expected);
  });
});


describe("BiQuote instrument metadata mapping", () => {
  it("maps live symbol digits, tick size, tick value and contract size without inventing depth or volume", () => {
    const profile = marketCalibrationProfileFromBiQuoteSymbol({
      name: "EURUSD",
      type: "Forex",
      digits: 5,
      tickSize: 0.00001,
      tickValue: 10,
      contractSize: 100000,
    });
    expect(profile).toMatchObject({
      pricePrecision: 5,
      tickSize: "0.00001",
      tickValue: "10",
      contractSize: "100000",
      depthSemantics: "none",
    });
    expect(profile.volumeSemantics).toBeUndefined();
    expect(profile.marketSession).toBeUndefined();
  });
});

describe("canonical instrument specification mapping", () => {
  it("uses only verified canonical tick, quantity increment and contract multiplier metadata", () => {
    const registry = buildMarketCalibrationRegistry([{
      canonicalId: "EURUSD.FX",
      assetClass: "fx",
      instrumentType: "fx_pair",
      symbol: "EURUSD",
      venue: "broker-a",
      name: null,
      baseCurrency: "EUR",
      quoteCurrency: "USD",
      settlementCurrency: "USD",
      expirationDate: null,
      contractMultiplier: "100000",
      contractSize: "100000",
      tickValue: "10",
      pricePrecision: 5,
      quantityPrecision: 2,
      lotSize: "1000",
      tickSize: "0.00001",
      quantityIncrement: "0.01",
      optionRight: null,
      strikePrice: null,
      underlyingCanonicalId: null,
      sessionCalendarId: "FX_24_5",
      isActive: true,
    }]);
    expect(registry.instruments?.["EURUSD.FX"]).toMatchObject({
      tickSize: "0.00001",
      pricePrecision: 5,
      quantityIncrement: "0.01",
      quantityPrecision: 2,
      contractMultiplier: "100000",
      contractSize: "100000",
      tickValue: "10",
      pricePrecision: 5,
      quantityPrecision: 2,
      lotSize: "1000",
      marketSession: "FX_24_5",
    });
    expect(registry.instruments?.["EURUSD.FX"]?.volumeSemantics).toBeUndefined();
    expect(registry.instruments?.["EURUSD.FX"]?.timezone).toBeUndefined();
  });
});

describe("adaptive drift detection", () => {
  it("detects a baseline shift even when the baseline MAD is zero", () => {
    const result = detectCalibrationDrift([1, 1, 1, 1, 1, 1, 1, 1, 5, 5, 5, 5], 3);
    expect(result.baselineMedian).toBe(1);
    expect(result.recentMedian).toBe(5);
    expect(result.score).toBeNull();
    expect(result.drift).toBe(true);
  });
});

describe("provider-specific unit normalization", () => {
  it("converts explicitly encoded integer price scales without floating-point rounding", () => {
    expect(normalizeMarketPrice("310000", {
      priceEncoding: "integer_scaled",
      priceDecimals: 2,
    })).toBe("3100");
    expect(normalizeMarketQuantity("100", {
      quantityEncoding: "integer_scaled",
      sizeDecimals: 4,
    })).toBe("0.01");
  });

  it("converts Alcor raw quote-per-lot prices and lot quantities using market metadata", () => {
    const profile = createAlcorCalibrationProfile({
      lotSize: "100000",
      tickSize: "100",
      baseDecimals: 8,
      quoteDecimals: 6,
    });
    expect(profile.tickSize).toBe("0.1");
    expect(normalizeMarketPrice("739100", profile)).toBe("739.1");
    expect(normalizeMarketQuantity("33", profile)).toBe("0.033");
  });

  it("fails closed when provider unit metadata is incomplete", () => {
    expect(normalizeMarketPrice("739100", {
      priceEncoding: "alcor_quote_units_per_lot",
      baseDecimals: 8,
      quoteDecimals: 6,
    })).toBeNull();
    expect(normalizeMarketQuantity("33", {
      quantityEncoding: "alcor_lots",
      baseDecimals: 8,
    })).toBeNull();
  });

  it("calibrates Alcor bid/ask to comparable base-quoted prices while preserving raw event values", () => {
    const profile = createAlcorCalibrationProfile({
      lotSize: "100000",
      tickSize: "100",
      baseDecimals: 8,
      quoteDecimals: 6,
      maxQuoteAgeMs: 2_000,
    });
    const raw = {
      ...quote,
      provider: "alcor_exchange",
      venue: "alcor:wax",
      marketType: "dex_spot",
      bid: "739100",
      ask: "739900",
    };
    const result = calibrateMarketQuote(raw, profile, 10_100);
    expect(result.raw.bid).toBe("739100");
    expect(result.normalized.bid).toBe("739.1");
    expect(result.normalized.ask).toBe("739.9");
    expect(result.metrics.spread).toBeCloseTo(0.8, 10);
    expect(result.validation.tickAligned).toBe(true);
    expect(result.status).toBe("valid");
  });
});
