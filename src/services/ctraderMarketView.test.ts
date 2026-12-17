import { describe, expect, it } from "vitest";
import { readCtraderMarketView } from "./ctraderMarketView";
import type { CtraderMarketEvent } from "./ctraderWebSocketClient";

describe("cTrader live market view", () => {
  it("exposes the real bid and ask values from a spot_quote event", () => {
    const event = {
      provider: "ctrader_open_api", type: "spot_quote", symbol: "EURUSD",
      bid: "1.08765", ask: "1.08779", receivedAtMs: 1_796_500_000_000,
      sequenceAvailable: false,
    } as CtraderMarketEvent;
    expect(readCtraderMarketView(event)).toEqual({
      kind: "quote", bid: "1.08765", ask: "1.08779", receivedAtMs: 1_796_500_000_000,
    });
  });

  it("renders only the provider's accumulated depth levels and preserves unavailable sequence status", () => {
    const event = {
      provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
      receivedAtMs: 1_796_500_000_001, sequenceAvailable: false,
      depth: {
        revision: 3,
        snapshotComplete: false,
        bids: [["1.08760", "100", "bid-1"], ["1.08755", "80", "bid-2"]],
        asks: [["1.08780", "90", "ask-1"]],
        sequenceAvailable: false,
        integrity: "provider_sequence_unavailable",
      },
    } as unknown as CtraderMarketEvent;
    expect(readCtraderMarketView(event)).toEqual({
      kind: "depth",
      bids: [
        { price: "1.08760", size: "100", quoteId: "bid-1" },
        { price: "1.08755", size: "80", quoteId: "bid-2" },
      ],
      asks: [{ price: "1.08780", size: "90", quoteId: "ask-1" }],
      snapshotComplete: false,
      integrity: "provider_sequence_unavailable",
      receivedAtMs: 1_796_500_000_001,
    });
  });

  it("refuses to label an incomplete provider book as a complete depth snapshot", () => {
    const event = {
      provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
      sequenceAvailable: false,
      depth: { bids: [["1.08760", "100"]], asks: [], sequenceAvailable: false, integrity: "provider_sequence_unavailable" },
    } as unknown as CtraderMarketEvent;
    expect(readCtraderMarketView(event)).toEqual({ kind: "unavailable" });
  });

  it("refuses to show depth as sequence-verified or invent levels when provider data is incomplete", () => {
    const event = {
      provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
      sequenceAvailable: false,
      depth: { bids: [["1.08760", "100"]], asks: [], snapshotComplete: false, sequenceAvailable: true, integrity: "ready" },
    } as unknown as CtraderMarketEvent;
    expect(readCtraderMarketView(event)).toEqual({ kind: "unavailable" });
    expect(readCtraderMarketView(null)).toEqual({ kind: "unavailable" });
  });
});
