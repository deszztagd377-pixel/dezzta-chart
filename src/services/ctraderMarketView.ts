import type { CtraderMarketEvent } from "./ctraderWebSocketClient";

export interface CtraderDepthLevelView {
  price: string;
  size: string;
  quoteId: string | null;
}
export type CtraderMarketView =
  | { kind: "quote"; bid: string | null; ask: string | null; receivedAtMs: number | null }
  | { kind: "depth"; bids: CtraderDepthLevelView[]; asks: CtraderDepthLevelView[]; snapshotComplete: false; integrity: "provider_sequence_unavailable"; receivedAtMs: number | null }
  | { kind: "unavailable" };

function decimalText(value: unknown, positive: boolean): value is string {
  if (typeof value !== "string" || value.length > 80 ||
      !/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value)) return false;
  return !positive || !/^0(?:\.0+)?$/.test(value);
}

function receivedAt(value: unknown): number | null {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : null;
}

function readLevels(value: unknown): CtraderDepthLevelView[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 10).flatMap(level => {
    if (!Array.isArray(level) || level.length < 2) return [];
    const price = level[0];
    const size = level[1];
    if (!decimalText(price, true) || !decimalText(size, false)) return [];
    return [{
      price,
      size,
      quoteId: typeof level[2] === "string" ? level[2] : null,
    }];
  });
}

/** Converts only provider-supplied cTrader events into display rows. */
export function readCtraderMarketView(event: CtraderMarketEvent | null): CtraderMarketView {
  if (!event || event.provider !== "ctrader_open_api") return { kind: "unavailable" };
  const raw = event as Record<string, unknown>;
  if (event.type === "spot_quote") {
    const bidValue = raw.bid;
    const askValue = raw.ask;
    const bid = decimalText(bidValue, true) ? bidValue : null;
    const ask = decimalText(askValue, true) ? askValue : null;
    return bid !== null || ask !== null
      ? { kind: "quote", bid, ask, receivedAtMs: receivedAt(raw.receivedAtMs) }
      : { kind: "unavailable" };
  }
  if (event.type === "depth_delta") {
    const depth = raw.depth;
    if (typeof depth !== "object" || depth === null || Array.isArray(depth)) return { kind: "unavailable" };
    const book = depth as Record<string, unknown>;
    if (book.snapshotComplete !== false || book.sequenceAvailable !== false || book.integrity !== "provider_sequence_unavailable") {
      return { kind: "unavailable" };
    }
    return {
      kind: "depth",
      bids: readLevels(book.bids),
      asks: readLevels(book.asks),
      snapshotComplete: false,
      integrity: "provider_sequence_unavailable",
      receivedAtMs: receivedAt(raw.receivedAtMs),
    };
  }
  return { kind: "unavailable" };
}
