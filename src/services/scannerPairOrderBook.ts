/**
 * Validated, descriptive order-book snapshot analytics for Scanner Pair.
 * This module never predicts price direction or emits trading instructions.
 */

export interface OrderBookLevel {
  price: number;
  size: number;
  /** First consecutive snapshot timestamp at which this aggregate price level was observed. */
  observedSinceMs?: number;
}

export interface OrderBookFeedIntegrity {
  upstreamSessionId: string;
  sequenceGaps: number;
  duplicateOrReplayFrames: number;
  outOfOrderFrames: number;
  ingestAgeMs: number | null;
  receivedAtMs: number;
}

export interface OrderBookSnapshot {
  canonicalInstrumentId: string;
  symbol: string;
  sourceId: string;
  venue: string;
  sequence: number;
  timestampMs: number;
  feedIntegrity?: OrderBookFeedIntegrity | null;
  bids: readonly OrderBookLevel[];
  asks: readonly OrderBookLevel[];
}

export interface OrderBookValidationOptions {
  nowMs: number;
  maxSnapshotAgeMs: number;
  maxFutureSkewMs: number;
  maxLevelsPerSide: number;
}

export interface OrderBookDepthBand {
  distancePct: number;
  bidDepth: number;
  askDepth: number;
  imbalance: number | null;
}
export interface OrderBookVisibleLevel {
  price: number;
  size: number;
  quoteNotional: number;
  distancePct: number | null;
  observedDurationMs: number | null;
}
export interface OrderBookLargeVisibleLevel extends OrderBookVisibleLevel {
  side: "bid" | "ask";
  threshold: ">=1M quote" | ">=500k quote";
}

export type OrderBookExclusionReason =
  | 'invalid_identity'
  | 'invalid_symbol'
  | 'invalid_source'
  | 'invalid_sequence'
  | 'invalid_timestamp'
  | 'invalid_options'
  | 'stale_snapshot'
  | 'future_snapshot'
  | 'invalid_levels'
  | 'crossed_book'
  | 'empty_book'
  | 'numeric_overflow'
  | 'invalid_feed_integrity';

export type OrderBookAnalysis =
  | { ok: false; reason: OrderBookExclusionReason }
  | {
      ok: true;
      canonicalInstrumentId: string;
      symbol: string;
      sourceId: string;
      venue: string;
      sequence: number;
      timestampMs: number;
      bidDepth: number;
      askDepth: number;
      totalDepth: number;
      spread: number | null;
      spreadBps: number | null;
      depthImbalance: number | null;
      bidTopLevelConcentration: number;
      askTopLevelConcentration: number;
      depthBands: readonly OrderBookDepthBand[] | null;
      maxBidLevelPresenceMs: number | null;
      maxAskLevelPresenceMs: number | null;
      bidLevelsUsed: number;
      askLevelsUsed: number;
      largestBidLevel: OrderBookVisibleLevel | null;
      largestAskLevel: OrderBookVisibleLevel | null;
      largeVisibleLevels: readonly OrderBookLargeVisibleLevel[];
    };

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_SAFE_LEVELS = 1_000;
const LARGE_LEVEL_THRESHOLD_QUOTE = 500_000;

function invalid(reason: OrderBookExclusionReason): OrderBookAnalysis {
  return { ok: false, reason };
}

function validText(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 &&
    value.trim().length <= maximum && !/[\u0000-\u001f\u007f]/.test(value);
}

function validateSide(
  levels: readonly OrderBookLevel[],
  side: 'bid' | 'ask',
  maximum: number,
): boolean {
  if (!Array.isArray(levels) || levels.length > maximum) return false;
  let previousPrice = side === 'bid' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  for (const level of levels) {
    if (!level || !Number.isFinite(level.price) || level.price <= 0 ||
        !Number.isFinite(level.size) || level.size <= 0) return false;
    if (side === 'bid' ? level.price >= previousPrice : level.price <= previousPrice) return false;
    previousPrice = level.price;
  }
  return true;
}

