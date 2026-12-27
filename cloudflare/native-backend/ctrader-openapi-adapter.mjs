// Read-only cTrader Open API JSON market-data parser.
// No sockets, OAuth, account tokens, order messages, persistence, or Cloudflare bindings.
// Official JSON envelope: clientMsgId, payloadType, payload.
// Only ProtoOASpotEvent (2131) and ProtoOADepthEvent (2155) are accepted.
const MAX_FRAME_BYTES = 256 * 1024;
const SPOT_EVENT = 2131;
const DEPTH_EVENT = 2155;
const MAX_BOOK_QUOTES = 20_000;

function asObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`Invalid ${label}`);
  }
  return value;
}
function asUnsigned(value, label, { allowZero = true } = {}) {
  const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== "string" || !/^(0|[1-9][0-9]*)$/.test(text)) {
    throw new TypeError(`Invalid ${label}`);
  }
  const result = BigInt(text);
  if ((!allowZero && result === 0n) || result > 18446744073709551615n) {
    throw new TypeError(`Invalid ${label}`);
  }
  return result;
}
function scaledInteger(value, scale, label, { allowZero = true } = {}) {
  const integer = asUnsigned(value, label, { allowZero });
  const divisor = 10n ** BigInt(scale);
  const whole = integer / divisor;
  const fraction = (integer % divisor).toString().padStart(scale, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}
function scaledPrice(value, digits, label) {
  const raw = asUnsigned(value, label, { allowZero: false });
  // cTrader transmits prices in 1/100000 units and documents rounding to
  // the instrument's digits. Use integer half-up rounding, never floats.
  const outputScale = Math.min(digits, 5);
  const divisor = 10n ** BigInt(5 - outputScale);
  const rounded = (raw + divisor / 2n) / divisor;
  return scaledInteger(rounded.toString(), outputScale, label, { allowZero: false });
}

function compareDecimalStrings(left, right) {
  const [leftWhole, leftFraction = ""] = left.split(".");
  const [rightWhole, rightFraction = ""] = right.split(".");
  const scale = Math.max(leftFraction.length, rightFraction.length);
  const leftValue = BigInt(leftWhole + leftFraction.padEnd(scale, "0"));
  const rightValue = BigInt(rightWhole + rightFraction.padEnd(scale, "0"));
  return leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0;
}
function resolveSymbol(symbolId, symbols) {
  const id = asUnsigned(symbolId, "symbolId", { allowZero: false }).toString();
  if (!(symbols instanceof Map) || !symbols.has(id)) {
    throw new TypeError("cTrader symbolId is not in the explicit broker symbol map");
  }
  const symbol = asObject(symbols.get(id), "symbol mapping");
  if (typeof symbol.symbolName !== "string" || !symbol.symbolName.trim() ||
      !Number.isInteger(symbol.digits) || symbol.digits < 0 || symbol.digits > 12) {
    throw new TypeError("Invalid cTrader broker symbol mapping");
  }
  return { symbolId: id, symbol: symbol.symbolName, digits: symbol.digits };
}
function validateAccountId(payload) {
  const accountId = asUnsigned(payload.ctidTraderAccountId, "cTrader account id", { allowZero: false });
  // cTrader account IDs are signed 64-bit values. Keep the parser aligned
  // with the live Worker readiness and adapter configuration boundaries.
  if (accountId > 9223372036854775807n) {
    throw new TypeError("Invalid cTrader account id");
  }
}
function parseEnvelope(input, maxBytes) {
  let text;
  if (typeof input === "string") text = input;
  else if (input instanceof Uint8Array) text = new TextDecoder("utf-8", { fatal: true }).decode(input);
  else throw new TypeError("cTrader frame must be JSON text or UTF-8 bytes");
  if (new TextEncoder().encode(text).byteLength > maxBytes) throw new TypeError("cTrader frame exceeds byte limit");
  const envelope = asObject(JSON.parse(text), "cTrader JSON envelope");
  if (!Number.isSafeInteger(envelope.payloadType) ||
      (envelope.payloadType !== SPOT_EVENT && envelope.payloadType !== DEPTH_EVENT)) {
    throw new TypeError("Unsupported cTrader payloadType; only read-only market-data events are accepted");
  }
  return { envelope, payload: asObject(envelope.payload, "cTrader payload") };
}

/**
 * Parse a cTrader Open API market-data event.
 * symbols is a Map keyed by broker-specific symbolId string, with {symbolName,digits}.
 * Spot/depth prices use cTrader's documented 1/100000 scale and are rounded
 * to symbol digits; depth sizes use the documented 1/100 units.
 */
export function parseCtraderMarketDataMessage(input, {
  symbols,
  maxBytes = MAX_FRAME_BYTES,
  receivedAtMs = Date.now(),
  receivedAtMonotonicMs,
} = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_FRAME_BYTES) {
    throw new TypeError("Invalid cTrader frame size limit");
  }
  if (!Number.isSafeInteger(receivedAtMs) || receivedAtMs < 0) {
    throw new TypeError("Invalid receive timestamp");
  }
  if (receivedAtMonotonicMs !== undefined &&
      (typeof receivedAtMonotonicMs !== "number" || !Number.isFinite(receivedAtMonotonicMs) || receivedAtMonotonicMs < 0)) {
    throw new TypeError("Invalid monotonic receive timestamp");
  }
  const { envelope, payload } = parseEnvelope(input, maxBytes);
  validateAccountId(payload);
  const accountId = asUnsigned(payload.ctidTraderAccountId, "cTrader account id", { allowZero: false }).toString();

  if (envelope.payloadType === SPOT_EVENT) {
    const identity = resolveSymbol(payload.symbolId, symbols);
    const bid = payload.bid === undefined ? null : scaledPrice(payload.bid, identity.digits, "spot bid");
    const ask = payload.ask === undefined ? null : scaledPrice(payload.ask, identity.digits, "spot ask");
    if (bid === null && ask === null) throw new TypeError("cTrader spot event contains neither bid nor ask");
    if (bid !== null && ask !== null && compareDecimalStrings(bid, ask) >= 0) {
      throw new TypeError("cTrader spot quote is crossed or locked");
    }
    if (payload.timestamp !== undefined) asUnsigned(payload.timestamp, "spot timestamp", {allowZero:false});
    return Object.freeze({
      type: "spot_quote",
      provider: "ctrader_open_api",
      ctidTraderAccountId: accountId,
      ...identity,
      bid,
      ask,
      eventTimeMs: payload.timestamp === undefined ? null : asUnsigned(payload.timestamp, "spot timestamp", {allowZero:false}).toString(),
      receivedAtMs,
    });
  }

  const identity = resolveSymbol(payload.symbolId, symbols);
  const rawNewQuotes = payload.newQuotes === undefined ? [] : payload.newQuotes;
  const rawDeletedQuotes = payload.deletedQuotes === undefined ? [] : payload.deletedQuotes;
  if (!Array.isArray(rawNewQuotes) || !Array.isArray(rawDeletedQuotes) ||
      rawNewQuotes.length > 5000 || rawDeletedQuotes.length > 5000) {
    throw new TypeError("Invalid cTrader depth delta arrays");
  }
  if (rawNewQuotes.length + rawDeletedQuotes.length === 0) {
    throw new TypeError("Empty cTrader depth delta contains no quote changes");
  }
  const newQuoteIds = new Set();
  const newQuotes = rawNewQuotes.map((raw, index) => {
    const quote = asObject(raw, `depth quote ${index}`);
    const id = asUnsigned(quote.id, "depth quote id", {allowZero:false}).toString();
    if (newQuoteIds.has(id)) throw new TypeError("Duplicate cTrader depth quote ID in newQuotes");
    newQuoteIds.add(id);
    const size = scaledInteger(quote.size, 2, "depth quote size", { allowZero: false });
    const hasBid = quote.bid !== undefined;
    const hasAsk = quote.ask !== undefined;
    if (hasBid === hasAsk) throw new TypeError("Depth quote must contain exactly one side: bid or ask");
    return Object.freeze({
      id,
      side: hasBid ? "bid" : "ask",
      price: scaledPrice(hasBid ? quote.bid : quote.ask, identity.digits, "depth quote price"),
      size,
    });
  });
  const deletedQuoteIds = new Set();
  const deletedQuotes = rawDeletedQuotes.map((id) => {
    const normalizedId = asUnsigned(id, "deleted depth quote id", {allowZero:false}).toString();
    if (deletedQuoteIds.has(normalizedId)) {
      throw new TypeError("Duplicate cTrader depth quote ID in deletedQuotes");
    }
    if (newQuoteIds.has(normalizedId)) {
      throw new TypeError("cTrader depth quote ID cannot be both added and deleted in one event");
    }
    deletedQuoteIds.add(normalizedId);
    return normalizedId;
  });
  return Object.freeze({
    type: "depth_delta",
    provider: "ctrader_open_api",
    ctidTraderAccountId: accountId,
    ...identity,
    newQuotes: Object.freeze(newQuotes),
    deletedQuotes: Object.freeze(deletedQuotes),
    receivedAtMs,
    ...(receivedAtMonotonicMs === undefined ? {} : { receivedAtMonotonicMs }),
    sequenceAvailable: false,
  });
}


