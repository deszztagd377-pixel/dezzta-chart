import { useEffect, useMemo, useState } from "react";
import { useMpoFaeMarketDataSnapshot } from "../services/mpofaeMarketDataStore";
import {
  getGlpeIndicatorCapabilitiesForAssetClass,
  type GlpeAssetClassIndicatorCapability,
} from "./glpeIndicatorCapabilities";
import {
  evaluateGlpe,
  glpeSourcesFromMpoFae,
  type GlpeEvaluation,
  type GlpeMode,
  type GlpeTarget,
  type GlpeGlobalReference,
  type GlpeSourceInput,
} from "./glpeEngine";

export interface UseGlpeAnalysisOptions {
  mode: GlpeMode;
  target: GlpeTarget | null;
  additionalSources?: readonly GlpeSourceInput[];
  globalReferences?: readonly GlpeGlobalReference[];
  nowMs?: number;
  maxAgeMs?: number;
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
        ...(options.additionalSources ?? []),
      ],
      globalReferences: options.globalReferences,
      nowMs: analysisNowMs,
      maxAgeMs: options.maxAgeMs,
    });
  }, [snapshot, canonicalInstrumentId, options.mode, options.target,
    options.additionalSources, options.globalReferences, analysisNowMs, options.maxAgeMs]);
  return { analysis, sourceRevision: snapshot.revision, indicatorCapabilities };
}
