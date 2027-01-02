import { useCallback, useSyncExternalStore } from "react";
import type { MpoFaeServerMessage } from "./mpofaeWebSocketClient";
import type { MpoFaeProvider } from "./mpofaeWebSocketTicket";

export interface MpoFaeSourceIdentity {
  canonicalInstrumentId: string;
  provider: MpoFaeProvider;
  venue: string;
  exchange?: string | null;
  broker?: string | null;
  marketType: string;
}
export type MpoFaeBookObservationState =
  | "not_observed"
  | "snapshot_observed"
  | "snapshot_plus_deltas"
  | "delta_without_snapshot"
  | "resync_required"
  | "mbo_event_without_snapshot"
  | "book_payload_unavailable";
export interface MpoFaeEventObservation {
  type: string;
  providerTimestampMs: string | number | null;
  receivedAtMs: number;
  sequenceIntegrity: string;
  event: Readonly<Record<string, unknown>>;
  payloadStored: boolean;
}
export interface MpoFaeSourceSnapshot extends MpoFaeSourceIdentity {
  eventCount: number;
  eventCounts: Readonly<Record<string, number>>;
  lastEventType: string | null;
  lastEvent: MpoFaeEventObservation | null;
  recentEvents: readonly MpoFaeEventObservation[];
  /** Latest full L2 snapshot retained independently of the bounded event ring. */
  bookSnapshot: MpoFaeEventObservation | null;
  /** Ordered book mutations since bookSnapshot; bounded to prevent silent replay gaps. */
  bookEventsSinceSnapshot: readonly MpoFaeEventObservation[];
  lastReceivedAtMs: number | null;
  lastProviderTimestampMs: string | number | null;
  sequenceIntegrity: string | null;
  bookState: MpoFaeBookObservationState;
  revision: number;
}
export interface MpoFaeInstrumentSnapshot {
  canonicalInstrumentId: string | null;
  sources: readonly MpoFaeSourceSnapshot[];
  totalEventCount: number;
  revision: number;
}
interface SourceEntry {
  snapshot: MpoFaeSourceSnapshot;
}
interface InstrumentEntry {
  sources: Map<string, SourceEntry>;
  snapshot: MpoFaeInstrumentSnapshot;
  listeners: Set<() => void>;
}
const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDERS = new Set<MpoFaeProvider>(["lighter", "strike_finance", "alcor_exchange", "hibachi"]);
const MAX_INSTRUMENTS = 4;
const MAX_SOURCES_PER_INSTRUMENT = 6;
const MAX_RECENT_EVENTS_PER_SOURCE = 32;
const MAX_EVENT_PAYLOAD_BYTES = 16 * 1024;
const EMPTY_SNAPSHOT: MpoFaeInstrumentSnapshot = Object.freeze({
  canonicalInstrumentId: null,
  sources: Object.freeze([]),
  totalEventCount: 0,
  revision: 0,
});
function sourceKey(identity: MpoFaeSourceIdentity): string {
  return JSON.stringify([
    identity.provider, identity.venue, identity.marketType,
    identity.exchange ?? null, identity.broker ?? null,
  ]);
}
function validIdentity(identity: MpoFaeSourceIdentity): boolean {
  return CANONICAL_UUID.test(identity.canonicalInstrumentId) &&
    PROVIDERS.has(identity.provider) &&
    typeof identity.venue === "string" && identity.venue.trim().length > 0 && identity.venue.length <= 96 &&
    (identity.exchange === undefined || identity.exchange === null ||
      (typeof identity.exchange === "string" && identity.exchange.trim().length > 0 && identity.exchange.length <= 96)) &&
    (identity.broker === undefined || identity.broker === null ||
      (typeof identity.broker === "string" && identity.broker.trim().length > 0 && identity.broker.length <= 96)) &&
    typeof identity.marketType === "string" && identity.marketType.trim().length > 0 && identity.marketType.length <= 48;
}
function validReceivedAt(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}
function makeEmptySource(identity: MpoFaeSourceIdentity): MpoFaeSourceSnapshot {
  return Object.freeze({
    ...identity,
    eventCount: 0,
    eventCounts: Object.freeze({}),
    lastEventType: null,
    lastEvent: null,
    recentEvents: Object.freeze([]),
    bookSnapshot: null,
    bookEventsSinceSnapshot: Object.freeze([]),
    lastReceivedAtMs: null,
    lastProviderTimestampMs: null,
    sequenceIntegrity: null,
    bookState: "not_observed",
    revision: 0,
  });
}
export class MpoFaeMarketDataStore {
  private readonly instruments = new Map<string, InstrumentEntry>();