function addDecimalStrings(left, right) {
  const [lw, lf = ""] = left.split(".");
  const [rw, rf = ""] = right.split(".");
  const scale = Math.max(lf.length, rf.length);
  const sum = BigInt(lw + lf.padEnd(scale, "0")) + BigInt(rw + rf.padEnd(scale, "0"));
  const digits = sum.toString().padStart(scale + 1, "0");
  const whole = scale ? digits.slice(0, -scale) : digits;
  const fraction = scale ? digits.slice(-scale).replace(/0+$/, "") : "";
  return fraction ? whole + "." + fraction : whole;
}

/**
 * Apply one real cTrader depth delta to the local read-only book.
 * The first observed event is NOT assumed to be a complete snapshot: callers
 * must keep snapshotComplete=false until their upstream contract proves one.
 */
export function applyCtraderDepthDelta(previous, event) {
  if (!event || event.type !== "depth_delta" || event.provider !== "ctrader_open_api" ||
      !Array.isArray(event.newQuotes) || !Array.isArray(event.deletedQuotes) ||
      typeof event.ctidTraderAccountId !== "string" ||
      typeof event.symbolId !== "string" || typeof event.symbol !== "string") {
    throw new TypeError("Invalid cTrader depth delta");
  }
  if (!Number.isSafeInteger(event.receivedAtMs) || event.receivedAtMs < 0) {
    throw new TypeError("Invalid cTrader depth receive timestamp");
  }
  if (event.receivedAtMonotonicMs !== undefined &&
      (typeof event.receivedAtMonotonicMs !== "number" ||
       !Number.isFinite(event.receivedAtMonotonicMs) || event.receivedAtMonotonicMs < 0)) {
    throw new TypeError("Invalid cTrader monotonic receive timestamp");
  }
  if (previous !== null && previous !== undefined &&
      (previous.provider !== "ctrader_open_api" ||
       previous.ctidTraderAccountId !== event.ctidTraderAccountId ||
       previous.symbolId !== event.symbolId || previous.symbol !== event.symbol)) {
    throw new TypeError("cTrader depth identity changed; reset the book before applying this event");
  }
  // ProtoOADepthEvent has no provider sequence number or event timestamp.
  // Wall-clock timestamps can move backwards after clock correction, so only
  // compare monotonic local receive times when both snapshots provide them.
  // This is not a provider sequence and cannot prove that no upstream event was lost.
  const previousMonotonicMs = previous?.receivedAtMonotonicMs;
  const eventMonotonicMs = event.receivedAtMonotonicMs;
  if (previous !== null && previous !== undefined &&
      ((previousMonotonicMs !== undefined) !== (eventMonotonicMs !== undefined))) {
    throw new TypeError("cTrader monotonic receive timestamp availability changed");
  }
  if (previousMonotonicMs !== undefined &&
      (!Number.isFinite(previousMonotonicMs) || !Number.isFinite(eventMonotonicMs) ||
       previousMonotonicMs < 0 || eventMonotonicMs < 0 || eventMonotonicMs < previousMonotonicMs)) {
    throw new TypeError("cTrader monotonic receive time moved backwards");
  }
  if (event.newQuotes.length > 5000 || event.deletedQuotes.length > 5000) {
    throw new TypeError("cTrader depth delta exceeds quote limit");
  }
  const validDecimal = value => typeof value === "string" && /^(0|[1-9][0-9]*)(\.[0-9]*[1-9])?$/.test(value);
  const quotes = new Map();
  const previousQuotes = previous?.quotes ?? [];
  if (!Array.isArray(previousQuotes) || previousQuotes.length > MAX_BOOK_QUOTES) {
    throw new TypeError("Invalid previous cTrader depth book");
  }
  for (const quote of previousQuotes) {
    if (!quote || typeof quote.id !== "string" || !/^[1-9][0-9]*$/.test(quote.id) ||
        (quote.side !== "bid" && quote.side !== "ask") ||
        !validDecimal(quote.price) || !validDecimal(quote.size) || quote.size === "0" || quotes.has(quote.id)) {
      throw new TypeError("Invalid or duplicate quote in previous cTrader depth book");
    }
    quotes.set(quote.id, quote);
  }
  const eventNewIds = new Set(event.newQuotes.map(quote => quote?.id));
  const deletedIds = new Set();
  for (const id of event.deletedQuotes) {
    if (typeof id !== "string" || !/^[1-9][0-9]*$/.test(id) || deletedIds.has(id)) {
      throw new TypeError("Invalid or duplicate cTrader deleted quote ID");
    }
    if (eventNewIds.has(id)) {
      throw new TypeError("cTrader depth quote ID cannot be both added and deleted in one event");
    }
    deletedIds.add(id);
    if (!quotes.has(id)) {
      throw new TypeError("cTrader depth delete references an unknown quote ID");
    }
    quotes.delete(id);
  }
  const newIds = new Set();
  for (const quote of event.newQuotes) {
    if (!quote || typeof quote.id !== "string" || !/^[1-9][0-9]*$/.test(quote.id) ||
        newIds.has(quote.id) || (quote.side !== "bid" && quote.side !== "ask") ||
        !validDecimal(quote.price) || !validDecimal(quote.size) || quote.size === "0") {
      throw new TypeError("Invalid or duplicate normalized cTrader depth quote");
    }
    newIds.add(quote.id);
    const previousQuote = quotes.get(quote.id);
    if (previousQuote && previousQuote.side !== quote.side) {
      throw new TypeError("cTrader depth quote side changed without a preceding delete");
    }
    quotes.set(quote.id, Object.freeze({ ...quote }));
  }
  // Bound retained broker quote IDs so a malformed or unexpectedly long
  // delta stream cannot grow the in-memory book without limit.
  if (quotes.size > MAX_BOOK_QUOTES) {
    throw new TypeError("cTrader depth book exceeds retained quote limit");
  }
  const ordered = [...quotes.values()].sort((a, b) => {
    if (a.side !== b.side) return a.side === "bid" ? -1 : 1;
    const priceOrder = compareDecimalStrings(a.price, b.price);
    return a.side === "bid" ? -priceOrder : priceOrder;
  });
  const aggregate = side => {
    const levels = new Map();
    for (const quote of ordered) {
      if (quote.side !== side) continue;
      levels.set(quote.price, addDecimalStrings(levels.get(quote.price) || "0", quote.size));
    }
    return [...levels.entries()].map(([price, size]) => Object.freeze({ price, size }));
  };
  return Object.freeze({
    provider: "ctrader_open_api",
    ctidTraderAccountId: event.ctidTraderAccountId,
    symbolId: event.symbolId,
    symbol: event.symbol,
    quotes: Object.freeze(ordered.map(quote => Object.freeze({ ...quote }))),
    bids: Object.freeze(aggregate("bid")),
    asks: Object.freeze(aggregate("ask")),
    bookStatus: "delta_accumulating",
    snapshotComplete: false,
    receivedAtMs: event.receivedAtMs,
    ...(eventMonotonicMs === undefined ? {} : { receivedAtMonotonicMs: eventMonotonicMs }),
  });
}
