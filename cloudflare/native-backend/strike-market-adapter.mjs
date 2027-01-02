import {
  decodeProviderFrame, providerDecimal, providerUint, providerTimestampMs,
  providerSymbol, freezeProviderEvent, assertExpectedSymbol,
} from "./provider-adapter-primitives.mjs";

// Official Strike Perpetuals public market-data endpoints. This adapter is
// deliberately L2 + executed trades; the documented API does not expose MBO.
export const STRIKE_MARKET_WS_URL = "wss://api.strikefinance.org/ws/price";
export const STRIKE_DEPTH_SNAPSHOT_URL = "https://api.strikefinance.org/price/v2/depth";
export const STRIKE_TRADES_REST_URL = "https://api.strikefinance.org/price/v2/trades";

const STRIKE_UINT64_FIELDS = /("(?:U|u|pu|lastUpdateId|t|seq)"\\s*:\\s*)(\\d+)(?=\\s*[,}])/g;
const STRIKE_REST_UINT64_FIELDS = /("(?:id|seq)"\\s*:\\s*)(\\d+)(?=\\s*[,}])/g;

function decodeStrikeRestTrades(input) {
  let raw = input;
  if (raw instanceof Uint8Array) raw = new TextDecoder().decode(raw);
  else if (raw instanceof ArrayBuffer) raw = new TextDecoder().decode(new Uint8Array(raw));
  if (typeof raw === "string") {
    if (new TextEncoder().encode(raw).byteLength > 1_048_576) {
      throw new TypeError("Strike REST trades response exceeds byte limit");
    }
    try {
      raw = JSON.parse(raw.replace(STRIKE_REST_UINT64_FIELDS,
        (_match, prefix, digits) => prefix + '"' + digits + '"'));
    } catch {
      throw new TypeError("Invalid Strike REST trades JSON");
    }
  }
  return raw;
}

function decodeStrikeJsonFrame(input, label) {
  let raw = input;
  if (raw instanceof Uint8Array) raw = new TextDecoder().decode(raw);
  else if (raw instanceof ArrayBuffer) raw = new TextDecoder().decode(new Uint8Array(raw));
  if (typeof raw === "string") {
    // JSON.parse would round uint64 JSON numbers above Number.MAX_SAFE_INTEGER.
    // Quote only documented integer identity/sequence fields before parsing.
    raw = raw.replace(STRIKE_UINT64_FIELDS, (_match, prefix, digits) => prefix + '"' + digits + '"');
  }
  return decodeProviderFrame(raw, label);
}

export function createStrikeSubscribeMessages(symbol) {
  const safeSymbol = providerSymbol(symbol, "Strike subscription symbol");
  return Object.freeze([
    Object.freeze({ method: "subscribe", channel: "depth", symbol: safeSymbol, id: 1 }),
    Object.freeze({ method: "subscribe", channel: "trade", symbol: safeSymbol, id: 2 }),
  ]);
}

export function createStrikeDepthSnapshotUrl(symbol, limit = 1000) {
  const safeSymbol = providerSymbol(symbol, "Strike snapshot symbol");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 5000) {
    throw new TypeError("Invalid Strike depth snapshot limit");
  }
  const url = new URL(STRIKE_DEPTH_SNAPSHOT_URL);
  url.searchParams.set("symbol", safeSymbol);
  url.searchParams.set("limit", String(limit));
  return url.toString();
}

export function createStrikeTradesUrl(symbol, fromSeq, limit = 1000) {
  const safeSymbol = providerSymbol(symbol, "Strike trades symbol");
  const safeSequence = providerUint(fromSeq, "Strike trades fromSeq");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw new TypeError("Invalid Strike trades backfill limit");
  }
  const url = new URL(STRIKE_TRADES_REST_URL);
  url.searchParams.set("symbol", safeSymbol);
  url.searchParams.set("fromSeq", safeSequence);
  url.searchParams.set("limit", String(limit));
  return url.toString();
}

