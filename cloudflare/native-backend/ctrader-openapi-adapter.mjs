// Read-only cTrader Open API JSON market-data parser.
// No sockets, OAuth, account tokens, order messages, persistence, or Cloudflare bindings.
// Official JSON envelope: clientMsgId, payloadType, payload.
// Only ProtoOASpotEvent (2131) and ProtoOADepthEvent (2155) are accepted.
const MAX_FRAME_BYTES = 256 * 1024;
const SPOT_EVENT = 2131;
const DEPTH_EVENT = 2155;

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
 * Prices use cTrader's documented 1/100000 scale; depth sizes use 1/100 units.
 */
export function parseCtraderMarketDataMessage(input, {
  symbols,
  maxBytes = MAX_FRAME_BYTES,
  receivedAtMs = Date.now(),
} = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_FRAME_BYTES) {
    throw new TypeError("Invalid cTrader frame size limit");
  }
  if (!Number.isSafeInteger(receivedAtMs) || receivedAtMs < 0) {
    throw new TypeError("Invalid receive timestamp");
  }
  const { envelope, payload } = parseEnvelope(input, maxBytes);
  if (envelope.payloadType === SPOT_EVENT) {
    const identity = resolveSymbol(payload.symbolId, symbols);
    const bid = payload.bid === undefined ? null : scaledInteger(payload.bid, 5, "spot bid", {allowZero:false});
    const ask = payload.ask === undefined ? null : scaledInteger(payload.ask, 5, "spot ask", {allowZero:false});
    if (bid === null && ask === null) throw new TypeError("cTrader spot event contains neither bid nor ask");
    if (payload.timestamp !== undefined) asUnsigned(payload.timestamp, "spot timestamp", {allowZero:false});
    return Object.freeze({
      type: "spot_quote",
      provider: "ctrader_open_api",
      ...identity,
      bid,
      ask,
      eventTimeMs: payload.timestamp === undefined ? null : asUnsigned(payload.timestamp, "spot timestamp", {allowZero:false}).toString(),
      receivedAtMs,
    });
  }

  const identity = resolveSymbol(payload.symbolId, symbols);
  if (!Array.isArray(payload.newQuotes) || !Array.isArray(payload.deletedQuotes) ||
      payload.newQuotes.length > 5000 || payload.deletedQuotes.length > 5000) {
    throw new TypeError("Invalid cTrader depth delta arrays");
  }
  const newQuotes = payload.newQuotes.map((raw, index) => {
    const quote = asObject(raw, `depth quote ${index}`);
    const id = asUnsigned(quote.id, "depth quote id", {allowZero:false}).toString();
    const size = scaledInteger(quote.size, 2, "depth quote size");
    const hasBid = quote.bid !== undefined;
    const hasAsk = quote.ask !== undefined;
    if (hasBid === hasAsk) throw new TypeError("Depth quote must contain exactly one side: bid or ask");
    return Object.freeze({
      id,
      side: hasBid ? "bid" : "ask",
      price: scaledInteger(hasBid ? quote.bid : quote.ask, 5, "depth quote price", {allowZero:false}),
      size,
    });
  });
  const deletedQuotes = payload.deletedQuotes.map((id) =>
    asUnsigned(id, "deleted depth quote id", {allowZero:false}).toString()
  );
  return Object.freeze({
    type: "depth_delta",
    provider: "ctrader_open_api",
    ...identity,
    newQuotes: Object.freeze(newQuotes),
    deletedQuotes: Object.freeze(deletedQuotes),
    receivedAtMs,
    sequenceAvailable: false,
  });
}
