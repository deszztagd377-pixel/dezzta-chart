import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureSpotUpstream } from "./spotUpstreamControl";

afterEach(() => vi.unstubAllGlobals());

describe("Spot upstream owner control", () => {
  it("starts one selected public-data symbol for an authenticated owner", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "running", symbols: ["BTCUSDT"],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(ensureSpotUpstream("https://market.example.test/api", "firebase-token", "BTCUSDT"))
      .resolves.toBe("started");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v1/owner/spot/upstream");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ enabled: true, symbols: ["BTCUSDT"] });
  });

  it("does not bypass owner authorization; non-owners proceed only to server ticket validation", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "owner_access_required" }), { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(ensureSpotUpstream("https://market.example.test", "firebase-token", "BTCUSDT"))
      .resolves.toBe("already-running-or-not-owner");
  });

  it("rejects activation while provider or zero-cost gates are OFF", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: "spot_source_terms_or_zero_cost_billing_not_verified",
    }), { status: 409 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(ensureSpotUpstream("https://market.example.test", "firebase-token", "BTCUSDT"))
      .rejects.toThrow("disabled until source");
  });
});
