import assert from "node:assert/strict";
import test from "node:test";
import { shouldRunBinanceLiveBenchmark } from "./should-run-binance-live-benchmark.mjs";

test("runs the real Binance benchmark when the benchmark gate implementation changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["scripts/should-run-binance-live-benchmark.mjs"]), true);
});

test("runs the real Binance benchmark when Scanner Pair UI changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/components/ScannerPairPanel.tsx"]), true);
});

test("runs the real Binance benchmark when validated Scanner Pair order-book analysis changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/scannerPairOrderBook.ts"]), true);
});

test("runs the real Binance benchmark when continuous liquidity delta tracking changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/scannerPairLiquidityChange.ts"]), true);
});

test("runs the real Binance benchmark when pair-specific Scanner Pair explanations change", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/scannerPairExplanation.ts"]), true);
});

test("runs the real Binance benchmark when Scanner Pair CVD trade-flow accumulation changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/scannerPairTradeFlow.ts"]), true);
});

test("runs the real Binance benchmark when Scanner Pair trade-activity accumulation changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/scannerPairTradeActivity.ts"]), true);
});

test("runs the real Binance benchmark when validated depth cache changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/scannerPairDepthStore.ts"]), true);
});

test("runs the real Binance benchmark when top-of-book source changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/binanceSpotBookTicker.ts"]), true);
});

test("runs the real Binance benchmark when pair explanation logic changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/binanceSpotScannerExplanation.ts"]), true);
});

test("runs the real Binance benchmark when the authenticated Worker route changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["cloudflare/native-backend/worker.mjs"]), true);
});

test("runs the real Binance benchmark when Binance sequence-integrity logic changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/scannerPairFeedIntegrity.ts"]), true);
});

test("runs the real Binance benchmark when top-of-book regime classification changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/binanceSpotScannerRegime.ts"]), true);
});

test("runs the real Binance benchmark when top-of-book change tracking changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/services/binanceSpotTopOfBookChange.ts"]), true);
});

test("runs the real Binance benchmark when provider adapter or upstream changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark([
    "cloudflare/native-backend/binance-spot-adapter.mjs",
    "cloudflare/native-backend/binance-spot-upstream.mjs",
  ]), true);
});

test("runs the real Binance benchmark when the production WSS smoke workflow changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark([".github/workflows/wss-production-smoke.yml"]), true);
});

test("runs the real Binance benchmark when its own CI gate changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark([".github/workflows/ci.yml"]), true);
});


test("runs the real Binance benchmark when the production WSS deployment workflow changes", () => {
  assert.equal(shouldRunBinanceLiveBenchmark([".github/workflows/deploy-wss-production.yml"]), true);
});

test("does not spend live-feed benchmark time on unrelated documentation", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["docs/README.md"]), false);
});

test("does not spend live-feed benchmark time on unrelated styling", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["src/components/SettingsPanel.css"]), false);
});

test("returns false for an empty changed-file set; workflow handles missing bases separately", () => {
  assert.equal(shouldRunBinanceLiveBenchmark([]), false);
});

test("recognizes relevant paths in the newline-delimited exact-tree diff passed by CI", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(
    "README.md\nsrc/services/scannerPairDepthStore.ts\n",
  ), true);
  assert.equal(shouldRunBinanceLiveBenchmark(
    "README.md\nsrc/components/SettingsPanel.css\n",
  ), false);
});

test("runs the real Binance benchmark when Binance adapter tests change", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["cloudflare/native-backend/binance-spot-adapter.node-test.mjs"]), true);
});

test("runs the real Binance benchmark when Binance upstream tests change", () => {
  assert.equal(shouldRunBinanceLiveBenchmark(["cloudflare/native-backend/binance-spot-upstream.node-test.mjs"]), true);
});