  private entry(canonicalInstrumentId: string): InstrumentEntry {
    const key = canonicalInstrumentId.toLowerCase();
    let entry = this.instruments.get(key);
    if (!entry) {
      if (this.instruments.size >= MAX_INSTRUMENTS) {
        const oldest = this.instruments.keys().next().value;
        if (oldest) this.instruments.delete(oldest);
      }
      entry = {
        sources: new Map(),
        snapshot: Object.freeze({
          canonicalInstrumentId: key,
          sources: Object.freeze([]),
          totalEventCount: 0,
          revision: 0,
        }),
        listeners: new Set(),
      };
      this.instruments.set(key, entry);
    }
    return entry;
  }

  getSnapshot = (canonicalInstrumentId: string): MpoFaeInstrumentSnapshot => {
    if (!CANONICAL_UUID.test(canonicalInstrumentId)) return EMPTY_SNAPSHOT;
    return this.instruments.get(canonicalInstrumentId.toLowerCase())?.snapshot ?? EMPTY_SNAPSHOT;
  };

  subscribe = (canonicalInstrumentId: string, listener: () => void): (() => void) => {
    if (!CANONICAL_UUID.test(canonicalInstrumentId)) return () => {};
    const entry = this.entry(canonicalInstrumentId);
    entry.listeners.add(listener);
    return () => { entry.listeners.delete(listener); };
  };

