export type BinanceSpotDepthSide = "bid" | "ask";
export type BinanceSpotDepthLevel = readonly [price: string, quantity: string];

export interface BinanceSpotDepthBookSnapshot {
  status: "ready";
  symbol: string;
  updateId: number;
  bids: readonly BinanceSpotDepthLevel[];
  asks: readonly BinanceSpotDepthLevel[];
  partialDepth: boolean;
}

export interface BinanceSpotDepthWallObservation {
  side: BinanceSpotDepthSide;
  price: string;
  quoteNotional: number;
  firstObservedAtMs: number;
  lastObservedAtMs: number;
}

export interface BinanceSpotDepthWall {
  side: BinanceSpotDepthSide;
  price: string;
  quantity: string;
  quoteNotional: number;
  distanceFromMidPct: number;
  observation: "new" | "continuing";
  observedForMs: number;
}

export interface BinanceSpotDepthBand {
  distancePct: number;
  bidQuoteNotional: number;
  askQuoteNotional: number;
  totalQuoteNotional: number;
  imbalance: number;
}

export interface BinanceSpotDepthAnalysis {
  source: "binance_spot_depth_book";
  symbol: string;
  quoteAsset: string;
  updateId: number;
  receivedAtMs: number;
  midpoint: number;
  spreadBps: number;
  bands: BinanceSpotDepthBand[];
  walls: BinanceSpotDepthWall[];
  nextWallObservations: BinanceSpotDepthWallObservation[];
  wallThresholdQuoteNotional: number;
  observationWindow: "single_snapshot" | "consecutive_observations";
}

const DISTANCE_BANDS = [0.5, 1, 2, 5, 10] as const;
const DECIMAL = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
const MAX_LEVELS_PER_SIDE = 5_000;
const DEFAULT_WALL_THRESHOLD = 500_000;
const DEFAULT_MAX_OBSERVATION_GAP_MS = 5_000;

function numericDecimal(value: unknown, label: string, positive = true): number {
  if (typeof value !== "string" || value.length > 80 || !DECIMAL.test(value)) {
    throw new TypeError("Invalid " + label + " decimal string.");
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || (positive && parsed <= 0) || (!positive && parsed < 0)) {
    throw new TypeError("Invalid " + label + " numeric range.");
  }
  return parsed;
}

function validateLevels(
  levels: readonly BinanceSpotDepthLevel[],
  side: BinanceSpotDepthSide,
): Array<{ priceText: string; price: number; quantityText: string; quantity: number }> {
  if (!Array.isArray(levels) || levels.length === 0 || levels.length > MAX_LEVELS_PER_SIDE) {
    throw new TypeError("Invalid " + side + " depth level count.");
  }
  const seen = new Set<string>();
  let previousPrice: number | null = null;
  return levels.map((level, index) => {
    if (!Array.isArray(level) || level.length !== 2) {
      throw new TypeError("Invalid " + side + " depth level at index " + index + ".");
    }
    const price = numericDecimal(level[0], side + " price");
    const quantity = numericDecimal(level[1], side + " quantity");
    if (seen.has(level[0])) throw new TypeError("Duplicate " + side + " depth price.");
    if (previousPrice !== null && (side === "bid" ? price >= previousPrice : price <= previousPrice)) {
      throw new TypeError(side + " depth levels are not sorted best-first.");
    }
    seen.add(level[0]);
    previousPrice = price;
    return { priceText: level[0], price, quantityText: level[1], quantity };
  });
}

/**
 * Analyze one real, sequence-synchronized Binance Spot depth book.
 * This is intentionally a per-active-symbol calculation, not an all-pairs
 * depth subscription. Wall residence is reported only across consecutive
 * observations within the configured gap. A wall is not proof of spoofing.
 */
