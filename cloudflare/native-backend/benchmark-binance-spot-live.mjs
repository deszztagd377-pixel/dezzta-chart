import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

const SYMBOL = (process.env.LIVE_BENCHMARK_SYMBOL || "BTCUSDT").toUpperCase();
const DURATION_MS = Number(process.env.LIVE_BENCHMARK_DURATION_MS || 20_000);
assert.match(SYMBOL, /^[A-Z0-9]{5,24}$/);
assert.ok(Number.isSafeInteger(DURATION_MS) && DURATION_MS >= 10_000 && DURATION_MS <= 60_000);
assert.equal(typeof WebSocket, "function", "Node.js native WebSocket API is required");

const streams = [`${SYMBOL.toLowerCase()}@trade`, `${SYMBOL.toLowerCase()}@bookTicker`];
const url = "wss://stream.binance.com:443/stream?streams=" + streams.join("/");
const receivedAt = [];
const interarrivalMs = [];
const exchangeEventAgeMs = [];
const eventTypes = {};
let lastReceived = null;
let frames = 0;
let trades = 0;
let bookTickers = 0;
let bytes = 0;
let closeReason = null;
let connectionError = null;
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

const ws = new WebSocket(url);
const finished = new Promise((resolve, reject) => {
  const timeout = setTimeout(() => {
    closeReason = "measurement_window_complete";
    try { ws.close(1000, "benchmark_complete"); } catch {}
    resolve();
  }, DURATION_MS);

  ws.addEventListener("open", () => {
    receivedAt.push(performance.now());
  }, { once: true });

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
      eventTypes[payload.e || (payload.u !== undefined ? "bookTicker" : "unknown")] =
        (eventTypes[payload.e || (payload.u !== undefined ? "bookTicker" : "unknown")] || 0) + 1;
      if (payload.e === "trade") trades += 1;
      if (payload.e === "bookTicker" || (payload.e === undefined && payload.u !== undefined)) bookTickers += 1;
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
const elapsedMs = performance.now() - started;
if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
  try { ws.close(); } catch {}
}
const report = {
  benchmark: "binance_spot_live_public_websocket",
  data_source: "live_binance_spot_public_stream",
  source_endpoint: "wss://stream.binance.com:443",
  symbol: SYMBOL,
  streams,
  started_at_utc: startedAtIso,
  measured_duration_ms: Number(elapsedMs.toFixed(2)),
  frames_received: frames,
  trade_events: trades,
  book_ticker_events: bookTickers,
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
  execution_environment: "GitHub Actions runner; direct public Binance Spot WebSocket",
  cloudflare_ingest_and_downstream: "not_measured_no_production_deployment",
  android_physical_device: "not_measured",
  caveats: [
    "This is a real external Binance market-data feed measurement, not a synthetic fixture.",
    "It measures the CI runner's direct connection to Binance, not Cloudflare Durable Object or Android delivery latency.",
    "A successful result does not prove the application's full live path.",
  ],
};
const output = process.env.LIVE_BENCHMARK_OUTPUT || "binance-spot-live-benchmark.json";
writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
if (frames < 5 || trades === 0) {
  console.error("LIVE BENCHMARK FAILED: insufficient real Binance Spot trade frames.");
  process.exitCode = 1;
}
