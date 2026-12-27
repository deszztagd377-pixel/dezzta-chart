import { afterEach, describe, expect, it, vi } from "vitest";
import { disableSpotGlobalUpstream, enableSpotGlobalUpstream, fetchSpotGlobalControl } from "./spotUpstreamControl";

afterEach(() => vi.unstubAllGlobals());

describe("Spot global upstream control", () => {
  it("reads owner-only global state without enabling any feed", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      enabled: false, canEnable: true, revision: 4, updatedAtMs: 1234, knownShardCount: 2,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchSpotGlobalControl("https://market.example.test/api", "firebase-token"))
      .resolves.toEqual({ enabled: false, canEnable: true, revision: 4, updatedAtMs: 1234, knownShardCount: 2 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v1/owner/spot/upstream");
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("omit");
    expect(init.cache).toBe("no-store");
  });

  it("only sends the global OFF command and validates all shard stops plus the legacy stop", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "stopped", confirmed: true, enabled: false,
      revision: 5, knownShardCount: 2, stoppedShardCount: 3, canEnable: true,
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

  it("uses fetch keepalive for a bounded global OFF request during app shutdown", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "stopped", confirmed: true, enabled: false,
      revision: 5, knownShardCount: 0, stoppedShardCount: 1, canEnable: true,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await disableSpotGlobalUpstream("https://market.example.test", "firebase-token", { keepalive: true });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.keepalive).toBe(true);
    expect(JSON.stringify(init.body).length).toBeLessThan(64 * 1024);
  });

  it("rejects an incomplete shutdown confirmation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "stopped", confirmed: true, enabled: false,
      revision: 5, knownShardCount: 2, stoppedShardCount: 2,
    }), { status: 200, headers: { "content-type": "application/json" } })));
    await expect(disableSpotGlobalUpstream("https://market.example.test", "firebase-token"))
      .rejects.toThrow("legacy upstream");
  });

  it("rejects negative revisions and invalid OFF shard-count or canEnable types", async () => {
    const invalidPayloads = [
      { status: "stopped", confirmed: true, enabled: false, canEnable: true,
        revision: -1, knownShardCount: 0, stoppedShardCount: 1 },
      { status: "stopped", confirmed: true, enabled: false, canEnable: "true",
        revision: 1, knownShardCount: 0, stoppedShardCount: 1 },
      { status: "stopped", confirmed: true, enabled: false, canEnable: true,
        revision: 1, knownShardCount: -1, stoppedShardCount: 0 },
      { status: "stopped", confirmed: true, enabled: false, canEnable: true,
        revision: 1, knownShardCount: 0, stoppedShardCount: -1 },
    ];
    for (const payload of invalidPayloads) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), {
        status: 200, headers: { "content-type": "application/json" },
      })));
      await expect(disableSpotGlobalUpstream("https://market.example.test", "firebase-token"))
        .rejects.toThrow("Global Spot shutdown response did not confirm every known shard");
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


  it("sends global ON only as an approval-gated control command", async () => {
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

  it("rejects global ON when approval gates are not satisfied", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: "spot_source_terms_zero_cost_or_symbol_gate_not_approved", enabled: false,
    }), { status: 409, headers: { "content-type": "application/json" } })));
    await expect(enableSpotGlobalUpstream("https://market.example.test", "firebase-token"))
      .rejects.toThrow("source approval");
  });
