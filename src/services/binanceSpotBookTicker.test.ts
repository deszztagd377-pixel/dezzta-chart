import { describe, expect, it, vi } from "vitest";
import {
  analyzeBinanceSpotTopOfBook,
  fetchBinanceSpotBookTickerSnapshot,
  fetchBinanceSpotPublicScannerSnapshot,
  BINANCE_SPOT_SCANNER_MAX_ROWS,
} from "./binanceSpotBookTicker";

const instruments = [{ rawSymbol: "BTCUSDT" }, { rawSymbol: "ETHUSDT" }];

describe("Binance public bookTicker snapshot", () => {
  it("uses one unauthenticated REST request and filters to the app catalogue", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "ETHUSDT", bidPrice: "2000", bidQty: "2", askPrice: "2001", askQty: "1" },
      { symbol: "UNLISTEDUSDT", bidPrice: "1", bidQty: "1", askPrice: "2", askQty: "1" },
      { symbol: "BTCUSDT", bidPrice: "60000", bidQty: "0.5", askPrice: "60001", askQty: "0.4" },
    ]), { status: 200 }));
    const result = await fetchBinanceSpotBookTickerSnapshot({ instruments, fetchImpl });
    expect(result.source).toBe("binance_spot_public_rest");
    expect(result.requestCount).toBe(1);
    expect(result.requestedSymbols).toBe(2);
    expect(result.returnedSymbols).toBe(2);
    expect(result.missingSymbols).toEqual([]);
    expect(result.tickers.map(item => item.symbol)).toEqual(["BTCUSDT", "ETHUSDT"]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://data-api.binance.vision/api/v3/ticker/bookTicker",
      expect.objectContaining({ method: "GET", credentials: "omit", cache: "no-store", redirect: "error" }),
    );
  });

  it("passes cancellation through to fetch so inactive views can stop the request", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response("[]", { status: 200 }));
    await fetchBinanceSpotBookTickerSnapshot({ instruments, signal: controller.signal, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://data-api.binance.vision/api/v3/ticker/bookTicker",
      expect.objectContaining({ signal: controller.signal }),
    );
  });

  it("reports missing catalogue symbols instead of fabricating values", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "BTCUSDT", bidPrice: "60000", bidQty: "1", askPrice: "60001", askQty: "1" },
    ]), { status: 200 }));
    const result = await fetchBinanceSpotBookTickerSnapshot({ instruments, fetchImpl });
    expect(result.returnedSymbols).toBe(1);
    expect(result.missingSymbols).toEqual(["ETHUSDT"]);
  });

  it("rejects crossed, zero, malformed, and duplicate catalogue data", async () => {
    const crossed = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "BTCUSDT", bidPrice: "60002", bidQty: "1", askPrice: "60001", askQty: "1" },
    ]), { status: 200 }));
    await expect(fetchBinanceSpotBookTickerSnapshot({
      instruments: [{ rawSymbol: "BTCUSDT" }], fetchImpl: crossed,
    })).rejects.toThrow("failed validation");
    await expect(fetchBinanceSpotBookTickerSnapshot({
      instruments: [{ rawSymbol: "BTCUSDT" }, { rawSymbol: "BTCUSDT" }], fetchImpl: crossed,
    })).rejects.toThrow("duplicate");
  });

  it("computes spread and quote-notional imbalance from best bid/ask only", () => {
    const metrics = analyzeBinanceSpotTopOfBook({
      symbol: "BTCUSDT", bidPrice: 100, bidQuantity: 2,
      askPrice: 102, askQuantity: 1, receivedAtMs: 1_000,
    });
    expect(metrics.spread).toBe(2);
    expect(metrics.spreadBps).toBeCloseTo(198.0198, 3);
    expect(metrics.bidNotional).toBe(200);
    expect(metrics.askNotional).toBe(102);
    expect(metrics.imbalance).toBeCloseTo(98 / 302, 8);
  });

  it("rejects rate limits and enforces the 2,000-instrument catalogue boundary", async () => {
    const rateLimited = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 429 }));
    await expect(fetchBinanceSpotBookTickerSnapshot({ instruments, fetchImpl: rateLimited }))
      .rejects.toThrow("rate limit");
    const maximumCatalogue = Array.from({ length: 2_000 }, (_, index) => ({
      rawSymbol: "COIN" + String(index).padStart(4, "0") + "USDT",
    }));
    const accepted = await fetchBinanceSpotBookTickerSnapshot({
      instruments: maximumCatalogue,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(new Response("[]", { status: 200 })),
    });
    expect(accepted.requestedSymbols).toBe(2_000);
    expect(accepted.returnedSymbols).toBe(0);
    expect(accepted.missingSymbols).toHaveLength(2_000);
    await expect(fetchBinanceSpotBookTickerSnapshot({
      instruments: [...maximumCatalogue, { rawSymbol: "COIN2000USDT" }],
      fetchImpl: rateLimited,
    })).rejects.toThrow("between 1 and 2,000");
  });
});


