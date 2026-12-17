export function canBiquoteStream(
  chartIsActive: boolean,
  spotChartIsSelected: boolean,
  mainPairStreamEnabled: boolean,
): boolean {
  return chartIsActive && !spotChartIsSelected && !mainPairStreamEnabled;
}

export function canSpotStream(
  chartInstrumentId: string | null | undefined,
  selectedInstrumentId: string | null | undefined,
): boolean {
  return Boolean(
    chartInstrumentId &&
    selectedInstrumentId &&
    chartInstrumentId === selectedInstrumentId
  );
}
