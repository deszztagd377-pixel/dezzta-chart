import { describe, expect, it } from "vitest";
import { fetchBinanceSpotPublicScannerSnapshot } from "./binanceSpotBookTicker";

const liveSmokeEnabled = process.env.DEZZTA_BINANCE_LIVE_SMOKE === "true";

describe("Binance public up-to-3,000 USDT scanner live smoke", () => {
  it.skipIf(!liveSmokeEnabled)("receives current public Spot bookTicker data in one REST request", async () => {
    const startedAtMs = Date.now();
    const snapshot = await fetchBinanceSpotPublicScannerSnapshot({
      signal: AbortSignal.timeout(20_000),
    });

    expect(snapshot.source).toBe("binance_spot_public_rest");
    expect(snapshot.requestCount).toBe(1);
    expect(snapshot.scannedSymbols).toBeGreaterThan(0);
    expect(snapshot.eligibleSymbols).toBeGreaterThanOrEqual(50);
    expect(snapshot.rows.length).toBe(Math.min(3_000, snapshot.eligibleSymbols));
    expect(snapshot.rows.length).toBeGreaterThanOrEqual(50);
    expect(snapshot.rejectedRows).toBeGreaterThanOrEqual(0);
    expect(snapshot.receivedAtMs).toBeGreaterThanOrEqual(startedAtMs);
    expect(snapshot.receivedAtMs - startedAtMs).toBeLessThanOrEqual(20_000);

    snapshot.rows.forEach((row, index) => {
      expect(row.rank).toBe(index + 1);
      expect(row.ticker.symbol).toMatch(/^[A-Z0-9]{1,20}USDT$/);
      expect(row.ticker.bidPrice).toBeGreaterThan(0);
      expect(row.ticker.askPrice).toBeGreaterThan(row.ticker.bidPrice);
      expect(row.metrics.spreadBps).toBeGreaterThan(0);
      expect(Number.isFinite(row.bestLevelQuoteNotional)).toBe(true);
      expect(row.bestLevelQuoteNotional).toBeGreaterThan(0);
    });
  }, 25_000);
});
