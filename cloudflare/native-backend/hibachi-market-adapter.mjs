import {
  decodeProviderFrame, requireRecord, providerDecimal, providerUint,
  providerTimestampMs, providerSymbol, freezeProviderEvent, assertExpectedSymbol,
} from "./provider-adapter-primitives.mjs";

function parseLevels(value, label) {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length > 100) throw new TypeError("Invalid Hibachi " + label);
  return value.map(level => {
    requireRecord(level, "Hibachi " + label + " level");
    return Object.freeze({
      price: providerDecimal(level.price, "Hibachi level price", { positive: true }),
      quantity: providerDecimal(level.quantity, "Hibachi level quantity"),
    });
  });
}

function compareDecimalText(left, right) {
  const split = value => { const [whole, fraction = ""] = value.split("."); return [whole, fraction]; };
  const [leftWhole, leftFraction] = split(left);
  const [rightWhole, rightFraction] = split(right);
  const a = leftWhole.replace(/^0+(?=\d)/, "");
  const b = rightWhole.replace(/^0+(?=\d)/, "");
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  if (a !== b) return a < b ? -1 : 1;
  const width = Math.max(leftFraction.length, rightFraction.length);
  const af = leftFraction.padEnd(width, "0");
  const bf = rightFraction.padEnd(width, "0");
  return af === bf ? 0 : af < bf ? -1 : 1;
}

function applyV1BookSide(previous, update, direction) {
  if (update === null) return [];
  const levels = new Map(previous.map(level => [level.price, level.quantity]));
  for (const price of [...levels.keys()]) {
    if (compareDecimalText(price, update.startPrice) < 0 || compareDecimalText(price, update.endPrice) > 0) levels.delete(price);
  }
  for (const level of update.levels) {
    if (/^0(?:\.0+)?$/.test(level.quantity)) levels.delete(level.price);
    else levels.set(level.price, level.quantity);
  }
  return [...levels].map(([price, quantity]) => Object.freeze({ price, quantity })).sort((a, b) => compareDecimalText(a.price, b.price) * direction);
}

export function applyHibachiV1BookEvent(current, event) {
  if (!event || event.provider !== "hibachi" || !["book_snapshot", "book_delta"].includes(event.type)) {
    throw new TypeError("Invalid Hibachi V1 book event");
  }
  if (event.type === "book_snapshot") {
    return Object.freeze({
      symbol: event.symbol, venue: event.venue, provider: event.provider,
      bids: event.bids?.levels.map(level => Object.freeze({ ...level })).sort((a, b) => compareDecimalText(b.price, a.price)) || [],
      asks: event.asks?.levels.map(level => Object.freeze({ ...level })).sort((a, b) => compareDecimalText(a.price, b.price)) || [],
      sequenceAvailable: false, integrity: "provider_sequence_unavailable",
    });
  }
  if (!current || current.symbol !== event.symbol || !Array.isArray(current.bids) || !Array.isArray(current.asks)) {
    throw new TypeError("Hibachi V1 delta requires a matching snapshot");
  }
  return Object.freeze({
    symbol: current.symbol, venue: current.venue, provider: current.provider,
    bids: applyV1BookSide(current.bids, event.bids, -1),
    asks: applyV1BookSide(current.asks, event.asks, 1),
    sequenceAvailable: false, integrity: "provider_sequence_unavailable",
  });
}
export const HIBACHI_V1_MARKET_WS_URL = "wss://data-api.hibachi.xyz/ws/market";

// Production V1 orderbook has no provider sequence field; never synthesize one.
function parseV1BookSide(value, label) {
  if (value === null) return null;
  requireRecord(value, "Hibachi V1 " + label);
  if (!Array.isArray(value.levels) || value.levels.length > 1000) throw new TypeError("Invalid Hibachi V1 " + label + " levels");
  return Object.freeze({
    startPrice: providerDecimal(value.startPrice, "Hibachi V1 start price", { positive: true }),
    endPrice: providerDecimal(value.endPrice, "Hibachi V1 end price", { positive: true }),
    levels: Object.freeze(value.levels.map(level => {
      requireRecord(level, "Hibachi V1 " + label + " level");
      return Object.freeze({ price: providerDecimal(level.price, "Hibachi V1 level price", { positive: true }), quantity: providerDecimal(level.quantity, "Hibachi V1 level quantity") });
    })),
  });
}

export function createHibachiV1SubscribeRequest(symbol) {
  const safeSymbol = providerSymbol(symbol, "Hibachi V1 symbol");
  return Object.freeze({ method: "subscribe", parameters: Object.freeze({ subscriptions: Object.freeze([
    Object.freeze({ symbol: safeSymbol, topic: "orderbook" }),
    Object.freeze({ symbol: safeSymbol, topic: "trades" }),
  ]) }) });
}