describe("Binance public 3,000-pair scanner snapshot", () => {
  it("scans one all-symbol response and ranks valid USDT rows by best-level quote notional", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "BTCUSDT", bidPrice: "60000", bidQty: "0.5", askPrice: "60001", askQty: "0.4" },
      { symbol: "ETHUSDT", bidPrice: "2000", bidQty: "2", askPrice: "2001", askQty: "1" },
      { symbol: "SOLBTC", bidPrice: "0.001", bidQty: "5", askPrice: "0.0011", askQty: "4" },
      { symbol: "XRPUSDT", bidPrice: "0.5", bidQty: "1000", askPrice: "0.501", askQty: "900" },
    ]), { status: 200 }));
    const result = await fetchBinanceSpotPublicScannerSnapshot({ fetchImpl });
    expect(result.source).toBe("binance_spot_public_rest");
    expect(result.requestCount).toBe(1);
    expect(result.scannedSymbols).toBe(4);
    expect(result.eligibleSymbols).toBe(3);
    expect(result.rows.map(row => row.ticker.symbol)).toEqual(["BTCUSDT", "ETHUSDT", "XRPUSDT"]);
    expect(result.rows.map(row => row.rank)).toEqual([1, 2, 3]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://data-api.binance.vision/api/v3/ticker/bookTicker",
      expect.objectContaining({ method: "GET", credentials: "omit", cache: "no-store", redirect: "error" }),
    );
  });

  it("supports up to 3,000 real rows and counts invalid USDT quotes without fabricating replacements", async () => {
    const payload = Array.from({ length: BINANCE_SPOT_SCANNER_MAX_ROWS + 2 }, (_, index) => ({
      symbol: "COIN" + String(index).padStart(4, "0") + "USDT",
      bidPrice: "1", bidQty: String(BINANCE_SPOT_SCANNER_MAX_ROWS + 3 - index), askPrice: "1.01", askQty: "100",
    }));
    payload.push({ symbol: "BADUSDT", bidPrice: "2", bidQty: "0", askPrice: "1", askQty: "1" });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 }));
    const result = await fetchBinanceSpotPublicScannerSnapshot({ fetchImpl });
    expect(BINANCE_SPOT_SCANNER_MAX_ROWS).toBe(3_000);
    expect(result.eligibleSymbols).toBe(3_002);
    expect(result.rows).toHaveLength(3_000);
    expect(result.rows[0].rank).toBe(1);
    expect(result.rows.at(-1)?.rank).toBe(3_000);
    expect(result.rejectedRows).toBe(1);
  });

  it("fails closed on rate limits, duplicate USDT symbols, and empty valid scans", async () => {
    const rateLimited = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 429 }));
    await expect(fetchBinanceSpotPublicScannerSnapshot({ fetchImpl: rateLimited })).rejects.toThrow("rate limit");
    const duplicate = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "BTCUSDT", bidPrice: "0", bidQty: "1", askPrice: "60001", askQty: "1" },
      { symbol: "BTCUSDT", bidPrice: "60000", bidQty: "1", askPrice: "60001", askQty: "1" },
    ]), { status: 200 }));
    await expect(fetchBinanceSpotPublicScannerSnapshot({ fetchImpl: duplicate })).rejects.toThrow("duplicate");
    const empty = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "BTCUSDT", bidPrice: "0", bidQty: "1", askPrice: "60001", askQty: "1" },
    ]), { status: 200 }));
    await expect(fetchBinanceSpotPublicScannerSnapshot({ fetchImpl: empty })).rejects.toThrow("no valid live USDT");
  });
});