function validFeedIntegrity(value: unknown, expectedReceivedAtMs: number): value is OrderBookFeedIntegrity {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const integrity = value as Record<string, unknown>;
  return typeof integrity.upstreamSessionId === 'string' &&
    integrity.upstreamSessionId.trim().length > 0 && integrity.upstreamSessionId.length <= 128 &&
    !/[\u0000-\u001f\u007f]/.test(integrity.upstreamSessionId) &&
    Number.isSafeInteger(integrity.sequenceGaps) && Number(integrity.sequenceGaps) >= 0 &&
    Number.isSafeInteger(integrity.duplicateOrReplayFrames) && Number(integrity.duplicateOrReplayFrames) >= 0 &&
    Number.isSafeInteger(integrity.outOfOrderFrames) && Number(integrity.outOfOrderFrames) >= 0 &&
    Number.isSafeInteger(integrity.receivedAtMs) && Number(integrity.receivedAtMs) === expectedReceivedAtMs &&
    (integrity.ingestAgeMs === null ||
      (Number.isSafeInteger(integrity.ingestAgeMs) && Number(integrity.ingestAgeMs) >= 0));
}

function sumDepth(levels: readonly OrderBookLevel[]): number {
  let total = 0;
  for (const level of levels) total += level.size;
  return total;
}

/**
 * Validates source/venue/sequence/time identity and computes bounded visible-book
 * metrics. Depth is the sum of displayed size across supplied levels; it is not currency notional.
 */
