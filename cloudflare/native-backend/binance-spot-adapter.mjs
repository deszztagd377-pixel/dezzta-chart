import { bindSpotMarketEventToInstrument, normalizeSpotInstrumentIdentity, isValidSpotSymbol } from "./spot-instrument-contract.mjs";
// Read-only Binance Spot market-data parsing and deterministic depth-book primitives.
// No network, credentials, trading endpoints, storage, or Cloudflare bindings.
const DECIMAL = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
const UINT = /^(0|[1-9][0-9]*)$/;
const MAX_SAFE_ID = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_UINT64_ID = 18_446_744_073_709_551_615n;
const MAX_DEPTH_BOOK_LEVELS_PER_SIDE = 5_000;

function object(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(`Invalid ${label}`);
  return value;
}
function decimal(value, label, { positive = false } = {}) {
  if (typeof value !== "string" || value.length > 80 || !DECIMAL.test(value) ||
      (positive && /^0(?:\.0+)?$/.test(value))) throw new TypeError(`Invalid ${label}`);
  return value;
}
function uint(value, label) {
  const text = typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? String(value) : value;
  if (typeof text !== "string" || !UINT.test(text) || BigInt(text) > MAX_SAFE_ID) {
    throw new TypeError(`Invalid ${label}`);
  }
  return Number(text);
}

function aggregateTradeId(value, label) {
  // Binance aggregate-trade IDs are unsigned 64-bit integers. Keep their
  // decimal representation across JSON instead of coercing through Number.
  const text = typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? String(value)
    : value;
  if (typeof text !== "string" || !/^[1-9][0-9]*$/.test(text) || BigInt(text) > MAX_UINT64_ID) {
    throw new TypeError(`Invalid ${label}`);
  }
  return BigInt(text).toString();
}
function symbol(value, allowedSymbols) {
  if (typeof value !== "string" || !isValidSpotSymbol(value) ||
      !(allowedSymbols instanceof Set) || !allowedSymbols.has(value)) {
    throw new TypeError("Unknown or disallowed Binance Spot symbol");
  }
  return value;
}
function timestamp(value, label) {
  const result = uint(value, label);
  if (result < 1_000_000_000_000 || result > 9_999_999_999_999) {
    throw new TypeError(`Invalid ${label}`);
  }
  return result;
}

