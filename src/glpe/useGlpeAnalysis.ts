import { useMemo } from "react";
import { useMpoFaeMarketDataSnapshot } from "../services/mpofaeMarketDataStore";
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

export function useGlpeAnalysis(
  canonicalInstrumentId: string | null,
  options: UseGlpeAnalysisOptions,
): { analysis: GlpeEvaluation | null; sourceRevision: number } {
  const snapshot = useMpoFaeMarketDataSnapshot(canonicalInstrumentId);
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
      nowMs: options.nowMs,
      maxAgeMs: options.maxAgeMs,
    });
  }, [snapshot, canonicalInstrumentId, options.mode, options.target,
    options.additionalSources, options.globalReferences, options.nowMs, options.maxAgeMs]);
  return { analysis, sourceRevision: snapshot.revision };
}
