import { describe, expect, it, vi } from "vitest";
import { MpoFaeMarketDataStore } from "./mpofaeMarketDataStore";
import type { MpoFaeMarketDataMessage } from "./mpofaeWebSocketClient";

const instrumentA = "123e4567-e89b-42d3-a456-426614174000";
const instrumentB = "123e4567-e89b-42d3-a456-426614174001";
function event(overrides: Partial<MpoFaeMarketDataMessage> = {}): MpoFaeMarketDataMessage {
  return {
    type: "market_data",
    schemaVersion: 1,
    canonicalInstrumentId: instrumentA,
    provider: "lighter",
    venue: "lighter:mainnet:perpetual",
    providerTimestampMs: "1798785428383",
    receivedAtMs: 1798785428400,
    sequenceIntegrity: "sequence_validated",
    event: {
      type: "book_snapshot",
      provider: "lighter",
      venue: "lighter:mainnet:perpetual",
      marketType: "perpetual",
      sequence: "33698277635",
      bids: [{ price: "100", quantity: "2" }],
      asks: [{ price: "101", quantity: "3" }],
    },
    ...overrides,
  };
}

describe("MPOFAE market-data store", () => {
  it("stores source-attributed events and never merges different venues", () => {
    const store = new MpoFaeMarketDataStore();
    expect(store.publish(event())).toBe(true);
    expect(store.publish(event({
      provider: "hibachi",
      venue: "hibachi:mainnet:perpetual",
      event: { type: "book_snapshot", provider: "hibachi", venue: "hibachi:mainnet:perpetual", marketType: "perpetual", sequence: null },
    }))).toBe(true);
    const snapshot = store.getSnapshot(instrumentA);
    expect(snapshot.totalEventCount).toBe(2);
    expect(snapshot.sources).toHaveLength(2);
    expect(snapshot.sources.map(source => source.venue)).toEqual([
      "lighter:mainnet:perpetual",
      "hibachi:mainnet:perpetual",
    ]);
    expect(snapshot.sources[0].eventCounts.book_snapshot).toBe(1);
    expect(snapshot.sources[1].eventCounts.book_snapshot).toBe(1);
  });

  it("keeps canonical instruments isolated and rejects mismatched source identity", () => {
    const store = new MpoFaeMarketDataStore();
    expect(store.publish(event({ canonicalInstrumentId: instrumentB }))).toBe(true);
    expect(store.getSnapshot(instrumentA).totalEventCount).toBe(0);
    expect(store.getSnapshot(instrumentB).totalEventCount).toBe(1);
    expect(store.publish(event({
      event: { type: "trade", provider: "hibachi", venue: "wrong:venue" },
    }))).toBe(false);
  });

  it("tracks snapshot, delta and reset lifecycle per venue", () => {
    const store = new MpoFaeMarketDataStore();
    const snapshot = event();
    expect(store.publish(event({ event: { ...snapshot.event, type: "book_delta" } }))).toBe(true);
    expect(store.getSnapshot(instrumentA).sources[0].bookState).toBe("delta_without_snapshot");
    expect(store.publish(snapshot)).toBe(true);
    expect(store.getSnapshot(instrumentA).sources[0].bookState).toBe("snapshot_observed");
    expect(store.publish({
      type: "book_reset", schemaVersion: 1, canonicalInstrumentId: instrumentA,
      provider: "lighter", venue: "lighter:mainnet:perpetual", reason: "sequence_gap", timestampMs: 1798785428500,
    })).toBe(true);
    expect(store.getSnapshot(instrumentA).sources[0].bookState).toBe("resync_required");
  });

  it("bounds retained events and publishes immutable snapshots", () => {
    const store = new MpoFaeMarketDataStore();
    const listener = vi.fn();
    store.subscribe(instrumentA, listener);
    for (let i = 0; i < 105; i++) {
      expect(store.publish(event({ receivedAtMs: 1798785428400 + i }))).toBe(true);
    }
    const snapshot = store.getSnapshot(instrumentA);
    expect(snapshot.sources[0].eventCount).toBe(105);
    expect(snapshot.sources[0].recentEvents).toHaveLength(100);
    expect(listener).toHaveBeenCalledTimes(105);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.sources[0].recentEvents)).toBe(true);
  });

  it("rejects malformed timestamps and unregistered providers", () => {
    const store = new MpoFaeMarketDataStore();
    expect(store.publish(event({ receivedAtMs: -1 }))).toBe(false);
    expect(store.publish(event({ provider: "ctrader" as never }))).toBe(false);
  });
});
