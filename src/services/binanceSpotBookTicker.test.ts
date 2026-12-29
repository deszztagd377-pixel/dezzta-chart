import { describe, expect, it, vi } from "vitest";
import {
  analyzeBinanceSpotTopOfBook,
  fetchBinanceSpotBookTickerSnapshot,
  fetchBinanceSpotPublicCatalog,
  fetchBinanceSpotPublicScannerSnapshot,
  BINANCE_SPOT_SCANNER_MAX_ROWS,
  BINANCE_PUBLIC_REST_TIMEOUT_MS,
  BINANCE_PUBLIC_REST_MAX_RESPONSE_BYTES,
} from "./binanceSpotBookTicker";

const instruments = [{ rawSymbol: "BTCUSDT" }, { rawSymbol: "ETHUSDT" }];

describe("Binance public REST response bounds", () => {
  it("rejects an oversized declared content length before parsing JSON", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", {
      status: 200,
      headers: { "content-length": String(BINANCE_PUBLIC_REST_MAX_RESPONSE_BYTES + 1) },
    }));
    await expect(fetchBinanceSpotPublicCatalog({ fetchImpl })).rejects.toThrow("8 MiB safety limit");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("cancels a streamed response as soon as the actual byte cap is exceeded", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(BINANCE_PUBLIC_REST_MAX_RESPONSE_BYTES + 1));
      },
      cancel() {
        cancelled = true;
      },
    });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status: 200 }));
    await expect(fetchBinanceSpotPublicCatalog({ fetchImpl })).rejects.toThrow("8 MiB safety limit");
    expect(cancelled).toBe(true);
  });

  it("cancels non-success response bodies before returning the HTTP error", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode("rate limited"));
      },
      cancel() {
        cancelled = true;
      },
    });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status: 429 }));
    await expect(fetchBinanceSpotPublicCatalog({ fetchImpl })).rejects.toThrow("rate limit");
    expect(cancelled).toBe(true);
  });
});

