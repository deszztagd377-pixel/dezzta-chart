export const FEED_INTEGRITY_THRESHOLDS = Object.freeze({
  interarrivalSpikeMs: 1_000,
  exchangeClockAgeMs: 5_000,
  exchangeClockSkewMs: 5_000,
});

/**
 * Summarize measured live-feed timing anomalies.
 * Exchange timestamp age is a clock-difference indicator, not one-way latency.
 */
export function summarizeFeedIntegrity(interarrivalMs, exchangeClockAgeMs) {
  if (!Array.isArray(interarrivalMs) || !Array.isArray(exchangeClockAgeMs)) {
    throw new TypeError("feed_integrity_samples_must_be_arrays");
  }
  const validInterarrival = interarrivalMs.filter(value =>
    typeof value === "number" && Number.isFinite(value) && value >= 0);
  const validExchangeAge = exchangeClockAgeMs.filter(value =>
    typeof value === "number" && Number.isFinite(value));
  return {
    interarrivalSpikeThresholdMs: FEED_INTEGRITY_THRESHOLDS.interarrivalSpikeMs,
    interarrivalSpikeCount: validInterarrival.filter(
      value => value > FEED_INTEGRITY_THRESHOLDS.interarrivalSpikeMs,
    ).length,
    interarrivalSampleCount: validInterarrival.length,
    invalidInterarrivalSampleCount: interarrivalMs.length - validInterarrival.length,
    exchangeClockAgeThresholdMs: FEED_INTEGRITY_THRESHOLDS.exchangeClockAgeMs,
    exchangeClockSkewThresholdMs: FEED_INTEGRITY_THRESHOLDS.exchangeClockSkewMs,
    exchangeClockSkewCount: validExchangeAge.filter(
      value => value < -FEED_INTEGRITY_THRESHOLDS.exchangeClockSkewMs,
    ).length,
    exchangeClockAgeExceedanceCount: validExchangeAge.filter(
      value => value > FEED_INTEGRITY_THRESHOLDS.exchangeClockAgeMs,
    ).length,
    exchangeClockAgeSampleCount: validExchangeAge.length,
    invalidExchangeClockAgeSampleCount: exchangeClockAgeMs.length - validExchangeAge.length,
    exchangeClockAgeInterpretation: "clock_difference_not_one_way_network_latency",
  };
}
