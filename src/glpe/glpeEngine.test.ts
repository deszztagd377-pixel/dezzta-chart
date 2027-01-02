import { describe, expect, it } from "vitest";
import {
  evaluateGlpe,
  glpeSourcesFromMpoFae,
  glpeSourceFromBinanceSpotEvents,
  glpeSourceFromBiquoteQuote,
  type GlpeSourceInput,
} from "./glpeEngine";
import type { SpotMarketEvent } from "../services/spotWebSocketClient";
import type { BiquoteQuoteEvent } from "../services/biquoteQuoteClient";
import { MpoFaeMarketDataStore } from "../services/mpofaeMarketDataStore";

const now = 1_800_000_000_000;
const target = {
  canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  symbol: "BTCUSDT",
  assetClass: "crypto" as const,
  marketType: "spot",
};

function source(
  provider: string,
  venue: string,
  scope: GlpeSourceInput["scope"],
  buy: number,
  sell: number,
  options: { receivedAtMs?: number; bidSize?: number; askSize?: number; sequenceIntegrity?: string } = {},
): GlpeSourceInput {
  const receivedAtMs = options.receivedAtMs ?? now - 100;
  const defaultBidSize = buy > sell ? 80 : sell > buy ? 20 : 50;
  const defaultAskSize = buy > sell ? 20 : sell > buy ? 80 : 50;
  return {
    canonicalInstrumentId: target.canonicalInstrumentId,
    provider,
    venue,
    marketType: "spot",
    scope,
    bookState: "snapshot_observed",
    lastReceivedAtMs: receivedAtMs,
    events: [
      {
        type: "book_snapshot",
        receivedAtMs,
        providerTimestampMs: receivedAtMs - 10,
        sequenceIntegrity: "snapshot_seeded",
        event: {
          type: "book_snapshot",
          bids: [{ price: "99", quantity: String(options.bidSize ?? defaultBidSize) }],
          asks: [{ price: "101", quantity: String(options.askSize ?? defaultAskSize) }],
        },
      },
      ...(buy > 0 ? [{
        type: "trade",
        receivedAtMs,
        providerTimestampMs: receivedAtMs - 5,
        sequenceIntegrity: options.sequenceIntegrity ?? "sequence_validated",
        event: { type: "trade", takerSide: "buy", quantity: String(buy) },
      }] : []),
      ...(sell > 0 ? [{
        type: "trade",
        receivedAtMs,
        providerTimestampMs: receivedAtMs - 4,
        sequenceIntegrity: options.sequenceIntegrity ?? "sequence_validated",
        event: { type: "trade", takerSide: "sell", quantity: String(sell) },
      }] : []),
    ],
  };
}

