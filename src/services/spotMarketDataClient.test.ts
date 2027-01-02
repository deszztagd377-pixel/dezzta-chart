import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertSpotCatalogReadback, fetchSpotInstruments, syncSpotCatalog, SPOT_CATALOGUE_REQUEST_TIMEOUT_MS } from './spotMarketDataClient';

const browserCatalogSnapshot = () => ({
  source: "binance_public_exchange_info" as const,
  requestCount: 1 as const,
  receivedAtMs: Date.now(),
  scannedSymbols: 2,
  eligibleSymbols: 2,
  rejectedRows: 0,
  instruments: [
    {
      rawSymbol: "BTCUSDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
      calibrationMetadata: {
        symbol: "BTCUSDT",
        status: "TRADING",
        filters: [
          { filterType: "PRICE_FILTER", tickSize: "0.01", minPrice: "0.01", maxPrice: "1000000" },
          { filterType: "LOT_SIZE", stepSize: "0.0001", minQty: "0.0001", maxQty: "9000" },
        ],
      },
    },
    { rawSymbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT" },
  ],
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('fetchSpotInstruments HTTP transport', () => {
  it('rejects insecure HTTP transport in production before sending the identity token', async () => {
    vi.stubEnv('PROD', true);
    const fetchImpl = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchImpl);

    await expect(fetchSpotInstruments({
      baseUrl: 'http://market.example.test/api/',
      idToken: 'test-firebase-id-token',
    })).rejects.toThrow('Production market-data requests must use HTTPS.');

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('loads the read-only public catalogue without an identity token', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot", access: "public-read-only",
      instruments: [{
        canonicalInstrumentId: "11111111-1111-4111-8111-111111111111",
        symbol: "BTCUSDT", rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", venue: "binance",
      }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchImpl);
    await expect(fetchSpotInstruments({ baseUrl: "https://market.example.test" })).resolves.toMatchObject([
      { rawSymbol: "BTCUSDT", venue: "binance" },
    ]);
    expect(fetchImpl).toHaveBeenCalledWith("https://market.example.test/v1/public/spot/instruments",
      expect.objectContaining({ credentials: "omit", redirect: "error" }));
    expect(fetchImpl.mock.calls[0]?.[1]?.headers).toEqual({ Accept: "application/json" });
  });

  it("parses exact Binance Spot tick and quantity metadata into the runtime calibration profile", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot", access: "public-read-only",
      instruments: [{
        canonicalInstrumentId: "11111111-1111-4111-8111-111111111111",
        symbol: "BTCUSDT", rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", venue: "binance",
        calibrationMetadata: {
          symbol: "BTCUSDT",
          status: "TRADING",
          filters: [
            { filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "1000000", tickSize: "0.01" },
            { filterType: "LOT_SIZE", minQty: "0.0001", maxQty: "9000", stepSize: "0.0001" },
          ],
        },
      }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchImpl);

    const instruments = await fetchSpotInstruments({ baseUrl: "https://market.example.test" });
    expect(instruments[0]?.calibrationProfile).toMatchObject({
      tickSize: "0.01",
      pricePrecision: 2,
      quantityIncrement: "0.0001",
      quantityPrecision: 4,
      depthSemantics: "L1",
    });
  });

  it('aborts a stalled instrument catalogue request at the bounded timeout', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn<typeof fetch>((_input, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) reject(signal.reason);
      else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    vi.stubGlobal('fetch', fetchImpl);

    const pending = fetchSpotInstruments({
      baseUrl: 'https://market.example.test',
      idToken: 'test-firebase-id-token',
    });
    const timedOut = expect(pending).rejects.toThrow(
      `Spot catalogue request timed out after ${SPOT_CATALOGUE_REQUEST_TIMEOUT_MS} ms.`,
    );
    await vi.advanceTimersByTimeAsync(SPOT_CATALOGUE_REQUEST_TIMEOUT_MS);
    await timedOut;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('applies the same timeout to owner catalogue synchronization', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn<typeof fetch>((_input, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) reject(signal.reason);
      else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    vi.stubGlobal('fetch', fetchImpl);

    const pending = syncSpotCatalog({
      baseUrl: 'https://market.example.test',
      idToken: 'owner-token',
      catalogSnapshot: browserCatalogSnapshot(),
    });
    const timedOut = expect(pending).rejects.toThrow(
      `Spot catalogue request timed out after ${SPOT_CATALOGUE_REQUEST_TIMEOUT_MS} ms.`,
    );
    await vi.advanceTimersByTimeAsync(SPOT_CATALOGUE_REQUEST_TIMEOUT_MS);
    await timedOut;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('preserves caller cancellation instead of reporting it as a timeout', async () => {
    const fetchImpl = vi.fn<typeof fetch>((_input, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) reject(signal.reason);
      else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    vi.stubGlobal('fetch', fetchImpl);
    const controller = new AbortController();

    const pending = fetchSpotInstruments({
      baseUrl: 'https://market.example.test',
      idToken: 'test-firebase-id-token',
      signal: controller.signal,
    });
    controller.abort(new Error('scanner panel hidden'));

    await expect(pending).rejects.toThrow('scanner panel hidden');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('keeps the request deadline active while the catalogue response body is being read', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn<typeof fetch>((_input, init) => {
      const signal = init?.signal;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          signal?.addEventListener('abort', () => controller.error(signal.reason), { once: true });
        },
        pull() {
          return new Promise<void>(() => {});
        },
      });
      return Promise.resolve(new Response(body, { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchImpl);

    const pending = fetchSpotInstruments({
      baseUrl: 'https://market.example.test',
      idToken: 'test-firebase-id-token',
    });
    const timedOut = expect(pending).rejects.toThrow(
      `Spot catalogue request timed out after ${SPOT_CATALOGUE_REQUEST_TIMEOUT_MS} ms.`,
    );
    await vi.advanceTimersByTimeAsync(SPOT_CATALOGUE_REQUEST_TIMEOUT_MS);
    await timedOut;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('rejects a catalogue body over 2 MiB before JSON parsing', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', {
      status: 200,
      headers: { 'content-length': String(2 * 1024 * 1024 + 1) },
    }));
    vi.stubGlobal('fetch', fetchImpl);
    await expect(fetchSpotInstruments({
      baseUrl: 'https://market.example.test',
      idToken: 'test-firebase-id-token',
    })).rejects.toThrow('2 MiB safety limit');
  });
});


describe("syncSpotCatalog owner metadata bootstrap", () => {
  it("posts to the owner-only endpoint and validates that feed activation remains unchanged", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot",
      source: "binance_public_exchange_info", syncedSymbols: ["BTCUSDT", "ETHUSDT"],
      symbolCount: 2, marketDataControlChanged: false, providerActivationChanged: false,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchImpl);
    const { syncSpotCatalog } = await import("./spotMarketDataClient");
    await expect(syncSpotCatalog({
      baseUrl: "https://market.example.test/api/", idToken: "owner-token", catalogSnapshot: browserCatalogSnapshot(),
    })).resolves.toEqual({
      syncedSymbols: ["BTCUSDT", "ETHUSDT"], symbolCount: 2,
      source: "binance_public_exchange_info",
    });
    expect(fetchImpl).toHaveBeenCalledWith("https://market.example.test/v1/owner/spot/catalog/sync",
      expect.objectContaining({ method: "POST", credentials: "omit", redirect: "error" }));
    const submitted = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(submitted).toMatchObject({
      source: "binance_public_exchange_info",
      sourceEndpoint: "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false",
      instruments: [
        {
          rawSymbol: "BTCUSDT",
          baseAsset: "BTC",
          quoteAsset: "USDT",
          calibrationMetadata: {
            symbol: "BTCUSDT",
            status: "TRADING",
            filters: [
              { filterType: "PRICE_FILTER", tickSize: "0.01", minPrice: "0.01", maxPrice: "1000000" },
              { filterType: "LOT_SIZE", stepSize: "0.0001", minQty: "0.0001", maxQty: "9000" },
            ],
          },
        },
        { rawSymbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT" },
      ],
    });
  });

  it("rejects duplicate symbols in a successful owner catalogue sync response", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot",
      source: "binance_public_exchange_info", syncedSymbols: ["BTCUSDT", "BTCUSDT"],
      symbolCount: 2, marketDataControlChanged: false, providerActivationChanged: false,
    }), { status: 200 })));
    const { syncSpotCatalog } = await import("./spotMarketDataClient");
    await expect(syncSpotCatalog({
      baseUrl: "https://market.example.test", idToken: "owner-token", catalogSnapshot: browserCatalogSnapshot(),
    })).rejects.toThrow("Binance Spot catalogue sync response failed validation.");
  });

  it("rejects non-owner access without treating it as a successful sync", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ error: "owner_access_required" }), { status: 403 },
    )));
    const { syncSpotCatalog } = await import("./spotMarketDataClient");
    await expect(syncSpotCatalog({
      baseUrl: "https://market.example.test", idToken: "user-token", catalogSnapshot: browserCatalogSnapshot(),
    })).rejects.toThrow("restricted to the configured owner account");
  });

  it("rejects insecure production transport before sending the token", async () => {
    vi.stubEnv("PROD", true);
    const fetchImpl = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchImpl);
    const { syncSpotCatalog } = await import("./spotMarketDataClient");
    await expect(syncSpotCatalog({
      baseUrl: "http://market.example.test", idToken: "owner-token", catalogSnapshot: browserCatalogSnapshot(),
    })).rejects.toThrow("Production market-data requests must use HTTPS.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});


describe("Spot catalogue D1 read-back verification", () => {
  const instrument = (rawSymbol: string, baseAsset: string) => ({
    canonicalInstrumentId: "00000000-0000-8000-8000-" + String(baseAsset.length).padStart(12, "0"),
    symbol: rawSymbol, rawSymbol, baseAsset, quoteAsset: "USDT", venue: "binance",
  });

  it("accepts a read-back containing every acknowledged symbol exactly once", () => {
    const syncedSymbols = ["BTCUSDT", "ETHUSDT"];
    expect(() => assertSpotCatalogReadback(
      { syncedSymbols, symbolCount: 2 },
      [instrument("BTCUSDT", "BTC"), instrument("ETHUSDT", "ETH")],
    )).not.toThrow();
  });

  it("rejects an empty D1 read-back after a successful non-empty sync response", () => {
    expect(() => assertSpotCatalogReadback(
      { syncedSymbols: ["BTCUSDT", "ETHUSDT"], symbolCount: 2 },
      [],
    )).toThrow("expected 2 instruments, received 0");
  });

  it("rejects partial, duplicate, or unexpected read-back symbols", () => {
    const syncedSymbols = ["BTCUSDT", "ETHUSDT"];
    expect(() => assertSpotCatalogReadback(
      { syncedSymbols, symbolCount: 2 },
      [instrument("BTCUSDT", "BTC")],
    )).toThrow("expected 2 instruments, received 1");
    expect(() => assertSpotCatalogReadback(
      { syncedSymbols, symbolCount: 2 },
      [instrument("BTCUSDT", "BTC"), instrument("BTCUSDT", "BTC")],
    )).toThrow("expected 2 instruments, received 2");
    expect(() => assertSpotCatalogReadback(
      { syncedSymbols, symbolCount: 2 },
      [instrument("BTCUSDT", "BTC"), instrument("SOLUSDT", "SOL")],
    )).toThrow("expected 2 instruments, received 2");
  });
});

describe("Spot catalogue size limit", () => {
  it("accepts the configured maximum of 2,000 canonical instruments", async () => {
    const instruments = Array.from({ length: 2_000 }, (_, index) => ({
      canonicalInstrumentId: `00000000-0000-8000-8000-${String(index + 1).padStart(12, "0")}`,
      symbol: `ASSET${String(index + 1).padStart(4, "0")}USDT`,
      rawSymbol: `ASSET${String(index + 1).padStart(4, "0")}USDT`,
      baseAsset: `ASSET${String(index + 1).padStart(4, "0")}`, quoteAsset: "USDT", venue: "binance",
    }));
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot", instruments,
    }), { status: 200 })));
    await expect(fetchSpotInstruments({
      baseUrl: "https://market.example.test", idToken: "owner-token",
    })).resolves.toHaveLength(2_000);
  });

  it("rejects display-symbol, asset and venue identities that disagree with the provider mapping", async () => {
    const valid = {
      canonicalInstrumentId: "00000000-0000-8000-8000-000000000011",
      symbol: "BTCUSDT", rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", venue: "binance",
    };
    for (const invalid of [
      { ...valid, symbol: "BTCUSD" },
      { ...valid, baseAsset: "BTC@" },
      { ...valid, quoteAsset: "" },
      { ...valid, venue: "unknown" },
    ]) {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
        provider: "binance_spot", dataset: "SPOT", marketType: "spot", instruments: [invalid],
      }), { status: 200 })));
      await expect(fetchSpotInstruments({
        baseUrl: "https://market.example.test", idToken: "owner-token",
      })).rejects.toThrow("Spot instrument failed canonical identity validation.");
    }
  });

  it("rejects duplicate canonical IDs or Binance symbols in the instrument catalogue", async () => {
    const first = {
      canonicalInstrumentId: "00000000-0000-8000-8000-000000000001",
      symbol: "BTCUSDT", rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", venue: "binance",
    };
    const duplicateId = {
      ...first, symbol: "ETHUSDT", rawSymbol: "ETHUSDT", baseAsset: "ETH",
    };
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot", instruments: [first, duplicateId],
    }), { status: 200 })));
    await expect(fetchSpotInstruments({
      baseUrl: "https://market.example.test", idToken: "owner-token",
    })).rejects.toThrow("Spot instrument failed canonical identity validation.");

    const duplicateSymbol = {
      ...first, canonicalInstrumentId: "00000000-0000-8000-8000-000000000002",
    };
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot", instruments: [first, duplicateSymbol],
    }), { status: 200 })));
    await expect(fetchSpotInstruments({
      baseUrl: "https://market.example.test", idToken: "owner-token",
    })).rejects.toThrow("Spot instrument failed canonical identity validation.");
  });

  it("rejects catalogue payloads above the 2,000-instrument server cap", async () => {
    const instruments = Array.from({ length: 2_001 }, (_, index) => ({
      canonicalInstrumentId: `00000000-0000-8000-8000-${String(index + 1).padStart(12, "0")}`,
      symbol: `ASSET${String(index + 1).padStart(4, "0")}USDT`,
      rawSymbol: `ASSET${String(index + 1).padStart(4, "0")}USDT`,
      baseAsset: `ASSET${String(index + 1).padStart(4, "0")}`, quoteAsset: "USDT", venue: "binance",
    }));
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot", instruments,
    }), { status: 200 })));
    await expect(fetchSpotInstruments({
      baseUrl: "https://market.example.test", idToken: "owner-token",
    })).rejects.toThrow("Spot catalogue identity or size is invalid.");
  });
});
