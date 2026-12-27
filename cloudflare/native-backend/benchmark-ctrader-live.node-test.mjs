import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { evaluateBenchmark, percentile, summarizeSamples } from "./benchmark-ctrader-live.mjs";

test("cTrader benchmark latency statistics are deterministic", () => {
  assert.equal(percentile([1, 2, 3, 4, 5], 0.95), 5);
  assert.deepEqual(summarizeSamples([2, 4]), {
    samples: 2, min_ms: 2, p50_ms: 2, p95_ms: 4, p99_ms: 4, max_ms: 4, mean_ms: 3,
  });
  assert.equal(summarizeSamples([]).p95_ms, null);
});

test("cTrader benchmark fails closed when provider proof is incomplete", () => {
  const report = {
    events: { spot_quote: 1, depth_delta: 2 },
    order_book: { quote_count_end: 1 },
    readiness: { depth_book_usable: false, market_data_ready: false, market_data_fresh: false },
    shutdown: { unsubscribe_confirmed: false, transport_close_confirmed: true,
      reconnect_unsubscribe_confirmed: false, reconnect_transport_close_confirmed: false },
    reconnect: { status: "reconnect_failed" },
    errors: ["depth_resync_required"],
  };
  evaluateBenchmark(report, { minDepthEvents: 10 });
  assert.equal(report.acceptance.status, "FAIL");
  assert.ok(report.acceptance.failures.includes("insufficient_depth_delta_events"));
  assert.ok(report.acceptance.failures.includes("depth_book_invalidated"));
  assert.ok(report.acceptance.failures.includes("market_data_not_ready"));
  assert.ok(report.acceptance.failures.includes("market_data_stale"));
  assert.ok(report.acceptance.failures.includes("unsubscribe_not_confirmed"));
  assert.ok(report.acceptance.failures.includes("reconnect_unsubscribe_not_confirmed"));
  assert.ok(report.acceptance.failures.includes("reconnect_transport_close_not_confirmed"));
  assert.ok(report.acceptance.failures.includes("reconnect_cycle_failed"));
});

test("cTrader benchmark fails closed on malformed event and depth counters", () => {
  const report = {
    events: { spot_quote: Number.NaN, depth_delta: Number.POSITIVE_INFINITY },
    order_book: { quote_count_end: 1.5 },
    readiness: { depth_book_usable: true, market_data_ready: true, market_data_fresh: true },
    shutdown: { unsubscribe_confirmed: true, transport_close_confirmed: true,
      reconnect_unsubscribe_confirmed: true, reconnect_transport_close_confirmed: true },
    reconnect: { status: "reconnected_and_stopped" },
    errors: [],
  };
  evaluateBenchmark(report);
  assert.equal(report.acceptance.status, "FAIL");
  assert.ok(report.acceptance.failures.includes("invalid_spot_quote_event_count"));
  assert.ok(report.acceptance.failures.includes("invalid_depth_delta_event_count"));
  assert.ok(report.acceptance.failures.includes("invalid_depth_quote_count"));
});

test("cTrader benchmark fails closed when event, depth, or error collections are missing", () => {
  const report = {
    readiness: { depth_book_usable: true, market_data_ready: true, market_data_fresh: true },
    shutdown: { unsubscribe_confirmed: true, transport_close_confirmed: true,
      reconnect_unsubscribe_confirmed: true, reconnect_transport_close_confirmed: true },
    reconnect: { status: "reconnected_and_stopped" },
  };
  evaluateBenchmark(report);
  assert.equal(report.acceptance.status, "FAIL");
  assert.ok(report.acceptance.failures.includes("invalid_spot_quote_event_count"));
  assert.ok(report.acceptance.failures.includes("invalid_depth_delta_event_count"));
  assert.ok(report.acceptance.failures.includes("invalid_depth_quote_count"));
  assert.ok(report.acceptance.failures.includes("invalid_error_collection"));
});

test("cTrader benchmark rejects an invalid configured minimum depth count", () => {
  const report = {
    events: { spot_quote: 1, depth_delta: 10 },
    order_book: { quote_count_end: 1 },
    readiness: { depth_book_usable: true, market_data_ready: true, market_data_fresh: true },
    shutdown: { unsubscribe_confirmed: true, transport_close_confirmed: true,
      reconnect_unsubscribe_confirmed: true, reconnect_transport_close_confirmed: true },
    reconnect: { status: "reconnected_and_stopped" },
    errors: [],
  };
  evaluateBenchmark(report, { minDepthEvents: Number.NaN });
  assert.equal(report.acceptance.status, "FAIL");
  assert.ok(report.acceptance.failures.includes("invalid_minimum_depth_delta_events"));
});

test("cTrader benchmark passes only with real event, depth, reconnect and clean shutdown evidence", () => {
  const report = {
    events: { spot_quote: 3, depth_delta: 25 },
    order_book: { quote_count_end: 12 },
    readiness: { depth_book_usable: true, market_data_ready: true, market_data_fresh: true },
    shutdown: { unsubscribe_confirmed: true, transport_close_confirmed: true,
      reconnect_unsubscribe_confirmed: true, reconnect_transport_close_confirmed: true },
    reconnect: { status: "reconnected_and_stopped" },
    errors: [],
  };
  evaluateBenchmark(report, { minDepthEvents: 10 });
  assert.equal(report.acceptance.status, "PASS");
  assert.deepEqual(report.acceptance.failures, []);
});


test("cTrader workflow keeps arithmetic out of GitHub expressions and converts seconds safely", () => {
  const workflow = readFileSync(".github/workflows/ctrader-live-benchmark.yml", "utf8");
  assert.match(workflow, /CTRADER_BENCHMARK_DURATION_SECONDS: \$\{\{ inputs\.duration_seconds \}\}/);
  assert.match(workflow, /export CTRADER_BENCHMARK_DURATION_MS="\$\(\(CTRADER_BENCHMARK_DURATION_SECONDS \* 1000\)\)"/);
  assert.doesNotMatch(workflow, /\$\{\{[^}]*\*/);
});
