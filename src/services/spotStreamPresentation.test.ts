import { describe, expect, it } from "vitest";
import { getSpotStreamBlockReason } from "./spotStreamPresentation";

const ready = {
  authenticated: true,
  globalLoading: false,
  globalControl: { enabled: true, canEnable: true },
  selectedPairIsOpenInMainChart: true,
};

describe("Spot stream status copy", () => {
  it("uses the selected symbol instead of a hard-coded BTCUSDT label", () => {
    const btc = getSpotStreamBlockReason({ ...ready, selectedSymbol: "BTCUSDT", enabled: true });
    const eth = getSpotStreamBlockReason({ ...ready, selectedSymbol: "ETHUSDT", enabled: true });
    expect(btc).toContain("BTCUSDT stream ON");
    expect(eth).toContain("ETHUSDT stream ON");
    expect(eth).not.toContain("BTCUSDT");
  });

  it("names the selected pair in the open-chart instruction and initial stream prompt", () => {
    const open = getSpotStreamBlockReason({
      ...ready, selectedSymbol: "SOLUSDT", enabled: false,
      selectedPairIsOpenInMainChart: false,
    });
    const start = getSpotStreamBlockReason({
      ...ready, selectedSymbol: "SOLUSDT", enabled: false,
    });
    expect(open).toContain("SOLUSDT");
    expect(start).toContain("Binance SOLUSDT");
  });

  it("keeps feed-off and provider-gate states ahead of stream instructions", () => {
    expect(getSpotStreamBlockReason({
      ...ready, selectedSymbol: "ETHUSDT", enabled: false,
      globalControl: { enabled: false, canEnable: false },
    })).toContain("Global Binance Spot OFF");
    expect(getSpotStreamBlockReason({
      ...ready, selectedSymbol: "ETHUSDT", enabled: false,
      globalControl: { enabled: true, canEnable: false },
    })).toContain("provider gate");
  });
});
