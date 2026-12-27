import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { CtraderOpenApiLiveAdapter } from "./ctrader-openapi-live.mjs";

const SYMBOL = String(process.env.CTRADER_BENCHMARK_SYMBOL || "").trim();
const DURATION_MS = Number(process.env.CTRADER_BENCHMARK_DURATION_MS || 60_000);
const OUTPUT = process.env.CTRADER_BENCHMARK_OUTPUT || "ctrader-live-benchmark.json";
const MIN_DEPTH_EVENTS = Number(process.env.CTRADER_BENCHMARK_MIN_DEPTH_EVENTS || 10);
const MAX_START_MS = 30_000;
const MAX_STOP_MS = 8_000;

export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Number(sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)].toFixed(3));
}

export function summarizeSamples(values) {
  return {
    samples: values.length,
    min_ms: values.length ? Number(Math.min(...values).toFixed(3)) : null,
    p50_ms: percentile(values, 0.50),
    p95_ms: percentile(values, 0.95),
    p99_ms: percentile(values, 0.99),
    max_ms: values.length ? Number(Math.max(...values).toFixed(3)) : null,
    mean_ms: values.length
      ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(3))
      : null,
  };
}

function safeError(error) {
  const message = error instanceof Error ? error.message : "unknown_error";
  return message
    .replace(/(accessToken|refreshToken|clientSecret|client_secret|authorization)\s*[:=]\s*[^,\s]+/gi, "$1=[REDACTED]")
    .slice(0, 240);
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function buildMarkdown(report) {
  const rows = [
    ["Symbol", report.symbol],
    ["Elapsed", report.measured_duration_ms + " ms"],
    ["Frames", report.events.total],
    ["Spot quotes", report.events.spot_quote],
    ["Depth deltas", report.events.depth_delta],
    ["Throughput", report.throughput.events_per_second + " events/s"],
    ["Depth quote count (end)", report.order_book.quote_count_end],
    ["Depth revision (end)", report.order_book.revision_end],
    ["Depth integrity", report.order_book.integrity],
    ["Market data ready", String(report.readiness.market_data_ready)],
    ["Fresh at end", String(report.readiness.market_data_fresh)],
    ["Reconnect", report.reconnect.status],
    ["Unsubscribe confirmed", String(report.shutdown.unsubscribe_confirmed)],
    ["Transport close confirmed", String(report.shutdown.transport_close_confirmed)],
    ["Acceptance", report.acceptance.status],
  ];
  return [
    "# cTrader Open API live benchmark",
    "",
    "> Read-only provider session. Direct cTrader Open API measurement; not Cloudflare-to-Android E2E.",
    "",
    "| Metric | Result |",
    "|---|---:|",
    ...rows.map(([key, value]) => `| ${key} | ${value} |`),
    "",
    "## Latency / inter-arrival",
    "",
    "```json",
    JSON.stringify({
      local_receive_interarrival: report.latency.local_receive_interarrival,
      handler_processing: report.latency.handler_processing,
      event_age_at_report: report.latency.event_age_at_report,
    }, null, 2),
    "```",
    "",
    "## Limitations",
    "",
    ...report.limitations.map(item => "- " + item),
    "",
  ].join("\n");
}

export function evaluateBenchmark(report, { minDepthEvents = MIN_DEPTH_EVENTS } = {}) {
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    throw new TypeError("ctrader_benchmark_report_invalid");
  }
  const failures = [];
  const validCount = value => Number.isSafeInteger(value) && value >= 0;
  if (!Number.isSafeInteger(minDepthEvents) || minDepthEvents < 1) {
    failures.push("invalid_minimum_depth_delta_events");
  }
  const spotQuotes = report.events?.spot_quote;
  const depthDeltas = report.events?.depth_delta;
  const quoteCount = report.order_book?.quote_count_end;
  if (!validCount(spotQuotes)) failures.push("invalid_spot_quote_event_count");
  else if (spotQuotes < 1) failures.push("no_spot_quote_event");
  if (!validCount(depthDeltas)) failures.push("invalid_depth_delta_event_count");
  else if (Number.isSafeInteger(minDepthEvents) && minDepthEvents >= 1 && depthDeltas < minDepthEvents) {
    failures.push("insufficient_depth_delta_events");
  }
  if (!validCount(quoteCount)) failures.push("invalid_depth_quote_count");
  else if (quoteCount < 1) failures.push("empty_depth_book");
  if (report.readiness?.depth_book_usable !== true) failures.push("depth_book_invalidated");
  if (report.readiness?.market_data_ready !== true) failures.push("market_data_not_ready");
  if (report.readiness?.market_data_fresh !== true) failures.push("market_data_stale");
  if (report.shutdown?.unsubscribe_confirmed !== true) failures.push("unsubscribe_not_confirmed");
  if (report.shutdown?.transport_close_confirmed !== true) failures.push("transport_close_not_confirmed");
  if (report.shutdown?.reconnect_unsubscribe_confirmed !== true) failures.push("reconnect_unsubscribe_not_confirmed");
  if (report.shutdown?.reconnect_transport_close_confirmed !== true) failures.push("reconnect_transport_close_not_confirmed");
  if (report.reconnect?.status !== "reconnected_and_stopped") failures.push("reconnect_cycle_failed");
  if (!Array.isArray(report.errors)) failures.push("invalid_error_collection");
  else if (report.errors.length) failures.push("provider_or_transport_errors");
  report.acceptance = {
    status: failures.length ? "FAIL" : "PASS",
    failures,
    minimum_depth_delta_events: minDepthEvents,
  };
  return report;
}

