import { afterEach, describe, expect, it, vi } from "vitest";
import { disableAllMarketFeeds } from "./marketFeedShutdown";

afterEach(() => vi.unstubAllGlobals());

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
  it("sends bounded OFF requests to Binance Spot and cTrader in parallel", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      return new Response(JSON.stringify(path.endsWith("/spot/upstream") ? spotOff : ctraderOff), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({ spotOffConfirmed: true, ctraderOffConfirmed: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchMock.mock.calls as unknown as [string, RequestInit][]) {
      expect(new URL(url).pathname).toMatch(/\/v1\/owner\/(spot\/upstream|ctrader\/server)$/);
      expect(init.method).toBe("POST");
      expect(init.keepalive).toBe(true);
      expect(JSON.parse(String(init.body))).toEqual({ enabled: false });
    }
  });

  it("reports a partial shutdown instead of hiding a provider failure", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/ctrader/server")) throw new Error("network unavailable");
      return new Response(JSON.stringify(spotOff), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({ spotOffConfirmed: true, ctraderOffConfirmed: false });
  });
});
