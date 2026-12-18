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
  it("accepts the configured maximum of 150 canonical instruments", async () => {
    const instruments = Array.from({ length: 150 }, (_, index) => ({
      canonicalInstrumentId: `00000000-0000-8000-8000-${String(index + 1).padStart(12, "0")}`,
      symbol: "BTCUSDT", rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", venue: "binance",
    }));
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot", instruments,
    }), { status: 200 })));
    await expect(fetchSpotInstruments({
      baseUrl: "https://market.example.test", idToken: "owner-token",
    })).resolves.toHaveLength(150);
  });

  it("rejects catalogue payloads above the 150-instrument server cap", async () => {
    const instruments = Array.from({ length: 151 }, (_, index) => ({
      canonicalInstrumentId: `00000000-0000-8000-8000-${String(index + 1).padStart(12, "0")}`,
      symbol: "BTCUSDT", rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", venue: "binance",
    }));
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot", instruments,
    }), { status: 200 })));
    await expect(fetchSpotInstruments({
      baseUrl: "https://market.example.test", idToken: "owner-token",
    })).rejects.toThrow("Spot catalogue identity or size is invalid.");
  });
});
