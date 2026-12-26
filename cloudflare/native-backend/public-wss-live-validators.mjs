function isDecimalString(value) {
  return typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value);
}

function compareDecimalStrings(left, right) {
  const [leftWhole, leftFraction = ""] = left.split(".");
  const [rightWhole, rightFraction = ""] = right.split(".");
  const scale = Math.max(leftFraction.length, rightFraction.length);
  const a = BigInt(leftWhole + leftFraction.padEnd(scale, "0"));
  const b = BigInt(rightWhole + rightFraction.padEnd(scale, "0"));
  return a < b ? -1 : a > b ? 1 : 0;
}

function isPositiveDecimalString(value) {
  return isDecimalString(value) && /[1-9]/.test(value);
}

export function isValidBinanceSpotKline(event, symbol) {
  if (!event || event.type !== "kline" || event.provider !== "binance_spot" ||
      event.symbol !== symbol || event.interval !== "1m" ||
      !Number.isSafeInteger(event.openTimeMs) || event.openTimeMs < 0 ||
      !Number.isSafeInteger(event.closeTimeMs) ||
      event.openTimeMs % 60_000 !== 0 || event.closeTimeMs !== event.openTimeMs + 59_999 ||
      !Number.isSafeInteger(event.eventTimeMs) || event.eventTimeMs < event.openTimeMs ||
      !Number.isSafeInteger(event.receivedAtMs) || event.receivedAtMs < event.eventTimeMs ||
      !Number.isSafeInteger(event.tradeCount) || event.tradeCount < 0 ||
      !["open", "high", "low", "close"].every(key => isPositiveDecimalString(event[key])) ||
      !["baseVolume", "quoteVolume", "takerBuyBaseVolume", "takerBuyQuoteVolume"]
        .every(key => isDecimalString(event[key]))) {
    return false;
  }
  const { open, high, low, close } = event;
  return compareDecimalStrings(high, low) >= 0 &&
    compareDecimalStrings(high, open) >= 0 &&
    compareDecimalStrings(high, close) >= 0 &&
    compareDecimalStrings(low, open) <= 0 &&
    compareDecimalStrings(low, close) <= 0 &&
    compareDecimalStrings(event.takerBuyBaseVolume, event.baseVolume) <= 0 &&
    compareDecimalStrings(event.takerBuyQuoteVolume, event.quoteVolume) <= 0;
}

function validDepthQuote(quote) {
  return Boolean(quote && typeof quote === "object" && !Array.isArray(quote) &&
    typeof quote.id === "string" && /^[1-9]\d*$/.test(quote.id) &&
    (quote.side === "bid" || quote.side === "ask") &&
    isPositiveDecimalString(quote.price) && isPositiveDecimalString(quote.size));
}

const MAX_DEPTH_LEVELS = 20_000;
const MAX_DEPTH_DELTA_QUOTES = 5_000;

function validDepthSide(levels, side) {
  if (!Array.isArray(levels) || levels.length > MAX_DEPTH_LEVELS ||
      (side !== "bid" && side !== "ask")) return false;
  let previousPrice = null;
  for (const level of levels) {
    if (!Array.isArray(level) || level.length !== 3 ||
        !isPositiveDecimalString(level[0]) || !isPositiveDecimalString(level[1]) ||
        typeof level[2] !== "string" || !/^[1-9]\d*$/.test(level[2])) return false;
    if (previousPrice !== null) {
      const order = compareDecimalStrings(previousPrice, level[0]);
      if ((side === "bid" && order < 0) || (side === "ask" && order > 0)) return false;
    }
    previousPrice = level[0];
  }
  return true;
}

