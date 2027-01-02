import {
  decodeProviderFrame, requireRecord, providerDecimal, providerUint,
  providerTimestampMs, freezeProviderEvent, assertExpectedSymbol, providerSymbol,
} from "./provider-adapter-primitives.mjs";

const ALCOR_BOOK_CHAINS = new Set(["telos", "wax", "xpr"]);

export function normalizeAlcorChain(chain = "telos") {
  const normalized = typeof chain === "string" ? chain.trim().toLowerCase() : "";
  if (!ALCOR_BOOK_CHAINS.has(normalized)) throw new TypeError("Unsupported Alcor order-book chain");
  return normalized;
}

export function alcorChainFromVenue(venue) {
  const match = /^alcor:(telos|wax|xpr)$/.exec(String(venue ?? ""));
  if (!match) throw new TypeError("Alcor venue must identify telos, wax, or xpr");
  return match[1];
}

export function alcorBookRestBaseUrl(chain = "telos") {
  return "https://api.alcor.exchange/" + normalizeAlcorChain(chain) + "/book";
}

export function alcorBookWebSocketUrl(chain = "telos") {
  return "wss://api.alcor.exchange/" + normalizeAlcorChain(chain) + "/book/ws";
}

export const ALCOR_TELOS_BOOK_REST_BASE_URL = alcorBookRestBaseUrl("telos");
export const ALCOR_TELOS_BOOK_WS_URL = alcorBookWebSocketUrl("telos");

export function createAlcorSubscribeMessage(marketId) {
  const id = providerUint(marketId, "Alcor market id");
  return Object.freeze({ op: "subscribe", channel: "market:" + id });
}

export function createAlcorSnapshotUrl(marketId, chain = "telos") {
  const id = providerUint(marketId, "Alcor market id");
  return alcorBookRestBaseUrl(chain) + "/markets/" + id + "/book";
}

const EVENT_TYPES = new Map([
  [1, "trade"], [2, "order_open"], [3, "order_cancel"], [4, "order_truncated"],
  [5, "trigger_open"], [6, "trigger_cancel"], [7, "trigger_fired"],
  [8, "order_reduced"], [9, "deposit"], [10, "withdraw"], [11, "trigger_requeued"], [12, "swap"],
]);

export function parseAlcorMboSnapshot(input, { marketId, symbol, chain = "telos", nowSeconds = Math.floor(Date.now() / 1000) }) {
  const snapshot = decodeProviderFrame(input, "Alcor book snapshot");
  const venue = "alcor:" + normalizeAlcorChain(chain);
  if (snapshot.market_id !== undefined && String(snapshot.market_id) !== String(marketId)) {
    throw new TypeError("Alcor snapshot market mismatch");
  }
  const actualSymbol = providerSymbol(snapshot.symbol || symbol, "Alcor snapshot symbol");
  assertExpectedSymbol(actualSymbol, symbol, "Alcor");
  if (!Array.isArray(snapshot.orders) || snapshot.orders.length > 100_000) {
    throw new TypeError("Invalid Alcor snapshot orders");
  }
  const now = BigInt(providerUint(nowSeconds, "Alcor snapshot reference time"));
  const orders = snapshot.orders.map(order => {
    requireRecord(order, "Alcor snapshot order");
    if (order.id === undefined || order.id === null) throw new TypeError("Alcor order id missing");
    const expiresAt = order.expires_at === undefined ? "0" : providerUint(order.expires_at, "Alcor order expiry");
    if (expiresAt !== "0" && BigInt(expiresAt) <= now) return null;
    return Object.freeze({
      orderId: providerUint(order.id, "Alcor order id"),
      owner: typeof order.owner === "string" ? order.owner : null,
      providerSideCode: String(order.side),
      side: order.side === 0 || order.side === "0" ? "buy" : order.side === 1 || order.side === "1" ? "sell" : (() => { throw new TypeError("Invalid Alcor order side"); })(),
      price: providerDecimal(order.price, "Alcor order price", { positive: true }),
      originalQuantity: providerDecimal(order.qty, "Alcor original quantity", { positive: true }),
      remainingQuantity: providerDecimal(order.qty_rem, "Alcor remaining quantity", { positive: true }),
      createdAt: order.created_at ?? null,
      expiresAt,
    });
  }).filter(Boolean);
  return freezeProviderEvent({
    type: "book_snapshot", provider: "alcor_exchange", venue,
    marketType: "dex_spot", marketId: String(marketId), symbol: actualSymbol,
    sequence: providerUint(snapshot.seq, "Alcor snapshot sequence"),
    orders, orderGranularity: "individual_orders",
  });
}

export function isAlcorSubscriptionAck(input, marketId) {
  const frame = decodeProviderFrame(input, "Alcor subscription response");
  const id = providerUint(marketId, "Alcor market id");
  return frame.ok === true && frame.channel === "market:" + id;
}

