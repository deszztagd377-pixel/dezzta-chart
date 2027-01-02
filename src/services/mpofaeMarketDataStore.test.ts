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

  it("keeps same provider and venue isolated when broker identity differs", () => {
    const store = new MpoFaeMarketDataStore();
    const first = event({
      exchange: "lighter", broker: "broker-a",
      event: { ...event().event, exchange: "lighter", broker: "broker-a" },
    });
    const second = event({
      exchange: "lighter", broker: "broker-b",
      event: { ...event().event, exchange: "lighter", broker: "broker-b" },
    });
    expect(store.publish(first)).toBe(true);
    expect(store.publish(second)).toBe(true);
    const snapshot = store.getSnapshot(instrumentA);
    expect(snapshot.sources).toHaveLength(2);
    expect(snapshot.sources.map(source => source.broker)).toEqual(["broker-a", "broker-b"]);
    expect(snapshot.sources.every(source => source.exchange === "lighter")).toBe(true);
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
    expect(snapshot.sources[0].recentEvents).toHaveLength(32);
    expect(listener).toHaveBeenCalledTimes(105);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.sources[0].recentEvents)).toBe(true);
  });


  it("retains the L2 snapshot anchor after the recent-event ring rolls over", () => {
    const store = new MpoFaeMarketDataStore();
    expect(store.publish(event())).toBe(true);
    for (let i = 1; i <= 40; i++) {
      expect(store.publish(event({
        receivedAtMs: 1798785428400 + i,
        event: {
          type: "trade", provider: "lighter", venue: "lighter:mainnet:perpetual",
          marketType: "perpetual", price: "100", quantity: "1", takerSide: "buy",
        },
      }))).toBe(true);
    }
    const source = store.getSnapshot(instrumentA).sources[0];
    expect(source.recentEvents).toHaveLength(32);
    expect(source.recentEvents.some(item => item.type === "book_snapshot")).toBe(false);
    expect(source.bookSnapshot?.type).toBe("book_snapshot");
    expect(source.bookEventsSinceSnapshot).toHaveLength(0);
    expect(source.bookState).toBe("snapshot_observed");
  });

  it("fails closed rather than replaying a truncated L2 delta window", () => {
    const store = new MpoFaeMarketDataStore();
    expect(store.publish(event())).toBe(true);
    for (let i = 1; i <= 32; i++) {
      expect(store.publish(event({
        receivedAtMs: 1798785428400 + i,
        event: {
          type: "book_delta", provider: "lighter", venue: "lighter:mainnet:perpetual",
          marketType: "perpetual", sequence: String(33698277635 + i),
          bids: [{ price: "100", quantity: String(i + 1) }], asks: [],
        },
      }))).toBe(true);
    }
    let source = store.getSnapshot(instrumentA).sources[0];
    expect(source.bookState).toBe("resync_required");
    expect(source.bookSnapshot).toBeNull();
    expect(source.bookEventsSinceSnapshot).toHaveLength(0);

    expect(store.publish(event({ receivedAtMs: 1798785428500 }))).toBe(true);
    source = store.getSnapshot(instrumentA).sources[0];
    expect(source.bookState).toBe("snapshot_observed");
    expect(source.bookSnapshot?.type).toBe("book_snapshot");
    expect(source.bookEventsSinceSnapshot).toHaveLength(0);
  });

  it("rejects malformed timestamps and unregistered providers", () => {
    const store = new MpoFaeMarketDataStore();
    expect(store.publish(event({ receivedAtMs: -1 }))).toBe(false);
    expect(store.publish(event({ provider: "ctrader" as never }))).toBe(false);
  });
});

  it("omits oversized raw payloads while preserving source and integrity metadata", () => {
    const store = new MpoFaeMarketDataStore();
    const oversized = event({ event: { ...event().event, payload: "x".repeat(20_000) } });
    expect(store.publish(oversized)).toBe(true);
    const source = store.getSnapshot(instrumentA).sources[0];
    expect(source.eventCount).toBe(1);
    expect(source.bookState).toBe("book_payload_unavailable");
    expect(source.lastEvent?.payloadStored).toBe(false);
    expect(source.lastEvent?.sequenceIntegrity).toBe("event_payload_omitted_size_limit");
    expect(source.lastEvent?.event).toEqual({ type: "book_snapshot", payloadOmitted: "event_size_limit" });
  });


it("marks an MBO lifecycle event as a book mutation after a snapshot", () => {
  const store = new MpoFaeMarketDataStore();
  expect(store.publish(event())).toBe(true);
  expect(store.getSnapshot(instrumentA).sources[0].bookState).toBe("snapshot_observed");
  expect(store.publish(event({
    event: {
      type: "mbo_order_event",
      provider: "lighter",
      venue: "lighter:mainnet:perpetual",
      marketType: "perpetual",
      action: "cancel",
      sequence: "33698277636",
    },
  }))).toBe(true);
  expect(store.getSnapshot(instrumentA).sources[0].bookState).toBe("snapshot_plus_deltas");
});

it("marks MBO events without a prior snapshot as unsynchronized", () => {
  const store = new MpoFaeMarketDataStore();
  expect(store.publish(event({
    event: {
      type: "mbo_order_event",
      provider: "lighter",
      venue: "lighter:mainnet:perpetual",
      marketType: "perpetual",
      action: "open",
      sequence: "33698277636",
    },
  }))).toBe(true);
  expect(store.getSnapshot(instrumentA).sources[0].bookState).toBe("mbo_event_without_snapshot");
});
