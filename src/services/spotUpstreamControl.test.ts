import { afterEach, describe, expect, it, vi } from "vitest";
import { disableSpotGlobalUpstream, enableSpotGlobalUpstream, fetchSpotGlobalControl } from "./spotUpstreamControl";

afterEach(() => vi.unstubAllGlobals());

describe("Spot global upstream control", () => {
  it("reads owner-only global state without enabling any feed", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      enabled: false, canEnable: true, revision: 4, updatedAtMs: 1234,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchSpotGlobalControl("https://market.example.test/api", "firebase-token"))
      .resolves.toEqual({ enabled: false, canEnable: true, revision: 4, updatedAtMs: 1234, knownShardCount: null });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v1/owner/spot/upstream");
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("omit");
    expect(init.cache).toBe("no-store");
  });

  it("only sends the account OFF command and validates all shard stops plus the legacy stop", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "disabled", shutdownConfirmed: true, enabled: false,
      revision: 5, updatedAtMs: 5678, canEnable: true,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await disableSpotGlobalUpstream("https://market.example.test", "firebase-token");
    expect(result.enabled).toBe(false);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v1/owner/spot/upstream");
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(false);
    expect(JSON.parse(String(init.body))).toEqual({ enabled: false });
  });

  it("uses fetch keepalive for a bounded account OFF request during app shutdown", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "disabled", shutdownConfirmed: true, enabled: false,
      revision: 5, updatedAtMs: 5678, canEnable: true,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await disableSpotGlobalUpstream("https://market.example.test", "firebase-token", { keepalive: true });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.keepalive).toBe(true);
    expect(JSON.stringify(init.body).length).toBeLessThan(64 * 1024);
  });

  it("rejects an incomplete shutdown confirmation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "disabled", shutdownConfirmed: false, enabled: false,
      revision: 5, updatedAtMs: 5678, canEnable: true,
    }), { status: 200, headers: { "content-type": "application/json" } })));
    await expect(disableSpotGlobalUpstream("https://market.example.test", "firebase-token"))
      .rejects.toThrow("account feed");
  });

  it("rejects invalid account feed OFF confirmation, revision, or canEnable state", async () => {
    const invalidPayloads = [
      { status: "disabled", shutdownConfirmed: true, enabled: false, canEnable: true, revision: -1, updatedAtMs: 1 },
      { status: "disabled", shutdownConfirmed: true, enabled: false, canEnable: "true", revision: 1, updatedAtMs: 1 },
      { status: "disabled", shutdownConfirmed: false, enabled: false, canEnable: true, revision: 1, updatedAtMs: 1 },
    ];
    for (const payload of invalidPayloads) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), {
        status: 200, headers: { "content-type": "application/json" },
      })));
      await expect(disableSpotGlobalUpstream("https://market.example.test", "firebase-token"))
        .rejects.toThrow("Spot account feed OFF was not confirmed");
    }
  });


  it("does not allow an empty identity token", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchSpotGlobalControl("https://market.example.test", " "))
      .rejects.toThrow("Firebase identity token is required");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});


  it("sends account ON only as an approval-gated control command", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "enabled", enabled: true, canEnable: true, revision: 6,
      updatedAtMs: 5678, scope: "all-known-canonical-instrument-shards",
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(enableSpotGlobalUpstream("https://market.example.test", "firebase-token"))
      .resolves.toMatchObject({ enabled: true, canEnable: true, revision: 6 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v1/owner/spot/upstream");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ enabled: true });
  });

  it("rejects account ON when approval gates are not satisfied", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: "spot_provider_gate_or_approval_not_ready", enabled: false,
    }), { status: 409, headers: { "content-type": "application/json" } })));
    await expect(enableSpotGlobalUpstream("https://market.example.test", "firebase-token"))
      .rejects.toThrow("source approval");
  });
