import {
  decodeProviderFrame, requireRecord, providerDecimal, providerUint,
  providerTimestampMs, providerSymbol, freezeProviderEvent, assertExpectedSymbol,
} from "./provider-adapter-primitives.mjs";

export const STRIKE_L3_WS_URL = "wss://api.strikefinance.org/ws/l3";
export const STRIKE_L3_SNAPSHOT_URL = "https://api.strikefinance.org/v2/l3/snapshot";
const STRIKE_UINT_FIELDS = /("(?:last_sequence|sequence|trade_id)"\\s*:\\s*)(\\d+)(?=\\s*[,}])/g;
const ORDER_ID = /^[A-Za-z0-9_-]{22}$/;

function decodeStrikeL3Frame(input, label) {
  let raw = input;
  if (raw instanceof Uint8Array) raw = new TextDecoder().decode(raw);
  else if (raw instanceof ArrayBuffer) raw = new TextDecoder().decode(new Uint8Array(raw));
  if (typeof raw === "string") {
    if (new TextEncoder().encode(raw).byteLength > 262_144) {
      throw new TypeError("Strike L3 frame exceeds byte limit");
    }
    raw = raw.replace(STRIKE_UINT_FIELDS, (_match, prefix, digits) => prefix + '"' + digits + '"');
  }
  return decodeProviderFrame(raw, label);
}

function validateOrderId(value, label) {
  if (typeof value !== "string" || !ORDER_ID.test(value)) {
    throw new TypeError("Invalid Strike " + label);
  }
  return value;
}

export function isStrikeL3SubscriptionAck(input) {
  const frame = decodeStrikeL3Frame(input, "Strike L3 subscription response");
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
  if (!Array.isArray(value) || value.length > 100_000) {
    throw new TypeError("Invalid Strike L3 " + label);
  }
  let totalOrders = 0;
  const levels = value.map(level => {
    requireRecord(level, "Strike L3 " + label + " level");
    if (!Array.isArray(level.orders) || level.orders.length > 100_000) {
      throw new TypeError("Invalid Strike L3 FIFO orders");
    }
    totalOrders += level.orders.length;
    if (totalOrders > 500_000) throw new TypeError("Strike L3 snapshot order limit exceeded");
    return Object.freeze({
      price: providerDecimal(level.price, "Strike L3 level price", { positive: true }),
      orders: Object.freeze(level.orders.map(order => {
        requireRecord(order, "Strike L3 snapshot order");
        return Object.freeze({
          orderId: validateOrderId(order.order_id, "order id"),
          size: providerDecimal(order.size, "Strike L3 order size", { positive: true }),
        });
      })),
    });
  });
  return { levels, totalOrders };
}

export function parseStrikeL3Snapshot(input, { symbol, marketType = "unknown" }) {
  const snapshot = decodeStrikeL3Frame(input, "Strike L3 snapshot");
  if (snapshot.type !== "l3_snapshot") throw new TypeError("Invalid Strike L3 snapshot type");
  const actual = providerSymbol(snapshot.symbol, "Strike snapshot symbol");
  assertExpectedSymbol(actual, symbol, "Strike");
  const bids = snapshotSide(snapshot.bids, "bids");
  const asks = snapshotSide(snapshot.asks, "asks");
  return freezeProviderEvent({
    type: "book_snapshot",
    provider: "strike_finance",
    venue: "strike_finance",
    marketType,
    symbol: actual,
    sequence: providerUint(snapshot.last_sequence, "Strike snapshot sequence"),
    eventTimeMs: providerTimestampMs(snapshot.timestamp, "Strike snapshot timestamp"),
    bids: bids.levels,
    asks: asks.levels,
    orderCount: bids.totalOrders + asks.totalOrders,
    orderGranularity: "individual_orders_fifo",
  });
}

export function parseStrikeL3Frame(input, { symbol, marketType = "unknown" }) {
  const frame = decodeStrikeL3Frame(input, "Strike L3");
  if (frame.id === 1 && frame.result === null && frame.error === undefined) return [];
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

  if (action === "clear") {
    return [freezeProviderEvent({
      type: "book_reset",
      provider: "strike_finance",
      venue: "strike_finance",
      marketType,
      symbol: actual,
      action,
      sequence,
      eventTimeMs,
      orderGranularity: "individual_orders_fifo",
    })];
  }

  const orderId = validateOrderId(frame.order_id, "order id");
  if (!["buy", "sell"].includes(frame.side)) throw new TypeError("Invalid Strike L3 side");
  const price = providerDecimal(frame.price, "Strike L3 price", { positive: true });
  const deltaSize = providerDecimal(frame.delta_size, "Strike L3 delta size", { signed: true });
  const remainingSize = providerDecimal(frame.remaining_size, "Strike L3 remaining size");
  const isNegative = deltaSize.startsWith("-");
  const isZero = /^-?0(?:\\.0+)?$/.test(deltaSize);
  const isRemainingZero = /^0(?:\\.0+)?$/.test(remainingSize);

  if (isZero) throw new TypeError("Strike L3 delta size cannot be zero");
  if (action === "open" && (isNegative || isRemainingZero || deltaSize !== remainingSize)) {
    throw new TypeError("Invalid Strike L3 open size contract");
  }
  if (action === "cancel" && (!isNegative || !isRemainingZero || frame.trade_id !== undefined)) {
    throw new TypeError("Invalid Strike L3 cancel contract");
  }
  if (action === "partial_fill" && (!isNegative || isRemainingZero)) {
    throw new TypeError("Invalid Strike L3 partial-fill contract");
  }
  if (action === "full_fill" && (!isNegative || !isRemainingZero)) {
    throw new TypeError("Invalid Strike L3 full-fill contract");
  }

  const isFill = action === "partial_fill" || action === "full_fill";
  const orderType = isFill ? frame.order_type : null;
  if (isFill && !["fill", "liquidation"].includes(orderType)) {
    throw new TypeError("Invalid Strike L3 fill order type");
  }
  const tradeId = isFill ? providerUint(frame.trade_id, "Strike L3 trade id") : null;
  const takerOrderId = isFill ? validateOrderId(frame.taker_order_id, "taker order id") : null;

  return [freezeProviderEvent({
    type: "mbo_order_event",
    provider: "strike_finance",
    venue: "strike_finance",
    marketType,
    symbol: actual,
    action,
    orderId,
    takerOrderId,
    side: frame.side,
    price,
    deltaSize,
    remainingSize,
    sequence,
    tradeId,
    orderType,
    eventTimeMs,
    orderGranularity: "individual_order",
  })];
}
