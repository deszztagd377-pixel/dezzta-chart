export interface RollingVolatilityObservation {
  logReturn: number;
  medianLogReturn: number;
  mad: number;
  normalized: number;
  outlier: boolean;
}

export interface ConfidenceObservation {
  confidence: number;
  outcome: boolean;
}

export interface ConfidenceCalibrationBin {
  index: number;
  lowerBound: number;
  upperBound: number;
  trainingCount: number;
  empiricalAccuracy: number | null;
}

export interface CalibratedConfidenceSample {
  confidence: number;
  outcome: boolean;
  binIndex: number;
  calibratedProbability: number | null;
}

export interface ConfidenceCalibrationResult {
  status: "calibrated" | "insufficient_samples";
  bins: readonly ConfidenceCalibrationBin[];
  calibratedSamples: readonly CalibratedConfidenceSample[];
  coverage: number;
  brierScore: number | null;
  expectedCalibrationError: number | null;
}

export interface ConfidenceCalibrationOptions {
  binCount?: number;
  minSamplesPerBin?: number;
}

const NORMAL_MAD_SCALE = 0.67448975;

function assertWindowSize(windowSize: number): void {
  if (!Number.isSafeInteger(windowSize) || windowSize < 1) {
    throw new RangeError("windowSize must be a positive safe integer");
  }
}

