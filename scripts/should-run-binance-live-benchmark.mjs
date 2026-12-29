const LIVE_BENCHMARK_PATHS = new Set([
  "scripts/should-run-binance-live-benchmark.mjs",
  ".github/workflows/ci.yml",
  ".github/workflows/wss-production-smoke.yml",
  ".github/workflows/deploy-wss-production.yml",
  "cloudflare/native-backend/binance-spot-adapter.mjs",
  "cloudflare/native-backend/binance-spot-adapter.node-test.mjs",
  "cloudflare/native-backend/binance-spot-upstream.mjs",
  "cloudflare/native-backend/binance-spot-upstream.node-test.mjs",
  "cloudflare/native-backend/benchmark-binance-spot-live.mjs",
  "cloudflare/native-backend/spot-market-hub.mjs",
  "cloudflare/native-backend/spot-instrument-contract.mjs",
  "cloudflare/native-backend/worker.mjs",
  "src/components/ScannerPairPanel.tsx",
  "src/services/binanceSpotBookTicker.ts",
  "src/services/binanceSpotScannerExplanation.ts",
  "src/services/binanceSpotScannerRegime.ts",
  "src/services/binanceSpotTopOfBookChange.ts",
  "src/services/scannerPairDepthStore.ts",
  "src/services/scannerPairFeedIntegrity.ts",
  "src/services/scannerPairOrderBook.ts",
  "src/services/scannerPairLiquidityChange.ts",
  "src/services/scannerPairExplanation.ts",
  "src/services/scannerPairTradeFlow.ts",
  "src/services/scannerPairTradeActivity.ts",
]);

export function shouldRunBinanceLiveBenchmark(changedFiles) {
  const paths = Array.isArray(changedFiles)
    ? changedFiles
    : String(changedFiles ?? "").split(/\r?\n/);
  return paths.some(path => LIVE_BENCHMARK_PATHS.has(String(path).trim()));
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], "file://").href) {
  const changedFiles = process.argv.slice(2).join("\n");
  process.stdout.write("run=" + shouldRunBinanceLiveBenchmark(changedFiles) + "\n");
}
