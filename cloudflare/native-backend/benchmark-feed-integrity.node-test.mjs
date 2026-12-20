import test from "node:test";
import assert from "node:assert/strict";
import { FEED_INTEGRITY_THRESHOLDS, summarizeFeedIntegrity } from "./benchmark-feed-integrity.mjs";

test("live feed integrity counts interarrival spikes and exchange clock-age outliers", () => {
  const report = summarizeFeedIntegrity(
    [10, 999, 1_001, 2_500, -1, Number.NaN],
    [100, 5_000, 5_001, -250, Number.POSITIVE_INFINITY],
  );
  assert.deepEqual(report, {
    interarrivalSpikeThresholdMs: 1_000,
    interarrivalSpikeCount: 2,
    interarrivalSampleCount: 4,
    exchangeClockAgeThresholdMs: 5_000,
    exchangeClockAgeExceedanceCount: 1,
    exchangeClockAgeSampleCount: 4,
    exchangeClockAgeInterpretation: "clock_difference_not_one_way_network_latency",
  });
  assert.equal(FEED_INTEGRITY_THRESHOLDS.interarrivalSpikeMs, 1_000);
});

test("live feed integrity handles empty samples without manufacturing observations", () => {
  const report = summarizeFeedIntegrity([], []);
  assert.equal(report.interarrivalSampleCount, 0);
  assert.equal(report.interarrivalSpikeCount, 0);
  assert.equal(report.exchangeClockAgeSampleCount, 0);
  assert.equal(report.exchangeClockAgeExceedanceCount, 0);
});

test("live feed integrity rejects malformed sample collections", () => {
  assert.throws(() => summarizeFeedIntegrity(null, []), /must_be_arrays/);
  assert.throws(() => summarizeFeedIntegrity([], {}), /must_be_arrays/);
});
