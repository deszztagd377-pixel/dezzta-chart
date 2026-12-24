import { describe, expect, it } from "vitest";
import { fetchBinanceSpotPublicScannerSnapshot } from "./binanceSpotBookTicker";

const liveSmokeEnabled = process.env.DEZZTA_BINANCE_LIVE_SMOKE === "true";

describe("Binance public catalogue scanner live smoke", () => {
  it.skipIf(!liveSmokeEnabled)("receives current public Spot bookTicker data for verified catalogue instruments in one REST request", async () => {
    const startedAtMs = Date.now();
    const instruments = [
      { rawSymbol: "BTCUSDT", quoteAsset: "USDT" },
      { rawSymbol: "ETHUSDT", quoteAsset: "USDT" },
    ];
    const snapshot = await fetchBinanceSpotPublicScannerSnapshot({
      instruments,
      signal: AbortSignal.timeout(20_000),
    });

    expect(snapshot.source).toBe("binance_spot_public_rest");
    expect(snapshot.requestCount).toBe(1);
    expect(snapshot.scannedSymbols).toBeGreaterThan(0);
    expect(snapshot.eligibleSymbols).toBe(instruments.length);
    expect(snapshot.rows.length).toBe(instruments.length);
    expect(snapshot.rejectedRows).toBeGreaterThanOrEqual(0);
    expect(snapshot.receivedAtMs).toBeGreaterThanOrEqual(startedAtMs);
    expect(snapshot.receivedAtMs - startedAtMs).toBeLessThanOrEqual(20_000);

    snapshot.rows.forEach((row, index) => {
      expect(row.rank).toBe(index + 1);
      expect(instruments.some(item => item.rawSymbol === row.ticker.symbol && item.quoteAsset === row.quoteAsset)).toBe(true);
      expect(row.ticker.bidPrice).toBeGreaterThan(0);
      expect(row.ticker.askPrice).toBeGreaterThan(row.ticker.bidPrice);
      expect(row.metrics.spreadBps).toBeGreaterThan(0);
      expect(Number.isFinite(row.bestLevelQuoteNotional)).toBe(true);
      expect(row.bestLevelQuoteNotional).toBeGreaterThan(0);
    });
  }, 25_000);
});