export function analyzeBinanceSpotDepth(
  snapshot: BinanceSpotDepthBookSnapshot,
  options: {
    quoteAsset: string;
    receivedAtMs: number;
    wallThresholdQuoteNotional?: number;
    previousWallObservations?: readonly BinanceSpotDepthWallObservation[];
    maxObservationGapMs?: number;
  },
): BinanceSpotDepthAnalysis {
  if (!snapshot || snapshot.status !== "ready" || snapshot.partialDepth !== true ||
      typeof snapshot.symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(snapshot.symbol) ||
      !Number.isSafeInteger(snapshot.updateId) || snapshot.updateId < 0) {
    throw new TypeError("A ready, identified Binance Spot depth snapshot is required.");
  }
  if (typeof options?.quoteAsset !== "string" || !/^[A-Z0-9]{2,12}$/.test(options.quoteAsset) ||
      snapshot.symbol.length <= options.quoteAsset.length || !snapshot.symbol.endsWith(options.quoteAsset)) {
    throw new TypeError("Depth snapshot quote asset does not match the pair.");
  }
  if (!Number.isSafeInteger(options.receivedAtMs) || options.receivedAtMs <= 0) {
    throw new TypeError("Invalid depth snapshot receive timestamp.");
  }
  const threshold = options.wallThresholdQuoteNotional ?? DEFAULT_WALL_THRESHOLD;
  const maxGap = options.maxObservationGapMs ?? DEFAULT_MAX_OBSERVATION_GAP_MS;
  if (!Number.isFinite(threshold) || threshold <= 0 || !Number.isSafeInteger(maxGap) || maxGap < 0) {
    throw new TypeError("Invalid wall observation thresholds.");
  }

  const bids = validateLevels(snapshot.bids, "bid");
  const asks = validateLevels(snapshot.asks, "ask");
  const bestBid = bids[0].price;
  const bestAsk = asks[0].price;
  if (bestBid >= bestAsk) throw new TypeError("Depth book is crossed or locked.");
  const midpoint = (bestBid + bestAsk) / 2;
  if (!Number.isFinite(midpoint) || midpoint <= 0) throw new TypeError("Invalid depth midpoint.");

  const bands = DISTANCE_BANDS.map(distancePct => {
    const bidFloor = midpoint * (1 - distancePct / 100);
    const askCeiling = midpoint * (1 + distancePct / 100);
    const bidQuoteNotional = bids.reduce(
      (total, level) => level.price >= bidFloor ? total + level.price * level.quantity : total, 0,
    );
    const askQuoteNotional = asks.reduce(
      (total, level) => level.price <= askCeiling ? total + level.price * level.quantity : total, 0,
    );
    const totalQuoteNotional = bidQuoteNotional + askQuoteNotional;
    if (![bidQuoteNotional, askQuoteNotional, totalQuoteNotional].every(Number.isFinite)) {
      throw new TypeError("Depth notional exceeds the supported numeric range.");
    }
    return {
      distancePct,
      bidQuoteNotional,
      askQuoteNotional,
      totalQuoteNotional,
      imbalance: totalQuoteNotional > 0
        ? (bidQuoteNotional - askQuoteNotional) / totalQuoteNotional
        : 0,
    };
  });

  const previous = new Map<string, BinanceSpotDepthWallObservation>();
  for (const observation of options.previousWallObservations ?? []) {
    if (!observation || (observation.side !== "bid" && observation.side !== "ask") ||
        typeof observation.price !== "string" || !DECIMAL.test(observation.price) ||
        !Number.isFinite(observation.quoteNotional) || observation.quoteNotional <= 0 ||
        !Number.isSafeInteger(observation.firstObservedAtMs) ||
        !Number.isSafeInteger(observation.lastObservedAtMs) ||
        observation.firstObservedAtMs <= 0 ||
        observation.lastObservedAtMs < observation.firstObservedAtMs ||
        observation.lastObservedAtMs > options.receivedAtMs) {
      throw new TypeError("Invalid prior wall observation.");
    }
    const key = observation.side + ":" + observation.price;
    if (previous.has(key)) throw new TypeError("Duplicate prior wall observation.");
    previous.set(key, observation);
  }

  const walls: BinanceSpotDepthWall[] = [];
  const nextWallObservations: BinanceSpotDepthWallObservation[] = [];
  for (const [side, levels] of [["bid", bids], ["ask", asks]] as const) {
    for (const level of levels) {
      const quoteNotional = level.price * level.quantity;
      if (!Number.isFinite(quoteNotional)) throw new TypeError("Wall notional exceeds the supported numeric range.");
      if (quoteNotional < threshold) continue;
      const key = side + ":" + level.priceText;
      const prior = previous.get(key);
      const isConsecutive = prior !== undefined &&
        options.receivedAtMs - prior.lastObservedAtMs <= maxGap &&
        options.receivedAtMs >= prior.lastObservedAtMs;
      const firstObservedAtMs = isConsecutive ? prior.firstObservedAtMs : options.receivedAtMs;
      walls.push({
        side,
        price: level.priceText,
        quantity: level.quantityText,
        quoteNotional,
        distanceFromMidPct: Math.abs(level.price - midpoint) / midpoint * 100,
        observation: isConsecutive ? "continuing" : "new",
        observedForMs: options.receivedAtMs - firstObservedAtMs,
      });
      nextWallObservations.push({
        side,
        price: level.priceText,
        quoteNotional,
        firstObservedAtMs,
        lastObservedAtMs: options.receivedAtMs,
      });
    }
  }
  walls.sort((left, right) =>
    left.distanceFromMidPct - right.distanceFromMidPct ||
    right.quoteNotional - left.quoteNotional ||
    left.side.localeCompare(right.side),
  );

  return {
    source: "binance_spot_depth_book",
    symbol: snapshot.symbol,
    quoteAsset: options.quoteAsset,
    updateId: snapshot.updateId,
    receivedAtMs: options.receivedAtMs,
    midpoint,
    spreadBps: (bestAsk - bestBid) / midpoint * 10_000,
    bands,
    walls,
    nextWallObservations,
    wallThresholdQuoteNotional: threshold,
    observationWindow: walls.some(wall => wall.observation === "continuing")
      ? "consecutive_observations"
      : "single_snapshot",
  };
}