export function analyzeOrderBookSnapshot(
  snapshot: OrderBookSnapshot,
  options: OrderBookValidationOptions,
): OrderBookAnalysis {
  if (!snapshot || typeof snapshot !== 'object' ||
      typeof snapshot.canonicalInstrumentId !== 'string' ||
      !CANONICAL_UUID.test(snapshot.canonicalInstrumentId)) return invalid('invalid_identity');
  if (!validText(snapshot.symbol, 64)) return invalid('invalid_symbol');
  if (!validText(snapshot.sourceId, 64) || !validText(snapshot.venue, 64)) return invalid('invalid_source');
  if (!Number.isSafeInteger(snapshot.sequence) || snapshot.sequence < 0) return invalid('invalid_sequence');
  if (!Number.isSafeInteger(snapshot.timestampMs) || snapshot.timestampMs <= 0) return invalid('invalid_timestamp');
  if (!options || !Number.isSafeInteger(options.nowMs) || options.nowMs <= 0 ||
      !Number.isFinite(options.maxSnapshotAgeMs) || options.maxSnapshotAgeMs < 0 ||
      !Number.isFinite(options.maxFutureSkewMs) || options.maxFutureSkewMs < 0 ||
      !Number.isSafeInteger(options.maxLevelsPerSide) || options.maxLevelsPerSide < 1 ||
      options.maxLevelsPerSide > MAX_SAFE_LEVELS) return invalid('invalid_options');
  if (snapshot.timestampMs - options.nowMs > options.maxFutureSkewMs) return invalid('future_snapshot');
  if (options.nowMs - snapshot.timestampMs > options.maxSnapshotAgeMs) return invalid('stale_snapshot');
  if (snapshot.feedIntegrity !== undefined && snapshot.feedIntegrity !== null &&
      !validFeedIntegrity(snapshot.feedIntegrity, snapshot.timestampMs)) return invalid('invalid_feed_integrity');
  if (!validateSide(snapshot.bids, 'bid', options.maxLevelsPerSide) ||
      !validateSide(snapshot.asks, 'ask', options.maxLevelsPerSide)) return invalid('invalid_levels');
  if (snapshot.bids.length === 0 && snapshot.asks.length === 0) return invalid('empty_book');

  const bestBid = snapshot.bids[0]?.price;
  const bestAsk = snapshot.asks[0]?.price;
  if (bestBid !== undefined && bestAsk !== undefined && bestBid >= bestAsk) {
    return invalid('crossed_book');
  }

  const bidDepth = sumDepth(snapshot.bids);
  const askDepth = sumDepth(snapshot.asks);
  const totalDepth = bidDepth + askDepth;
  if (![bidDepth, askDepth, totalDepth].every(Number.isFinite) || totalDepth <= 0) return invalid('numeric_overflow');

  const spread = bestBid === undefined || bestAsk === undefined ? null : bestAsk - bestBid;
  // Halving before addition avoids overflow when both valid prices are near MAX_VALUE.
  const mid = bestBid === undefined || bestAsk === undefined ? null : bestBid / 2 + bestAsk / 2;
  const spreadBps = spread === null || mid === null || !Number.isFinite(mid) || mid <= 0
    ? null : (spread / mid) * 10_000;
  const depthImbalance = bidDepth === 0 || askDepth === 0 ? null : (bidDepth - askDepth) / totalDepth;
  const depthBands: OrderBookDepthBand[] | null = mid === null || !Number.isFinite(mid) || mid <= 0
    ? null
    : [0.5, 1, 2, 5, 10].map(distancePct => {
        const bidBandDepth = sumDepth(snapshot.bids.filter(level =>
          ((mid - level.price) / mid) * 100 <= distancePct,
        ));
        const askBandDepth = sumDepth(snapshot.asks.filter(level =>
          ((level.price - mid) / mid) * 100 <= distancePct,
        ));
        const bandTotal = bidBandDepth + askBandDepth;
        return {
          distancePct,
          bidDepth: bidBandDepth,
          askDepth: askBandDepth,
          imbalance: bidBandDepth > 0 && askBandDepth > 0 ? (bidBandDepth - askBandDepth) / bandTotal : null,
        };
      });
  const bidTopLevelConcentration = bidDepth === 0 ? 0 : (snapshot.bids[0]?.size ?? 0) / bidDepth;
  const askTopLevelConcentration = askDepth === 0 ? 0 : (snapshot.asks[0]?.size ?? 0) / askDepth;
  const maxObservedPresence = (levels: readonly OrderBookLevel[]): number | null => {
    if (!levels.length || levels.some(level =>
      !Number.isSafeInteger(level.observedSinceMs) ||
      (level.observedSinceMs as number) < 0 ||
      (level.observedSinceMs as number) > snapshot.timestampMs,
    )) return null;
    return Math.max(...levels.map(level => snapshot.timestampMs - (level.observedSinceMs as number)));
  };
  const maxBidLevelPresenceMs = maxObservedPresence(snapshot.bids);
  const maxAskLevelPresenceMs = maxObservedPresence(snapshot.asks);
  const visibleLevel = (
    level: OrderBookLevel,
    side: "bid" | "ask",
  ): OrderBookVisibleLevel => ({
    price: level.price,
    size: level.size,
    quoteNotional: level.price * level.size,
    distancePct: mid === null
      ? null
      : side === "bid"
        ? ((mid - level.price) / mid) * 100
        : ((level.price - mid) / mid) * 100,
    observedDurationMs: Number.isSafeInteger(level.observedSinceMs) &&
      (level.observedSinceMs as number) >= 0 &&
      (level.observedSinceMs as number) <= snapshot.timestampMs
      ? snapshot.timestampMs - (level.observedSinceMs as number)
      : null,
  });
  const largestVisibleLevel = (
    levels: readonly OrderBookLevel[],
    side: "bid" | "ask",
  ): OrderBookVisibleLevel | null => {
    if (!levels.length) return null;
    let selected = levels[0];
    let selectedNotional = selected.price * selected.size;
    for (const level of levels.slice(1)) {
      const notional = level.price * level.size;
      if (notional > selectedNotional) {
        selected = level;
        selectedNotional = notional;
      }
    }
    return visibleLevel(selected, side);
  };
  const allLevelNotionals = [...snapshot.bids, ...snapshot.asks].map(level => level.price * level.size);
  if (allLevelNotionals.some(value => !Number.isFinite(value) || value <= 0)) return invalid("numeric_overflow");
  const largestBidLevel = largestVisibleLevel(snapshot.bids, "bid");
  const largestAskLevel = largestVisibleLevel(snapshot.asks, "ask");
  const largeVisibleLevels: OrderBookLargeVisibleLevel[] = [
    ...snapshot.bids.map(level => ({ level, side: "bid" as const })),
    ...snapshot.asks.map(level => ({ level, side: "ask" as const })),
  ].flatMap(({ level, side }) => {
    const quoteNotional = level.price * level.size;
    if (quoteNotional < LARGE_LEVEL_THRESHOLD_QUOTE) return [];
    return [{
      ...visibleLevel(level, side),
      side,
      threshold: quoteNotional >= 1_000_000 ? ">=1M quote" as const : ">=500k quote" as const,
    }];
  }).sort((left, right) =>
    right.quoteNotional - left.quoteNotional ||
    left.side.localeCompare(right.side) ||
    left.price - right.price,
  );

  if (![spreadBps, depthImbalance, bidTopLevelConcentration, askTopLevelConcentration]
      .every(value => value === null || Number.isFinite(value)) ||
      (depthBands && depthBands.some(band =>
        ![band.bidDepth, band.askDepth].every(Number.isFinite) || (band.imbalance !== null && !Number.isFinite(band.imbalance)),
      ))) return invalid('numeric_overflow');

  return {
    ok: true,
    canonicalInstrumentId: snapshot.canonicalInstrumentId.toLowerCase(),
    symbol: snapshot.symbol.trim(),
    sourceId: snapshot.sourceId.trim(),
    venue: snapshot.venue.trim(),
    sequence: snapshot.sequence,
    timestampMs: snapshot.timestampMs,
    bidDepth,
    askDepth,
    totalDepth,
    spread,
    spreadBps,
    depthImbalance,
    bidTopLevelConcentration,
    askTopLevelConcentration,
    depthBands: depthBands ? Object.freeze(depthBands) : null,
    maxBidLevelPresenceMs,
    maxAskLevelPresenceMs,
    bidLevelsUsed: snapshot.bids.length,
    askLevelsUsed: snapshot.asks.length,
    largestBidLevel,
    largestAskLevel,
    largeVisibleLevels: Object.freeze(largeVisibleLevels),
  };
}