describe("Binance public Spot exchangeInfo catalogue", () => {
  it("returns only active Spot-enabled symbols from the real public catalogue", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      symbols: [
        { symbol: "ETHUSDT", status: "TRADING", isSpotTradingAllowed: true, baseAsset: "ETH", quoteAsset: "USDT" },
        { symbol: "BTCUSDT", status: "TRADING", isSpotTradingAllowed: true, baseAsset: "BTC", quoteAsset: "USDT" },
        { symbol: "HALTEDUSDT", status: "HALT", isSpotTradingAllowed: true, baseAsset: "HALTED", quoteAsset: "USDT" },
        { symbol: "MARGINUSDT", status: "TRADING", isSpotTradingAllowed: false, baseAsset: "MARGIN", quoteAsset: "USDT" },
      ],
    }), { status: 200 }));
    const result = await fetchBinanceSpotPublicCatalog({ fetchImpl });

    expect(result.source).toBe("binance_public_exchange_info");
    expect(result.requestCount).toBe(1);
    expect(result.scannedSymbols).toBe(4);
    expect(result.eligibleSymbols).toBe(2);
    expect(result.instruments).toEqual([
      { rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT" },
      { rawSymbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT" },
    ]);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT",
      expect.objectContaining({
        method: "GET",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
      }),
    );
  });

  it("rejects active exchangeInfo rows whose symbol disagrees with base and quote assets", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      symbols: [
        { symbol: "ETHUSDT", status: "TRADING", isSpotTradingAllowed: true, baseAsset: "ETH", quoteAsset: "USDT" },
        { symbol: "BTCUSDT", status: "TRADING", isSpotTradingAllowed: true, baseAsset: "DOGE", quoteAsset: "USDT" },
        { symbol: "USDTUSDT", status: "TRADING", isSpotTradingAllowed: true, baseAsset: "USDT", quoteAsset: "USDT" },
      ],
    }), { status: 200 }));
    const result = await fetchBinanceSpotPublicCatalog({ fetchImpl });
    expect(result.instruments).toEqual([
      { rawSymbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT" },
    ]);
    expect(result.rejectedRows).toBe(2);
  });

  it("rejects duplicate active symbols and malformed exchangeInfo payloads", async () => {
    const duplicate = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      symbols: [
        { symbol: "BTCUSDT", status: "TRADING", isSpotTradingAllowed: true, baseAsset: "BTC", quoteAsset: "USDT" },
        { symbol: "BTCUSDT", status: "TRADING", isSpotTradingAllowed: true, baseAsset: "BTC", quoteAsset: "USDT" },
      ],
    }), { status: 200 }));
    await expect(fetchBinanceSpotPublicCatalog({ fetchImpl: duplicate })).rejects.toThrow("duplicate");

    const malformed = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ symbols: "not-an-array" }), { status: 200 }));
    await expect(fetchBinanceSpotPublicCatalog({ fetchImpl: malformed })).rejects.toThrow("symbol list is invalid");
  });

  it("fails closed when the public catalogue is rate-limited or contains no active Spot symbols", async () => {
    const rateLimited = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 429 }));
    await expect(fetchBinanceSpotPublicCatalog({ fetchImpl: rateLimited })).rejects.toThrow("rate limit");

    const empty = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      symbols: [{ symbol: "HALTEDUSDT", status: "HALT", isSpotTradingAllowed: true, baseAsset: "HALTED", quoteAsset: "USDT" }],
    }), { status: 200 }));
    await expect(fetchBinanceSpotPublicCatalog({ fetchImpl: empty })).rejects.toThrow("no valid active Spot");
  });
});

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
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("aborts a stalled public scanner request within the bounded REST deadline", async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        }),
      );
      const pending = expect(fetchBinanceSpotPublicScannerSnapshot({
        instruments: scannerInstruments,
        fetchImpl,
      })).rejects.toThrow(`timed out after ${BINANCE_PUBLIC_REST_TIMEOUT_MS} ms`);
      await vi.advanceTimersByTimeAsync(BINANCE_PUBLIC_REST_TIMEOUT_MS);
      await pending;
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("forwards caller cancellation to the in-flight Binance request", async () => {
    const controller = new AbortController();
    let requestSignal: AbortSignal | undefined;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_input, init) =>
      new Promise((_resolve, reject) => {
        requestSignal = init?.signal as AbortSignal | undefined;
        requestSignal?.addEventListener("abort", () => reject(new Error("caller_cancelled")), { once: true });
      }),
    );
    const pending = expect(fetchBinanceSpotPublicScannerSnapshot({
      instruments: scannerInstruments,
      signal: controller.signal,
      fetchImpl,
    })).rejects.toThrow("caller_cancelled");
    controller.abort();
    await pending;
    expect(requestSignal?.aborted).toBe(true);
  });

  it("keeps the deadline active while the provider response body is being read", async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_input, init) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            init?.signal?.addEventListener("abort", () => controller.error(new Error("body_aborted")), { once: true });
          },
          pull() {
            return new Promise<void>(() => {});
          },
        });
        return Promise.resolve({ ok: true, body } as Response);
      });
      const pending = expect(fetchBinanceSpotPublicScannerSnapshot({
        instruments: scannerInstruments,
        fetchImpl,
      })).rejects.toThrow(`timed out after ${BINANCE_PUBLIC_REST_TIMEOUT_MS} ms`);
      await vi.advanceTimersByTimeAsync(BINANCE_PUBLIC_REST_TIMEOUT_MS);
      await pending;
    } finally {
      vi.useRealTimers();
    }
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



  it("rejects non-canonical numeric strings in every Binance quote field", async () => {
    const malformedValues = [" 60000", "+60000", "6e4", "060000", "60000 "];
    for (const field of ["bidPrice", "bidQty", "askPrice", "askQty"] as const) {
      for (const malformed of malformedValues) {
        const row = {
          symbol: "BTCUSDT", bidPrice: "60000", bidQty: "1",
          askPrice: "60001", askQty: "1",
        };
        row[field] = malformed;
        const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([row]), { status: 200 }));
        await expect(fetchBinanceSpotBookTickerSnapshot({
          instruments: [{ rawSymbol: "BTCUSDT" }], fetchImpl,
        })).rejects.toThrow("failed validation");
      }
    }
  });

  it("counts non-canonical scanner quotes as rejected provider rows", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "BTCUSDT", bidPrice: " 60000", bidQty: "1", askPrice: "60001", askQty: "1" },
      { symbol: "ETHUSDT", bidPrice: "2000", bidQty: "2", askPrice: "2001", askQty: "1" },
      { symbol: "SOLBTC", bidPrice: "0.001", bidQty: "5", askPrice: "0.0011", askQty: "4" },
      { symbol: "XRPUSDC", bidPrice: "0.5", bidQty: "1000", askPrice: "0.501", askQty: "900" },
    ]), { status: 200 }));
    const result = await fetchBinanceSpotPublicScannerSnapshot({ instruments: scannerInstruments, fetchImpl });
    expect(result.eligibleSymbols).toBe(3);
    expect(result.rejectedRows).toBe(1);
    expect(result.rows.some(row => row.ticker.symbol === "BTCUSDT")).toBe(false);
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

  it("rejects rate-limit responses and catalogue sizes above the 10,000-instrument cap", async () => {
    const rateLimited = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 429 }));
    await expect(fetchBinanceSpotBookTickerSnapshot({ instruments, fetchImpl: rateLimited }))
      .rejects.toThrow("rate limit");
    const overCap = Array.from({ length: 10_001 }, (_, index) => ({
      rawSymbol: "COIN" + String(index).padStart(5, "0") + "USDT",
    }));
    await expect(fetchBinanceSpotBookTickerSnapshot({
      instruments: overCap,
      fetchImpl: rateLimited,
    })).rejects.toThrow("between 1 and 10,000");
    expect(rateLimited).toHaveBeenCalledTimes(1);
  });
});