export function isValidCtraderDepthMessage(message, symbol, nowMs = Date.now()) {
  if (!message || message.provider !== "ctrader_open_api" || message.symbol !== symbol ||
      message.dataset !== "DEPTH" || message.marketType !== "broker-cfd" ||
      message.sequenceAvailable !== false || !message.event ||
      typeof message.event !== "object" || Array.isArray(message.event)) {
    return false;
  }
  const event = message.event;
  if (event.type !== "depth_delta" || event.provider !== "ctrader_open_api" ||
      event.symbol !== symbol || event.sequenceAvailable !== false ||
      !Number.isSafeInteger(event.receivedAtMs) || event.receivedAtMs < 0 ||
      !Number.isSafeInteger(nowMs) || nowMs < 0 ||
      !Array.isArray(event.newQuotes) || !Array.isArray(event.deletedQuotes) ||
      event.newQuotes.length > MAX_DEPTH_DELTA_QUOTES ||
      event.deletedQuotes.length > MAX_DEPTH_DELTA_QUOTES ||
      event.newQuotes.length + event.deletedQuotes.length === 0 ||
      !event.newQuotes.every(validDepthQuote) ||
      !event.deletedQuotes.every(id => typeof id === "string" && /^[1-9]\d*$/.test(id))) {
    return false;
  }
  const newQuoteIds = event.newQuotes.map(quote => quote.id);
  const deletedQuoteIds = event.deletedQuotes;
  if (new Set(newQuoteIds).size !== newQuoteIds.length ||
      new Set(deletedQuoteIds).size !== deletedQuoteIds.length) {
    return false;
  }
  const deletedIdSet = new Set(deletedQuoteIds);
  if (newQuoteIds.some(id => deletedIdSet.has(id))) {
    return false;
  }
  const depth = event.depth;
  if (!depth || typeof depth !== "object" || Array.isArray(depth) ||
      depth.snapshotComplete !== false || depth.sequenceAvailable !== false ||
      depth.integrity !== "provider_sequence_unavailable" ||
      !validDepthSide(depth.bids, "bid") || !validDepthSide(depth.asks, "ask")) {
    return false;
  }
  // Reconcile provider deltas with the resulting local book, not merely IDs
  // within the delta arrays. This prevents a stale or mismatched book being
  // accepted as current depth.
  const bookQuotes = new Map();
  for (const [side, levels] of [["bid", depth.bids], ["ask", depth.asks]]) {
    for (const [price, size, id] of levels) {
      if (bookQuotes.has(id)) return false;
      bookQuotes.set(id, { side, price, size });
    }
  }
  for (const quote of event.newQuotes) {
    const observed = bookQuotes.get(quote.id);
    if (!observed || observed.side !== quote.side ||
        observed.price !== quote.price || observed.size !== quote.size) return false;
  }
  if (deletedQuoteIds.some(id => bookQuotes.has(id))) return false;
  if (!Array.isArray(depth.quoteObservations) ||
      depth.quoteObservations.length > MAX_DEPTH_LEVELS ||
      depth.quoteObservations.length !== bookQuotes.size) return false;
  const observedIds = new Set();
  for (const observation of depth.quoteObservations) {
    if (!observation || typeof observation !== "object" || Array.isArray(observation) ||
        typeof observation.quoteId !== "string" || !/^[1-9]\d*$/.test(observation.quoteId) ||
        observedIds.has(observation.quoteId) ||
        (observation.side !== "bid" && observation.side !== "ask") ||
        !isPositiveDecimalString(observation.price) || !isPositiveDecimalString(observation.size) ||
        !Number.isSafeInteger(observation.observedAtMs) || observation.observedAtMs < 0 ||
        !Number.isSafeInteger(observation.observedAgeMs) ||
        observation.observedAgeMs !== Math.max(0, event.receivedAtMs - observation.observedAtMs) ||
        !Number.isSafeInteger(observation.lastUpdatedAtMs) ||
        observation.lastUpdatedAtMs < observation.observedAtMs ||
        observation.lastUpdatedAtMs > event.receivedAtMs ||
        !Number.isSafeInteger(observation.updateCount) || observation.updateCount < 1) return false;
    const quote = bookQuotes.get(observation.quoteId);
    if (!quote || quote.side !== observation.side || quote.price !== observation.price ||
        quote.size !== observation.size) return false;
    observedIds.add(observation.quoteId);
  }
  if (event.newQuotes.some(quote => !observedIds.has(quote.id))) return false;
  const ageMs = nowMs - event.receivedAtMs;
  return ageMs >= -5_000 && ageMs <= 15_000;
}
