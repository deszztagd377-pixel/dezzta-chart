import { describe, expect, it } from "vitest";
import { assessCtraderObservationFreshness, explainCtraderMarketEvidence, readCtraderMarketView } from "./ctraderMarketView";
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
      depthChanges: {
        added: [],
        updated: [{ id: "101", side: "bid", price: "1.08760", size: "120", observedAtMs: 1_796_500_000_000, lastUpdatedAtMs: 1_796_500_000_001, updateCount: 2 }],
        deleted: [{ id: "99", side: "ask", price: "1.08780", size: "90", observedAtMs: 1_796_499_997_000, removedAtMs: 1_796_500_000_001, observedDurationMs: 3_001 }],
      },
      depth: {
        revision: 3,
        quoteObservations: [{ quoteId: "101", side: "bid", price: "1.08760", size: "120", observedAtMs: 1_796_500_000_000, observedAgeMs: 1, lastUpdatedAtMs: 1_796_500_000_001, updateCount: 2 }],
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
      quoteObservations: [{ quoteId: "101", side: "bid", price: "1.08760", size: "120", observedAgeMs: 1, updateCount: 2 }],
      depthChanges: {
        addedCount: 0,
        updatedCount: 1,
        deleted: [{ quoteId: "99", side: "ask", price: "1.08780", size: "90", observedDurationMs: 3_001 }],
      },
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


it("ignores malformed quote-residence observations and deletion durations", () => {
  const event = {
    provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
    receivedAtMs: 100, sequenceAvailable: false,
    depth: {
      revision: 1, snapshotComplete: false, sequenceAvailable: false,
      integrity: "provider_sequence_unavailable", bids: [], asks: [],
      quoteObservations: [
        { quoteId: "123", side: "bid", price: "1.1", size: "2", observedAgeMs: 500, updateCount: 1 },
        { quoteId: "bad-id", side: "ask", price: "1.2", size: "3", observedAgeMs: 500, updateCount: 1 },
      ],
    },
    depthChanges: { added: [], updated: [], deleted: [
      { id: "124", side: "ask", price: "1.2", size: "3", observedDurationMs: 900 },
      { id: "125", side: "bid", price: "1.1", size: "2", observedDurationMs: -1 },
    ] },
  } as unknown as CtraderMarketEvent;
  const view = readCtraderMarketView(event);
  expect(view.kind).toBe("depth");
  if (view.kind !== "depth") return;
  expect(view.quoteObservations).toHaveLength(1);
  expect(view.depthChanges.deleted).toHaveLength(1);
});


describe("pair-specific cTrader evidence", () => {
  it("explains quote spread from the selected pair's provider bid and ask", () => {
    const event = {
      provider: "ctrader_open_api", type: "spot_quote", symbol: "EURUSD",
      bid: "1.08765", ask: "1.08779", receivedAtMs: 100,
    } as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("EURUSD");
    expect(explanation).toContain("spread");
    expect(explanation).toContain("Quote only");
  });

  it("reports observed depth balance and explicitly withholds complete-book claims", () => {
    const event = {
      provider: "ctrader_open_api", type: "depth_delta", symbol: "GBPUSD",
      receivedAtMs: 200,
      depth: {
        revision: 2, bids: [["1.2500", "100", "1"]], asks: [["1.2510", "50", "2"]],
        quoteObservations: [
          { quoteId: "1", side: "bid", price: "1.2500", size: "100", observedAgeMs: 900, updateCount: 3 },
          { quoteId: "2", side: "ask", price: "1.2510", size: "50", observedAgeMs: 300, updateCount: 1 },
        ],
        snapshotComplete: false, sequenceAvailable: false, integrity: "provider_sequence_unavailable",
      },
      depthChanges: { added: [], updated: [], deleted: [
        { id: "3", side: "ask", price: "1.2520", size: "20", observedDurationMs: 1_500 },
      ] },
    } as unknown as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("GBPUSD");
    expect(explanation).toContain("imbalance");
    expect(explanation).toContain("900 ms");
    expect(explanation).toContain("1500");
    expect(explanation).toContain("not a complete snapshot");
    expect(explanation).not.toContain("spoofing detected");
  });

  it("withholds quote spread for a crossed provider quote", () => {
    import { describe, expect, it } from "vitest";
import { assessCtraderObservationFreshness, explainCtraderMarketEvidence, readCtraderMarketView } from "./ctraderMarketView";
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
      depthChanges: {
        added: [],
        updated: [{ id: "101", side: "bid", price: "1.08760", size: "120", observedAtMs: 1_796_500_000_000, lastUpdatedAtMs: 1_796_500_000_001, updateCount: 2 }],
        deleted: [{ id: "99", side: "ask", price: "1.08780", size: "90", observedAtMs: 1_796_499_997_000, removedAtMs: 1_796_500_000_001, observedDurationMs: 3_001 }],
      },
      depth: {
        revision: 3,
        quoteObservations: [{ quoteId: "101", side: "bid", price: "1.08760", size: "120", observedAtMs: 1_796_500_000_000, observedAgeMs: 1, lastUpdatedAtMs: 1_796_500_000_001, updateCount: 2 }],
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
      quoteObservations: [{ quoteId: "101", side: "bid", price: "1.08760", size: "120", observedAgeMs: 1, updateCount: 2 }],
      depthChanges: {
        addedCount: 0,
        updatedCount: 1,
        deleted: [{ quoteId: "99", side: "ask", price: "1.08780", size: "90", observedDurationMs: 3_001 }],
      },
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


it("ignores malformed quote-residence observations and deletion durations", () => {
  const event = {
    provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
    receivedAtMs: 100, sequenceAvailable: false,
    depth: {
      revision: 1, snapshotComplete: false, sequenceAvailable: false,
      integrity: "provider_sequence_unavailable", bids: [], asks: [],
      quoteObservations: [
        { quoteId: "123", side: "bid", price: "1.1", size: "2", observedAgeMs: 500, updateCount: 1 },
        { quoteId: "bad-id", side: "ask", price: "1.2", size: "3", observedAgeMs: 500, updateCount: 1 },
      ],
    },
    depthChanges: { added: [], updated: [], deleted: [
      { id: "124", side: "ask", price: "1.2", size: "3", observedDurationMs: 900 },
      { id: "125", side: "bid", price: "1.1", size: "2", observedDurationMs: -1 },
    ] },
  } as unknown as CtraderMarketEvent;
  const view = readCtraderMarketView(event);
  expect(view.kind).toBe("depth");
  if (view.kind !== "depth") return;
  expect(view.quoteObservations).toHaveLength(1);
  expect(view.depthChanges.deleted).toHaveLength(1);
});


describe("pair-specific cTrader evidence", () => {
  it("explains quote spread from the selected pair's provider bid and ask", () => {
    const event = {
      provider: "ctrader_open_api", type: "spot_quote", symbol: "EURUSD",
      bid: "1.08765", ask: "1.08779", receivedAtMs: 100,
    } as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("EURUSD");
    expect(explanation).toContain("spread");
    expect(explanation).toContain("Quote only");
  });

  it("reports observed depth balance and explicitly withholds complete-book claims", () => {
    const event = {
      provider: "ctrader_open_api", type: "depth_delta", symbol: "GBPUSD",
      receivedAtMs: 200,
      depth: {
        revision: 2, bids: [["1.2500", "100", "1"]], asks: [["1.2510", "50", "2"]],
        quoteObservations: [
          { quoteId: "1", side: "bid", price: "1.2500", size: "100", observedAgeMs: 900, updateCount: 3 },
          { quoteId: "2", side: "ask", price: "1.2510", size: "50", observedAgeMs: 300, updateCount: 1 },
        ],
        snapshotComplete: false, sequenceAvailable: false, integrity: "provider_sequence_unavailable",
      },
      depthChanges: { added: [], updated: [], deleted: [
        { id: "3", side: "ask", price: "1.2520", size: "20", observedDurationMs: 1_500 },
      ] },
    } as unknown as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("GBPUSD");
    expect(explanation).toContain("imbalance");
    expect(explanation).toContain("900 ms");
    expect(explanation).toContain("1500");
    expect(explanation).toContain("not a complete snapshot");
    expect(explanation).not.toContain("spoofing detected");
  });

  it("withholds quote spread for a crossed provider quote", () => {
    const huge = "9".repeat(400);
    const event = {
      provider: "ctrader_open_api", type: "spot_quote", symbol: "EURUSD",
      bid: huge, ask: "1" + "0".repeat(79), receivedAtMs: 100,
    } as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("outside the supported numeric range");
    expect(explanation).not.toContain("Infinity");
    expect(explanation).not.toContain("NaN");
  });

  it("keeps large but finite provider decimals within the supported numeric range", () => {
    import { describe, expect, it } from "vitest";
import { assessCtraderObservationFreshness, explainCtraderMarketEvidence, readCtraderMarketView } from "./ctraderMarketView";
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
      depthChanges: {
        added: [],
        updated: [{ id: "101", side: "bid", price: "1.08760", size: "120", observedAtMs: 1_796_500_000_000, lastUpdatedAtMs: 1_796_500_000_001, updateCount: 2 }],
        deleted: [{ id: "99", side: "ask", price: "1.08780", size: "90", observedAtMs: 1_796_499_997_000, removedAtMs: 1_796_500_000_001, observedDurationMs: 3_001 }],
      },
      depth: {
        revision: 3,
        quoteObservations: [{ quoteId: "101", side: "bid", price: "1.08760", size: "120", observedAtMs: 1_796_500_000_000, observedAgeMs: 1, lastUpdatedAtMs: 1_796_500_000_001, updateCount: 2 }],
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
      quoteObservations: [{ quoteId: "101", side: "bid", price: "1.08760", size: "120", observedAgeMs: 1, updateCount: 2 }],
      depthChanges: {
        addedCount: 0,
        updatedCount: 1,
        deleted: [{ quoteId: "99", side: "ask", price: "1.08780", size: "90", observedDurationMs: 3_001 }],
      },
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


it("ignores malformed quote-residence observations and deletion durations", () => {
  const event = {
    provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
    receivedAtMs: 100, sequenceAvailable: false,
    depth: {
      revision: 1, snapshotComplete: false, sequenceAvailable: false,
      integrity: "provider_sequence_unavailable", bids: [], asks: [],
      quoteObservations: [
        { quoteId: "123", side: "bid", price: "1.1", size: "2", observedAgeMs: 500, updateCount: 1 },
        { quoteId: "bad-id", side: "ask", price: "1.2", size: "3", observedAgeMs: 500, updateCount: 1 },
      ],
    },
    depthChanges: { added: [], updated: [], deleted: [
      { id: "124", side: "ask", price: "1.2", size: "3", observedDurationMs: 900 },
      { id: "125", side: "bid", price: "1.1", size: "2", observedDurationMs: -1 },
    ] },
  } as unknown as CtraderMarketEvent;
  const view = readCtraderMarketView(event);
  expect(view.kind).toBe("depth");
  if (view.kind !== "depth") return;
  expect(view.quoteObservations).toHaveLength(1);
  expect(view.depthChanges.deleted).toHaveLength(1);
});


describe("pair-specific cTrader evidence", () => {
  it("explains quote spread from the selected pair's provider bid and ask", () => {
    const event = {
      provider: "ctrader_open_api", type: "spot_quote", symbol: "EURUSD",
      bid: "1.08765", ask: "1.08779", receivedAtMs: 100,
    } as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("EURUSD");
    expect(explanation).toContain("spread");
    expect(explanation).toContain("Quote only");
  });

  it("reports observed depth balance and explicitly withholds complete-book claims", () => {
    const event = {
      provider: "ctrader_open_api", type: "depth_delta", symbol: "GBPUSD",
      receivedAtMs: 200,
      depth: {
        revision: 2, bids: [["1.2500", "100", "1"]], asks: [["1.2510", "50", "2"]],
        quoteObservations: [
          { quoteId: "1", side: "bid", price: "1.2500", size: "100", observedAgeMs: 900, updateCount: 3 },
          { quoteId: "2", side: "ask", price: "1.2510", size: "50", observedAgeMs: 300, updateCount: 1 },
        ],
        snapshotComplete: false, sequenceAvailable: false, integrity: "provider_sequence_unavailable",
      },
      depthChanges: { added: [], updated: [], deleted: [
        { id: "3", side: "ask", price: "1.2520", size: "20", observedDurationMs: 1_500 },
      ] },
    } as unknown as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("GBPUSD");
    expect(explanation).toContain("imbalance");
    expect(explanation).toContain("900 ms");
    expect(explanation).toContain("1500");
    expect(explanation).toContain("not a complete snapshot");
    expect(explanation).not.toContain("spoofing detected");
  });

  it("withholds quote spread for a crossed provider quote", () => {
    import { describe, expect, it } from "vitest";
import { assessCtraderObservationFreshness, explainCtraderMarketEvidence, readCtraderMarketView } from "./ctraderMarketView";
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
      depthChanges: {
        added: [],
        updated: [{ id: "101", side: "bid", price: "1.08760", size: "120", observedAtMs: 1_796_500_000_000, lastUpdatedAtMs: 1_796_500_000_001, updateCount: 2 }],
        deleted: [{ id: "99", side: "ask", price: "1.08780", size: "90", observedAtMs: 1_796_499_997_000, removedAtMs: 1_796_500_000_001, observedDurationMs: 3_001 }],
      },
      depth: {
        revision: 3,
        quoteObservations: [{ quoteId: "101", side: "bid", price: "1.08760", size: "120", observedAtMs: 1_796_500_000_000, observedAgeMs: 1, lastUpdatedAtMs: 1_796_500_000_001, updateCount: 2 }],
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
      quoteObservations: [{ quoteId: "101", side: "bid", price: "1.08760", size: "120", observedAgeMs: 1, updateCount: 2 }],
      depthChanges: {
        addedCount: 0,
        updatedCount: 1,
        deleted: [{ quoteId: "99", side: "ask", price: "1.08780", size: "90", observedDurationMs: 3_001 }],
      },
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


it("ignores malformed quote-residence observations and deletion durations", () => {
  const event = {
    provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
    receivedAtMs: 100, sequenceAvailable: false,
    depth: {
      revision: 1, snapshotComplete: false, sequenceAvailable: false,
      integrity: "provider_sequence_unavailable", bids: [], asks: [],
      quoteObservations: [
        { quoteId: "123", side: "bid", price: "1.1", size: "2", observedAgeMs: 500, updateCount: 1 },
        { quoteId: "bad-id", side: "ask", price: "1.2", size: "3", observedAgeMs: 500, updateCount: 1 },
      ],
    },
    depthChanges: { added: [], updated: [], deleted: [
      { id: "124", side: "ask", price: "1.2", size: "3", observedDurationMs: 900 },
      { id: "125", side: "bid", price: "1.1", size: "2", observedDurationMs: -1 },
    ] },
  } as unknown as CtraderMarketEvent;
  const view = readCtraderMarketView(event);
  expect(view.kind).toBe("depth");
  if (view.kind !== "depth") return;
  expect(view.quoteObservations).toHaveLength(1);
  expect(view.depthChanges.deleted).toHaveLength(1);
});


describe("pair-specific cTrader evidence", () => {
  it("explains quote spread from the selected pair's provider bid and ask", () => {
    const event = {
      provider: "ctrader_open_api", type: "spot_quote", symbol: "EURUSD",
      bid: "1.08765", ask: "1.08779", receivedAtMs: 100,
    } as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("EURUSD");
    expect(explanation).toContain("spread");
    expect(explanation).toContain("Quote only");
  });

  it("reports observed depth balance and explicitly withholds complete-book claims", () => {
    const event = {
      provider: "ctrader_open_api", type: "depth_delta", symbol: "GBPUSD",
      receivedAtMs: 200,
      depth: {
        revision: 2, bids: [["1.2500", "100", "1"]], asks: [["1.2510", "50", "2"]],
        quoteObservations: [
          { quoteId: "1", side: "bid", price: "1.2500", size: "100", observedAgeMs: 900, updateCount: 3 },
          { quoteId: "2", side: "ask", price: "1.2510", size: "50", observedAgeMs: 300, updateCount: 1 },
        ],
        snapshotComplete: false, sequenceAvailable: false, integrity: "provider_sequence_unavailable",
      },
      depthChanges: { added: [], updated: [], deleted: [
        { id: "3", side: "ask", price: "1.2520", size: "20", observedDurationMs: 1_500 },
      ] },
    } as unknown as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("GBPUSD");
    expect(explanation).toContain("imbalance");
    expect(explanation).toContain("900 ms");
    expect(explanation).toContain("1500");
    expect(explanation).toContain("not a complete snapshot");
    expect(explanation).not.toContain("spoofing detected");
  });

  it("withholds quote spread for a crossed provider quote", () => {
    const huge = "9".repeat(400);
    const event = {
      provider: "ctrader_open_api", type: "spot_quote", symbol: "EURUSD",
      bid: huge, ask: "1" + "0".repeat(79), receivedAtMs: 100,
    } as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("quote is crossed");
    expect(explanation).not.toContain("Infinity");
    expect(explanation).not.toContain("NaN");
  });

  it("keeps large but finite provider decimals within the supported numeric range", () => {
    const huge = "9".repeat(400);
    const event = {
      provider: "ctrader_open_api", type: "depth_delta", symbol: "GBPUSD",
      receivedAtMs: 200,
      depth: {
        revision: 2, bids: [[huge, huge, "1"]], asks: [["1.2510", "50", "2"]],
        quoteObservations: [],
        snapshotComplete: false, sequenceAvailable: false, integrity: "provider_sequence_unavailable",
      },
      depthChanges: { added: [], updated: [], deleted: [] },
    } as unknown as CtraderMarketEvent;
    const explanation = explainCtraderMarketEvidence(event);
    expect(explanation).toContain("displayed notional and imbalance are unavailable");
    expect(explanation).not.toContain("Infinity");
    expect(explanation).not.toContain("NaN");
  });
  it("does not invent an explanation for unavailable provider evidence", () => {
    expect(explainCtraderMarketEvidence(null)).toContain("unavailable");
  });
});


describe("cTrader receive-time freshness", () => {
  const event = {
    provider: "ctrader_open_api", type: "spot_quote", symbol: "EURUSD",
    bid: "1.08765", ask: "1.08779", receivedAtMs: 10_000,
  } as CtraderMarketEvent;

  it("classifies a current provider observation as fresh", () => {
    expect(assessCtraderObservationFreshness(event, 15_000)).toEqual({ status: "fresh", ageMs: 5_000 });
  });

  it("marks observations older than the freshness threshold stale", () => {
    expect(assessCtraderObservationFreshness(event, 15_001)).toEqual({ status: "stale", ageMs: 5_001 });
  });

  it("rejects future timestamps and invalid thresholds", () => {
    expect(assessCtraderObservationFreshness(event, 9_999)).toEqual({ status: "invalid" });
    expect(assessCtraderObservationFreshness(event, 15_000, 0)).toEqual({ status: "invalid" });
  });

  it("does not infer freshness when no provider event exists", () => {
    expect(assessCtraderObservationFreshness(null, 15_000)).toEqual({ status: "unavailable" });
  });
});
