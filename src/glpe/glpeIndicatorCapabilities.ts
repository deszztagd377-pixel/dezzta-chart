/**
 * Machine-readable source capability map for the 25 DEZZTA GLPE indicators.
 *
 * IMPORTANT:
 * - nativeProviders describes documented/observed source inputs, not an enabled feed.
 * - calculationStatus describes the indicator implementation status, not provider access.
 * - No entry claims that an indicator is production-ready merely because a provider emits
 *   a compatible raw event. Rights, stream lifecycle, normalization and runtime proof remain
 *   independent gates.
 */
export type GlpeCapabilityAssetClass = "crypto" | "fx" | "precious_metal" | "index_cfd";
export type GlpeCapabilityProvider =
  | "binance"
  | "lighter"
  | "strike_finance"
  | "biquote"
  | "alcor_exchange"
  | "hibachi";
export type GlpeCapabilityStatus =
  | "NATIVE"
  | "DERIVED"
  | "ESTIMATED"
  | "UNAVAILABLE"
  | "UNVERIFIED";

export interface GlpeIndicatorCapability {
  id: number;
  name: string;
  requiredInputs: readonly string[];
  nativeProviders: Readonly<Partial<Record<GlpeCapabilityAssetClass, readonly GlpeCapabilityProvider[]>>>;
  calculationStatus: GlpeCapabilityStatus;
  limitations: readonly string[];
}

export interface GlpeAssetClassIndicatorCapability extends GlpeIndicatorCapability {
  assetClass: GlpeCapabilityAssetClass;
  availableProviders: readonly GlpeCapabilityProvider[];
  hasNativeInputs: boolean;
}

const CRYPTO_TRADES = ["binance", "lighter", "hibachi", "alcor_exchange"] as const satisfies readonly GlpeCapabilityProvider[];
const CRYPTO_BOOKS = ["binance", "lighter", "hibachi", "strike_finance", "alcor_exchange"] as const satisfies readonly GlpeCapabilityProvider[];
const CRYPTO_MBO = ["strike_finance", "alcor_exchange"] as const satisfies readonly GlpeCapabilityProvider[];
const CRYPTO_BOOK_DELTAS = ["binance", "lighter", "strike_finance", "alcor_exchange", "hibachi"] as const satisfies readonly GlpeCapabilityProvider[];