export function parseBinanceSpotMessage(input, {
  allowedSymbols,
  maxBytes = 256 * 1024,
} = {}) {
  if (!(allowedSymbols instanceof Set) || allowedSymbols.size === 0) {
    throw new TypeError("An explicit Spot symbol allow-list is required");
  }
  let message = input;
  if (typeof input === "string") {
    if (new TextEncoder().encode(input).byteLength > maxBytes) throw new TypeError("Binance frame exceeds byte limit");
    message = JSON.parse(input);
  } else if (input instanceof Uint8Array) {
    if (input.byteLength > maxBytes) throw new TypeError("Binance frame exceeds byte limit");
    message = JSON.parse(new TextDecoder().decode(input));
  }
  object(message, "Binance message");
  const stream = typeof message.stream === "string" ? message.stream : null;
  const payload = message.data === undefined ? message : object(message.data, "combined stream data");
  const event = payload.e;
  const receivedAtMs = Date.now();

  if (event === "trade" || event === "aggTrade") {
    const s = symbol(payload.s, allowedSymbols);
    if (typeof payload.m !== "boolean") throw new TypeError("Invalid trade maker flag");
    return Object.freeze({
      type: "trade", provider: "binance_spot", symbol: s,
      tradeId: aggregateTradeId(event === "aggTrade" ? payload.a : payload.t, "trade id"),
      firstTradeId: aggregateTradeId(event === "aggTrade" ? payload.f : payload.t, "first aggregate trade id"),
      lastTradeId: aggregateTradeId(event === "aggTrade" ? payload.l : payload.t, "last aggregate trade id"),
      aggregate: event === "aggTrade",
      price: decimal(payload.p, "trade price", { positive: true }),
      quantity: decimal(payload.q, "trade quantity", { positive: true }),
      eventTimeMs: timestamp(payload.T, "trade time"),
      buyerIsMaker: payload.m === true,
      takerSide: payload.m === true ? "sell" : "buy",
      stream,
      receivedAtMs,
    });
  }

  if (event === "kline") {
    const k = object(payload.k, "kline");
    const s = symbol(k.s, allowedSymbols);
    if (typeof k.x !== "boolean") throw new TypeError("Invalid kline closed flag");
    if (typeof k.i !== "string" || !/^(1s|[1-9][0-9]*[mhdwM])$/.test(k.i)) throw new TypeError("Invalid kline interval");
    const open = decimal(k.o, "kline open", { positive: true });
    const high = decimal(k.h, "kline high", { positive: true });
    const low = decimal(k.l, "kline low", { positive: true });
    const close = decimal(k.c, "kline close", { positive: true });
    const volume = decimal(k.v, "kline volume");
    const quoteVolume = decimal(k.q, "kline quote volume");
    const takerBuyBaseVolume = decimal(k.V, "taker buy base volume");
    const takerBuyQuoteVolume = decimal(k.Q, "taker buy quote volume");
    const compare = (a, b) => {
      const [aw, af = ""] = a.split(".");
      const [bw, bf = ""] = b.split(".");
      const scale = Math.max(af.length, bf.length);
      const ai = BigInt(aw + af.padEnd(scale, "0"));
      const bi = BigInt(bw + bf.padEnd(scale, "0"));
      return ai < bi ? -1 : ai > bi ? 1 : 0;
    };
    if (compare(high, low) < 0 || compare(high, open) < 0 || compare(high, close) < 0 ||
        compare(low, open) > 0 || compare(low, close) > 0) throw new TypeError("Invalid kline OHLC range");
    if (compare(takerBuyBaseVolume, volume) > 0 || compare(takerBuyQuoteVolume, quoteVolume) > 0) {
      throw new TypeError("Invalid kline taker-buy volume exceeds total volume");
    }
    const openTimeMs = timestamp(k.t, "kline open time");
    const closeTimeMs = timestamp(k.T, "kline close time");
    if (k.i === "1m" &&
        (openTimeMs % 60_000 !== 0 || closeTimeMs !== openTimeMs + 59_999)) {
      throw new TypeError("Invalid one-minute kline time range");
    }
    return Object.freeze({
      type: "kline", provider: "binance_spot", symbol: s, interval: k.i,
      openTimeMs,
      closeTimeMs,
      open, high, low, close, baseVolume: volume,
      quoteVolume,
      tradeCount: uint(k.n, "kline trade count"),
      takerBuyBaseVolume,
      takerBuyQuoteVolume,
      closed: k.x === true,
      eventTimeMs: timestamp(payload.E, "kline event time"),
      stream, receivedAtMs,
    });
  }

  // Spot individual-symbol bookTicker payloads omit the event field `e`.
  if (event === "bookTicker" || (event === undefined && payload.u !== undefined &&
      payload.s !== undefined && payload.b !== undefined && payload.B !== undefined &&
      payload.a !== undefined && payload.A !== undefined)) {
    const s = symbol(payload.s, allowedSymbols);
    return Object.freeze({
      type: "book_ticker", provider: "binance_spot", symbol: s,
      updateId: uint(payload.u, "book ticker update id"),
      bidPrice: decimal(payload.b, "best bid price", { positive: true }),
      bidQuantity: decimal(payload.B, "best bid quantity"),
      askPrice: decimal(payload.a, "best ask price", { positive: true }),
      askQuantity: decimal(payload.A, "best ask quantity"),
      eventTimeMs: payload.E === undefined ? null : timestamp(payload.E, "book ticker event time"),
      stream, receivedAtMs,
    });
  }

  if (event === "depthUpdate") {
    const s = symbol(payload.s, allowedSymbols);
    return Object.freeze({
      type: "depth_update", provider: "binance_spot", symbol: s,
      firstUpdateId: uint(payload.U, "depth first update id"),
      finalUpdateId: uint(payload.u, "depth final update id"),
      eventTimeMs: timestamp(payload.E, "depth event time"),
      bids: levels(payload.b, "depth bids"),
      asks: levels(payload.a, "depth asks"),
      stream, receivedAtMs,
    });
  }
  throw new TypeError("Unsupported Binance Spot event type");
}

