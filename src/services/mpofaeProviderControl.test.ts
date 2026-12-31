import { describe, expect, it, vi } from "vitest";
import {
  disableMpoFaeProviderFeeds,
  MpoFaeProviderControlError,
  setMpoFaeProviderFeedEnabled,
} from "./mpofaeProviderControl";

describe("MPOFAE provider account controls", () => {
  it("persists an explicit per-provider ON with authenticated POST", async () => {
    const fetchImpl = vi.fn(async () => Response.json({
      provider: "lighter", enabled: true, scope: "authenticated-user-only", accountFeedEnabled: true,
    }));
    await expect(setMpoFaeProviderFeedEnabled(
      "https://api.example.test/base", "firebase-token", "lighter", true, fetchImpl as typeof fetch,
    )).resolves.toBeUndefined();
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.example.test/v1/owner/market-feeds/control");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer firebase-token");
    expect(JSON.parse(String(init?.body))).toEqual({ provider: "lighter", enabled: true });
    expect(init?.credentials).toBe("omit");
  });

  it("persists one account-wide OFF and requires both D1 and transport confirmation", async () => {
    const fetchImpl = vi.fn(async () => Response.json({
      enabled: false, shutdownConfirmed: true,
      controlPersistenceConfirmed: true, transportShutdownConfirmed: true,
    }));
    await expect(disableMpoFaeProviderFeeds(
      "https://api.example.test", "firebase-token", fetchImpl as typeof fetch,
    )).resolves.toBeUndefined();
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.example.test/v1/owner/market-feeds/control");
    expect(JSON.parse(String(init?.body))).toEqual({ provider: "mpofae", enabled: false });
  });

  it("preserves provider rights gate errors for the Scanner UI", async () => {
    const fetchImpl = vi.fn(async () => Response.json({
      enabled: false, provider: "lighter", error: "provider_rights_or_zero_cost_gate_blocked",
    }, { status: 409 }));
    await expect(setMpoFaeProviderFeedEnabled(
      "https://api.example.test", "firebase-token", "lighter", true, fetchImpl as typeof fetch,
    )).rejects.toBeInstanceOf(MpoFaeProviderControlError);
    await expect(setMpoFaeProviderFeedEnabled(
      "https://api.example.test", "firebase-token", "lighter", true, fetchImpl as typeof fetch,
    )).rejects.toMatchObject({ status: 409, code: "provider_rights_or_zero_cost_gate_blocked" });
  });

  it("explains when sockets are closed but the OFF state was not persisted", async () => {
    const fetchImpl = vi.fn(async () => Response.json({
      enabled: false, shutdownConfirmed: false,
      controlPersistenceConfirmed: false, transportShutdownConfirmed: true,
    }, { status: 503 }));
    await expect(disableMpoFaeProviderFeeds(
      "https://api.example.test", "firebase-token", fetchImpl as typeof fetch,
    )).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining("OFF was not persisted in D1"),
    });
  });

  it("does not call OFF confirmed when only transport shutdown succeeded", async () => {
    const fetchImpl = vi.fn(async () => Response.json({
      enabled: false, shutdownConfirmed: false,
      controlPersistenceConfirmed: false, transportShutdownConfirmed: true,
    }, { status: 503 }));
    await expect(disableMpoFaeProviderFeeds(
      "https://api.example.test", "firebase-token", fetchImpl as typeof fetch,
    )).rejects.toMatchObject({ status: 503, code: "mpofae_provider_control_failed" });
  });
});
