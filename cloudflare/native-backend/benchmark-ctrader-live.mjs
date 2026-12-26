import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import { CtraderOpenApiLiveAdapter } from "./ctrader-openapi-live.mjs";

function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return Number(sorted[index].toFixed(3));
}

export function summarizeCtraderBenchmark(samples) {
  const interarrival = samples.interarrivalMs.filter(Number.isFinite);
  const durations = samples.eventProcessingMs.filter(Number.isFinite);
  const sorted = [...interarrival].sort((a, b) => a - b);
  const mean = values => values.length
    ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(3))
    : null;
  return {
    interarrival_ms: {
      samples: sorted.length,
      mean: mean(sorted),
      p50: percentile(sorted, 0.50),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99),
      max: sorted.length ? Number(sorted.at(-1).toFixed(3)) : null,
    },
    callback_processing_ms: {
      samples: durations.length,
      mean: mean(durations),
      p95: percentile(durations, 0.95),
      max: durations.length ? Number(durations.reduce((max, value) => Math.max(max, value), -Infinity).toFixed(3)) : null,
    },
  };
}

function requiredEnv(name) {
  const value = process.env[name];
  assert.equal(typeof value, "string", `missing_${name.toLowerCase()}`);
  assert.ok(value.trim(), `missing_${name.toLowerCase()}`);
  return value.trim();
}

