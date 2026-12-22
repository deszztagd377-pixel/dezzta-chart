import { describe, expect, it, vi } from "vitest";
import {
  analyzeBinanceSpotTopOfBook,
  fetchBinanceSpotBookTickerSnapshot,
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

  it("rejects rate-limit responses and catalogue sizes outside the supported cap", async () => {
    const rateLimited = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 429 }));
    await expect(fetchBinanceSpotBookTickerSnapshot({ instruments, fetchImpl: rateLimited }))
      .rejects.toThrow("rate limit");
    await expect(fetchBinanceSpotBookTickerSnapshot({
      instruments: Array.from({ length: 151 }, () => ({ rawSymbol: "BTCUSDT" })),
      fetchImpl: rateLimited,
    })).rejects.toThrow("between 1 and 150");
  });
});
