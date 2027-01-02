import { useCallback, useSyncExternalStore } from "react";
import type { SpotMarketEvent } from "./spotWebSocketClient";
export interface BinanceSpotGlpeSnapshot { canonicalInstrumentId: string | null; symbol: string | null; venue: string | null; events: readonly SpotMarketEvent[]; revision: number; stale: boolean; }
interface Entry { snapshot: BinanceSpotGlpeSnapshot; listeners: Set<() => void>; }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SYMBOL = /^[A-Z0-9]{5,24}$/; const MAX_INSTRUMENTS = 4; const MAX_EVENTS = 64;
const EMPTY: BinanceSpotGlpeSnapshot = Object.freeze({ canonicalInstrumentId: null, symbol: null, venue: null, events: Object.freeze([]), revision: 0, stale: true });
export class BinanceSpotGlpeEventStore {
 private readonly entries = new Map<string, Entry>();
 private makeRoom(key: string): boolean { if (this.entries.has(key) || this.entries.size < MAX_INSTRUMENTS) return true; const evictable = [...this.entries.entries()].find(([, candidate]) => candidate.listeners.size === 0); if (!evictable) return false; this.entries.delete(evictable[0]); return true; }
 private entry(id: string): Entry { const key = id.toLowerCase(); let value = this.entries.get(key); if (!value) { value = { snapshot: Object.freeze({ ...EMPTY, canonicalInstrumentId: key }), listeners: new Set() }; this.entries.set(key, value); } return value; }
 getSnapshot = (id: string | null): BinanceSpotGlpeSnapshot => !id || !UUID.test(id) ? EMPTY : this.entries.get(id.toLowerCase())?.snapshot ?? EMPTY;
 subscribe = (id: string | null, listener: () => void): (() => void) => { if (!id || !UUID.test(id)) return () => {}; const key = id.toLowerCase(); if (!this.makeRoom(key)) return () => {}; const entry = this.entry(id); entry.listeners.add(listener); return () => { entry.listeners.delete(listener); }; };
 publish(id: string, venue: string, symbol: string, event: SpotMarketEvent): boolean {
  if (!UUID.test(id) || venue !== "binance" || !SYMBOL.test(symbol) || !event || event.provider !== "binance_spot" || event.symbol !== symbol || (event.type !== "trade" && event.type !== "book_ticker") || !Number.isSafeInteger(event.receivedAtMs) || Number(event.receivedAtMs) <= 0 || !Number.isSafeInteger(event.eventTimeMs) || Number(event.eventTimeMs) <= 0 || Number(event.eventTimeMs) > Number(event.receivedAtMs) + 5_000) return false;
  const key = id.toLowerCase();
  if (!this.makeRoom(key)) return false;
  const entry = this.entry(id); const previous = entry.snapshot; const events = [...previous.events, Object.freeze({ ...event })].slice(-MAX_EVENTS);
  entry.snapshot = Object.freeze({ canonicalInstrumentId: id.toLowerCase(), symbol, venue, events: Object.freeze(events), revision: previous.revision + 1, stale: false }); for (const listener of entry.listeners) listener(); return true;
 }
 clear(id: string): boolean { if (!UUID.test(id)) return false; const entry = this.entries.get(id.toLowerCase()); if (!entry) return false; const previous = entry.snapshot; if (!previous.events.length && previous.stale) return false; entry.snapshot = Object.freeze({ canonicalInstrumentId: id.toLowerCase(), symbol: null, venue: null, events: Object.freeze([]), revision: previous.revision + 1, stale: true }); for (const listener of entry.listeners) listener(); return true; }
}
export const binanceSpotGlpeEventStore = new BinanceSpotGlpeEventStore();
export function useBinanceSpotGlpeSnapshot(id: string | null): BinanceSpotGlpeSnapshot { const subscribe = useCallback((listener: () => void) => binanceSpotGlpeEventStore.subscribe(id, listener), [id]); const getSnapshot = useCallback(() => binanceSpotGlpeEventStore.getSnapshot(id), [id]); return useSyncExternalStore(subscribe, getSnapshot, getSnapshot); }