const definitions: readonly GlpeIndicatorCapability[] = [
  { id: 1, name: "Cancelled Order Institutional Filter", requiredInputs: ["L3 order lifecycle", "order age", "size", "price distance"], nativeProviders: { crypto: CRYPTO_MBO }, calculationStatus: "UNAVAILABLE", limitations: ["Order IDs do not identify institutions.", "Cancellation is not proof of spoofing."] },
  { id: 2, name: "Fake Order Institutional Filter", requiredInputs: ["L3 order lifecycle", "fills", "cancels", "queue response"], nativeProviders: { crypto: CRYPTO_MBO }, calculationStatus: "UNAVAILABLE", limitations: ["Heuristic only; never infer trader identity or intent as fact."] },
  { id: 3, name: "Footprint Bid/Ask + Delta", requiredInputs: ["executed trades", "price", "quantity", "validated aggressor side", "timestamp"], nativeProviders: { crypto: CRYPTO_TRADES }, calculationStatus: "UNAVAILABLE", limitations: ["BiQuote indicative quotes are not executed trades.", "Unknown aggressor side must remain unclassified."] },
  { id: 4, name: "Cumulative Volume Delta", requiredInputs: ["executed trades", "validated aggressor side", "stable trade identity or sequence"], nativeProviders: { crypto: CRYPTO_TRADES }, calculationStatus: "UNAVAILABLE", limitations: ["Tick volume and indicative quotes are not traded volume."] },
  { id: 5, name: "Volume Profile", requiredInputs: ["executed price", "executed quantity"], nativeProviders: { crypto: CRYPTO_TRADES }, calculationStatus: "UNAVAILABLE", limitations: ["Must label the volume basis; quote/tick volume is not traded volume."] },
  { id: 6, name: "Movable-Range Volume Profile", requiredInputs: ["replayable executed trades", "price", "quantity", "selected range"], nativeProviders: { crypto: CRYPTO_TRADES }, calculationStatus: "UNAVAILABLE", limitations: ["Requires complete history and deterministic range boundaries."] },
  { id: 7, name: "Order Book Liquidity Heatmap", requiredInputs: ["venue-specific L2 snapshot", "ordered depth deltas", "timestamps"], nativeProviders: { crypto: CRYPTO_BOOKS }, calculationStatus: "UNAVAILABLE", limitations: ["Books remain venue-separated.", "Hibachi V1 has no provider sequence; reconnect requires a fresh snapshot."] },
  { id: 8, name: "Order Book Imbalance", requiredInputs: ["synchronized bid depth", "synchronized ask depth", "valid book state"], nativeProviders: { crypto: CRYPTO_BOOKS }, calculationStatus: "UNAVAILABLE", limitations: ["Stale, crossed or sequence-invalid books are unavailable.", "BiQuote L1 is not market depth."] },
  { id: 9, name: "Absorption Detection", requiredInputs: ["aggressive trades", "same-venue depth replenishment", "price response"], nativeProviders: { crypto: CRYPTO_BOOKS }, calculationStatus: "UNAVAILABLE", limitations: ["Requires synchronized trade and book observations from the same venue."] },
  { id: 10, name: "Liquidation Maps", requiredInputs: ["explicit liquidation/deleverage event", "price", "quantity", "timestamp"], nativeProviders: { crypto: ["lighter"] }, calculationStatus: "UNVERIFIED", limitations: ["Only explicit provider liquidation/deleverage flags qualify.", "No Binance Spot liquidation stream."] },
  { id: 11, name: "MBO Data", requiredInputs: ["individual order identity", "side", "price", "remaining quantity", "lifecycle", "sequence"], nativeProviders: { crypto: CRYPTO_MBO }, calculationStatus: "UNVERIFIED", limitations: ["Strike and Alcor are venue-specific.", "Parser and upstream event proof do not establish production Android delivery."] },
  { id: 12, name: "TRADERMAP PRO", requiredInputs: ["owner-approved feature definition", "data contract", "validation criteria"], nativeProviders: {}, calculationStatus: "UNAVAILABLE", limitations: ["Algorithm and acceptance criteria require product specification; do not invent them."] },
  { id: 13, name: "Fake Order Book Heatmaps Filter", requiredInputs: ["time-series depth", "order age or lifecycle", "trade response"], nativeProviders: { crypto: CRYPTO_BOOK_DELTAS }, calculationStatus: "UNAVAILABLE", limitations: ["L2 cannot identify individual orders.", "Manipulation intent cannot be asserted from a heuristic."] },
  { id: 14, name: "Stacked Imbalance", requiredInputs: ["executed trades", "price buckets", "validated aggressor side"], nativeProviders: { crypto: CRYPTO_TRADES }, calculationStatus: "UNAVAILABLE", limitations: ["Requires side-normalized trade prints and defined thresholds."] },
  { id: 15, name: "Exhaustion Detection", requiredInputs: ["aggressive trade flow", "price progress", "local book response"], nativeProviders: { crypto: CRYPTO_BOOK_DELTAS }, calculationStatus: "UNAVAILABLE", limitations: ["Low volume alone is not evidence of exhaustion."] },
  { id: 16, name: "Liquidity Walls", requiredInputs: ["venue-specific L2/L3 depth", "price", "persistence"], nativeProviders: { crypto: CRYPTO_BOOKS }, calculationStatus: "UNAVAILABLE", limitations: ["Wall size does not identify an institution; stale levels must be excluded."] },
  { id: 17, name: "Pulling & Stacking", requiredInputs: ["incremental depth or L3 lifecycle", "sequence integrity", "timestamps"], nativeProviders: { crypto: CRYPTO_BOOK_DELTAS }, calculationStatus: "UNAVAILABLE", limitations: ["Hibachi V1 sequence gaps cannot be detected from a missing provider sequence."] },
  { id: 18, name: "Large Trade / Whale Activity", requiredInputs: ["executed size", "price", "timestamp", "rolling venue baseline"], nativeProviders: { crypto: CRYPTO_TRADES }, calculationStatus: "UNAVAILABLE", limitations: ["Large trade size does not identify a whale or institution."] },
  { id: 19, name: "Aggressive Buy/Sell Flow", requiredInputs: ["executed prints", "documented taker side", "quantity"], nativeProviders: { crypto: CRYPTO_TRADES }, calculationStatus: "UNAVAILABLE", limitations: ["Maker-side fields must not be guessed as taker side."] },
  { id: 20, name: "Trapped Traders Detection", requiredInputs: ["trade flow", "price excursion", "failed continuation", "reversal context"], nativeProviders: { crypto: CRYPTO_TRADES }, calculationStatus: "UNAVAILABLE", limitations: ["Inference only; requires explicit confidence and observation window."] },
  { id: 21, name: "Delta Divergence", requiredInputs: ["price series", "synchronized delta/CVD", "session boundaries"], nativeProviders: { crypto: CRYPTO_TRADES }, calculationStatus: "UNAVAILABLE", limitations: ["Requires complete trade history and consistent session boundaries."] },
  { id: 22, name: "Absorption Strength", requiredInputs: ["aggressive volume", "same-venue depth replenishment", "price displacement"], nativeProviders: { crypto: CRYPTO_BOOKS }, calculationStatus: "UNAVAILABLE", limitations: ["Confidence degrades when book sequence integrity is unavailable."] },
  { id: 23, name: "Liquidity Sweep Detection", requiredInputs: ["trades crossing levels", "depth depletion", "recovery/reclaim"], nativeProviders: { crypto: CRYPTO_BOOKS }, calculationStatus: "UNAVAILABLE", limitations: ["Requires sequence-valid venue book state and synchronized trades."] },
  { id: 24, name: "Order Flow Momentum", requiredInputs: ["aggressor flow", "delta acceleration", "price response"], nativeProviders: { crypto: CRYPTO_TRADES }, calculationStatus: "UNAVAILABLE", limitations: ["Normalize by instrument and venue; missing aggressor side means unavailable."] },
  { id: 25, name: "Multi-Provider Confirmation", requiredInputs: ["canonical instrument mapping", "provider/venue identity", "timestamps", "comparable market scope", "source independence"], nativeProviders: { crypto: ["binance", "lighter", "strike_finance", "alcor_exchange", "hibachi"], fx: ["biquote"] }, calculationStatus: "UNAVAILABLE", limitations: ["Potential source coverage is not proof of two independent comparable feeds.", "BIQUOTE quote access currently authorizes FX fx_pair instruments only; no precious-metal or index-CFD mapping is implemented.", "Never merge venue order books.", "Spot, perpetual, CFD and underlying instruments are distinct."] },
] as const;

