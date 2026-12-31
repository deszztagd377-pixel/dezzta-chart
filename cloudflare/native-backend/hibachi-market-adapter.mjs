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
