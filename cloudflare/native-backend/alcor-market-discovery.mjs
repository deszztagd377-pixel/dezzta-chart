function counter(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value);
  if (!/^(0|[1-9][0-9]*)$/.test(text)) return null;
  return BigInt(text);
}

function active(value) {
  return value === false || value === 0 || value === "0";
}

export function selectAlcorDiagnosticMarket(markets) {
  if (!Array.isArray(markets)) throw new TypeError("Alcor market catalogue must be an array");
  const candidates = [];
  for (const market of markets) {
    if (!market || typeof market !== "object" || Array.isArray(market)) continue;
    const marketId = typeof market.id === "string" || typeof market.id === "number"
      ? String(market.id) : "";
    if (!/^[1-9][0-9]*$/.test(marketId) || !active(market.paused) ||
        !market.base || !market.quote || !active(market.base.paused) || !active(market.quote.paused)) continue;
    const base = typeof market.base.symbol === "string" ? market.base.symbol.trim().toUpperCase() : "";
    const quote = typeof market.quote.symbol === "string" ? market.quote.symbol.trim().toUpperCase() : "";
    if (!/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(base) ||
        !/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(quote) || base === quote) continue;
    const trades = counter(market.day?.trades);
    const quoteVolume = counter(market.day?.quote_volume) ?? 0n;
    if (trades === null || trades === 0n) continue;
    candidates.push({ marketId, symbol: base + "-" + quote, trades, quoteVolume });
  }
  // Compare trade counts only. Raw quote-volume units are not comparable across quote currencies.
  candidates.sort((a, b) => {
    if (a.trades !== b.trades) return a.trades > b.trades ? -1 : 1;
    return BigInt(a.marketId) < BigInt(b.marketId) ? -1 : 1;
  });
  const selected = candidates[0];
  if (!selected) throw new Error("Alcor catalogue has no active market with reported 24-hour trades");
  return Object.freeze({
    marketId: selected.marketId,
    symbol: selected.symbol,
    dayTrades: selected.trades.toString(),
    dayQuoteVolumeRaw: selected.quoteVolume.toString(),
  });
}