/**
 * Produces a per-instrument explanation from the exact visible-book snapshot.
 * This is descriptive only: one snapshot cannot establish spoofing, iceberg activity,
 * queue persistence, absorption, or cancellation intent.
 */
export function describeOrderBookSnapshot(analysis: OrderBookAnalysis): string {
  if (!analysis.ok) return `Snapshot tidak valid: ${analysis.reason.replace(/_/g, ' ')}.`;

  const imbalancePct = analysis.depthImbalance === null ? null : analysis.depthImbalance * 100;
  const sideDescription = imbalancePct === null
    ? `Imbalance dua sisi belum dapat dihitung (bid ${analysis.bidDepth.toFixed(4)} vs ask ${analysis.askDepth.toFixed(4)}); salah satu sisi tidak memiliki depth terlihat.`
    : Math.abs(imbalancePct) < 5
      ? `Displayed depth relatif seimbang (bid ${analysis.bidDepth.toFixed(4)} vs ask ${analysis.askDepth.toFixed(4)}).`
      : imbalancePct > 0
        ? `Displayed bid lebih tebal ${imbalancePct.toFixed(1)}% dari total depth (bid ${analysis.bidDepth.toFixed(4)} vs ask ${analysis.askDepth.toFixed(4)}).`
        : `Displayed ask lebih tebal ${Math.abs(imbalancePct).toFixed(1)}% dari total depth (ask ${analysis.askDepth.toFixed(4)} vs bid ${analysis.bidDepth.toFixed(4)}).`;
  const spreadDescription = analysis.spreadBps === null
    ? 'Spread dua sisi tidak tersedia pada snapshot ini.'
    : `Spread teramati ${analysis.spreadBps.toFixed(3)} bps.`;
  const concentrationDescription = `Level teratas memuat ${(analysis.bidTopLevelConcentration * 100).toFixed(1)}% depth bid dan ${(analysis.askTopLevelConcentration * 100).toFixed(1)}% depth ask.`;
  const bands = analysis.depthBands;
  let distanceProfile = 'Profil jarak tidak tersedia tanpa midpoint dua sisi.';
  if (bands?.length) {
    const near = bands[0];
    const outer = bands[bands.length - 1];
    const bandSummary = (band: OrderBookDepthBand) => band.imbalance === null
      ? band.bidDepth === 0 && band.askDepth === 0
        ? 'no visible depth'
        : `one-sided depth (bid ${band.bidDepth.toFixed(4)}, ask ${band.askDepth.toFixed(4)}); imbalance unavailable`
      : `imbalance ${(band.imbalance * 100).toFixed(1)}%`;
    if (near.imbalance === null || outer.imbalance === null) {
      distanceProfile = `Profil band: 0.5% ${bandSummary(near)}; 10% ${bandSummary(outer)}.`;
    } else {
      const nearPct = near.imbalance * 100;
      const outerPct = outer.imbalance * 100;
      if (nearPct * outerPct < 0 && Math.abs(nearPct) >= 15 && Math.abs(outerPct) >= 15) {
        distanceProfile = `Struktur depth berlawanan: band 0.5% ${nearPct.toFixed(1)}%, sedangkan band 10% ${outerPct.toFixed(1)}%.`;
      } else if (Math.abs(nearPct) - Math.abs(outerPct) >= 10) {
        distanceProfile = `Asimetri lebih terkonsentrasi dekat midpoint (0.5% ${nearPct.toFixed(1)}% vs 10% ${outerPct.toFixed(1)}%).`;
      } else if (Math.abs(outerPct) - Math.abs(nearPct) >= 10) {
        distanceProfile = `Asimetri lebih dominan di depth luar (0.5% ${nearPct.toFixed(1)}% vs 10% ${outerPct.toFixed(1)}%).`;
      } else {
        distanceProfile = `Profil imbalance relatif konsisten dari 0.5% (${nearPct.toFixed(1)}%) ke 10% (${outerPct.toFixed(1)}%).`;
      }
    }
  }
  const bidPresence = analysis.maxBidLevelPresenceMs === null
    ? 'bid belum cukup riwayat'
    : `bid ${(analysis.maxBidLevelPresenceMs / 1000).toFixed(1)}s`;
  const askPresence = analysis.maxAskLevelPresenceMs === null
    ? 'ask belum cukup riwayat'
    : `ask ${(analysis.maxAskLevelPresenceMs / 1000).toFixed(1)}s`;
  const presenceDescription = `Presence level harga agregat maksimum: ${bidPresence}, ${askPresence}.`;
  const visibleLevelText = (side: "bid" | "ask", level: OrderBookVisibleLevel | null) => {
    if (!level) return `${side} tidak memiliki level terlihat`;
    const distance = level.distancePct === null ? "jarak tidak tersedia" : `${level.distancePct.toFixed(3)}% dari midpoint`;
    const age = level.observedDurationMs === null ? "durasi observasi belum cukup" : `teramati ${(level.observedDurationMs / 1000).toFixed(1)}s`;
    const sizeClass = level.quoteNotional >= 1_000_000
      ? "large visible liquidity (>=1M quote)"
      : level.quoteNotional >= 500_000
        ? "notable visible liquidity (>=500k quote)"
        : "below 500k observation threshold";
    return `${side} terbesar ${level.price} × ${level.size} (~${level.quoteNotional.toPrecision(8)} quote notional, ${sizeClass}, ${distance}, ${age})`;
  };
  const largestLevels = `Level agregat terbesar yang terlihat: ${visibleLevelText("bid", analysis.largestBidLevel)}; ${visibleLevelText("ask", analysis.largestAskLevel)}.`;
  const largeLevels = analysis.largeVisibleLevels.length
    ? `Large visible price levels (>=500k quote; displayed aggregate, not individual orders): ${analysis.largeVisibleLevels.slice(0, 5).map(level => {
        const distance = level.distancePct === null ? "distance unavailable" : `${level.distancePct.toFixed(3)}% from midpoint`;
        const age = level.observedDurationMs === null ? "observation history unavailable" : `observed ${(level.observedDurationMs / 1000).toFixed(1)}s`;
        return `${level.side} ${level.price} × ${level.size} (~${level.quoteNotional.toPrecision(8)} quote, ${level.threshold}, ${distance}, ${age})`;
      }).join("; ")}${analysis.largeVisibleLevels.length > 5 ? `; ${analysis.largeVisibleLevels.length - 5} more visible levels` : ""}.`
    : "No displayed price level reaches the >=500k quote observation threshold in this snapshot.";
  return `${analysis.symbol} @ ${analysis.venue}: ${sideDescription} ${spreadDescription} ${concentrationDescription} ${distanceProfile} ${presenceDescription} ${largestLevels} ${largeLevels} Ini snapshot displayed size; bukan bukti order individual, spoofing, iceberg, atau identitas pelaku.`;
}