function median(values: readonly number[]): number {
  if (values.length === 0 || values.some(value => !Number.isFinite(value))) {
    throw new RangeError("median requires a non-empty finite sample");
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function completeFiniteWindow(values: readonly number[], end: number, windowSize: number): number[] | null {
  const window = values.slice(end - windowSize + 1, end + 1);
  return window.length === windowSize && window.every(Number.isFinite) ? window : null;
}

/**
 * Returns a trailing median for each observation. Warm-up and windows
 * containing missing/non-finite values are represented by null; observations
 * are never skipped or bridged.
 */
export function rollingMedian(values: readonly number[], windowSize: number): readonly (number | null)[] {
  assertWindowSize(windowSize);
  return Object.freeze(values.map((_value, index) => {
    if (index + 1 < windowSize) return null;
    const window = completeFiniteWindow(values, index, windowSize);
    return window === null ? null : median(window);
  }));
}

/** Returns the trailing median absolute deviation (MAD) for each complete window. */
export function rollingMad(values: readonly number[], windowSize: number): readonly (number | null)[] {
  assertWindowSize(windowSize);
  return Object.freeze(values.map((_value, index) => {
    if (index + 1 < windowSize) return null;
    const window = completeFiniteWindow(values, index, windowSize);
    if (window === null) return null;
    const center = median(window);
    return median(window.map(value => Math.abs(value - center)));
  }));
}

/**
 * Normalizes each log return against the preceding window of log returns.
 * It deliberately returns null until the baseline is complete and whenever
 * the robust volatility estimate is effectively zero.
 */
export function normalizeByRollingVolatility(
  prices: readonly number[],
  windowSize: number,
  threshold = 3.5,
): readonly (RollingVolatilityObservation | null)[] {
  assertWindowSize(windowSize);
  if (!Number.isFinite(threshold) || threshold <= 0) {
    throw new RangeError("threshold must be finite and positive");
  }
  if (prices.some(price => !Number.isFinite(price) || price <= 0)) {
    throw new RangeError("prices must contain only finite positive values");
  }

  return Object.freeze(prices.map((_price, index) => {
    if (index < windowSize + 1) return null;
    const priorReturns: number[] = [];
    for (let cursor = index - windowSize; cursor < index; cursor += 1) {
      priorReturns.push(Math.log(prices[cursor] / prices[cursor - 1]));
    }
    const logReturn = Math.log(prices[index] / prices[index - 1]);
    const center = median(priorReturns);
    const mad = median(priorReturns.map(value => Math.abs(value - center)));
    const zeroTolerance = Number.EPSILON * Math.max(1, Math.abs(center)) * 16;
    if (mad <= zeroTolerance) return null;
    const normalized = NORMAL_MAD_SCALE * (logReturn - center) / mad;
    return Object.freeze({
      logReturn,
      medianLogReturn: center,
      mad,
      normalized,
      outlier: Math.abs(normalized) > threshold,
    });
  }));
}

function validateConfidenceObservation(sample: ConfidenceObservation): void {
  if (!sample || !Number.isFinite(sample.confidence) || sample.confidence < 0 || sample.confidence > 1 ||
      typeof sample.outcome !== "boolean") {
    throw new RangeError("confidence observations require confidence in [0, 1] and a boolean outcome");
  }
}

function confidenceBinIndex(confidence: number, binCount: number): number {
  return Math.min(binCount - 1, Math.floor(confidence * binCount));
}

/**
 * Fits a simple empirical reliability map using training observations, then
 * evaluates it on a separate sample. Bins below minSamplesPerBin do not emit
 * calibrated probabilities. Evaluation metrics are out-of-sample only.
 */
export function calibrateConfidence(
  training: readonly ConfidenceObservation[],
  evaluation: readonly ConfidenceObservation[],
  options: ConfidenceCalibrationOptions = {},
): ConfidenceCalibrationResult {
  const binCount = options.binCount ?? 10;
  const minSamplesPerBin = options.minSamplesPerBin ?? 20;
  if (!Number.isSafeInteger(binCount) || binCount < 2 || binCount > 100) {
    throw new RangeError("binCount must be an integer between 2 and 100");
  }
  if (!Number.isSafeInteger(minSamplesPerBin) || minSamplesPerBin < 1) {
    throw new RangeError("minSamplesPerBin must be a positive safe integer");
  }
  training.forEach(validateConfidenceObservation);
  evaluation.forEach(validateConfidenceObservation);

  const trainingBins = Array.from({ length: binCount }, () => [] as boolean[]);
  for (const sample of training) {
    trainingBins[confidenceBinIndex(sample.confidence, binCount)].push(sample.outcome);
  }
  const bins = Object.freeze(trainingBins.map((outcomes, index) => Object.freeze({
    index,
    lowerBound: index / binCount,
    upperBound: (index + 1) / binCount,
    trainingCount: outcomes.length,
    empiricalAccuracy: outcomes.length >= minSamplesPerBin
      ? outcomes.filter(Boolean).length / outcomes.length
      : null,
  })));

  const calibratedSamples = Object.freeze(evaluation.map(sample => {
    const binIndex = confidenceBinIndex(sample.confidence, binCount);
    return Object.freeze({
      confidence: sample.confidence,
      outcome: sample.outcome,
      binIndex,
      calibratedProbability: bins[binIndex].empiricalAccuracy,
    });
  }));
  const covered = calibratedSamples.filter(sample => sample.calibratedProbability !== null);
  const coverage = evaluation.length === 0 ? 0 : covered.length / evaluation.length;
  const brierScore = covered.length === 0 ? null : covered.reduce((sum, sample) => {
    const error = sample.calibratedProbability! - Number(sample.outcome);
    return sum + error * error;
  }, 0) / covered.length;

  const evaluationByBin = new Map<number, CalibratedConfidenceSample[]>();
  for (const sample of covered) {
    const group = evaluationByBin.get(sample.binIndex) ?? [];
    group.push(sample);
    evaluationByBin.set(sample.binIndex, group);
  }
  const expectedCalibrationError = covered.length === 0 ? null :
    [...evaluationByBin.entries()].reduce((sum, [binIndex, samples]) => {
      const predicted = bins[binIndex].empiricalAccuracy!;
      const observed = samples.filter(sample => sample.outcome).length / samples.length;
      return sum + samples.length / covered.length * Math.abs(predicted - observed);
    }, 0);

  return Object.freeze({
    status: coverage === 1 && evaluation.length > 0 ? "calibrated" : "insufficient_samples",
    bins,
    calibratedSamples,
    coverage,
    brierScore,
    expectedCalibrationError,
  });
}
