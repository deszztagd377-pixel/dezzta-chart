import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import {
  applyBinanceSpotDepthUpdate,
  createBinanceSpotDepthBook,
  getBinanceSpotBestBidAsk,
  parseBinanceSpotMessage,
} from "./binance-spot-adapter.mjs";
import { SPOT_DAILY_QUOTA_POLICY } from "./spot-daily-quota-guard.mjs";

const SYMBOL = (process.env.LIVE_BENCHMARK_SYMBOL || "BTCUSDT").toUpperCase();
const DURATION_MS = Number(process.env.LIVE_BENCHMARK_DURATION_MS || 15_000);
const MAX_DEPTH_BUFFER = 2_000;
assert.match(SYMBOL, /^[A-Z0-9]{5,24}$/);
assert.ok(Number.isSafeInteger(DURATION_MS) && DURATION_MS >= 10_000 && DURATION_MS <= 60_000);
assert.equal(typeof WebSocket, "function", "Node.js native WebSocket API is required");

const streams = [
  `${SYMBOL.toLowerCase()}@aggTrade`,
  `${SYMBOL.toLowerCase()}@bookTicker`,
  `${SYMBOL.toLowerCase()}@kline_1m`,
  `${SYMBOL.toLowerCase()}@depth@100ms`,
];
const url = "wss://data-stream.binance.vision/stream?streams=" + streams.join("/");
const interarrivalMs = [];
const exchangeEventAgeMs = [];
const eventTypes = {};
let lastReceived = null;
let frames = 0;
let trades = 0;
let bookTickerEvents = 0;
let lastBookTicker = null;
let topOfBookSamples = 0;
let lastTopOfBook = null;
let klines = 0;
let depthEvents = 0;
let bytes = 0;
let closeReason = null;
let connectionError = null;
let depthSyncStatus = "waiting_for_stream";
let depthSyncError = null;
let depthSnapshotAttempts = 0;
let depthSequenceGaps = 0;
let depthBook = null;
let depthBuffer = [];
let depthSyncPromise = null;
let depthSnapshot = null;
let depthSnapshotRetryAfterMs = 0;
let depthUpdatesApplied = 0;
const startedAtIso = new Date().toISOString();
const started = performance.now();

const percentile = (values, p) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Number(sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)].toFixed(3));
};
const stats = values => ({
  samples: values.length,
  p50_ms: percentile(values, 0.50),
  p95_ms: percentile(values, 0.95),
  p99_ms: percentile(values, 0.99),
  max_ms: values.length ? Number(Math.max(...values).toFixed(3)) : null,
});

function recordTopOfBook() {
  const top = getBinanceSpotBestBidAsk(depthBook);
  if (!top) return;
  topOfBookSamples += 1;
  lastTopOfBook = top;
}

