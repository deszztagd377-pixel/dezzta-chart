// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { installMarketFeedLifecycleShutdown } from "./marketFeedLifecycle";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Android/WebView market-feed lifecycle OFF", () => {
  it("sends one authenticated account OFF on pagehide using the cached token", async () => {
    const shutdown = vi.fn().mockResolvedValue({
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: true,
    });
    const getIdToken = vi.fn().mockResolvedValue("cached-owner-token");
    const onCachedTokenChange = vi.fn();

    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test/",
      getIdToken,
      shutdown,
      onCachedTokenChange,
    });

    await new Promise(resolve => setTimeout(resolve, 0));
    expect(onCachedTokenChange).toHaveBeenLastCalledWith("cached-owner-token");

    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pagehide"));
    await Promise.resolve();

    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(shutdown).toHaveBeenCalledWith("https://http.example.test/", "cached-owner-token");
    cleanup();
  });

  it("sends OFF when hidden, resets only the OFF request guard when visible, and never sends ON", async () => {
    const shutdown = vi.fn().mockResolvedValue({
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: true,
    });
    const getIdToken = vi.fn().mockResolvedValue("owner-token");
    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test",
      getIdToken,
      shutdown,
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    expect(shutdown).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(shutdown).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();

    expect(shutdown).toHaveBeenCalledTimes(2);
    expect(shutdown.mock.calls.every(call => call[0] === "https://http.example.test")).toBe(true);
    cleanup();
  });

  it("reports partial provider shutdown instead of silently treating it as success", async () => {
    const result = {
      websocketOffConfirmed: true,
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: false,
    };
    const shutdown = vi.fn().mockResolvedValue(result);
    const onShutdownResult = vi.fn();
    const onShutdownError = vi.fn();
    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test",
      getIdToken: async () => "owner-token",
      shutdown,
      onShutdownResult,
      onShutdownError,
    });

    await new Promise(resolve => setTimeout(resolve, 0));
    window.dispatchEvent(new Event("pagehide"));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(onShutdownResult).toHaveBeenCalledWith(result);
    expect(onShutdownError).not.toHaveBeenCalled();
    cleanup();
  });

  it("sends account OFF during lifecycle cleanup when the owner leaves without a pagehide event", async () => {
    const shutdown = vi.fn().mockResolvedValue({
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: true,
    });
    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test",
      getIdToken: async () => "owner-token",
      shutdown,
    });

    await new Promise(resolve => setTimeout(resolve, 0));
    cleanup();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(shutdown).toHaveBeenCalledOnce();
    expect(shutdown).toHaveBeenCalledWith("https://http.example.test", "owner-token");
  });

  it("reports an unreachable account OFF endpoint to the app", async () => {
    const failure = new Error("network unavailable");
    const onShutdownError = vi.fn();
    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test",
      getIdToken: async () => "owner-token",
      shutdown: vi.fn().mockRejectedValue(failure),
      onShutdownError,
    });

    await new Promise(resolve => setTimeout(resolve, 0));
    window.dispatchEvent(new Event("pagehide"));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(onShutdownError).toHaveBeenCalledWith(failure);
    cleanup();
  });

  it("retries a partial account OFF confirmation while the page remains hidden", async () => {
    const partial = {
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: false,
    };
    const complete = {
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: true,
    };
    const shutdown = vi.fn().mockResolvedValueOnce(partial).mockResolvedValueOnce(complete);
    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test",
      getIdToken: async () => "owner-token",
      shutdown,
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(shutdown).toHaveBeenCalledTimes(1);
    await new Promise(resolve => setTimeout(resolve, 600));
    expect(shutdown).toHaveBeenCalledTimes(2);
    cleanup();
  });

  it("keeps retrying an unconfirmed account OFF after the app returns to foreground", async () => {
    const partial = {
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: false,
    };
    const complete = {
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: true,
    };
    const shutdown = vi.fn().mockResolvedValueOnce(partial).mockResolvedValueOnce(complete);
    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test",
      getIdToken: async () => "owner-token",
      shutdown,
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise(resolve => setTimeout(resolve, 0));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise(resolve => setTimeout(resolve, 650));
    expect(shutdown).toHaveBeenCalledTimes(2);
    cleanup();
  });

  it("retries one transient account OFF transport failure without enabling any feed", async () => {
    const complete = {
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: true,
    };
    const shutdown = vi.fn().mockRejectedValueOnce(new Error("temporary network failure"))
      .mockResolvedValueOnce(complete);
    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test",
      getIdToken: async () => "owner-token",
      shutdown,
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    window.dispatchEvent(new Event("pagehide"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(shutdown).toHaveBeenCalledTimes(1);
    await new Promise(resolve => setTimeout(resolve, 600));
    expect(shutdown).toHaveBeenCalledTimes(2);
    cleanup();
  });


  it("keeps a bounded account OFF retry alive when cleanup follows a failed shutdown", async () => {
    const failure = new Error("temporary shutdown transport failure");
    const shutdown = vi.fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({
        websocketOffConfirmed: true, ohlcvOffConfirmed: true,
        spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: true,
      });
    const getIdToken = vi.fn().mockResolvedValue("owner-token");
    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test",
      getIdToken,
      shutdown,
    });

    await new Promise(resolve => setTimeout(resolve, 0));
    cleanup();
    await new Promise(resolve => setTimeout(resolve, 650));

    expect(shutdown).toHaveBeenCalledTimes(2);
    expect(shutdown.mock.calls.every(call => call[0] === "https://http.example.test")).toBe(true);
  });

  it("uses a one-time token fallback if pagehide occurs before token caching completes", async () => {
    const shutdown = vi.fn().mockResolvedValue({
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: true,
    });
    const pendingResolvers: Array<(value: string) => void> = [];
    const getIdToken = vi.fn(() => new Promise<string>(resolve => { pendingResolvers.push(resolve); }));
    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test",
      getIdToken,
      shutdown,
    });

    window.dispatchEvent(new Event("pagehide"));
    expect(getIdToken).toHaveBeenCalledTimes(2);
    pendingResolvers[1]("late-owner-token");
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(shutdown).toHaveBeenCalledWith("https://http.example.test", "late-owner-token");
    cleanup();
    pendingResolvers[0]("stale-token");
    await Promise.resolve();
  });

  it("re-arms OFF after a back-forward-cache restore without sending ON", async () => {
    const shutdown = vi.fn().mockResolvedValue({
      spotOffConfirmed: true, biquoteOffConfirmed: true, mpoFaeOffConfirmed: true, legacySessionOffConfirmed: true,
    });
    const getIdToken = vi.fn().mockResolvedValue("owner-token");
    const cleanup = installMarketFeedLifecycleShutdown({
      apiBaseUrl: "https://http.example.test",
      getIdToken,
      shutdown,
    });

    await new Promise(resolve => setTimeout(resolve, 0));
    window.dispatchEvent(new Event("pagehide"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(shutdown).toHaveBeenCalledTimes(1);

    const restored = new Event("pageshow");
    Object.defineProperty(restored, "persisted", { value: true });
    window.dispatchEvent(restored);
    await new Promise(resolve => setTimeout(resolve, 0));

    window.dispatchEvent(new Event("pagehide"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(shutdown).toHaveBeenCalledTimes(2);
    expect(shutdown.mock.calls.every(call => call[1] === "owner-token")).toBe(true);
    cleanup();
  });

});
