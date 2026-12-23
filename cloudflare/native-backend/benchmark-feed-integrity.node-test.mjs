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
    invalidInterarrivalSampleCount: 2,
    exchangeClockAgeThresholdMs: 5_000,
    exchangeClockSkewThresholdMs: 5_000,
    exchangeClockSkewCount: 0,
    exchangeClockAgeExceedanceCount: 1,
    exchangeClockAgeSampleCount: 4,
    invalidExchangeClockAgeSampleCount: 1,
    exchangeClockAgeInterpretation: "clock_difference_not_one_way_network_latency",
  });
  assert.equal(FEED_INTEGRITY_THRESHOLDS.interarrivalSpikeMs, 1_000);
});

test("live feed integrity handles empty samples without manufacturing observations", () => {
  const report = summarizeFeedIntegrity([], []);
  assert.equal(report.interarrivalSampleCount, 0);
  assert.equal(report.invalidInterarrivalSampleCount, 0);
  assert.equal(report.interarrivalSpikeCount, 0);
  assert.equal(report.exchangeClockAgeSampleCount, 0);
  assert.equal(report.invalidExchangeClockAgeSampleCount, 0);
  assert.equal(report.exchangeClockAgeExceedanceCount, 0);
});

test("live feed integrity reports rejected samples instead of silently hiding them", () => {
  const report = summarizeFeedIntegrity([1, -1, Number.NaN, "4"], [10, Number.POSITIVE_INFINITY, "20"]);
  assert.equal(report.interarrivalSampleCount, 1);
  assert.equal(report.invalidInterarrivalSampleCount, 3);
  assert.equal(report.exchangeClockAgeSampleCount, 1);
  assert.equal(report.invalidExchangeClockAgeSampleCount, 2);
});

test("live feed integrity rejects malformed sample collections", () => {
  assert.throws(() => summarizeFeedIntegrity(null, []), /must_be_arrays/);
  assert.throws(() => summarizeFeedIntegrity([], {}), /must_be_arrays/);
});


test("live feed integrity distinguishes a runner clock behind exchange time from stale exchange timestamps", () => {
  const report = summarizeFeedIntegrity([], [-5_001, -5_000, -250, 100, 5_001]);
  assert.equal(report.exchangeClockSkewThresholdMs, 5_000);
  assert.equal(report.exchangeClockSkewCount, 1);
  assert.equal(report.exchangeClockAgeExceedanceCount, 1);
  assert.equal(report.exchangeClockAgeSampleCount, 5);
  assert.equal(report.exchangeClockAgeInterpretation, "clock_difference_not_one_way_network_latency");
});