async function synchronizeDepth() {
  if (depthSyncPromise) return depthSyncPromise;
  depthSyncStatus = "syncing";
  depthSyncPromise = (async () => {
    // Reuse one snapshot while the ordered stream catches up to its update ID.
    // Repeated REST snapshots can continually leap ahead of the buffered events.
    if (depthSnapshotRetryAfterMs > Date.now()) return;
    if (!depthSnapshot) {
      depthSnapshotAttempts += 1;
      const response = await fetch(
        `https://data-api.binance.vision/api/v3/depth?symbol=${encodeURIComponent(SYMBOL)}&limit=1000`,
        {
          redirect: "error",
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(5_000),
        },
      );
      if (!response.ok) throw new Error(`depth_snapshot_http_${response.status}`);
      const text = await response.text();
      if (Buffer.byteLength(text) > 1_000_000) throw new Error("depth_snapshot_too_large");
      depthSnapshot = JSON.parse(text);
    }

    const buffered = [...depthBuffer];
    const initial = createBinanceSpotDepthBook(depthSnapshot, buffered, { symbol: SYMBOL });
    if (initial.status === "syncing") {
      // Keep this snapshot and wait for another depth frame to arrive.
      depthSyncStatus = "syncing";
      return;
    }
    if (initial.status !== "ready") {
      depthSequenceGaps += 1;
      depthSnapshot = null;
      depthSnapshotRetryAfterMs = Date.now() + 500;
      depthSyncStatus = "syncing";
      return;
    }

    depthBuffer = depthBuffer.filter(event => event.finalUpdateId > initial.updateId);
    let current = initial;
    let resync = false;
    while (depthBuffer.length) {
      const batch = depthBuffer.splice(0);
      for (let index = 0; index < batch.length; index += 1) {
        const next = applyBinanceSpotDepthUpdate(current, batch[index]);
        if (next.status !== "ready") {
          depthBuffer.unshift(...batch.slice(index));
          depthSequenceGaps += 1;
          resync = true;
          break;
        }
        current = next;
        depthUpdatesApplied += 1;
      }
      if (resync) break;
    }
    if (resync) {
      depthBook = null;
      depthSnapshot = null;
      depthSnapshotRetryAfterMs = Date.now() + 500;
      depthSyncStatus = "syncing";
      return;
    }
    depthBook = current;
    depthSyncStatus = "ready";
    recordTopOfBook();
    depthSyncError = null;
    depthSnapshot = null;
    depthSnapshotRetryAfterMs = 0;
  })().catch(error => {
    depthSyncStatus = "error";
    depthSyncError = error instanceof Error ? error.message : "unknown_depth_sync_error";
  }).finally(() => {
    depthSyncPromise = null;
  });
  return depthSyncPromise;
}

const ws = new WebSocket(url);
const finished = new Promise((resolve, reject) => {
  const timeout = setTimeout(() => {
    closeReason = "measurement_window_complete";
    try { ws.close(1000, "benchmark_complete"); } catch {}
    resolve();
  }, DURATION_MS);

  ws.addEventListener("message", async event => {
    try {
      let raw;
      if (typeof event.data === "string") raw = event.data;
      else if (event.data instanceof ArrayBuffer) raw = new TextDecoder().decode(event.data);
      else if (typeof Blob !== "undefined" && event.data instanceof Blob) raw = await event.data.text();
      else throw new TypeError("Unsupported WebSocket message type");
      bytes += Buffer.byteLength(raw);
      const frame = JSON.parse(raw);
      const payload = frame.data ?? frame;
      const now = performance.now();
      if (lastReceived !== null) interarrivalMs.push(now - lastReceived);
      lastReceived = now;
      frames += 1;
      const type = payload.e || (payload.u !== undefined && payload.s !== undefined && payload.b !== undefined && payload.B !== undefined && payload.a !== undefined && payload.A !== undefined ? "bookTicker" : "unknown");
      eventTypes[type] = (eventTypes[type] || 0) + 1;
      if (payload.e === "trade" || payload.e === "aggTrade") trades += 1;
      if (payload.e === "bookTicker" || (payload.e === undefined &&
          payload.s !== undefined && payload.u !== undefined &&
          payload.b !== undefined && payload.B !== undefined &&
          payload.a !== undefined && payload.A !== undefined)) {
        if (payload.s !== SYMBOL || ![payload.b, payload.B, payload.a, payload.A].every(value =>
          typeof value === "string" && /^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value)
        ) || Number(payload.b) <= 0 || Number(payload.a) <= 0 || Number(payload.B) < 0 || Number(payload.A) < 0) {
          throw new TypeError("Invalid Binance bookTicker payload or symbol");
        }
        bookTickerEvents += 1;
        lastBookTicker = {
          symbol: payload.s,
          bidPrice: payload.b,
          bidQuantity: payload.B,
          askPrice: payload.a,
          askQuantity: payload.A,
          eventTime: Number.isSafeInteger(payload.E) ? payload.E : null,
        };
      }
      if (payload.e === "kline") klines += 1;
      if (payload.e === "depthUpdate") {
        const parsed = parseBinanceSpotMessage(frame, { allowedSymbols: new Set([SYMBOL]) });
        depthEvents += 1;
        if (depthBuffer.length >= MAX_DEPTH_BUFFER) {
          depthBuffer.length = 0;
          depthBook = null;
          depthSyncStatus = "buffer_overflow";
          depthSyncError = "depth_buffer_limit_exceeded";
          depthSequenceGaps += 1;
          void synchronizeDepth();
        } else if (depthSyncStatus !== "ready" || !depthBook) {
          depthBuffer.push(parsed);
          void synchronizeDepth();
        } else {
          const next = applyBinanceSpotDepthUpdate(depthBook, parsed);
          if (next.status === "ready") {
            depthBook = next;
            depthUpdatesApplied += 1;
            recordTopOfBook();
          } else {
            depthSequenceGaps += 1;
            depthBook = null;
            depthSyncStatus = "syncing";
            depthBuffer.push(parsed);
            void synchronizeDepth();
          }
        }
      }
      const eventTime = payload.T ?? payload.E;
      if (Number.isSafeInteger(eventTime)) exchangeEventAgeMs.push(Date.now() - eventTime);
    } catch (error) {
      clearTimeout(timeout);
      reject(error);
    }
  });

  ws.addEventListener("error", () => {
    clearTimeout(timeout);
    reject(new Error("Binance public WebSocket connection failed"));
  }, { once: true });

  ws.addEventListener("close", event => {
    clearTimeout(timeout);
    closeReason ||= `socket_closed_${event.code}`;
    resolve();
  }, { once: true });
});