function levels(value, label, { allowZeroQuantity = true } = {}) {
  if (!Array.isArray(value) || value.length > 5000) throw new TypeError(`Invalid ${label}`);
  return value.map((level, index) => {
    if (!Array.isArray(level) || level.length !== 2) throw new TypeError(`Invalid ${label} level ${index}`);
    return Object.freeze([
      decimal(level[0], `${label} price`, { positive: true }),
      decimal(level[1], `${label} quantity`, { positive: !allowZeroQuantity }),
    ]);
  });
}

function compareDecimalStrings(left, right) {
  const [lw, lf = ""] = left.split(".");
  const [rw, rf = ""] = right.split(".");
  const scale = Math.max(lf.length, rf.length);
  const a = BigInt(lw + lf.padEnd(scale, "0"));
  const b = BigInt(rw + rf.padEnd(scale, "0"));
  return a < b ? -1 : a > b ? 1 : 0;
}
function subtractDecimalStrings(left, right) {
  const [lw, lf = ""] = left.split(".");
  const [rw, rf = ""] = right.split(".");
  const scale = Math.max(lf.length, rf.length);
  const difference = BigInt(lw + lf.padEnd(scale, "0")) - BigInt(rw + rf.padEnd(scale, "0"));
  const digits = difference.toString().padStart(scale + 1, "0");
  const whole = scale ? digits.slice(0, -scale) : digits;
  const fraction = scale ? digits.slice(-scale).replace(/0+$/, "") : "";
  return fraction ? whole + "." + fraction : whole;
}

function trimDepthSide(target, descending) {
  if (target.size <= MAX_DEPTH_BOOK_LEVELS_PER_SIDE) return;
  const retained = [...target.entries()].sort(([a], [b]) =>
    compareDecimalStrings(a, b) * (descending ? -1 : 1)
  ).slice(0, MAX_DEPTH_BOOK_LEVELS_PER_SIDE);
  target.clear();
  for (const [price, quantity] of retained) target.set(price, quantity);
}
function applyLevels(target, updates, descending) {
  for (const [price, quantity] of updates) {
    if (/^0(?:\.0+)?$/.test(quantity)) target.delete(price);
    else target.set(price, quantity);
  }
  // Binance snapshots expose at most 5,000 levels per side. Keep that bound
  // as new price levels enter the book during a long-running live stream.
  trimDepthSide(target, descending);
}
function sortedLevels(map, descending) {
  return [...map.entries()].sort(([a], [b]) =>
    compareDecimalStrings(a, b) * (descending ? -1 : 1)
  ).slice(0, MAX_DEPTH_BOOK_LEVELS_PER_SIDE)
    .map(([price, quantity]) => Object.freeze([price, quantity]));
}