async function run() {
  assert.match(SYMBOL, /^[A-Za-z0-9._-]{2,32}$/, "CTRADER_BENCHMARK_SYMBOL must be an exact broker symbol");
  assert.ok(Number.isSafeInteger(DURATION_MS) && DURATION_MS >= 30_000 && DURATION_MS <= 300_000,
    "CTRADER_BENCHMARK_DURATION_MS must be 30000..300000");
  assert.ok(Number.isSafeInteger(MIN_DEPTH_EVENTS) && MIN_DEPTH_EVENTS >= 1 && MIN_DEPTH_EVENTS <= 100_000);
  assert.equal(typeof WebSocket, "function", "Node.js native WebSocket API is required");
  const required = ["CTRADER_CLIENT_ID", "CTRADER_CLIENT_SECRET", "CTRADER_ACCESS_TOKEN", "CTRADER_ACCOUNT_ID"];
  for (const key of required) {
    assert.ok(typeof process.env[key] === "string" && process.env[key].trim(), "missing_" + key.toLowerCase());
  }

  const interarrival = [];
  const handlerMs = [];
  const eventAgeMs = [];
  const eventTypes = { spot_quote: 0, depth_delta: 0 };
  const errors = [];
  const startWall = new Date().toISOString();
  const started = performance.now();
  let previousReceive = null;
  let bytesApprox = 0;
  let maxQuoteCount = 0;
  let maxBidLevels = 0;
  let maxAskLevels = 0;
  let bestBid = null;
  let bestAsk = null;
  let spreadSamples = [];
  let lastDepthRevision = 0;
  let lastEventAt = null;
  let lastDepthChanges = { added: 0, updated: 0, deleted: 0 };
  const depthChangeTotals = { added: 0, updated: 0, deleted: 0 };
  let adapter;
  let measurementHealth = null;
  let measurementEventCounts = null;
  let measurementDurationMs = 0;
  let collectingMeasurement = true;
  const adapterStatuses = [];

  adapter = new CtraderOpenApiLiveAdapter({
    env: process.env,
    WebSocketImpl: WebSocket,
    timeoutMs: 12_000,
    heartbeatIntervalMs: 10_000,
    marketDataFreshnessMs: 30_000,
    onStatus: item => adapterStatuses.push({ status: item.status, at_ms: Number((performance.now() - started).toFixed(3)) }),
    onEvent: event => {
      if (!collectingMeasurement) return;
      const received = performance.now();
      const handlerStarted = received;
      if (previousReceive !== null) interarrival.push(received - previousReceive);
      previousReceive = received;
      eventTypes[event.type] = (eventTypes[event.type] || 0) + 1;
      lastEventAt = event.receivedAtMs;
      bytesApprox += Buffer.byteLength(JSON.stringify(event));
      if (Number.isSafeInteger(event.receivedAtMs)) {
        eventAgeMs.push(Math.max(0, Date.now() - event.receivedAtMs));
      }
      if (event.type === "depth_delta") {
        const depth = event.depth;
        if (depth) {
          maxQuoteCount = Math.max(maxQuoteCount, depth.quoteObservations?.length ?? 0);
          maxBidLevels = Math.max(maxBidLevels, depth.bids?.length ?? 0);
          maxAskLevels = Math.max(maxAskLevels, depth.asks?.length ?? 0);
          lastDepthRevision = depth.revision ?? lastDepthRevision;
          const bids = depth.bids || [];
          const asks = depth.asks || [];
          bestBid = bids[0]?.[0] ?? bestBid;
          bestAsk = asks[0]?.[0] ?? bestAsk;
          if (bestBid !== null && bestAsk !== null) {
            const bid = Number(bestBid), ask = Number(bestAsk);
            if (Number.isFinite(bid) && Number.isFinite(ask) && ask >= bid) {
              spreadSamples.push({ absolute: ask - bid, relative_bps: bid > 0 ? ((ask - bid) / bid) * 10_000 : null });
            }
          }
        }
        const changes = event.depthChanges || {};
        lastDepthChanges = {
          added: changes.added?.length ?? 0,
          updated: changes.updated?.length ?? 0,
          deleted: changes.deleted?.length ?? 0,
        };
        depthChangeTotals.added += lastDepthChanges.added;
        depthChangeTotals.updated += lastDepthChanges.updated;
        depthChangeTotals.deleted += lastDepthChanges.deleted;
      }
      handlerMs.push(performance.now() - handlerStarted);
    },
  });

  let startError = null;
  let stopResult = null;
  let reconnectStatus = "not_attempted";
  let reconnectError = null;
  let reconnectStop = null;
  let reconnectStartedMs = null;
  try {
    await withTimeout(adapter.start(SYMBOL), MAX_START_MS, "ctrader_benchmark_start_timeout");
    const measureUntil = performance.now() + DURATION_MS;
    while (performance.now() < measureUntil) {
      await new Promise(resolve => setTimeout(resolve, 250));
      const health = adapter.health();
      if (health.status === "error" || health.status === "disconnected" || health.status === "resync_required") {
        errors.push(health.lastError || health.status);
        break;
      }
    }
    measurementDurationMs = performance.now() - started;
    measurementHealth = adapter.health();
    measurementEventCounts = { ...eventTypes };
    collectingMeasurement = false;
  } catch (error) {
    measurementDurationMs = performance.now() - started;
    measurementHealth = adapter.health();
    measurementEventCounts = { ...eventTypes };
    collectingMeasurement = false;
    startError = safeError(error);
    errors.push(startError);
  } finally {
    if (adapter) {
      try { stopResult = await withTimeout(adapter.stop(), MAX_STOP_MS, "ctrader_benchmark_stop_timeout"); }
      catch (error) { errors.push(safeError(error)); }
    }
  }

  // One bounded reconnect cycle proves that the adapter can establish a fresh
  // authenticated session after a confirmed stop. It does not keep feeds active.
  if (stopResult?.transportCloseConfirmed === true && !startError) {
    try {
      reconnectStartedMs = performance.now();
      await withTimeout(adapter.start(SYMBOL), MAX_START_MS, "ctrader_benchmark_reconnect_timeout");
      const deadline = performance.now() + 15_000;
      while (performance.now() < deadline) {
        const health = adapter.health();
        if (health.receivedSpotEvents > 0 && health.receivedDepthEvents > 0) break;
        if (["error", "disconnected", "resync_required"].includes(health.status)) {
          throw new Error(health.lastError || health.status);
        }
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      const reconnectHealth = adapter.health();
      reconnectStatus = reconnectHealth.receivedSpotEvents > 0 && reconnectHealth.receivedDepthEvents > 0
        ? "reconnected_and_stopped" : "reconnected_without_both_event_types";
      reconnectStop = await withTimeout(adapter.stop(), MAX_STOP_MS, "ctrader_benchmark_reconnect_stop_timeout");
      if (reconnectStop.unsubscribeConfirmed !== true || reconnectStop.transportCloseConfirmed !== true) {
        reconnectStatus = "reconnect_cleanup_unconfirmed";
      }
    } catch (error) {
      reconnectError = safeError(error);
      errors.push(reconnectError);
      try { reconnectStop = await withTimeout(adapter.stop(), MAX_STOP_MS, "ctrader_benchmark_reconnect_cleanup_timeout"); }
      catch (stopError) { errors.push(safeError(stopError)); }
      reconnectStatus = "reconnect_failed";
    }
  }

  const elapsedMs = performance.now() - started;
  const finalHealth = measurementHealth || adapter.health();
  const measuredEventTypes = measurementEventCounts || { ...eventTypes };
  const totalEvents = measuredEventTypes.spot_quote + measuredEventTypes.depth_delta;
  const report = {
    benchmark: "ctrader_open_api_live_readonly_depth",
    data_source: "authenticated_live_ctrader_open_api",
    endpoint: process.env.CTRADER_ENDPOINT || "wss://live.ctraderapi.com:5036",
    symbol: SYMBOL,
    started_at_utc: startWall,
    measured_duration_ms: Number(measurementDurationMs.toFixed(2)),
    total_execution_duration_ms: Number(elapsedMs.toFixed(2)),
    phases: {
      initial_connect_ms: startError ? null : Number(((adapterStatuses.find(item => item.status === "live")?.at_ms) ?? null)),
      reconnect_connect_ms: reconnectStartedMs === null ? null : (() => { const live = adapterStatuses.filter(item => item.status === "live")[1]; return live ? Number((live.at_ms - reconnectStartedMs).toFixed(2)) : null; })(),
      reconnect_status: reconnectStatus,
    },
    events: {
      total: totalEvents,
      spot_quote: measuredEventTypes.spot_quote,
      depth_delta: measuredEventTypes.depth_delta,
      event_types: measuredEventTypes,
    },
    throughput: {
      events_per_second: Number((totalEvents / Math.max(0.001, measurementDurationMs / 1000)).toFixed(3)),
      depth_deltas_per_second: Number((measuredEventTypes.depth_delta / Math.max(0.001, DURATION_MS / 1000)).toFixed(3)),
      approximate_serialized_event_bytes: bytesApprox,
    },
    latency: {
      local_receive_interarrival: summarizeSamples(interarrival),
      handler_processing: summarizeSamples(handlerMs),
      event_age_at_report: summarizeSamples(eventAgeMs),
      note: "event age is local receive timestamp age; not one-way network latency. Clock offset is not independently measured.",
    },
    order_book: {
      quote_count_end: finalHealth.depthQuoteCount,
      quote_count_peak: maxQuoteCount,
      bid_quote_rows_peak: maxBidLevels,
      ask_quote_rows_peak: maxAskLevels,
      best_bid_end: bestBid,
      best_ask_end: bestAsk,
      spread_samples: spreadSamples.length,
      spread_absolute_mean: spreadSamples.length
        ? Number((spreadSamples.reduce((sum, item) => sum + item.absolute, 0) / spreadSamples.length).toFixed(10)) : null,
      spread_relative_bps_mean: spreadSamples.filter(item => item.relative_bps !== null).length
        ? Number((spreadSamples.filter(item => item.relative_bps !== null).reduce((sum, item) => sum + item.relative_bps, 0) /
          spreadSamples.filter(item => item.relative_bps !== null).length).toFixed(4)) : null,
      last_delta_changes: lastDepthChanges,
      total_delta_changes: depthChangeTotals,
      revision_end: finalHealth.depthRevision,
      revision_peak: lastDepthRevision,
      integrity: finalHealth.depthIntegrity,
      provider_sequence_available: finalHealth.depthSequenceAvailable,
      authoritative_snapshot_complete: finalHealth.depthSnapshotComplete,
      quote_delete_count: finalHealth.depthQuoteDeleteCount,
      observed_quote_lifetime_mean_ms: finalHealth.depthObservedLifetimeMeanMs,
      observed_quote_lifetime_max_ms: finalHealth.depthObservedLifetimeMaxMs,
    },
    readiness: {
      market_data_ready: finalHealth.marketDataReady,
      market_data_fresh: finalHealth.marketDataFresh,
      market_data_readiness: finalHealth.marketDataReadiness,
      depth_book_usable: finalHealth.depthBookUsable,
      last_spot_event_age_ms: finalHealth.lastSpotEventAgeMs,
      last_depth_event_age_ms: finalHealth.lastDepthEventAgeMs,
      freshness_threshold_ms: finalHealth.marketDataFreshnessThresholdMs,
    },
    shutdown: {
      unsubscribe_confirmed: stopResult?.unsubscribeConfirmed === true,
      transport_close_confirmed: stopResult?.transportCloseConfirmed === true,
      reconnect_unsubscribe_confirmed: reconnectStop?.unsubscribeConfirmed === true,
      reconnect_transport_close_confirmed: reconnectStop?.transportCloseConfirmed === true,
    },
    reconnect: { status: reconnectStatus, error: reconnectError },
    adapter_status_transitions: adapterStatuses,
    errors,
    start_error: startError,
    last_event_at_ms: lastEventAt,
    limitations: [
      "cTrader Open API depth payload has no provider sequence ID or authoritative snapshot-complete marker; the local book is an observation since subscription, not a gap-free exchange snapshot.",
      "Measured inter-arrival and event age are runner-local metrics; they are not one-way network latency.",
      "This direct-provider benchmark does not measure Cloudflare Worker ingress, Durable Object fan-out, mobile network, or Android rendering latency.",
      "Quote count is cTrader quote-ID observations; bid/ask level counts are distinct price rows after local aggregation is not implied.",
      "A successful run proves the selected account and symbol only, not every broker symbol or account.",
    ],
  };
  evaluateBenchmark(report);
  writeFileSync(OUTPUT, JSON.stringify(report, null, 2) + "\n");
  writeFileSync(OUTPUT.replace(/\.json$/i, ".md"), buildMarkdown(report));
  console.log(JSON.stringify(report, null, 2));
  if (report.acceptance.status !== "PASS") {
    console.error("cTrader live benchmark failed: " + report.acceptance.failures.join(", "));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(error => {
    console.error("CTRADER_LIVE_BENCHMARK_FATAL: " + safeError(error));
    process.exitCode = 1;
  });
}
