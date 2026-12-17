import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { SpotMarketHub } from "./spot-market-hub.mjs";
import {
  applyBinanceSpotDepthUpdate,
  createBinanceSpotDepthBook,
  createBinanceSpotIngestEnvelope,
} from "./binance-spot-adapter.mjs";

const SYMBOL = "BTCUSDT";
const CANONICAL_ID = "123e4567-e89b-42d3-a456-426614174000";
const ALLOWED = new Set([SYMBOL]);
const CLIENTS = 5;
const WARMUP = 50;
const SAMPLES = 1_000;

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = p => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
  return {
    samples: sorted.length,
    mean_ms: Number((sorted.reduce((a, b) => a + b, 0) / sorted.length).toFixed(4)),
    p50_ms: Number(at(0.50).toFixed(4)),
    p95_ms: Number(at(0.95).toFixed(4)),
    p99_ms: Number(at(0.99).toFixed(4)),
    max_ms: Number(sorted.at(-1).toFixed(4)),
  };
}

class FakeSql {
  constructor() { this.rows = new Map(); }
  exec(query, ...args) {
    if (query.includes("SELECT payload_json AS payload")) return { toArray: () => [] };
    if (query.includes("INSERT INTO spot_market_events")) {
      const [symbol, canonicalId, eventId, eventType, sequence, eventTime, receivedAt, payload] = args;
      this.rows.set(`${symbol}:${canonicalId}:${eventId}`, {
        symbol, canonicalId, eventId, eventType, sequence, eventTime, receivedAt, payload,
      });
      return { toArray: () => [] };
    }
    if (query.includes("DELETE FROM spot_market_events")) return { toArray: () => [] };
    if (query.startsWith("CREATE ") || query.startsWith("CREATE INDEX")) return { toArray: () => [] };
    throw new Error("Unexpected benchmark SQL: " + query);
  }
}

const sockets = Array.from({ length: CLIENTS }, () => ({
  readyState: 1,
  bufferedAmount: 0,
  sent: 0,
  deserializeAttachment: () => ({ symbol: SYMBOL, canonicalId: CANONICAL_ID }),
  send() { this.sent += 1; },
  close() { this.readyState = 3; },
}));
const ctx = {
  storage: { sql: new FakeSql() },
  getWebSockets: () => sockets,
  acceptWebSocket() {},
};
const env = {
  DB: {
    prepare(query) {
      return {
        bind() { return this; },
        async first() {
          if (query.includes("SELECT enabled")) return { enabled: 1 };
          if (query.includes("SELECT canonical_id AS canonicalId")) return { canonicalId: CANONICAL_ID };
          throw new Error("Unexpected benchmark D1 query: " + query);
        },
      };
    },
  },
  BINANCE_SPOT_SOURCE_APPROVED: "true",
  BINANCE_SPOT_PROVIDER_TERMS_VERIFIED: "true",
  BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED: "true",
  BINANCE_SPOT_ALLOWED_SYMBOLS: SYMBOL,
};
const hub = new SpotMarketHub(ctx, env);
const identity = {
  provider: "binance_spot", dataset: "SPOT", marketType: "spot",
  symbol: SYMBOL, baseAsset: "BTC", quoteAsset: "USDT",
  canonicalInstrumentId: CANONICAL_ID,
};

async function ingestOne(tradeId) {
  const frame = JSON.stringify({
    e: "trade", s: SYMBOL, t: tradeId, p: "65000.10", q: "0.002",
    T: 1760000000000 + tradeId, m: tradeId % 2 === 0,
  });
  const envelope = createBinanceSpotIngestEnvelope(frame, { allowedSymbols: ALLOWED, identity });
  const response = await hub.ingest(new Request("https://spot-benchmark.internal/internal/ingest", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(envelope),
  }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.accepted, true);
}

for (let i = 1; i <= WARMUP; i += 1) await ingestOne(i);
for (const socket of sockets) socket.sent = 0;
const ingestLatency = [];
const started = performance.now();
for (let i = WARMUP + 1; i <= WARMUP + SAMPLES; i += 1) {
  const before = performance.now();
  await ingestOne(i);
  ingestLatency.push(performance.now() - before);
}
const elapsedMs = performance.now() - started;
const expectedFanout = SAMPLES;
assert.deepEqual(sockets.map(socket => socket.sent), Array(CLIENTS).fill(expectedFanout));

let book = createBinanceSpotDepthBook({
  lastUpdateId: 100,
  bids: [["65000.00", "1.0"]],
  asks: [["65001.00", "1.0"]],
}, [{
  type: "depth_update", provider: "binance_spot", symbol: SYMBOL,
  firstUpdateId: 101, finalUpdateId: 101,
  bids: [["65000.00", "1.1"]], asks: [["65001.00", "0.9"]],
}], { symbol: SYMBOL });
assert.equal(book.status, "ready");
const depthLatency = [];
for (let i = 0; i < SAMPLES; i += 1) {
  const updateId = 102 + i;
  const event = {
    type: "depth_update", provider: "binance_spot", symbol: SYMBOL,
    firstUpdateId: updateId, finalUpdateId: updateId,
    bids: [["65000.00", (1.2 + i / 10000).toFixed(4)]],
    asks: [["65001.00", "0.9"]],
  };
  const before = performance.now();
  book = applyBinanceSpotDepthUpdate(book, event);
  depthLatency.push(performance.now() - before);
  assert.equal(book.status, "ready");
}
assert.equal(book.updateId, 101 + SAMPLES);

const report = {
  benchmark: "spot_adapter_depth_and_durable_object_fanout_synthetic",
  commit_sha: process.env.GITHUB_SHA || "local",
  data_source: "synthetic_fixtures_not_live_binance",
  environment: "GitHub Actions Linux runner; in-memory SQL/D1 and fake WebSocket clients",
  symbol: SYMBOL,
  warmup_events: WARMUP,
  measured_events: SAMPLES,
  subscribers: CLIENTS,
  delivered_frames: sockets.reduce((sum, socket) => sum + socket.sent, 0),
  ingest_fanout: {
    latency: stats(ingestLatency),
    events_per_second: Number((SAMPLES / (elapsedMs / 1000)).toFixed(2)),
    expected_frames_per_subscriber: expectedFanout,
    observed_frames_per_subscriber: sockets.map(socket => socket.sent),
  },
  depth_sequence_apply: {
    latency: stats(depthLatency),
    updates_applied: SAMPLES,
    final_update_id: book.updateId,
    final_book_status: book.status,
    partial_depth: book.partialDepth,
  },
  limits_and_caveats: [
    "This is a deterministic synthetic microbenchmark, not a Binance or Cloudflare production latency measurement.",
    "Fake SQL and fake sockets exclude network, D1, Durable Object scheduling, TLS, mobile radio, and Android rendering costs.",
    "Use the report only to compare code revisions on a comparable CI runner.",
  ],
};
const output = process.env.SPOT_BENCHMARK_OUTPUT || "/tmp/spot-market-benchmark.json";
writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
