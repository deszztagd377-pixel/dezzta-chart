import { describe, expect, it } from "vitest";
import {
  rollingMedian,
  rollingMad,
  normalizeByRollingVolatility,
  calibrateConfidence,
} from "./marketCalibrationStatistics";

describe("rolling robust market statistics", () => {
  it("computes a trailing median only after a complete finite window", () => {
    expect(rollingMedian([1, 100, 3, 4], 3)).toEqual([null, null, 3, 4]);
  });

  it("does not bridge missing observations in a rolling window", () => {
    expect(rollingMedian([1, Number.NaN, 3, 4], 2)).toEqual([null, null, null, 3.5]);
  });

  it("computes rolling median absolute deviation", () => {
    expect(rollingMad([1, 2, 3, 4], 3)).toEqual([null, null, 1, 1]);
  });
});

describe("rolling volatility normalization", () => {
  it("normalizes a log return against prior rolling median and MAD", () => {
    const result = normalizeByRollingVolatility([100, 101, 100.5, 102, 101, 103], 3);
    expect(result.slice(0, 4)).toEqual([null, null, null, null]);
    expect(result[4]).not.toBeNull();
    expect(Number.isFinite(result[4]!.normalized)).toBe(true);
    expect(result[5]).not.toBeNull();
  });

  it("fails closed when prior volatility is zero", () => {
    const result = normalizeByRollingVolatility([100, 110, 121, 133.1, 146.41], 3);
    expect(result[4]).toBeNull();
  });

  it("rejects invalid window sizes and non-positive prices", () => {
    expect(() => normalizeByRollingVolatility([1, 2], 0)).toThrow(RangeError);
    expect(() => normalizeByRollingVolatility([1, 0, 2], 1)).toThrow(RangeError);
  });
});

describe("out-of-sample confidence calibration", () => {
  it("fits empirical confidence bins on training data and evaluates separate samples", () => {
    const training = [
      { confidence: 0.1, outcome: false },
      { confidence: 0.2, outcome: false },
      { confidence: 0.8, outcome: true },
      { confidence: 0.9, outcome: true },
    ];
    const evaluation = [
      { confidence: 0.15, outcome: false },
      { confidence: 0.85, outcome: true },
    ];
    const result = calibrateConfidence(training, evaluation, { binCount: 2, minSamplesPerBin: 2 });
    expect(result.status).toBe("calibrated");
    expect(result.coverage).toBe(1);
    expect(result.brierScore).toBe(0);
    expect(result.expectedCalibrationError).toBe(0);
    expect(result.calibratedSamples.map(sample => sample.calibratedProbability)).toEqual([0, 1]);
  });

  it("returns no calibrated probability for under-populated bins", () => {
    const result = calibrateConfidence(
      [{ confidence: 0.9, outcome: true }],
      [{ confidence: 0.9, outcome: true }],
      { binCount: 2, minSamplesPerBin: 2 },
    );
    expect(result.status).toBe("insufficient_samples");
    expect(result.coverage).toBe(0);
    expect(result.calibratedSamples[0].calibratedProbability).toBeNull();
    expect(result.brierScore).toBeNull();
  });

  it("rejects invalid confidence observations and calibration options", () => {
    expect(() => calibrateConfidence(
      [{ confidence: 1.1, outcome: true }],
      [],
    )).toThrow(RangeError);
    expect(() => calibrateConfidence([], [], { binCount: 0 })).toThrow(RangeError);
  });
});
