import { describe, expect, it } from "vitest";
import {
  fetchBinanceSpotPublicCatalog,
  fetchBinanceSpotPublicScannerSnapshot,
} from "./binanceSpotBookTicker";

const liveSmokeEnabled = process.env.DEZZTA_BINANCE_LIVE_SMOKE === "true";

describe("Binance public all-catalogue scanner live smoke", () => {
  it.skipIf(!liveSmokeEnabled)("loads the live 1,000+ Spot catalogue and scans current top-of-book across all eligible symbols", async () => {
    const startedAtMs = Date.now();
    const signal = AbortSignal.timeout(25_000);
    const catalog = await fetchBinanceSpotPublicCatalog({ signal });

    expect(catalog.source).toBe("binance_public_exchange_info");
    expect(catalog.requestCount).toBe(1);
    expect(catalog.scannedSymbols).toBeGreaterThan(1_000);
    expect(catalog.eligibleSymbols).toBeGreaterThan(1_000);
    expect(catalog.instruments).toHaveLength(catalog.eligibleSymbols);
    expect(new Set(catalog.instruments.map(item => item.rawSymbol)).size).toBe(catalog.eligibleSymbols);

    const snapshot = await fetchBinanceSpotPublicScannerSnapshot({
      instruments: catalog.instruments,
      signal,
    });

    expect(snapshot.source).toBe("binance_spot_public_rest");
    expect(snapshot.requestCount).toBe(1);
    expect(snapshot.catalogSymbols).toBe(catalog.eligibleSymbols);
    expect(snapshot.scannedSymbols).toBeGreaterThan(1_000);
    expect(snapshot.eligibleSymbols).toBeGreaterThan(0);
    expect(snapshot.rows).toHaveLength(snapshot.eligibleSymbols);
    expect(snapshot.missingSymbols.length + snapshot.eligibleSymbols).toBe(snapshot.catalogSymbols);
    expect(snapshot.rejectedRows).toBeGreaterThanOrEqual(0);
    expect(snapshot.receivedAtMs).toBeGreaterThanOrEqual(startedAtMs);
    expect(snapshot.receivedAtMs - startedAtMs).toBeLessThanOrEqual(25_000);

    console.info(
      "Binance all-pair live scanner: catalogue=" + catalog.eligibleSymbols +
      "; bookTickerRows=" + snapshot.scannedSymbols +
      "; accepted=" + snapshot.eligibleSymbols +
      "; missing=" + snapshot.missingSymbols.length +
      "; publicRestRequests=2",
    );

    snapshot.rows.slice(0, 20).forEach((row, index) => {
      expect(row.rank).toBe(index + 1);
      expect(catalog.instruments.some(item =>
        item.rawSymbol === row.ticker.symbol &&
        item.rawSymbol === item.baseAsset + item.quoteAsset &&
        item.quoteAsset === row.quoteAsset
      )).toBe(true);
      expect(row.ticker.bidPrice).toBeGreaterThan(0);
      expect(row.ticker.askPrice).toBeGreaterThan(row.ticker.bidPrice);
      expect(row.metrics.spreadBps).toBeGreaterThan(0);
      expect(Number.isFinite(row.bestLevelQuoteNotional)).toBe(true);
      expect(row.bestLevelQuoteNotional).toBeGreaterThan(0);
    });
  }, 35_000);
});