export function createBinanceSpotDepthBook(snapshot, bufferedEvents, { symbol: expectedSymbol } = {}) {
  object(snapshot, "depth snapshot");
  if (typeof expectedSymbol !== "string" || !isValidSpotSymbol(expectedSymbol)) {
    throw new TypeError("Expected Spot symbol is required");
  }
  const lastUpdateId = uint(snapshot.lastUpdateId, "snapshot lastUpdateId");
  const bids = new Map(levels(snapshot.bids, "snapshot bids", { allowZeroQuantity: false }));
  const asks = new Map(levels(snapshot.asks, "snapshot asks", { allowZeroQuantity: false }));
  if (!Array.isArray(bufferedEvents)) throw new TypeError("Buffered depth events must be an array");

  // Preserve provider arrival order. Sorting can hide a real stream-ordering defect.
  // A cross-symbol frame in a single-symbol depth buffer is an integrity fault;
  // silently filtering it could conceal a misrouted provider stream.
  for (const event of bufferedEvents) {
    if (event?.symbol !== expectedSymbol) {
      throw new TypeError("Buffered depth event symbol does not match the expected Spot symbol");
    }
    validateDepthEvent(event, expectedSymbol);
  }
  const events = bufferedEvents;
  let updateId = lastUpdateId;
  let synchronized = false;
  for (const event of events) {
    validateDepthEvent(event, expectedSymbol);
    if (event.finalUpdateId <= updateId) continue;
    if (!synchronized) {
      if (!(event.firstUpdateId <= updateId + 1 && event.finalUpdateId >= updateId + 1)) {
        if (event.firstUpdateId > updateId + 1) {
          return Object.freeze({ status: "resync_required", reason: "initial_sequence_gap", updateId });
        }
        continue;
      }
      synchronized = true;
    } else if (event.firstUpdateId > updateId + 1) {
      return Object.freeze({ status: "resync_required", reason: "sequence_gap", updateId });
    }
    applyLevels(bids, event.bids, true);
    applyLevels(asks, event.asks, false);
    updateId = event.finalUpdateId;
  }
  if (!synchronized) return Object.freeze({ status: "syncing", updateId });
  const nextBids = sortedLevels(bids, true);
  const nextAsks = sortedLevels(asks, false);
  if (nextBids.length > 0 && nextAsks.length > 0 &&
      compareDecimalStrings(nextBids[0][0], nextAsks[0][0]) >= 0) {
    // Bootstrap must enforce the same two-sided book invariant as incremental
    // updates; otherwise the first published "ready" book could already be crossed.
    return Object.freeze({ status: "resync_required", reason: "crossed_book", updateId });
  }
  return Object.freeze({
    status: "ready", symbol: expectedSymbol, updateId,
    bids: nextBids, asks: nextAsks,
    partialDepth: true,
  });
}

export function applyBinanceSpotDepthUpdate(book, event) {
  object(book, "depth book");
  validateDepthEvent(event, book.symbol);
  if (book.status !== "ready") return Object.freeze({ status: "resync_required", reason: "book_not_ready" });
  if (event.finalUpdateId <= book.updateId) return book;
  if (event.firstUpdateId > book.updateId + 1) {
    return Object.freeze({ status: "resync_required", reason: "sequence_gap", updateId: book.updateId });
  }
  const bids = new Map(book.bids);
  const asks = new Map(book.asks);
  applyLevels(bids, event.bids, true);
  applyLevels(asks, event.asks, false);
  const nextBids = sortedLevels(bids, true);
  const nextAsks = sortedLevels(asks, false);
  if (nextBids.length > 0 && nextAsks.length > 0 &&
      compareDecimalStrings(nextBids[0][0], nextAsks[0][0]) >= 0) {
    // A sequence-contiguous update that produces a locked/crossed two-sided
    // book is still unusable market state. Do not publish it as synchronized.
    return Object.freeze({
      status: "resync_required", reason: "crossed_book", updateId: book.updateId,
    });
  }
  return Object.freeze({
    status: "ready", symbol: book.symbol, updateId: event.finalUpdateId,
    bids: nextBids, asks: nextAsks,
    partialDepth: true,
  });
}