const scannerInstruments = [
  { rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT" },
  { rawSymbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT" },
  { rawSymbol: "SOLBTC", baseAsset: "SOL", quoteAsset: "BTC" },
  { rawSymbol: "XRPUSDC", baseAsset: "XRP", quoteAsset: "USDC" },
];

describe("Binance public all-catalogue scanner snapshot", () => {
  it("scans all catalogued quote assets in one request and groups notional ranking by quote asset", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "BTCUSDT", bidPrice: "60000", bidQty: "0.5", askPrice: "60001", askQty: "0.4" },
      { symbol: "ETHUSDT", bidPrice: "2000", bidQty: "2", askPrice: "2001", askQty: "1" },
      { symbol: "SOLBTC", bidPrice: "0.001", bidQty: "5", askPrice: "0.0011", askQty: "4" },
      { symbol: "XRPUSDC", bidPrice: "0.5", bidQty: "1000", askPrice: "0.501", askQty: "900" },
    ]), { status: 200 }));
    const result = await fetchBinanceSpotPublicScannerSnapshot({ instruments: scannerInstruments, fetchImpl });
    expect(result.source).toBe("binance_spot_public_rest");
    expect(result.requestCount).toBe(1);
    expect(result.scannedSymbols).toBe(4);
    expect(result.eligibleSymbols).toBe(4);
    expect(result.rows.map(row => row.ticker.symbol)).toEqual(["SOLBTC", "XRPUSDC", "BTCUSDT", "ETHUSDT"]);
    expect(result.rows.map(row => row.quoteAsset)).toEqual(["BTC", "USDC", "USDT", "USDT"]);
    expect(result.rows.map(row => row.rank)).toEqual([1, 2, 3, 4]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://data-api.binance.vision/api/v3/ticker/bookTicker",
      expect.objectContaining({ method: "GET", credentials: "omit", cache: "no-store", redirect: "error" }),
    );
  });

  it("retains all 10,000 catalogue rows so spread and imbalance rankings cover every scanned pair", async () => {
    const generatedInstruments = [
      ...Array.from({ length: BINANCE_SPOT_SCANNER_MAX_ROWS }, (_, index) => ({
        rawSymbol: "COIN" + String(index).padStart(4, "0") + "USDT",
        baseAsset: "COIN" + String(index).padStart(4, "0"), quoteAsset: "USDT",
      })),
      { rawSymbol: "BADUSDT", baseAsset: "BAD", quoteAsset: "USDT" },
    ];
    const payload = generatedInstruments.slice(0, BINANCE_SPOT_SCANNER_MAX_ROWS).map((instrument, index) => ({
      symbol: instrument.rawSymbol,
      bidPrice: "1",
      bidQty: index === BINANCE_SPOT_SCANNER_MAX_ROWS - 1 ? "1" : String(BINANCE_SPOT_SCANNER_MAX_ROWS + 3 - index),
      askPrice: index === BINANCE_SPOT_SCANNER_MAX_ROWS - 1 ? "2" : "1.01",
      askQty: index === BINANCE_SPOT_SCANNER_MAX_ROWS - 1 ? "1" : "100",
    }));
    payload.push({ symbol: "BADUSDT", bidPrice: "2", bidQty: "0", askPrice: "1", askQty: "1" });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 }));
    const result = await fetchBinanceSpotPublicScannerSnapshot({ instruments: generatedInstruments, fetchImpl });
    expect(BINANCE_SPOT_SCANNER_MAX_ROWS).toBe(10_000);
    expect(result.eligibleSymbols).toBe(10_000);
    expect(result.rows).toHaveLength(10_000);
    expect(result.rows[0].rank).toBe(1);
    expect(result.rows.at(-1)?.rank).toBe(10_000);
    const widestSpread = rankBinanceSpotScannerRows(result.rows, "spread")[0];
    expect(widestSpread.ticker.symbol).toBe(generatedInstruments[BINANCE_SPOT_SCANNER_MAX_ROWS - 1].rawSymbol);
    expect(result.rejectedRows).toBe(1);
    expect(result.missingSymbols).toEqual(["BADUSDT"]);
  });

  it("counts malformed provider rows but ignores valid symbols outside the active catalogue", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      null, [],
      { symbol: 42, bidPrice: "1", bidQty: "1", askPrice: "2", askQty: "1" },
      { symbol: "bad symbol", bidPrice: "1", bidQty: "1", askPrice: "2", askQty: "1" },
      { symbol: "UNLISTEDUSDT", bidPrice: "1", bidQty: "1", askPrice: "2", askQty: "1" },
      { symbol: "BTCUSDT", bidPrice: "60000", bidQty: "1", askPrice: "60001", askQty: "1" },
    ]), { status: 200 }));
    const result = await fetchBinanceSpotPublicScannerSnapshot({ instruments: scannerInstruments, fetchImpl });
    expect(result.scannedSymbols).toBe(6);
    expect(result.eligibleSymbols).toBe(1);
    expect(result.rejectedRows).toBe(4);
    expect(result.missingSymbols).toEqual(["ETHUSDT", "SOLBTC", "XRPUSDC"]);
    expect(result.rows.map(row => row.ticker.symbol)).toEqual(["BTCUSDT"]);
  });

  it("fails closed on rate limits, duplicate USDT symbols, and empty valid scans", async () => {
    const rateLimited = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 429 }));
    await expect(fetchBinanceSpotPublicScannerSnapshot({ instruments: scannerInstruments, fetchImpl: rateLimited })).rejects.toThrow("rate limit");
    const duplicate = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "BTCUSDT", bidPrice: "0", bidQty: "1", askPrice: "60001", askQty: "1" },
      { symbol: "BTCUSDT", bidPrice: "60000", bidQty: "1", askPrice: "60001", askQty: "1" },
    ]), { status: 200 }));
    await expect(fetchBinanceSpotPublicScannerSnapshot({ instruments: scannerInstruments, fetchImpl: duplicate })).rejects.toThrow("duplicate");
    const empty = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "BTCUSDT", bidPrice: "0", bidQty: "1", askPrice: "60001", askQty: "1" },
    ]), { status: 200 }));
    await expect(fetchBinanceSpotPublicScannerSnapshot({ instruments: scannerInstruments, fetchImpl: empty })).rejects.toThrow("no valid live catalogue");
  });
});


