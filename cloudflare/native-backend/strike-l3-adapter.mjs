import {
  decodeProviderFrame, requireRecord, providerDecimal, providerUint,
  providerTimestampMs, providerSymbol, freezeProviderEvent, assertExpectedSymbol,
} from "./provider-adapter-primitives.mjs";

export const STRIKE_L3_WS_URL = "wss://api.strikefinance.org/ws/l3";
export const STRIKE_L3_SNAPSHOT_URL = "https://api.strikefinance.org/v2/l3/snapshot";

export function isStrikeL3SubscriptionAck(input) {
  const frame = decodeProviderFrame(input, "Strike L3 subscription response");
  return frame.id === 1 && frame.result === null && frame.error === undefined;
}

export function createStrikeL3SubscribeMessage(symbol, id = 1) {
  const safeSymbol = providerSymbol(symbol, "Strike subscription symbol").toLowerCase();
  if (!Number.isSafeInteger(id) || id < 0) throw new TypeError("Invalid Strike subscription id");
  return Object.freeze({ method: "SUBSCRIBE", params: Object.freeze([safeSymbol + "@l3"]), id });
}

export function createStrikeL3SnapshotUrl(symbol) {
  const safeSymbol = providerSymbol(symbol, "Strike snapshot symbol");
  const url = new URL(STRIKE_L3_SNAPSHOT_URL);
  url.searchParams.set("symbol", safeSymbol);
  return url.toString();
}

function snapshotSide(value, label) {
  if (!Array.isArray(value) || value.length > 100_000) throw new TypeError("Invalid Strike " + label);
  return value.map(level => {
    requireRecord(level, "Strike " + label + " level");
    if (!Array.isArray(level.orders) || level.orders.length > 100_000) throw new TypeError("Invalid Strike FIFO orders");
    return Object.freeze({
      price: providerDecimal(level.price, "Strike level price", { positive: true }),
      orders: Object.freeze(level.orders.map(order => {
        requireRecord(order, "Strike snapshot order");
        if (typeof order.order_id !== "string" || !order.order_id || order.order_id.length > 128) {
          throw new TypeError("Invalid Strike order id");
        }
        return Object.freeze({
          orderId: order.order_id,
          size: providerDecimal(order.size, "Strike order size", { positive: true }),
        });
      })),
    });
  });
}

export function parseStrikeL3Snapshot(input, { symbol, marketType = "unknown" }) {
  const snapshot = decodeProviderFrame(input, "Strike L3 snapshot");
  if (snapshot.type !== "l3_snapshot") throw new TypeError("Invalid Strike L3 snapshot type");
  const actual = providerSymbol(snapshot.symbol, "Strike snapshot symbol");
  assertExpectedSymbol(actual, symbol, "Strike");
  return freezeProviderEvent({
    type: "book_snapshot",
    provider: "strike_finance",
    venue: "strike_finance",
    marketType,
    symbol: actual,
    sequence: providerUint(snapshot.last_sequence, "Strike snapshot sequence"),
    eventTimeMs: providerTimestampMs(snapshot.timestamp, "Strike snapshot timestamp"),
    bids: snapshotSide(snapshot.bids, "bids"),
    asks: snapshotSide(snapshot.asks, "asks"),
    orderGranularity: "individual_orders_fifo",
  });
}

export function parseStrikeL3Frame(input, { symbol, marketType = "unknown" }) {
  const frame = decodeProviderFrame(input, "Strike L3");
  if (frame.type === "ping" || frame.type === "subscribed" || frame.type === "subscription_ack" || (frame.id !== undefined && frame.type === undefined && frame.error === undefined)) return [];
  if (frame.error) throw new Error("Strike L3 subscription error");
  if (frame.type !== "l3_update") throw new TypeError("Unsupported Strike L3 frame");
  const actual = providerSymbol(frame.symbol, "Strike update symbol");
  assertExpectedSymbol(actual, symbol, "Strike");
  const action = frame.action;
  if (!["open", "cancel", "partial_fill", "full_fill", "clear"].includes(action)) {
    throw new TypeError("Invalid Strike L3 action");
  }
  const sequence = providerUint(frame.sequence, "Strike L3 sequence");
  const eventTimeMs = providerTimestampMs(frame.timestamp, "Strike L3 timestamp");
  if (action === "clear") return [freezeProviderEvent({
    type: "book_reset", provider: "strike_finance", venue: "strike_finance",
    marketType, symbol: actual, action, sequence, eventTimeMs,
    lastInEvent: frame.last_in_event === true,
  })];
  if (typeof frame.order_id !== "string" || !frame.order_id || frame.order_id.length > 128) {
    throw new TypeError("Invalid Strike L3 order id");
  }
  if (!["buy", "sell"].includes(frame.side)) throw new TypeError("Invalid Strike L3 side");
  return [freezeProviderEvent({
    type: "mbo_order_event",
    provider: "strike_finance",
    venue: "strike_finance",
    marketType,
    symbol: actual,
    action,
    orderId: frame.order_id,
    takerOrderId: frame.taker_order_id ?? null,
    side: frame.side,
    price: providerDecimal(frame.price, "Strike L3 price", { positive: true }),
    deltaSize: providerDecimal(frame.delta_size, "Strike L3 delta size", { signed: true }),
    remainingSize: providerDecimal(frame.remaining_size, "Strike L3 remaining size"),
    sequence,
    tradeId: frame.trade_id === undefined ? null : providerUint(frame.trade_id, "Strike trade id"),
    orderType: frame.order_type ?? null,
    eventTimeMs,
    lastInEvent: frame.last_in_event === true,
  })];
}