try { await finished; } catch (error) { connectionError = error instanceof Error ? error.message : "unknown_connection_error"; }
if (depthSyncPromise) await depthSyncPromise;
const elapsedMs = performance.now() - started;
const productionFrameCount = frames - bookTickerEvents;
if (productionFrameCount < 0) throw new Error("invalid_production_frame_count");
const productionDoRequestUnitsPerMinute =
  (productionFrameCount / (elapsedMs / 60_000)) /
  SPOT_DAILY_QUOTA_POLICY.incomingWebSocketMessageRatio;
const productionDoRequestUnitsPerMaxActiveWindow = Math.ceil(
  productionDoRequestUnitsPerMinute *
  (SPOT_DAILY_QUOTA_POLICY.maxActiveDurationMsPerUtcDay / 60_000),
);
if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
  try { ws.close(); } catch {}
}
const report = {
  benchmark: "binance_spot_live_public_websocket_and_depth",
  data_source: "live_binance_spot_public_market_data",
  websocket_endpoint: "wss://data-stream.binance.vision",
  rest_snapshot_endpoint: "https://data-api.binance.vision/api/v3/depth",
  symbol: SYMBOL,
  streams,
  started_at_utc: startedAtIso,
  measured_duration_ms: Number(elapsedMs.toFixed(2)),
  frames_received: frames,
  trade_events: trades,
  book_ticker_stream_enabled: true,
  book_ticker_events: bookTickerEvents,
  book_ticker_top_of_book: lastBookTicker,
  kline_events: klines,
  depth_derived_top_of_book: {
    samples: topOfBookSamples,
    last_update_id: lastTopOfBook?.updateId ?? null,
    bid_price: lastTopOfBook?.bidPrice ?? null,
    bid_quantity: lastTopOfBook?.bidQuantity ?? null,
    ask_price: lastTopOfBook?.askPrice ?? null,
    ask_quantity: lastTopOfBook?.askQuantity ?? null,
    spread: lastTopOfBook?.spread ?? null,
    source: "synchronized_depth_book",
  },
  conservative_do_request_units_per_minute_20_to_1: Number(((frames / (elapsedMs / 60_000)) / 20).toFixed(2)),
  conservative_do_request_units_per_day_24h_20_to_1: Math.ceil((frames / (elapsedMs / 60_000)) / 20 * 1_440),
  production_stream_projection: {
    streams: [
      `${SYMBOL.toLowerCase()}@aggTrade`,
      `${SYMBOL.toLowerCase()}@kline_1m`,
      `${SYMBOL.toLowerCase()}@depth@100ms`,
    ],
    excluded_benchmark_only_streams: [`${SYMBOL.toLowerCase()}@bookTicker`],
    production_frames_received: productionFrameCount,
    conservative_do_request_units_per_minute_20_to_1: Number(productionDoRequestUnitsPerMinute.toFixed(2)),
    conservative_do_request_units_per_24h_continuous: Math.ceil(productionDoRequestUnitsPerMinute * 1_440),
    conservative_do_request_units_at_max_daily_active_window: productionDoRequestUnitsPerMaxActiveWindow,
    internal_daily_request_unit_budget: SPOT_DAILY_QUOTA_POLICY.maxRequestUnitsPerUtcDay,
    internal_budget_headroom_at_max_active_window:
      SPOT_DAILY_QUOTA_POLICY.maxRequestUnitsPerUtcDay - productionDoRequestUnitsPerMaxActiveWindow,
    max_daily_active_duration_ms: SPOT_DAILY_QUOTA_POLICY.maxActiveDurationMsPerUtcDay,
  },
  billing_assumption: "Incoming WebSocket message 20:1 estimate only; production projection excludes benchmark-only bookTicker. Actual Cloudflare usage must be verified from account analytics.",
  depth_update_events: depthEvents,
  depth_sync: {
    status: depthSyncStatus,
    snapshot_attempts: depthSnapshotAttempts,
    sequence_gaps: depthSequenceGaps,
    updates_applied: depthUpdatesApplied,
    last_update_id: depthBook?.updateId ?? null,
    visible_bid_levels: depthBook?.bids?.length ?? 0,
    visible_ask_levels: depthBook?.asks?.length ?? 0,
    error: depthSyncError,
  },
  bytes_received: bytes,
  throughput_frames_per_second: Number((frames / (elapsedMs / 1000)).toFixed(3)),
  interarrival_latency: stats(interarrivalMs),
  exchange_timestamp_minus_local_receive_ms: {
    ...stats(exchangeEventAgeMs),
    note: "Clock-difference indicator only; not one-way network latency. Depends on runner clock synchronization.",
  },
  event_types: eventTypes,
  close_reason: closeReason,
  connection_error: connectionError,
  execution_environment: "GitHub Actions runner; direct Binance public market-data endpoints",
  cloudflare_ingest_and_downstream: "not_measured_no_production_deployment",
  android_physical_device: "not_measured",
  caveats: [
    "This is a real public Binance Spot feed and REST snapshot measurement, not a synthetic fixture.",
    "It measures the CI runner's direct connection, not Cloudflare Durable Object or Android delivery latency.",
    "Exchange timestamp minus local receive time is clock-difference telemetry, not true one-way network latency.",
    "A successful result does not prove the application's complete production path.",
    "bookTicker is benchmark-only; production upstream subscribes to aggTrade, kline_1m and depth@100ms, deriving top-of-book from synchronized depth.",
    "Production quota projection is a rate estimate against the code's internal daily budget, not a Cloudflare billing measurement.",
  ],
};
const output = process.env.LIVE_BENCHMARK_OUTPUT || "binance-spot-live-benchmark.json";
writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
if (
  frames < 100 ||
  trades === 0 ||
  bookTickerEvents === 0 ||
  !lastBookTicker ||
  topOfBookSamples === 0 ||
  klines === 0 ||
  depthEvents === 0 ||
  depthSyncStatus !== "ready" ||
  depthUpdatesApplied === 0 ||
  !depthBook ||
  productionDoRequestUnitsPerMaxActiveWindow > SPOT_DAILY_QUOTA_POLICY.maxRequestUnitsPerUtcDay ||
  depthBook.bids.length === 0 ||
  depthBook.asks.length === 0 ||
  connectionError !== null
) {
  console.error("LIVE BENCHMARK FAILED: minimum real trade/bookTicker/Kline traffic, synchronized depth-derived top-of-book, applied depth updates, or clean connection proof is incomplete.");
  process.exitCode = 1;
}