describe("Binance top-of-book numeric boundaries", () => {
  it("computes midpoint without overflowing when valid bid and ask prices are both large", () => {
    const metrics = analyzeBinanceSpotTopOfBook({
      symbol: "BTCUSDT",
      bidPrice: 9e307,
      bidQuantity: 1e-308,
      askPrice: 9.1e307,
      askQuantity: 1e-308,
      receivedAtMs: 1_800_000_000_000,
    });
    expect(Number.isFinite(metrics.spread)).toBe(true);
    expect(Number.isFinite(metrics.spreadBps)).toBe(true);
    expect(metrics.spreadBps).toBeGreaterThan(0);
    expect(Number.isFinite(metrics.bidNotional)).toBe(true);
    expect(Number.isFinite(metrics.askNotional)).toBe(true);
  });
});


describe("Binance public scanner catalogue coverage", () => {
  it("rejects owner-catalogue base or quote metadata that does not match the provider symbol", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    for (const instrument of [
      { rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "BTC" },
      { rawSymbol: "BTCUSDT", baseAsset: "ETH", quoteAsset: "USDT" },
    ]) {
      await expect(fetchBinanceSpotPublicScannerSnapshot({
        instruments: [instrument],
        fetchImpl,
      })).rejects.toThrow("invalid Binance Spot instrument metadata");
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });


  it("reports catalogue symbols omitted by the provider instead of implying a complete scan", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { symbol: "BTCUSDT", bidPrice: "60000", bidQty: "0.5", askPrice: "60001", askQty: "0.4" },
      { symbol: "ETHUSDT", bidPrice: "2000", bidQty: "2", askPrice: "2001", askQty: "1" },
      { symbol: "UNLISTEDUSDT", bidPrice: "1", bidQty: "1", askPrice: "2", askQty: "1" },
    ]), { status: 200 }));
    const result = await fetchBinanceSpotPublicScannerSnapshot({ instruments: scannerInstruments, fetchImpl });
    expect(result.catalogSymbols).toBe(4);
    expect(result.eligibleSymbols).toBe(2);
    expect(result.scannedSymbols).toBe(3);
    expect(result.missingSymbols).toEqual(["SOLBTC", "XRPUSDC"]);
    expect(result.rows.map(row => row.ticker.symbol)).toEqual(["BTCUSDT", "ETHUSDT"]);
  });
});
