import { useEffect, useMemo, useState } from "react";
import { useMpoFaeMarketDataSnapshot } from "../services/mpofaeMarketDataStore";
import { useBinanceSpotGlpeSnapshot } from "../services/binanceSpotGlpeEventStore";
import {
  getGlpeIndicatorCapabilitiesForAssetClass,
  type GlpeAssetClassIndicatorCapability,
} from "./glpeIndicatorCapabilities";
import {
  evaluateGlpe,
  glpeSourcesFromMpoFae,
  glpeSourceFromBinanceSpotEvents,
  type GlpeEvaluation,
  type GlpeMode,
  type GlpeTarget,
  type GlpeGlobalReference,
  type GlpeSourceInput,
  type GlpeSourceScope,
} from "./glpeEngine";
import type { MarketCalibrationRegistry } from "./universalMarketCalibration";

export interface UseGlpeAnalysisOptions {
  mode: GlpeMode;
  target: GlpeTarget | null;
  additionalSources?: readonly GlpeSourceInput[];
  globalReferences?: readonly GlpeGlobalReference[];
  nowMs?: number;
  maxAgeMs?: number;
  calibrationRegistry?: MarketCalibrationRegistry;
}

export interface UseGlpeAnalysisResult {
  analysis: GlpeEvaluation | null;
  sourceRevision: number;
  /** Input-source map for this target asset class; not a claim that calculations are implemented. */
  indicatorCapabilities: readonly GlpeAssetClassIndicatorCapability[];
}

export function useGlpeAnalysis(
  canonicalInstrumentId: string | null,
  options: UseGlpeAnalysisOptions,
): UseGlpeAnalysisResult {
  const snapshot = useMpoFaeMarketDataSnapshot(canonicalInstrumentId);
  const binanceSpotSnapshot = useBinanceSpotGlpeSnapshot(canonicalInstrumentId);
  const [clockNow, setClockNow] = useState(() => Date.now());
  useEffect(() => {
    if (options.nowMs !== undefined) return undefined;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [options.nowMs]);
  const analysisNowMs = options.nowMs ?? clockNow;
  const assetClass = options.target?.assetClass;
  const indicatorCapabilities = useMemo(() => {
    if (!assetClass || assetClass === "other") return [];
    return getGlpeIndicatorCapabilitiesForAssetClass(assetClass);
  }, [assetClass]);
  const analysis = useMemo(() => {
    if (!options.target || !canonicalInstrumentId) return null;
    return evaluateGlpe({
      mode: options.mode,
      target: options.target,
      sources: [
        ...glpeSourcesFromMpoFae(snapshot),
        ...(options.target.assetClass === "crypto" && options.target.marketType === "spot" &&
            binanceSpotSnapshot.events.length > 0 && binanceSpotSnapshot.symbol === options.target.symbol
          ? [glpeSourceFromBinanceSpotEvents(
              canonicalInstrumentId,
              binanceSpotSnapshot.venue ?? "binance",
              options.target.symbol,
              binanceSpotSnapshot.events,
              (options.mode === "INDONESIA_MODE" ||
                (options.mode === "PRECISION_MODE_ENTRY_FOR_INDONESIA" && options.target.selectedVenue === "binance")
                ? "indonesia_local" : "global") as GlpeSourceScope,
            )]
          : []),
        ...(options.additionalSources ?? []),
      ],
      globalReferences: options.globalReferences,
      nowMs: analysisNowMs,
      maxAgeMs: options.maxAgeMs,
      calibrationRegistry: options.calibrationRegistry,
    });
  }, [snapshot, binanceSpotSnapshot, canonicalInstrumentId, options.mode, options.target,
    options.additionalSources, options.globalReferences, analysisNowMs, options.maxAgeMs, options.calibrationRegistry]);
  return { analysis, sourceRevision: snapshot.revision + binanceSpotSnapshot.revision, indicatorCapabilities };
}