export function parseStrikeRestTrades(input, { symbol, marketType = "unknown" }) {
  const rows = decodeStrikeRestTrades(input);
  if (!Array.isArray(rows) || rows.length > 1000) {
    throw new TypeError("Invalid Strike REST trades response");
  }
  const expected = providerSymbol(symbol, "expected Strike trades symbol");
  const events = rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new TypeError("Invalid Strike REST trade row");
    }
    if (row.isBuyerMaker !== true && row.isBuyerMaker !== false) {
      throw new TypeError("Invalid Strike REST trade maker-side flag");
    }
    const orderType = row.order_type;
    if (!["fill", "liquidation", "adl"].includes(orderType)) {
      throw new TypeError("Invalid Strike REST trade order type");
    }
    const takerSide = row.isBuyerMaker ? "sell" : "buy";
    return freezeProviderEvent({
      type: "trade",
      provider: "strike_finance",
      venue: "strike_finance",
      marketType,
      symbol: expected,
      tradeId: providerUint(row.id, "Strike REST trade id"),
      sequence: providerUint(row.seq, "Strike REST trade sequence"),
      price: providerDecimal(row.price, "Strike REST trade price", { positive: true }),
      quantity: providerDecimal(row.qty, "Strike REST trade quantity", { positive: true }),
      takerSide,
      aggressorSide: takerSide,
      buyerIsMaker: row.isBuyerMaker,
      orderType,
      eventTimeMs: providerTimestampMs(row.time, "Strike REST trade time"),
      publishedAtMs: null,
      executionClassification: orderType === "adl" ? "off_book_adl" :
        orderType === "liquidation" ? "on_book_liquidation" : "ordinary_fill",
    });
  });
  const sequences = new Set(events.map(event => event.sequence));
  if (sequences.size !== events.length) throw new TypeError("Duplicate Strike REST trade sequence");
  return Object.freeze(events);
}

function parseLevels(value, label, { nullable = false } = {}) {
  if (value === null && nullable) return null;
  if (!Array.isArray(value) || value.length > 100_000) {
    throw new TypeError("Invalid Strike " + label);
  }
  return value.map(level => {
    if (!Array.isArray(level) || level.length !== 2) {
      throw new TypeError("Invalid Strike " + label + " level");
    }
    return Object.freeze({
      price: providerDecimal(level[0], "Strike " + label + " price", { positive: true }),
      quantity: providerDecimal(level[1], "Strike " + label + " quantity"),
    });
  });
}

export function parseStrikeDepthSnapshot(input, { symbol, marketType = "unknown" }) {
  const snapshot = decodeStrikeJsonFrame(input, "Strike depth snapshot");
  if (snapshot.symbol !== undefined) {
    const actual = providerSymbol(snapshot.symbol, "Strike snapshot symbol");
    assertExpectedSymbol(actual, symbol, "Strike");
  }
  const sequence = providerUint(snapshot.lastUpdateId, "Strike snapshot lastUpdateId");
  return freezeProviderEvent({
    type: "book_snapshot",
    provider: "strike_finance",
    venue: "strike_finance",
    marketType,
    symbol: providerSymbol(symbol, "expected Strike symbol"),
    sequence,
    eventTimeMs: snapshot.T === undefined ? null : providerTimestampMs(snapshot.T, "Strike snapshot transaction time"),
    bids: parseLevels(snapshot.bids, "snapshot bids"),
    asks: parseLevels(snapshot.asks, "snapshot asks"),
    granularity: "aggregated_price_level",
    orderGranularity: "aggregated",
  });
}

