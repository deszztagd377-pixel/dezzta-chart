import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSpotInstruments } from './spotMarketDataClient';

afterEach(() => {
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
      baseUrl: "https://market.example.test/api/", idToken: "owner-token",
    })).resolves.toEqual({
      syncedSymbols: ["BTCUSDT", "ETHUSDT"], symbolCount: 2,
      source: "binance_public_exchange_info",
    });
    expect(fetchImpl).toHaveBeenCalledWith("https://market.example.test/v1/owner/spot/catalog/sync",
      expect.objectContaining({ method: "POST", credentials: "omit", redirect: "error" }));
  });

  it("rejects duplicate symbols in a successful owner catalogue sync response", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot",
      source: "binance_public_exchange_info", syncedSymbols: ["BTCUSDT", "BTCUSDT"],
      symbolCount: 2, marketDataControlChanged: false, providerActivationChanged: false,
    }), { status: 200 })));
    const { syncSpotCatalog } = await import("./spotMarketDataClient");
    await expect(syncSpotCatalog({
      baseUrl: "https://market.example.test", idToken: "owner-token",
    })).rejects.toThrow("Binance Spot catalogue sync response failed validation.");
  });

  it("rejects non-owner access without treating it as a successful sync", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ error: "owner_access_required" }), { status: 403 },
    )));
    const { syncSpotCatalog } = await import("./spotMarketDataClient");
    await expect(syncSpotCatalog({
      baseUrl: "https://market.example.test", idToken: "user-token",
    })).rejects.toThrow("restricted to the configured owner account");
  });

  it("rejects insecure production transport before sending the token", async () => {
    vi.stubEnv("PROD", true);
    const fetchImpl = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchImpl);
    const { syncSpotCatalog } = await import("./spotMarketDataClient");
    await expect(syncSpotCatalog({
      baseUrl: "http://market.example.test", idToken: "owner-token",
    })).rejects.toThrow("Production market-data requests must use HTTPS.");
    expect(fetchImpl).not.toHaveBeenCalled();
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