export function parseAlcorMboFrame(input, { marketId, symbol, chain = "telos" }) {
  const frame = decodeProviderFrame(input, "Alcor MBO");
  const actualSymbol = providerSymbol(symbol, "expected Alcor symbol");
  const venue = "alcor:" + normalizeAlcorChain(chain);
  if (frame.op === "resync") return [freezeProviderEvent({
    type: "book_reset", provider: "alcor_exchange", venue,
    marketType: "dex_spot", marketId: String(marketId), symbol: actualSymbol,
    sequence: null, blockNumber: frame.block === undefined ? null : providerUint(frame.block, "Alcor resync block"),
    reason: "chain_resync",
  })];
  if (frame.ok === true && frame.channel === "market:" + marketId) return [];
  if (frame.channel !== "market:" + marketId || !Array.isArray(frame.events)) {
    throw new TypeError("Invalid Alcor market event envelope");
  }
  return frame.events.map(raw => {
    requireRecord(raw, "Alcor market event");
    if (raw.market_id !== undefined && String(raw.market_id) !== String(marketId)) {
      throw new TypeError("Alcor event market mismatch");
    }
    const eventName = EVENT_TYPES.get(Number(raw.type));
    if (!eventName) throw new TypeError("Unsupported Alcor event type");
    const common = {
      provider: "alcor_exchange",
      venue,
      marketType: "dex_spot",
      marketId: String(marketId),
      symbol: actualSymbol,
      sequence: providerUint(raw.seq, "Alcor event sequence"),
      blockNumber: raw.block_num === undefined ? null : providerUint(raw.block_num, "Alcor block number"),
      eventTimeMs: raw.time === undefined ? null : (BigInt(providerUint(raw.time, "Alcor block time")) * 1000n).toString(),
      transactionId: typeof raw.trx_id === "string" ? raw.trx_id : null,
      providerEventType: eventName,
    };
    if (eventName === "trade") {
      if (raw.id === undefined || raw.id === null) throw new TypeError("Alcor trade maker order id missing");
      return freezeProviderEvent({
      ...common,
      type: "trade",
      orderId: providerUint(raw.id, "Alcor maker order id"),
      owner: raw.owner ?? null,
      taker: raw.taker ?? null,
      providerSideCode: String(raw.side),
      price: providerDecimal(raw.price, "Alcor trade price", { positive: true }),
      quantity: providerDecimal(raw.qty, "Alcor trade quantity", { positive: true }),
      remainingQuantity: providerDecimal(raw.qty_rem, "Alcor trade remaining quantity"),
      aggressorSide: raw.side === 0 || raw.side === "0" ? "buy" : raw.side === 1 || raw.side === "1" ? "sell" : (() => { throw new TypeError("Invalid Alcor trade side"); })(),
      });
    }
    // order_truncated reports the unfilled taker remainder returned to the owner.
    // It has no order ID and is not a resting-book order mutation.
    if (eventName === "order_truncated") return freezeProviderEvent({
      ...common,
      type: "venue_event",
      action: eventName,
      owner: raw.owner ?? null,
      providerSideCode: raw.side === undefined ? null : String(raw.side),
      side: raw.side === 0 || raw.side === "0" ? "buy" : raw.side === 1 || raw.side === "1" ? "sell" : (() => { throw new TypeError("Invalid Alcor truncated-order side"); })(),
      price: providerDecimal(raw.price, "Alcor truncated-order price", { positive: true }),
      quantity: providerDecimal(raw.qty, "Alcor truncated-order filled quantity"),
      remainingQuantity: providerDecimal(raw.qty_rem, "Alcor truncated-order returned quantity"),
    });
    if (eventName === "order_open" || eventName === "order_cancel" ||
        eventName === "order_reduced") {
      if (raw.id === undefined || raw.id === null) throw new TypeError("Alcor MBO order id missing");
      return freezeProviderEvent({
        ...common,
        type: "mbo_order_event",
        action: eventName,
        orderId: providerUint(raw.id, "Alcor order id"),
        owner: raw.owner ?? null,
        providerSideCode: raw.side === undefined ? null : String(raw.side),
        side: raw.side === 0 || raw.side === "0" ? "buy" : raw.side === 1 || raw.side === "1" ? "sell" : (() => { throw new TypeError("Invalid Alcor order side"); })(),
        price: raw.price === undefined ? null : providerDecimal(raw.price, "Alcor order price", { positive: true }),
        quantity: raw.qty === undefined ? null : providerDecimal(raw.qty, "Alcor order quantity"),
        remainingQuantity: raw.qty_rem === undefined ? null : providerDecimal(raw.qty_rem, "Alcor remaining quantity"),
        reason: raw.reason === undefined ? null : String(raw.reason),
      });
    }
    return freezeProviderEvent({ ...common, type: "venue_event", action: eventName });
  });
}