function parseDepthUpdate(frame, { symbol, marketType }) {
  const actual = providerSymbol(frame.s, "Strike depth symbol");
  assertExpectedSymbol(actual, symbol, "Strike");
  const firstSequence = providerUint(frame.U, "Strike depth first update id");
  const sequence = providerUint(frame.u, "Strike depth final update id");
  const previousSequence = providerUint(frame.pu, "Strike depth previous update id");
  if (BigInt(firstSequence) > BigInt(sequence) || BigInt(previousSequence) > BigInt(sequence)) {
    throw new TypeError("Invalid Strike depth sequence range");
  }
  return freezeProviderEvent({
    type: "book_delta",
    provider: "strike_finance",
    venue: "strike_finance",
    marketType,
    symbol: actual,
    firstSequence,
    sequence,
    beginSequence: previousSequence,
    previousSequence,
    eventTimeMs: providerTimestampMs(frame.T, "Strike depth transaction time"),
    publishedAtMs: providerTimestampMs(frame.E, "Strike depth publication time"),
    bids: parseLevels(frame.b, "bid updates", { nullable: true }),
    asks: parseLevels(frame.a, "ask updates", { nullable: true }),
    granularity: "aggregated_price_level",
    orderGranularity: "aggregated",
  });
}

function parseTrade(frame, { symbol, marketType }) {
  const actual = providerSymbol(frame.s, "Strike trade symbol");
  assertExpectedSymbol(actual, symbol, "Strike");
  if (typeof frame.m !== "boolean") throw new TypeError("Invalid Strike trade maker-side flag");
  const orderType = frame.order_type ?? "fill";
  if (!["fill", "liquidation", "adl"].includes(orderType)) {
    throw new TypeError("Invalid Strike trade order type");
  }
  return freezeProviderEvent({
    type: "trade",
    provider: "strike_finance",
    venue: "strike_finance",
    marketType,
    symbol: actual,
    tradeId: providerUint(frame.t, "Strike trade id"),
    sequence: providerUint(frame.seq, "Strike per-symbol trade sequence"),
    price: providerDecimal(frame.p, "Strike trade price", { positive: true }),
    quantity: providerDecimal(frame.q, "Strike trade quantity", { positive: true }),
    aggressorSide: frame.m ? "sell" : "buy",
    takerSide: frame.m ? "sell" : "buy",
    buyerIsMaker: frame.m,
    orderType,
    eventTimeMs: providerTimestampMs(frame.T, "Strike trade time"),
    publishedAtMs: providerTimestampMs(frame.E, "Strike trade publication time"),
    executionClassification: orderType === "adl" ? "off_book_adl" :
      orderType === "liquidation" ? "on_book_liquidation" : "ordinary_fill",
  });
}

function decodeStrikeMarketFrames(input) {
  let raw = input;
  if (raw instanceof Uint8Array) {
    if (raw.byteLength > 262_144) throw new TypeError("Strike market frame exceeds byte limit");
    raw = new TextDecoder().decode(raw);
  } else if (raw instanceof ArrayBuffer) {
    if (raw.byteLength > 262_144) throw new TypeError("Strike market frame exceeds byte limit");
    raw = new TextDecoder().decode(new Uint8Array(raw));
  }
  if (typeof raw === "string") {
    if (new TextEncoder().encode(raw).byteLength > 262_144) {
      throw new TypeError("Strike market frame exceeds byte limit");
    }
    const lines = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length === 0) throw new TypeError("Empty Strike market frame");
    return lines.map(line => decodeStrikeJsonFrame(line, "Strike market WebSocket"));
  }
  return [decodeStrikeJsonFrame(raw, "Strike market WebSocket")];
}

export function parseStrikeMarketFrame(input, { symbol, marketType = "unknown" }) {
  const frames = decodeStrikeMarketFrames(input);
  const events = [];
  for (const frame of frames) {
    if (frame.result === null && Number.isSafeInteger(frame.id)) continue;
    if (frame.e === "error" || frame.error) {
      throw new Error("Strike market subscription error");
    }
    if (frame.e === "depthUpdate") {
      events.push(parseDepthUpdate(frame, { symbol, marketType }));
      continue;
    }
    if (frame.e === "trade") {
      events.push(parseTrade(frame, { symbol, marketType }));
      continue;
    }
    if (frame.method === "pong" || frame.method === "ping") continue;
    throw new TypeError("Unsupported Strike market frame");
  }
  return events;
}
