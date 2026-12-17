import { afterEach, describe, expect, it, vi } from "vitest";
import { disableAllMarketFeeds } from "./marketFeedShutdown";

afterEach(() => vi.unstubAllGlobals());

const websocketOff = { schema_version: 1, enabled: false, revision: 2, updatedAtMs: 100, scope: "shared" };
const ohlcvOff = { schema_version: 1, enabled: false, revision: 2, updatedAtMs: 100, scope: "ohlcv", storage: "d1" };
const spotOff = {
  status: "stopped", confirmed: true, enabled: false,
  revision: 2, knownShardCount: 1, stoppedShardCount: 2, canEnable: true,
};
const ctraderOff = {
  schema_version: 1, provider: "ctrader_open_api", enabled: false,
  revision: 2, updatedAtMs: 100,
  readiness: { credentialsConfigured: false, sourceApproved: false,
    providerTermsVerified: false, zeroCostBillingVerified: false,
    symbolsConfigured: false, ready: false },
};

describe("global app-exit feed shutdown", () => {
  it("sends confirmed OFF requests to BIQUOTE, OHLCV, Binance Spot and cTrader in parallel", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      const payload = path.endsWith("/websocket/server") ? websocketOff
        : path.endsWith("/ohlcv/server") ? ohlcvOff
        : path.endsWith("/spot/upstream") ? spotOff : ctraderOff;
      return new Response(JSON.stringify(payload), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({
        websocketOffConfirmed: true, ohlcvOffConfirmed: true,
        spotOffConfirmed: true, ctraderOffConfirmed: true,
      });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const [url, init] of fetchMock.mock.calls as unknown as [string, RequestInit][]) {
      expect(new URL(url).pathname).toMatch(/\/v1\/owner\/(websocket\/server|ohlcv\/server|spot\/upstream|ctrader\/server)$/);
      expect(init.method).toBe("POST");
      expect(init.keepalive).toBe(true);
      expect(JSON.parse(String(init.body))).toEqual({ enabled: false });
    }
  });

  it("does not treat a successful HTTP response that still reports enabled as OFF", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/websocket/server")) {
        return new Response(JSON.stringify({ ...websocketOff, enabled: true }), { status: 200 });
      }
      const payload = path.endsWith("/ohlcv/server") ? ohlcvOff
        : path.endsWith("/spot/upstream") ? spotOff : ctraderOff;
      return new Response(JSON.stringify(payload), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({
        websocketOffConfirmed: false, ohlcvOffConfirmed: true,
        spotOffConfirmed: true, ctraderOffConfirmed: true,
      });
  });

  it("reports partial shutdown instead of hiding a provider failure", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/websocket/server")) throw new Error("network unavailable");
      const payload = path.endsWith("/ohlcv/server") ? ohlcvOff
        : path.endsWith("/spot/upstream") ? spotOff : ctraderOff;
      return new Response(JSON.stringify(payload), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({
        websocketOffConfirmed: false, ohlcvOffConfirmed: true,
        spotOffConfirmed: true, ctraderOffConfirmed: true,
      });
  });
});
