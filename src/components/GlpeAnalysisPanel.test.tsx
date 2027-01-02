import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GlpeAnalysisPanel from "./GlpeAnalysisPanel";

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