describe("GLPE six-component decision engine", () => {
  it("requires independent global sources and returns a sourced heuristic bias", () => {
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [
        source("lighter", "lighter:perpetual", "global", 9, 1),
        source("hibachi", "hibachi:perpetual", "global", 8, 1),
      ],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("BUY BIAS");
    expect(result.decision.confidenceKind).toBe("heuristic_not_probability");
    expect(result.components.A.sourceCount).toBe(2);
    expect(result.components.B.confirmed).toBe(true);
    expect(result.components.D.spreads).toHaveLength(2);
    expect(result.components.E.sources.every(item => item.state === "degraded")).toBe(true);
    expect(result.components.E.sources.every(item => item.calibrationStatus === "unverified")).toBe(true);
  });

  it("calibrates L2 best bid/ask from the freshest book snapshot using exact source instrument metadata", () => {
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [
        source("lighter", "lighter:perpetual", "global", 9, 1),
        source("hibachi", "hibachi:perpetual", "global", 8, 1),
      ],
      nowMs: now,
      calibrationRegistry: {
        instruments: {
          [target.canonicalInstrumentId]: {
            tickSize: "1",
            pricePrecision: 0,
          },
        },
      },
    });

    expect(result.components.D.spreads).toHaveLength(2);
    expect(result.components.D.spreads.every(item => item.calibrationStatus === "valid")).toBe(true);
    expect(result.components.D.spreads.map(item => [item.bid, item.ask])).toEqual([[99, 101], [99, 101]]);
    expect(result.components.E.sources.every(item => item.calibrationStatus === "valid")).toBe(true);
  });

  it("does not count multiple venues from one provider as independent global confirmation", () => {
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [
        source("lighter", "lighter:venue-a", "global", 9, 1),
        source("lighter", "lighter:venue-b", "global", 8, 1),
      ],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.A.sourceCount).toBe(1);
    expect(result.components.B.confirmed).toBe(false);
    expect(result.components.F.invalidators).toContain("insufficient_independent_global_sources");
  });

  it("does not count different providers sharing one liquidity source as independent", () => {
    const lighter = Object.assign(
      source("lighter", "lighter:perpetual", "global", 9, 1),
      { liquiditySourceId: "shared-liquidity-source" },
    );
    const hibachi = Object.assign(
      source("hibachi", "hibachi:perpetual", "global", 8, 1),
      { liquiditySourceId: "shared-liquidity-source" },
    );
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [lighter, hibachi],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.A.sourceCount).toBe(1);
    expect(result.components.B.confirmed).toBe(false);
  });

  it("does not reuse a provider counted globally as independent local confirmation in precision mode", () => {
    const result = evaluateGlpe({
      mode: "PRECISION_MODE_ENTRY_FOR_INDONESIA",
      target: { ...target, selectedVenue: "lighter:local" },
      sources: [
        source("lighter", "lighter:global", "global", 9, 1),
        source("hibachi", "hibachi:global", "global", 8, 1),
        source("lighter", "lighter:local", "indonesia_local", 9, 1),
      ],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.C.sourceCount).toBe(0);
    expect(result.components.F.invalidators).toContain("selected_venue_has_no_directional_confirmation");
  });

  it("never treats one provider as independent across venues, even when liquidity-source metadata differs", () => {
    const venueA = Object.assign(
      source("lighter", "lighter:venue-a", "global", 9, 1),
      { liquiditySourceId: "liquidity-source-a" },
    );
    const venueB = Object.assign(
      source("lighter", "lighter:venue-b", "global", 8, 1),
      { liquiditySourceId: "liquidity-source-b" },
    );
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [venueA, venueB],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.A.sourceCount).toBe(1);
    expect(result.components.B.confirmed).toBe(false);
  });

  it("does not reuse one provider across global and local precision confirmation when liquidity ids differ", () => {
    const globalLighter = Object.assign(
      source("lighter", "lighter:global", "global", 9, 1),
      { liquiditySourceId: "lighter-global-pool" },
    );
    const localLighter = Object.assign(
      source("lighter", "lighter:local", "indonesia_local", 9, 1),
      { liquiditySourceId: "lighter-local-pool" },
    );
    const result = evaluateGlpe({
      mode: "PRECISION_MODE_ENTRY_FOR_INDONESIA",
      target: { ...target, selectedVenue: "lighter:local" },
      sources: [
        globalLighter,
        source("hibachi", "hibachi:global", "global", 8, 1),
        localLighter,
      ],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.C.sourceCount).toBe(0);
    expect(result.components.F.invalidators).toContain("selected_venue_has_no_directional_confirmation");
  });

  it("retains stale selected-local-source invalidation in precision mode", () => {
    const staleLocal = source("indodax", "indodax:spot", "indonesia_local", 9, 1, {
      receivedAtMs: now - 60_000,
    });
    const result = evaluateGlpe({
      mode: "PRECISION_MODE_ENTRY_FOR_INDONESIA",
      target: { ...target, selectedVenue: "indodax:spot" },
      sources: [
        source("lighter", "lighter:global", "global", 9, 1),
        source("hibachi", "hibachi:global", "global", 8, 1),
        staleLocal,
      ],
      nowMs: now,
      maxAgeMs: 10_000,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.F.invalidators).toContain("one_or_more_sources_stale");
  });

  it("rejects malformed global-reference bias values instead of converting them to SELL", () => {
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [],
      globalReferences: [{
        id: "invalid-bias",
        provider: "reference-provider",
        venue: "reference:macro",
        symbol: "BTCUSDT",
        assetClass: "crypto",
        relationship: "macro_context",
        bias: "WAIT" as "BUY BIAS",
        strength: 1,
        quality: 100,
        observedAtMs: now,
      }],
      nowMs: now,
      minIndependentSources: 1,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.A.referenceCount).toBe(0);
    expect(result.components.B.confirmed).toBe(false);
  });

  it("rejects provider and venue identities that are blank after trimming", () => {
    const malformed = source("  ", "  ", "global", 9, 1);
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [
        malformed,
        source("hibachi", "hibachi:perpetual", "global", 8, 1),
      ],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.E.sources.find(item => item.provider === "  ")?.state).toBe("invalid");
    expect(result.components.E.sources.find(item => item.provider === "  ")?.qualityScore).toBe(0);
    expect(result.components.A.sourceCount).toBe(1);
  });

  it("does not mix perpetual feeds into a Spot target", () => {
    const perpetualSource = {
      ...source("lighter", "lighter:perpetual", "global", 9, 1),
      marketType: "perpetual",
    };
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [
        source("binance_spot", "binance:spot", "global", 9, 1),
        perpetualSource,
      ],
      nowMs: now,
    });
    expect(result.components.A.sourceCount).toBe(1);
    expect(result.components.E.sources).toHaveLength(1);
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.F.invalidators).toContain("insufficient_independent_global_sources");
  });

  it("returns WAIT when global providers contradict one another", () => {
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [
        source("lighter", "lighter:perpetual", "global", 9, 1),
        source("hibachi", "hibachi:perpetual", "global", 1, 9),
      ],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.B.conflictingSources).toBe(1);
    expect(result.components.F.invalidators).toContain("decision_threshold_not_met");
  });

  it("does not let stale sources contribute to global confirmation", () => {
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [
        source("lighter", "lighter:perpetual", "global", 9, 1),
        source("hibachi", "hibachi:perpetual", "global", 8, 1, { receivedAtMs: now - 60_000 }),
      ],
      nowMs: now,
      maxAgeMs: 10_000,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.E.sources.find(item => item.provider === "hibachi")?.state).toBe("stale");
    expect(result.components.F.invalidators).toContain("insufficient_independent_global_sources");
  });

  it("restricts INDONESIA_MODE to crypto and local Indonesian venue sources", () => {
    const cryptoResult = evaluateGlpe({
      mode: "INDONESIA_MODE",
      target,
      sources: [
        source("indodax", "indodax:spot", "indonesia_local", 9, 1),
        source("pluang", "pluang:spot", "indonesia_local", 8, 1),
        source("lighter", "lighter:perpetual", "global", 1, 9),
      ],
      nowMs: now,
    });
    expect(cryptoResult.decision.bias).toBe("BUY BIAS");
    expect(cryptoResult.components.C.sourceCount).toBe(2);

    const fxResult = evaluateGlpe({
      mode: "INDONESIA_MODE",
      target: { ...target, assetClass: "fx", symbol: "EURUSD" },
      sources: [
        source("indodax", "indodax:spot", "indonesia_local", 9, 1),
        source("pluang", "pluang:spot", "indonesia_local", 8, 1),
      ],
      nowMs: now,
    });
    expect(fxResult.decision.bias).toBe("WAIT");
    expect(fxResult.components.F.invalidators).toContain("indonesia_mode_is_crypto_only");
  });

  it("requires global and selected local venue agreement in precision mode", () => {
    const result = evaluateGlpe({
      mode: "PRECISION_MODE_ENTRY_FOR_INDONESIA",
      target: { ...target, selectedVenue: "indodax:spot" },
      sources: [
        source("lighter", "lighter:perpetual", "global", 9, 1),
        source("hibachi", "hibachi:perpetual", "global", 8, 1),
        source("indodax", "indodax:spot", "indonesia_local", 9, 1),
      ],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("BUY BIAS");
    expect(result.decision.reason).toBe("global_and_selected_venue_confirmation_aligned");
    expect(result.components.C.selectedVenue).toBe("indodax:spot");
  });

  it("returns WAIT on global/local disagreement and does not merge venue books", () => {
    const result = evaluateGlpe({
      mode: "PRECISION_MODE_ENTRY_FOR_INDONESIA",
      target: { ...target, selectedVenue: "indodax:spot" },
      sources: [
        source("lighter", "lighter:perpetual", "global", 9, 1),
        source("hibachi", "hibachi:perpetual", "global", 8, 1),
        source("indodax", "indodax:spot", "indonesia_local", 1, 9),
      ],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.F.invalidators).toContain("global_local_signal_conflict");
    expect(result.components.D.spreads.map(item => item.venue)).toEqual([
      "lighter:perpetual", "hibachi:perpetual", "indodax:spot",
    ]);
  });

  it("does not route Indonesian crypto venues into precision mode for non-crypto targets", () => {
    const result = evaluateGlpe({
      mode: "PRECISION_MODE_ENTRY_FOR_INDONESIA",
      target: { ...target, assetClass: "fx", symbol: "EURUSD", selectedVenue: "indodax:spot" },
      sources: [
        source("lighter", "lighter:perpetual", "global", 9, 1),
        source("hibachi", "hibachi:perpetual", "global", 8, 1),
        source("indodax", "indodax:spot", "indonesia_local", 9, 1),
      ],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.C.sourceCount).toBe(0);
    expect(result.components.F.invalidators).toContain("selected_venue_has_no_directional_confirmation");
  });

  it("invalidates precision entry when the selected venue book is crossed", () => {
    const local = source("indodax", "indodax:spot", "indonesia_local", 9, 1);
    local.events = [{
      type: "book_snapshot",
      receivedAtMs: now - 100,
      providerTimestampMs: now - 100,
      sequenceIntegrity: "snapshot_seeded",
      event: {
        type: "book_snapshot",
        bids: [{ price: "102", quantity: "80" }],
        asks: [{ price: "101", quantity: "20" }],
      },
    }, {
      type: "trade",
      receivedAtMs: now - 90,
      providerTimestampMs: now - 90,
      sequenceIntegrity: "sequence_validated",
      event: { type: "trade", takerSide: "buy", quantity: "9" },
    }];
    const result = evaluateGlpe({
      mode: "PRECISION_MODE_ENTRY_FOR_INDONESIA",
      target: { ...target, selectedVenue: "indodax:spot" },
      sources: [
        source("lighter", "lighter:perpetual", "global", 9, 1),
        source("hibachi", "hibachi:perpetual", "global", 8, 1),
        local,
      ],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.F.invalidators).toContain("crossed_or_invalid_book");
    expect(result.components.F.invalidators).toContain("selected_venue_spread_unavailable");
  });

  it("does not infer aggressor side from Alcor maker-side data", () => {
    const alcor = source("alcor_exchange", "alcor:telos", "global", 0, 0);
    alcor.events = [{
      type: "trade",
      receivedAtMs: now - 100,
      providerTimestampMs: now - 100,
      sequenceIntegrity: "sequence_validated",
      event: { type: "trade", aggressorSide: "buy", providerSideCode: "0", quantity: "100" },
    }];
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [alcor],
      nowMs: now,
      minIndependentSources: 1,
    });
    expect(result.decision.bias).toBe("WAIT");
  });

  it("adapts Binance Spot trades and L1 quotes without duplicating stable trade IDs", () => {
    const trade = {
      type: "trade", provider: "binance_spot", symbol: "BTCUSDT",
      tradeId: "9001", price: "100", quantity: "2", takerSide: "buy",
      eventTimeMs: now - 20, receivedAtMs: now - 10,
    } as SpotMarketEvent;
    const ticker = {
      type: "book_ticker", provider: "binance_spot", symbol: "BTCUSDT",
      updateId: 77, bidPrice: "99", bidQuantity: "8",
      askPrice: "101", askQuantity: "2", eventTimeMs: now - 5, receivedAtMs: now - 1,
    } as SpotMarketEvent;
    const adapted = glpeSourceFromBinanceSpotEvents(
      target.canonicalInstrumentId, "binance:spot", target.symbol, [trade, trade, ticker], "indonesia_local",
    );
    expect(adapted.events).toHaveLength(2);
    expect(adapted.provider).toBe("binance_spot");
    expect(adapted.scope).toBe("indonesia_local");
    const result = evaluateGlpe({
      mode: "INDONESIA_MODE",
      target,
      sources: [adapted, source("indodax", "indodax:spot", "indonesia_local", 8, 1)],
      nowMs: now,
    });
    expect(result.decision.bias).toBe("BUY BIAS");
    expect(result.components.D.spreads[0].venue).toBe("binance:spot");
  });

  it("rejects a Binance stream containing another instrument symbol", () => {
    const mismatched = {
      type: "trade", provider: "binance_spot", symbol: "ETHUSDT",
      tradeId: "9003", price: "100", quantity: "2", takerSide: "buy",
      eventTimeMs: now - 20, receivedAtMs: now - 10,
    } as SpotMarketEvent;
    expect(() => glpeSourceFromBinanceSpotEvents(
      target.canonicalInstrumentId, "binance:spot", target.symbol, [mismatched],
    )).toThrow(/mismatched instrument symbol/);
  });

  it("does not let stale Binance trades bias a fresh neutral quote", () => {
    const staleTrade = {
      type: "trade", provider: "binance_spot", symbol: "BTCUSDT",
      tradeId: "9002", price: "100", quantity: "20", takerSide: "buy",
      eventTimeMs: now - 60_000, receivedAtMs: now - 60_000,
    } as SpotMarketEvent;
    const freshTicker = {
      type: "book_ticker", provider: "binance_spot", symbol: "BTCUSDT",
      updateId: 78, bidPrice: "99", bidQuantity: "5",
      askPrice: "101", askQuantity: "5", eventTimeMs: now - 10, receivedAtMs: now - 5,
    } as SpotMarketEvent;
    const adapted = glpeSourceFromBinanceSpotEvents(
      target.canonicalInstrumentId, "binance:spot", target.symbol, [staleTrade, freshTicker],
    );
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE",
      target,
      sources: [adapted],
      nowMs: now,
      minIndependentSources: 1,
      maxAgeMs: 10_000,
    });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.components.E.sources[0].signalScore).toBe(0);
  });

  it("adapts BIQUOTE indicative quotes for spread normalization but not fake traded flow", () => {
    const quote: BiquoteQuoteEvent = {
      type: "market_data.quote.tick",
      version: 1,
      provider: "biquote",
      dataset: "INDICATIVE",
      venue: "fx",
      canonicalInstrumentId: target.canonicalInstrumentId,
      quoteType: "indicative",
      bid: "1.08000",
      ask: "1.08020",
      mid: "1.08010",
      providerTimestampSeconds: Math.floor((now - 1_000) / 1_000),
      receivedAtNs: (BigInt(now - 500) * 1_000_000n).toString(),
      deliveryMode: "live",
    };
    const adapted = glpeSourceFromBiquoteQuote(quote, "instrument_local");
    const result = evaluateGlpe({
      mode: "PRECISION_MODE_ENTRY_FOR_INDONESIA",
      target: { ...target, assetClass: "fx", symbol: "EURUSD", selectedVenue: "fx" },
      sources: [
        source("global_fx_a", "fx-venue:a", "global", 9, 1),
        source("global_fx_b", "fx-venue:b", "global", 8, 1),
        adapted,
      ],
      nowMs: now,
    });
    expect(result.components.D.spreads).toHaveLength(3);
    const biquoteSpread = result.components.D.spreads.find(item => item.provider === "biquote" && item.venue === "fx");
    expect(biquoteSpread?.spreadBps).toBeCloseTo(1.8517, 3);
    expect(biquoteSpread?.calibrationStatus).toBe("unverified");
    expect(biquoteSpread?.calibrationLimitations).toContain("tick_size_unverified");
    expect(result.components.C.bias).toBe("WAIT");
    expect(result.components.C.sourceCount).toBe(0);
    expect(result.decision.bias).toBe("WAIT");
  });


  it("applies a configured instrument tick grid without rounding raw indicative quotes", () => {
    const quote: BiquoteQuoteEvent = {
      type: "market_data.quote.tick",
      version: 1,
      provider: "biquote",
      dataset: "INDICATIVE",
      venue: "fx",
      canonicalInstrumentId: target.canonicalInstrumentId,
      quoteType: "indicative",
      bid: "1.08000",
      ask: "1.08020",
      mid: "1.08010",
      providerTimestampSeconds: Math.floor((now - 1_000) / 1_000),
      receivedAtNs: (BigInt(now - 500) * 1_000_000n).toString(),
      deliveryMode: "live",
    };
    const result = evaluateGlpe({
      mode: "PRECISION_MODE_ENTRY_FOR_INDONESIA",
      target: { ...target, assetClass: "fx", symbol: "EURUSD", selectedVenue: "fx" },
      sources: [glpeSourceFromBiquoteQuote(quote, "instrument_local")],
      nowMs: now,
      minIndependentSources: 1,
      calibrationRegistry: {
        instruments: { [target.canonicalInstrumentId]: { tickSize: "0.0003" } },
      },
    });
    const spread = result.components.D.spreads.find(item => item.provider === "biquote");
    expect(spread?.calibrationStatus).toBe("degraded");
    expect(spread?.bid).toBe(1.08);
    expect(spread?.ask).toBe(1.0802);
  });

  it("resolves explicit exchange and broker calibration before instrument scoring", () => {
    const quoteSource: GlpeSourceInput = {
      ...source("biquote", "broker-feed", "instrument_local", 0, 0),
      exchange: "exchange_a",
      broker: "broker_a",
      marketType: "spot",
      events: [{
        type: "quote",
        receivedAtMs: now - 500,
        providerTimestampMs: now - 1_000,
        sequenceIntegrity: "quote_timestamp_validated",
        event: { type: "quote", bid: "1.08000", ask: "1.08020", symbol: "EURUSD" },
      }],
    };
    const result = evaluateGlpe({
      mode: "PRECISION_MODE_ENTRY_FOR_INDONESIA",
      target: { ...target, assetClass: "fx", symbol: "EURUSD", selectedVenue: "broker-feed" },
      sources: [quoteSource],
      nowMs: now,
      minIndependentSources: 1,
      calibrationRegistry: {
        providers: { biquote: { tickSize: "0.00001", pricePrecision: 5 } },
        exchanges: { exchange_a: { pricePrecision: 5 } },
        brokers: { broker_a: { tickSize: "0.0003" } },
      },
    });
    const spread = result.components.D.spreads.find(item => item.provider === "biquote");
    expect(spread?.calibrationStatus).toBe("degraded");
    expect(result.components.E.sources[0].calibrationStatus).toBe("degraded");
    expect(result.components.E.sources[0].calibrationLimitations).not.toContain("tick_size_unverified");
  });

  it("converts the MPOFAE store snapshot without combining venue identities", () => {
    const sources = glpeSourcesFromMpoFae({
      canonicalInstrumentId: target.canonicalInstrumentId,
      totalEventCount: 2,
      revision: 2,
      sources: [{
        canonicalInstrumentId: target.canonicalInstrumentId,
        provider: "lighter",
        venue: "lighter:mainnet:perpetual",
        marketType: "perpetual",
        eventCount: 2,
        eventCounts: { book_snapshot: 1, trade: 1 },
        lastEventType: "trade",
        lastEvent: null,
        recentEvents: [{
          type: "trade",
          providerTimestampMs: now - 1,
          receivedAtMs: now,
          sequenceIntegrity: "sequence_validated",
          event: { type: "trade", takerSide: "buy", quantity: "2" },
          payloadStored: true,
        }],
        bookSnapshot: null,
        bookEventsSinceSnapshot: [],
        lastReceivedAtMs: now,
        lastProviderTimestampMs: now - 1,
        sequenceIntegrity: "sequence_validated",
        bookState: "not_observed",
        revision: 2,
      }],
    });
    expect(sources).toHaveLength(1);
    expect(sources[0].venue).toBe("lighter:mainnet:perpetual");
    expect(sources[0].events[0].event.takerSide).toBe("buy");
  });


  it("keeps GLPE spread available after the MPOFAE recent-event ring rolls past its L2 snapshot", () => {
    const store = new MpoFaeMarketDataStore();
    const venue = "lighter:mainnet:perpetual";
    expect(store.publish({
      type: "market_data", schemaVersion: 1,
      canonicalInstrumentId: target.canonicalInstrumentId,
      provider: "lighter", venue,
      providerTimestampMs: String(now - 200), receivedAtMs: now - 200,
      sequenceIntegrity: "sequence_validated",
      event: {
        type: "book_snapshot", provider: "lighter", venue, marketType: "perpetual",
        sequence: "100", bids: [{ price: "99", quantity: "80" }],
        asks: [{ price: "101", quantity: "20" }],
      },
    })).toBe(true);
    for (let index = 1; index <= 40; index += 1) {
      expect(store.publish({
        type: "market_data", schemaVersion: 1,
        canonicalInstrumentId: target.canonicalInstrumentId,
        provider: "lighter", venue,
        providerTimestampMs: String(now - 200 + index),
        receivedAtMs: now - 200 + index,
        sequenceIntegrity: "sequence_validated",
        event: {
          type: "trade", provider: "lighter", venue, marketType: "perpetual",
          tradeId: String(index), price: "100", quantity: "1", takerSide: "buy",
        },
      })).toBe(true);
    }
    const sourceSnapshot = store.getSnapshot(target.canonicalInstrumentId);
    expect(sourceSnapshot.sources[0].recentEvents.some(item => item.type === "book_snapshot")).toBe(false);
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE", target: { ...target, marketType: "perpetual" },
      sources: glpeSourcesFromMpoFae(sourceSnapshot),
      nowMs: now, minIndependentSources: 1,
    });
    expect(result.components.D.spreads[0]).toMatchObject({ venue, bid: 99, ask: 101, spread: 2 });
  });

  it("rejects invalid time and does not claim a probability", () => {
    expect(() => evaluateGlpe({ mode: "GLOBAL_MODE", target, sources: [], nowMs: 0 })).toThrow();
    const result = evaluateGlpe({ mode: "GLOBAL_MODE", target, sources: [], nowMs: now });
    expect(result.decision.bias).toBe("WAIT");
    expect(result.decision.confidenceScore).toBe(0);
    expect(result.decision.confidenceKind).toBe("heuristic_not_probability");
  });

  it("replays Lighter L2 deltas over the seeded snapshot for current spread and imbalance", () => {
    const lighter = source("lighter", "lighter:mainnet:perpetual", "global", 0, 0);
    lighter.bookState = "snapshot_plus_deltas";
    lighter.events = [
      {
        type: "book_snapshot", receivedAtMs: now - 300, providerTimestampMs: now - 300,
        sequenceIntegrity: "snapshot_seeded",
        event: { type: "book_snapshot", bids: [{ price: "99", quantity: "80" }], asks: [{ price: "101", quantity: "20" }] },
      },
      {
        type: "book_delta", receivedAtMs: now - 100, providerTimestampMs: now - 100,
        sequenceIntegrity: "sequence_validated",
        event: { type: "book_delta", bids: [{ price: "99", quantity: "0" }, { price: "100", quantity: "10" }], asks: [] },
      },
    ];
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE", target, sources: [lighter], nowMs: now, minIndependentSources: 1,
    });
    expect(result.components.D.spreads[0]).toMatchObject({
      venue: "lighter:mainnet:perpetual", bid: 100, ask: 101, spread: 1,
    });
    expect(result.components.E.sources[0].state).toBe("degraded");
    expect(result.components.E.sources[0].calibrationStatus).toBe("unverified");
  });

  it("replays Hibachi V1 range updates using the provider's range-replacement semantics", () => {
    const hibachi = source("hibachi", "hibachi:perpetual", "global", 0, 0);
    hibachi.bookState = "snapshot_plus_deltas";
    hibachi.events = [
      {
        type: "book_snapshot", receivedAtMs: now - 300, providerTimestampMs: now - 300,
        sequenceIntegrity: "provider_sequence_unavailable",
        event: {
          type: "book_snapshot",
          bids: { startPrice: "99", endPrice: "99", levels: [{ price: "99", quantity: "80" }] },
          asks: { startPrice: "101", endPrice: "101", levels: [{ price: "101", quantity: "20" }] },
        },
      },
      {
        type: "book_delta", receivedAtMs: now - 100, providerTimestampMs: now - 100,
        sequenceIntegrity: "provider_sequence_unavailable",
        event: {
          type: "book_delta",
          bids: { startPrice: "99", endPrice: "100", levels: [{ price: "100", quantity: "10" }] },
          asks: { startPrice: "101", endPrice: "102", levels: [{ price: "101", quantity: "20" }] },
        },
      },
    ];
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE", target, sources: [hibachi], nowMs: now, minIndependentSources: 1,
    });
    expect(result.components.D.spreads[0]).toMatchObject({
      venue: "hibachi:perpetual", bid: 100, ask: 101, spread: 1,
    });
  });

  it("fails closed when an L2 reset invalidates the replayed snapshot", () => {
    const lighter = source("lighter", "lighter:mainnet:perpetual", "global", 0, 0);
    lighter.bookState = "resync_required";
    lighter.events = [
      {
        type: "book_snapshot", receivedAtMs: now - 300, providerTimestampMs: now - 300,
        sequenceIntegrity: "snapshot_seeded",
        event: { type: "book_snapshot", bids: [{ price: "99", quantity: "80" }], asks: [{ price: "101", quantity: "20" }] },
      },
      {
        type: "book_reset", receivedAtMs: now - 100, providerTimestampMs: null,
        sequenceIntegrity: "resync_required", event: { type: "book_reset" },
      },
    ];
    const result = evaluateGlpe({
      mode: "GLOBAL_MODE", target, sources: [lighter], nowMs: now, minIndependentSources: 1,
    });
    expect(result.components.D.spreads).toHaveLength(0);
    expect(result.decision.bias).toBe("WAIT");
  });
});