export const GLPE_INDICATOR_CAPABILITIES: readonly GlpeIndicatorCapability[] = Object.freeze(
  definitions.map(item => Object.freeze({
    ...item,
    requiredInputs: Object.freeze([...item.requiredInputs]),
    nativeProviders: Object.freeze(Object.fromEntries(
      Object.entries(item.nativeProviders).map(([assetClass, providers]) => [assetClass, Object.freeze([...(providers ?? [])])]),
    )) as GlpeIndicatorCapability["nativeProviders"],
    limitations: Object.freeze([...item.limitations]),
  })),
);

const byId = new Map(GLPE_INDICATOR_CAPABILITIES.map(item => [item.id, item]));

export function getGlpeIndicatorCapability(id: number): GlpeIndicatorCapability | null {
  return Number.isSafeInteger(id) ? byId.get(id) ?? null : null;
}

export function getGlpeIndicatorCapabilitiesForAssetClass(
  assetClass: GlpeCapabilityAssetClass,
): readonly GlpeAssetClassIndicatorCapability[] {
  // Keep all 25 indicators visible for every asset class. An empty provider list
  // is an explicit UNAVAILABLE capability, not a reason to hide the indicator.
  // Source availability and algorithm implementation remain separate gates.
  return GLPE_INDICATOR_CAPABILITIES.map(item => Object.freeze({
    ...item,
    assetClass,
    availableProviders: item.nativeProviders[assetClass] ?? [],
    hasNativeInputs: (item.nativeProviders[assetClass]?.length ?? 0) > 0,
  }));
}

export function hasNativeGlpeIndicatorInputs(
  id: number,
  assetClass: GlpeCapabilityAssetClass,
): boolean {
  const capability = getGlpeIndicatorCapability(id);
  return (capability?.nativeProviders[assetClass]?.length ?? 0) > 0;
}