export function getBinanceSpotBestBidAsk(book) {
  object(book, "depth book");
  if (book.status !== "ready") return null;
  if (typeof book.symbol !== "string" || !isValidSpotSymbol(book.symbol)) {
    throw new TypeError("Invalid depth book symbol");
  }
  const updateId = uint(book.updateId, "depth book update ID");
  if (!Array.isArray(book.bids) || !Array.isArray(book.asks)) {
    throw new TypeError("Invalid depth book levels");
  }
  if (book.bids.length === 0 || book.asks.length === 0) return null;
  const bestBid = book.bids[0];
  const bestAsk = book.asks[0];
  if (!Array.isArray(bestBid) || bestBid.length < 2 || !Array.isArray(bestAsk) || bestAsk.length < 2) {
    throw new TypeError("Invalid best bid/ask levels");
  }
  const bidPrice = decimal(bestBid[0], "best bid price", { positive: true });
  const bidQuantity = decimal(bestBid[1], "best bid quantity", { positive: true });
  const askPrice = decimal(bestAsk[0], "best ask price", { positive: true });
  const askQuantity = decimal(bestAsk[1], "best ask quantity", { positive: true });
  // Refuse to label a non-best first level as top-of-book when a caller
  // supplies an unsorted book. The depth engine normally sorts these levels,
  // but this guard protects every downstream consumer of the helper.
  if (book.bids.length > 1) {
    const secondBid = book.bids[1];
    if (!Array.isArray(secondBid) || secondBid.length < 2 ||
        compareDecimalStrings(bidPrice, decimal(secondBid[0], "second bid price", { positive: true })) <= 0) {
      throw new TypeError("Depth bids are not sorted best-first");
    }
  }
  if (book.asks.length > 1) {
    const secondAsk = book.asks[1];
    if (!Array.isArray(secondAsk) || secondAsk.length < 2 ||
        compareDecimalStrings(askPrice, decimal(secondAsk[0], "second ask price", { positive: true })) >= 0) {
      throw new TypeError("Depth asks are not sorted best-first");
    }
  }
  if (compareDecimalStrings(bidPrice, askPrice) >= 0) return null;
  return Object.freeze({
    status: "ready", symbol: book.symbol, updateId,
    bidPrice, bidQuantity, askPrice, askQuantity,
    spread: subtractDecimalStrings(askPrice, bidPrice),
  });
}

function validateDepthEvent(event, expectedSymbol) {
  object(event, "depth event");
  if (event.type !== "depth_update" || event.provider !== "binance_spot" ||
      event.symbol !== expectedSymbol || !Number.isSafeInteger(event.firstUpdateId) ||
      !Number.isSafeInteger(event.finalUpdateId) || event.firstUpdateId < 0 ||
      event.finalUpdateId < event.firstUpdateId ||
      !Number.isSafeInteger(event.eventTimeMs) || event.eventTimeMs < 1_000_000_000_000 ||
      event.eventTimeMs > 9_999_999_999_999) {
    throw new TypeError("Invalid Binance Spot depth event");
  }
  // The exported book engine is also called directly by internal consumers and
  // tests; do not assume every event passed through parseBinanceSpotMessage.
  // Validate both sides before mutating a copied book so malformed levels cannot
  // poison sorting, best-bid/ask calculations, or downstream order-flow metrics.
  levels(event.bids, "depth bids");
  levels(event.asks, "depth asks");
}

/**
 * Converts one parsed Binance Spot frame into the exact private-ingest envelope.
 * The caller must POST this envelope to the authenticated internal Spot ingest route;
 * this helper performs no network access and never enables a provider or server control.
 */
export function createBinanceSpotIngestEnvelope(input, { allowedSymbols, identity, maxBytes } = {}) {
  const parsed = parseBinanceSpotMessage(input, { allowedSymbols, maxBytes });
  const normalized = normalizeSpotInstrumentIdentity(identity, { allowedSymbols });
  const boundEvent = bindSpotMarketEventToInstrument(parsed, normalized, { allowedSymbols });
  return Object.freeze({ identity: normalized, event: boundEvent });
}