export function parseHibachiV1MarketFrame(input, { symbol, marketType = "unknown" }) {
  const frame = decodeProviderFrame(input, "Hibachi V1");
  if (frame.subscriptions || frame.status === 200) return [];
  const actualSymbol = providerSymbol(frame.symbol, "Hibachi V1 event symbol");
  assertExpectedSymbol(actualSymbol, symbol, "Hibachi V1");
  const data = frame.data === undefined ? null : requireRecord(frame.data, "Hibachi V1 event data");
  if (frame.topic === "orderbook") {
    if (!["Snapshot", "Update"].includes(frame.messageType)) throw new TypeError("Invalid Hibachi V1 orderbook message type");
    // The official V1 WebSocket envelope nests orderbook sides and metadata under data.
    // Retain top-level fallback for older recorded fixtures, but prefer the documented payload.
    const bookData = data ?? frame;
    if (!Object.prototype.hasOwnProperty.call(bookData, "bid") || !Object.prototype.hasOwnProperty.call(bookData, "ask")) throw new TypeError("Hibachi V1 orderbook sides are missing");
    return [freezeProviderEvent({ type: frame.messageType === "Snapshot" ? "book_snapshot" : "book_delta", provider: "hibachi", venue: "hibachi", marketType, symbol: actualSymbol, sequence: null, sequenceAvailable: false, integrity: "provider_sequence_unavailable", eventTimeMs: null, bids: parseV1BookSide(bookData.bid, "bid"), asks: parseV1BookSide(bookData.ask, "ask"), depth: bookData.depth === undefined ? null : providerUint(bookData.depth, "Hibachi V1 depth"), granularity: bookData.granularity === undefined ? null : providerDecimal(bookData.granularity, "Hibachi V1 granularity", { positive: true }), messageType: frame.messageType })];
  }
  if (frame.topic === "trades") {
    const trade = requireRecord(data?.trade, "Hibachi V1 trade");
    const seconds = providerUint(trade.timestamp, "Hibachi V1 trade timestamp");
    if (BigInt(seconds) < 1000000000n || BigInt(seconds) > 9999999999n) throw new TypeError("Invalid Hibachi V1 trade timestamp seconds");
    const takerSide = trade.takerSide === "Buy" || trade.takerSide === "buy" ? "buy" : trade.takerSide === "Sell" || trade.takerSide === "sell" ? "sell" : null;
    return [freezeProviderEvent({ type: "trade", provider: "hibachi", venue: "hibachi", marketType, symbol: actualSymbol, sequence: null, tradeId: trade.tradeId ?? trade.trade_id ?? trade.id ?? null, price: providerDecimal(trade.price, "Hibachi V1 trade price", { positive: true }), quantity: providerDecimal(trade.quantity, "Hibachi V1 trade quantity", { positive: true }), takerSide, eventTimeMs: providerTimestampMs((BigInt(seconds) * 1000n).toString(), "Hibachi V1 trade timestamp"), integrity: "provider_trade_sequence_unavailable" })];
  }
  throw new TypeError("Unsupported Hibachi V1 market topic");
}
export function createHibachiSubscribeRequest(symbol, topic, reqId = "dezzta-market-1", granularity) {
  const safeSymbol = providerSymbol(symbol, "Hibachi symbol");
  if (!["levelbook", "trades", "price", "kline", "live_book"].includes(topic)) {
    throw new TypeError("Unsupported Hibachi market topic");
  }
  const params = { topic, symbol: safeSymbol };
  if (topic === "levelbook" && granularity !== undefined) {
    params.granularity = providerDecimal(granularity, "Hibachi levelbook granularity", { positive: true });
  }
  if (typeof reqId !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(reqId)) throw new TypeError("Invalid Hibachi request id");
  return Object.freeze({ method: "subscribe", req_id: reqId, params: Object.freeze(params) });
}

export function parseHibachiMarketFrame(input, { symbol }) {
  const frame = decodeProviderFrame(input, "Hibachi");
  if (frame.method && frame.status) {
    if (frame.status === "error") throw new Error("Hibachi subscription error");
    return [];
  }
  if (frame.event === "heartbeat") return [];
  const actualSymbol = providerSymbol(frame.symbol, "Hibachi event symbol");
  assertExpectedSymbol(actualSymbol, symbol, "Hibachi");
  const data = requireRecord(frame.data, "Hibachi event data");
  const sequence = providerUint(frame.seq, "Hibachi event sequence");
  const eventTimeMs = providerTimestampMs(frame.timestamp_ms, "Hibachi event timestamp");

  if (frame.event === "levelbook.snapshot" || frame.event === "levelbook.update") {
    const snapshot = frame.event === "levelbook.snapshot";
    return [freezeProviderEvent({
      type: snapshot ? "book_snapshot" : "book_delta",
      provider: "hibachi",
      venue: "hibachi",
      marketType: "perpetual",
      symbol: actualSymbol,
      sequence,
      eventTimeMs,
      bids: parseLevels(data.bids, "bids"),
      asks: parseLevels(data.asks, "asks"),
      granularity: frame.detail?.granularity ?? null,
    })];
  }

  if (frame.event === "trades") {
    const trade = data.trade && typeof data.trade === "object" ? data.trade : data;
    if (trade.symbol !== undefined) assertExpectedSymbol(providerSymbol(trade.symbol, "Hibachi trade symbol"), symbol, "Hibachi");
    const takerSide = trade.taker_side === "Buy" || trade.taker_side === "buy" ? "buy" :
      trade.taker_side === "Sell" || trade.taker_side === "sell" ? "sell" : null;
    return [freezeProviderEvent({
      type: "trade",
      provider: "hibachi",
      venue: "hibachi",
      marketType: "perpetual",
      symbol: actualSymbol,
      sequence: providerUint(trade.seq ?? frame.seq, "Hibachi trade sequence"),
      tradeId: trade.trade_id === undefined ? null : providerUint(trade.trade_id, "Hibachi trade id"),
      price: providerDecimal(trade.price, "Hibachi trade price", { positive: true }),
      quantity: providerDecimal(trade.quantity, "Hibachi trade quantity", { positive: true }),
      takerSide,
      eventTimeMs: providerTimestampMs(trade.timestamp_ms ?? frame.timestamp_ms, "Hibachi trade timestamp"),
    })];
  }
  throw new TypeError("Unsupported Hibachi market event");
}
