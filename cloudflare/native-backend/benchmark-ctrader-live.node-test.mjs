import test from "node:test";
import assert from "node:assert/strict";
import { summarizeCtraderBenchmark } from "./benchmark-ctrader-live.mjs";

test("summarizes observed cTrader event timing without inventing sequence integrity", () => {
  const result = summarizeCtraderBenchmark({
    interarrivalMs: [8, 2, 4, 16, 10],
    eventProcessingMs: [0.2, 0.5, 0.1],
  });
  assert.deepEqual(result.interarrival_ms, {
    samples: 5, mean: 8, p50: 8, p95: 16, p99: 16, max: 16,
  });
  assert.deepEqual(result.callback_processing_ms, {
    samples: 3, mean: 0.267, p95: 0.5, max: 0.5,
  });
});

test("returns null timing metrics when no live provider events were observed", () => {
  const result = summarizeCtraderBenchmark({ interarrivalMs: [], eventProcessingMs: [] });
  assert.equal(result.interarrival_ms.samples, 0);
  assert.equal(result.interarrival_ms.p95, null);
  assert.equal(result.callback_processing_ms.p95, null);
});
