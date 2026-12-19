// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { installMarketFeedLifecycleShutdown } from "./marketFeedLifecycle";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Android/WebView market-feed lifecycle OFF", () => {
  it("sends one authenticated global OFF on pagehide using the cached token", async () => {
    const shutdown = vi.fn().mockResolvedValue({
      websocketOffConfirmed: true,
      ohlcvOffConfirmed: true,
      spotOffConfirmed: true,
      ctraderOffConfirmed: true,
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
      websocketOffConfirmed: true,
      ohlcvOffConfirmed: true,
      spotOffConfirmed: true,
      ctraderOffConfirmed: true,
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

  it("uses a one-time token fallback if pagehide occurs before token caching completes", async () => {
    const shutdown = vi.fn().mockResolvedValue({
      websocketOffConfirmed: true,
      ohlcvOffConfirmed: true,
      spotOffConfirmed: true,
      ctraderOffConfirmed: true,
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
});