async function run() {
  const symbol = requiredEnv("CTRADER_SYMBOL");
  const durationMs = Number(process.env.CTRADER_BENCHMARK_DURATION_MS || 30_000);
  assert.ok(Number.isSafeInteger(durationMs) && durationMs >= 15_000 && durationMs <= 120_000,
    "CTRADER_BENCHMARK_DURATION_MS must be 15000..120000");
  assert.equal(typeof WebSocket, "function", "Node.js native WebSocket API is required");

  const env = {
    CTRADER_CLIENT_ID: requiredEnv("CTRADER_CLIENT_ID"),
    CTRADER_CLIENT_SECRET: requiredEnv("CTRADER_CLIENT_SECRET"),
    CTRADER_ACCESS_TOKEN: requiredEnv("CTRADER_ACCESS_TOKEN"),
    CTRADER_ACCOUNT_ID: requiredEnv("CTRADER_ACCOUNT_ID"),
    CTRADER_SYMBOL: symbol,
    CTRADER_ENDPOINT: process.env.CTRADER_ENDPOINT || "wss://live.ctraderapi.com:5036",
  };
  const startedAt = new Date().toISOString();
  const started = performance.now();
  const interarrivalMs = [];
  const eventProcessingMs = [];
  const eventTypes = {};
  const statuses = [];
  let previousReceiveAt = null;
  let depthEvents = 0;
  let spotEvents = 0;
  let depthAdded = 0;
  let depthUpdated = 0;
  let depthDeleted = 0;
  let maxVisibleBidLevels = 0;
  let maxVisibleAskLevels = 0;
  let maxVisibleQuotes = 0;
  let lastDepthQuoteCount = 0;
  let callbackFailures = 0;
  let adapter;
  let initialHealth;
  let measurementHealth = null;
  let stopResult = null;
  let benchmarkError = null;

  adapter = new CtraderOpenApiLiveAdapter({
    env,
    onStatus: status => statuses.push(status.status),
    onEvent: event => {
      const callbackStarted = performance.now();
      try {
        eventTypes[event.type] = (eventTypes[event.type] || 0) + 1;
        if (previousReceiveAt !== null) interarrivalMs.push(event.receivedAtMs - previousReceiveAt);
        previousReceiveAt = event.receivedAtMs;
        if (event.type === "spot_quote") spotEvents += 1;
        if (event.type === "depth_delta") {
          depthEvents += 1;
          depthAdded += event.depthChanges?.added?.length ?? 0;
          depthUpdated += event.depthChanges?.updated?.length ?? 0;
          depthDeleted += event.depthChanges?.deleted?.length ?? 0;
          const bids = event.depth?.bids?.length ?? 0;
          const asks = event.depth?.asks?.length ?? 0;
          maxVisibleBidLevels = Math.max(maxVisibleBidLevels, bids);
          maxVisibleAskLevels = Math.max(maxVisibleAskLevels, asks);
          maxVisibleQuotes = Math.max(maxVisibleQuotes, bids + asks);
          lastDepthQuoteCount = event.depth?.quoteCount ?? bids + asks;
        }
      } catch {
        callbackFailures += 1;
      } finally {
        eventProcessingMs.push(performance.now() - callbackStarted);
      }
    },
  });

  try {
    initialHealth = await adapter.start(symbol);
    const measurementStarted = performance.now();
    await new Promise(resolve => setTimeout(resolve, durationMs));
    measurementHealth = adapter.health();
    var measuredWindowMs = performance.now() - measurementStarted;
  } catch (error) {
    benchmarkError = error instanceof Error ? error.message : "ctrader_benchmark_failed";
  } finally {
    if (adapter) stopResult = await adapter.stop().catch(error => ({
      stopped: false, unsubscribeConfirmed: false,
      transportCloseConfirmed: false,
      error: error instanceof Error ? error.message : "ctrader_stop_failed",
    }));
  }

  const elapsedMs = performance.now() - started;
  const finalHealth = adapter?.health() ?? null;
  const report = {
    benchmark: "ctrader_open_api_authenticated_live_market_depth",
    data_source: "authenticated_live_ctrader_open_api",
    endpoint: env.CTRADER_ENDPOINT,
    symbol,
    started_at_utc: startedAt,
    setup_and_shutdown_inclusive_duration_ms: Number(elapsedMs.toFixed(2)),
    measured_duration_ms: Number((measuredWindowMs ?? 0).toFixed(2)),
    events: {
      total: measurementHealth?.receivedEvents ?? finalHealth?.receivedEvents ?? 0,
      spot_quotes: spotEvents,
      depth_deltas: depthEvents,
      depth_quote_additions: depthAdded,
      depth_quote_updates: depthUpdated,
      depth_quote_deletions: depthDeleted,
      event_types: eventTypes,
    },
    throughput_events_per_second: Number(((spotEvents + depthEvents) / (elapsedMs / 1000)).toFixed(3)),
    depth_book_observation: {
      max_visible_bid_levels: maxVisibleBidLevels,
      max_visible_ask_levels: maxVisibleAskLevels,
      max_visible_quotes: maxVisibleQuotes,
      last_visible_quote_count: lastDepthQuoteCount,
      revision: measurementHealth?.depthRevision ?? 0,
      provider_sequence_available: measurementHealth?.depthSequenceAvailable ?? false,
      authoritative_snapshot_complete: measurementHealth?.depthSnapshotComplete ?? false,
      integrity: measurementHealth?.depthIntegrity ?? "not_observed",
      resync_required: measurementHealth?.depthBookUsable === false,
      quote_delete_count: measurementHealth?.depthQuoteDeleteCount ?? 0,
      observed_quote_lifetime_mean_ms: measurementHealth?.depthObservedLifetimeMeanMs ?? null,
      observed_quote_lifetime_max_ms: measurementHealth?.depthObservedLifetimeMaxMs ?? null,
    },
    timing: summarizeCtraderBenchmark({ interarrivalMs, eventProcessingMs }),
    readiness: {
      initial: initialHealth?.marketDataReadiness ?? "not_started",
      at_measurement_end: measurementHealth?.marketDataReadiness ?? "not_started",
      market_data_ready: measurementHealth?.marketDataReady === true,
      market_data_fresh: measurementHealth?.marketDataFresh === true,
      freshness_threshold_ms: measurementHealth?.marketDataFreshnessThresholdMs ?? null,
    },
    lifecycle: {
      statuses,
      unsubscribe_confirmed: stopResult?.unsubscribeConfirmed === true,
      transport_close_confirmed: stopResult?.transportCloseConfirmed === true,
      stopped: stopResult?.stopped === true,
      final_connected: finalHealth?.connected === true,
    },
    callback_failures: callbackFailures,
    connection_error: benchmarkError,
    execution_environment: "GitHub Actions runner; direct authenticated cTrader Open API WebSocket",
    cloudflare_worker_to_android: "not_measured",
    integrity_limits: [
      "cTrader Open API depth events do not expose a provider sequence ID in this adapter; sequence gaps and replay cannot be certified.",
      "The adapter does not receive an authoritative complete depth snapshot; this report measures observed deltas and the bounded local quote book only.",
      "Interarrival is local callback spacing, not one-way network latency.",
      "This direct provider benchmark does not prove Cloudflare Worker-to-Android delivery.",
    ],
  };

  const output = process.env.CTRADER_BENCHMARK_OUTPUT || "ctrader-live-depth-benchmark.json";
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));

  assert.equal(benchmarkError, null, `cTrader benchmark connection failed: ${benchmarkError}`);
  assert.ok(spotEvents > 0, "no authenticated live cTrader spot quote observed");
  assert.ok(depthEvents > 0, "no authenticated live cTrader depth delta observed");
  assert.ok(maxVisibleQuotes > 0, "live cTrader depth deltas produced no visible book quotes");
  assert.equal(callbackFailures, 0, "market-data event callback failed");
  assert.equal(measurementHealth?.marketDataReady, true, "adapter did not reach marketDataReady");
  assert.equal(measurementHealth?.marketDataFresh, true, "market data became stale during benchmark");
  assert.equal(measurementHealth?.depthBookUsable, true, "depth book was invalidated and requires resync");
  assert.equal(stopResult?.unsubscribeConfirmed, true, "cTrader spot/depth unsubscribe was not confirmed");
  assert.equal(stopResult?.transportCloseConfirmed, true, "cTrader WebSocket close was not confirmed");
  assert.equal(stopResult?.stopped, true, "cTrader adapter did not stop cleanly");
  assert.equal(finalHealth?.connected, false, "cTrader socket remained connected after benchmark");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run();
}