  publish(message: MpoFaeServerMessage): boolean {
    let identity: MpoFaeSourceIdentity;
    let observation: MpoFaeEventObservation;
    if (message.type === "market_data") {
      const event = message.event;
      if (!event || typeof event !== "object" ||
          event.provider !== message.provider || event.venue !== message.venue ||
          (event.exchange ?? null) !== (message.exchange ?? null) ||
          (event.broker ?? null) !== (message.broker ?? null) ||
          typeof event.type !== "string" || !event.type ||
          typeof message.sequenceIntegrity !== "string" ||
          !validReceivedAt(message.receivedAtMs)) return false;
      identity = {
        canonicalInstrumentId: message.canonicalInstrumentId,
        provider: message.provider,
        venue: message.venue,
        exchange: message.exchange ?? null,
        broker: message.broker ?? null,
        marketType: typeof event.marketType === "string" && event.marketType.trim()
          ? event.marketType : "unknown",
      };
      let serializedEvent: string | undefined;
      try { serializedEvent = JSON.stringify(event); }
      catch { return false; }
      if (typeof serializedEvent !== "string") return false;
      const payloadStored = new TextEncoder().encode(serializedEvent).byteLength <= MAX_EVENT_PAYLOAD_BYTES;
      observation = Object.freeze({
        type: event.type,
        providerTimestampMs: message.providerTimestampMs,
        receivedAtMs: message.receivedAtMs,
        sequenceIntegrity: payloadStored ? message.sequenceIntegrity : "event_payload_omitted_size_limit",
        event: Object.freeze(payloadStored
          ? { ...event }
          : { type: event.type, payloadOmitted: "event_size_limit" }),
        payloadStored,
      });
    } else if (message.type === "book_reset") {
      if (typeof message.reason !== "string" || !validReceivedAt(message.timestampMs)) return false;
      const existingInstrument = CANONICAL_UUID.test(message.canonicalInstrumentId)
        ? this.instruments.get(message.canonicalInstrumentId.toLowerCase()) : undefined;
      const existingSource = existingInstrument
        ? [...existingInstrument.sources.values()].find(value =>
            value.snapshot.provider === message.provider && value.snapshot.venue === message.venue &&
            (message.exchange == null || value.snapshot.exchange === message.exchange) &&
            (message.broker == null || value.snapshot.broker === message.broker))
        : undefined;
      identity = {
        canonicalInstrumentId: message.canonicalInstrumentId,
        provider: message.provider,
        venue: message.venue,
        exchange: message.exchange ?? existingSource?.snapshot.exchange ?? null,
        broker: message.broker ?? existingSource?.snapshot.broker ?? null,
        marketType: existingSource?.snapshot.marketType ?? "unknown",
      };
      observation = Object.freeze({
        type: "book_reset",
        providerTimestampMs: null,
        receivedAtMs: message.timestampMs,
        sequenceIntegrity: "resync_required",
        event: Object.freeze({ type: "book_reset", provider: message.provider, venue: message.venue, reason: message.reason }),
        payloadStored: true,
      });
    } else {
      return false;
    }
    if (!validIdentity(identity)) return false;

    const instrument = this.entry(identity.canonicalInstrumentId);
    const key = sourceKey(identity);
    let source = instrument.sources.get(key);
    if (!source) {
      if (instrument.sources.size >= MAX_SOURCES_PER_INSTRUMENT) return false;
      source = { snapshot: makeEmptySource(identity) };
      instrument.sources.set(key, source);
    }

    const previous = source.snapshot;
    const eventCounts = { ...previous.eventCounts, [observation.type]: (previous.eventCounts[observation.type] ?? 0) + 1 };
    let bookState = previous.bookState;
    let bookSnapshot = previous.bookSnapshot;
    let bookEventsSinceSnapshot = [...previous.bookEventsSinceSnapshot];
    if (observation.type === "book_reset") {
      bookState = "resync_required";
      bookSnapshot = null;
      bookEventsSinceSnapshot = [];
    } else if (!observation.payloadStored && ["book_snapshot", "book_delta", "mbo_order_event"].includes(observation.type)) {
      bookState = "book_payload_unavailable";
      bookSnapshot = null;
      bookEventsSinceSnapshot = [];
    } else if (observation.type === "book_snapshot") {
      bookState = "snapshot_observed";
      bookSnapshot = observation;
      bookEventsSinceSnapshot = [];
    } else if (observation.type === "book_delta" || observation.type === "mbo_order_event") {
      const hasUsableSnapshot = bookSnapshot !== null &&
        (previous.bookState === "snapshot_observed" || previous.bookState === "snapshot_plus_deltas");
      if (hasUsableSnapshot && bookEventsSinceSnapshot.length < MAX_RECENT_EVENTS_PER_SOURCE - 1) {
        bookEventsSinceSnapshot.push(observation);
        bookState = "snapshot_plus_deltas";
      } else if (hasUsableSnapshot) {
        // Do not silently replay an incomplete delta window. Wait for a fresh provider snapshot.
        bookState = "resync_required";
        bookSnapshot = null;
        bookEventsSinceSnapshot = [];
      } else if (previous.bookState === "resync_required") {
        bookState = "resync_required";
      } else {
        bookState = observation.type === "mbo_order_event" && previous.bookState === "not_observed"
          ? "mbo_event_without_snapshot" : "delta_without_snapshot";
      }
    }

    const recentEvents = [...previous.recentEvents, observation].slice(-MAX_RECENT_EVENTS_PER_SOURCE);
    source.snapshot = Object.freeze({
      ...previous,
      eventCount: previous.eventCount + 1,
      eventCounts: Object.freeze(eventCounts),
      lastEventType: observation.type,
      lastEvent: observation,
      recentEvents: Object.freeze(recentEvents),
      bookSnapshot,
      bookEventsSinceSnapshot: Object.freeze(bookEventsSinceSnapshot),
      lastReceivedAtMs: observation.receivedAtMs,
      lastProviderTimestampMs: observation.providerTimestampMs,
      sequenceIntegrity: observation.sequenceIntegrity,
      bookState,
      revision: previous.revision + 1,
    });
    instrument.snapshot = Object.freeze({
      canonicalInstrumentId: instrument.snapshot.canonicalInstrumentId,
      sources: Object.freeze([...instrument.sources.values()].map(value => value.snapshot)),
      totalEventCount: instrument.snapshot.totalEventCount + 1,
      revision: instrument.snapshot.revision + 1,
    });
    for (const listener of instrument.listeners) listener();
    return true;
  }

  clearInstrument(canonicalInstrumentId: string): boolean {
    if (!CANONICAL_UUID.test(canonicalInstrumentId)) return false;
    const entry = this.instruments.get(canonicalInstrumentId.toLowerCase());
    if (!entry) return true;
    entry.sources.clear();
    entry.snapshot = Object.freeze({
      canonicalInstrumentId: canonicalInstrumentId.toLowerCase(),
      sources: Object.freeze([]),
      totalEventCount: 0,
      revision: entry.snapshot.revision + 1,
    });
    for (const listener of entry.listeners) listener();
    return true;
  }
}
export const mpofaeMarketDataStore = new MpoFaeMarketDataStore();
export function useMpoFaeMarketDataSnapshot(canonicalInstrumentId: string | null) {
  const subscribe = useCallback((listener: () => void) =>
    canonicalInstrumentId ? mpofaeMarketDataStore.subscribe(canonicalInstrumentId, listener) : () => {},
  [canonicalInstrumentId]);
  const getSnapshot = useCallback(() =>
    canonicalInstrumentId ? mpofaeMarketDataStore.getSnapshot(canonicalInstrumentId) : EMPTY_SNAPSHOT,
  [canonicalInstrumentId]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
