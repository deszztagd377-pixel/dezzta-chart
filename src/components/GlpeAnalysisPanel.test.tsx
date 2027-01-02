import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import GlpeAnalysisPanel from "./GlpeAnalysisPanel";
import * as glpeHook from "../glpe/useGlpeAnalysis";
import { marketCalibrationSourceKey } from "../glpe/universalMarketCalibration";

describe("GlpeAnalysisPanel BIQUOTE FX target", () => {
  it("subscribes analysis using the BIQUOTE canonical instrument rather than a null Spot ID", () => {
    const html = renderToStaticMarkup(
      <GlpeAnalysisPanel
        instrument={null}
        biquoteInstrument={{
          canonicalInstrumentId: "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11",
          symbol: "EURUSD",
          name: "Euro / US Dollar",
          venue: "fx",
          baseCurrency: "EUR",
          quoteCurrency: "USD",
        }}
        biquoteQuote={null}
      />,
    );
    expect(html).toContain("EURUSD · FX · BIQUOTE indicative");
    expect(html).toContain("Canonical identity valid");
    expect(html).toContain("global confirmation not met");
    expect(html).toContain("pemetaan input native untuk FX");
  });
});

describe("GlpeAnalysisPanel source calibration wiring", () => {
  it("passes the selected Binance Spot instrument profile into the runtime GLPE registry", () => {
    const spy = vi.spyOn(glpeHook, "useGlpeAnalysis");
    const canonicalInstrumentId = "11111111-1111-4111-8111-111111111111";
    renderToStaticMarkup(
      <GlpeAnalysisPanel
        instrument={{
          canonicalInstrumentId,
          symbol: "BTCUSDT",
          rawSymbol: "BTCUSDT",
          baseAsset: "BTC",
          quoteAsset: "USDT",
          venue: "binance",
          calibrationProfile: {
            tickSize: "0.01",
            pricePrecision: 2,
            quantityIncrement: "0.0001",
            quantityPrecision: 4,
          },
        }}
      />,
    );
    const options = spy.mock.calls.at(-1)?.[1];
    const identity = {
      assetClass: "crypto" as const,
      provider: "binance_spot",
      instrumentId: canonicalInstrumentId,
    };
    const key = marketCalibrationSourceKey(identity);
    expect(options?.calibrationRegistry?.sourceInstruments?.[key]).toMatchObject({
      tickSize: "0.01",
      pricePrecision: 2,
      quantityIncrement: "0.0001",
      quantityPrecision: 4,
    });
    spy.mockRestore();
  });
});
