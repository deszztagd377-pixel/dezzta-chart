import {
  decodeProviderFrame, requireRecord, providerDecimal, providerUint,
  providerTimestampMs, providerSymbol, freezeProviderEvent, assertExpectedSymbol,
} from "./provider-adapter-primitives.mjs";

// DEZZTA consumes market data only; Lighter documents readonly=true for read-only stream access.
export const LIGHTER_MARKET_WS_URL = "wss://mainnet.zklighter.elliot.ai/stream?readonly=true";

export function createLighterSubscribeMessages(marketId) {
  const id = providerUint(marketId, "Lighter market id");
  return Object.freeze([
    Object.freeze({ type: "subscribe", channel: "order_book/" + id }),
    Object.freeze({ type: "subscribe", channel: "trade/" + id }),
  ]);
}

export function createLighterPingMessage() {
  return Object.freeze({ type: "ping" });
}
function lighterSequencerTimestampMs(value, label) {
  if (value === undefined || value === null || value === 0) return null;
  const microseconds = BigInt(providerUint(value, label));
  if (microseconds < 1_000_000_000_000_000n || microseconds > 9_999_999_999_999_999n) {
    throw new TypeError("Invalid " + label + " microsecond timestamp");
  }
  return providerTimestampMs((microseconds / 1000n).toString(), label + " converted to milliseconds");
}

function parseBookLevels(value, label, allowZero) {
  if (!Array.isArray(value) || value.length > 5000) throw new TypeError("Invalid Lighter " + label);
  return value.map((level, index) => {
    requireRecord(level, "Lighter " + label + " level");
    return Object.freeze({
      price: providerDecimal(level.price, label + " price", { positive: true }),
      quantity: providerDecimal(level.size, label + " size", { positive: !allowZero }),
    });
  });
}

function parseTrade(value, expectedMarketId, expectedSymbol) {
  requireRecord(value, "Lighter trade");
  if (String(value.market_id) !== String(expectedMarketId)) throw new TypeError("Lighter trade market mismatch");
  const symbol = providerSymbol(value.market_symbol || expectedSymbol, "Lighter trade symbol");
  assertExpectedSymbol(symbol, expectedSymbol, "Lighter");
  if (typeof value.is_maker_ask !== "boolean") throw new TypeError("Invalid Lighter maker-side flag");
  const marketTypes = { spot: "spot", perps: "perpetual", bo: "binary_option" };
  if (!Object.prototype.hasOwnProperty.call(marketTypes, value.market_kind)) throw new TypeError("Invalid Lighter market kind");
  return freezeProviderEvent({
    type: "trade",
    provider: "lighter",
    venue: "lighter",
    marketType: marketTypes[value.market_kind],
    marketId: String(expectedMarketId),
    symbol,
    tradeId: providerUint(value.trade_id_str ?? value.trade_id, "Lighter trade id"),
    tradeKind: ["trade", "liquidation", "deleverage", "market-settlement"].includes(value.type) ? value.type : "unknown",
    price: providerDecimal(value.price, "Lighter trade price", { positive: true }),
    quantity: providerDecimal(value.size, "Lighter trade size", { positive: true }),
    takerSide: value.is_maker_ask ? "buy" : "sell",
    eventTimeMs: providerTimestampMs(value.timestamp, "Lighter trade timestamp"),
    blockHeight: value.block_height === undefined ? null : providerUint(value.block_height, "Lighter block height"),
  });
}

export function parseLighterMarketFrame(input, { marketId, symbol, marketType = "unknown" }) {
  if (marketId === undefined || marketId === null || !String(marketId).match(/^(0|[1-9][0-9]*)$/)) {
    throw new TypeError("A valid Lighter market id is required");
  }
  providerSymbol(symbol, "expected Lighter symbol");
  const frame = decodeProviderFrame(input, "Lighter");
  if (frame.error) throw new Error("Lighter subscription error: " + String(frame.error.message || frame.error.code || "unknown"));
  if (frame.type === "connected" || frame.type === "authenticated" || frame.type === "shutdown" || frame.type === "pong") return [];
  if (frame.type === "subscribed/order_book" || frame.type === "update/order_book") {
    if (frame.channel !== "order_book:" + marketId) throw new TypeError("Lighter order-book channel mismatch");
    const book = requireRecord(frame.order_book, "Lighter order book");
    const snapshot = frame.type === "subscribed/order_book";
    const event = {
      type: snapshot ? "book_snapshot" : "book_delta",
      provider: "lighter",
      venue: "lighter",
      marketType,
      marketId: String(marketId),
      symbol,
      sequence: providerUint(book.nonce, "Lighter book nonce"),
      beginSequence: book.begin_nonce === undefined ? null : providerUint(book.begin_nonce, "Lighter begin nonce"),
      offset: book.offset === undefined ? null : providerUint(book.offset, "Lighter book offset"),
      // last_updated_at is sequencer-derived microseconds; envelope.timestamp is API-server publish time in ms.
      eventTimeMs: lighterSequencerTimestampMs(book.last_updated_at ?? frame.last_updated_at, "Lighter book timestamp"),
      providerPublishedAtMs: frame.timestamp === undefined ? null : providerTimestampMs(frame.timestamp, "Lighter frame timestamp"),
      bids: parseBookLevels(book.bids, "bids", !snapshot),
      asks: parseBookLevels(book.asks, "asks", !snapshot),
    };
    return [freezeProviderEvent(event)];
  }
  if (frame.type === "subscribed/trade" || frame.type === "update/trade") {
    if (frame.channel !== "trade:" + marketId) throw new TypeError("Lighter trade channel mismatch");
    if (!Array.isArray(frame.trades)) throw new TypeError("Invalid Lighter trades array");
    return frame.trades.map(trade => parseTrade(trade, marketId, symbol));
  }
  if (typeof frame.type === "string" && frame.type.startsWith("subscribed/")) return [];
  throw new TypeError("Unsupported Lighter market frame");
}
