import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS,
  startScannerSnapshotAutoRefresh,
} from "./scannerSnapshotAutoRefresh";

afterEach(() => vi.useRealTimers());

function makeLifecycleTargets(initialVisibility: DocumentVisibilityState = "visible") {
  const documentListeners = new Map<string, Set<EventListener>>();
  const windowListeners = new Map<string, Set<EventListener>>();
  const documentTarget = {
    visibilityState: initialVisibility,
    addEventListener(type: string, listener: EventListener) {
      const listeners = documentListeners.get(type) ?? new Set<EventListener>();
      listeners.add(listener);
      documentListeners.set(type, listeners);
    },
    removeEventListener(type: string, listener: EventListener) {
      documentListeners.get(type)?.delete(listener);
    },
    dispatch(type: string) {
      for (const listener of [...(documentListeners.get(type) ?? [])]) listener(new Event(type));
    },
    count(type: string) { return documentListeners.get(type)?.size ?? 0; },
  };
  const windowTarget = {
    addEventListener(type: string, listener: EventListener) {
      const listeners = windowListeners.get(type) ?? new Set<EventListener>();
      listeners.add(listener);
      windowListeners.set(type, listeners);
    },
    removeEventListener(type: string, listener: EventListener) {
      windowListeners.get(type)?.delete(listener);
    },
    dispatch(type: string) {
      for (const listener of [...(windowListeners.get(type) ?? [])]) listener(new Event(type));
    },
    count(type: string) { return windowListeners.get(type)?.size ?? 0; },
  };
  return {
    document: documentTarget as unknown as Document,
    window: windowTarget as unknown as Window,
    setVisibility(value: DocumentVisibilityState) { documentTarget.visibilityState = value; },
    dispatchDocument: (type: string) => documentTarget.dispatch(type),
    dispatchWindow: (type: string) => windowTarget.dispatch(type),
    listenerCount: (target: "document" | "window", type: string) =>
      target === "document" ? documentTarget.count(type) : windowTarget.count(type),
  };
}

describe("scanner REST snapshot auto-refresh", () => {
  it("waits for the interval and stops scheduling after cleanup", async () => {
    vi.useFakeTimers();
    const refresh = vi.fn(async () => {});
    const stop = startScannerSnapshotAutoRefresh(refresh);

    await vi.advanceTimersByTimeAsync(SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS - 1);
    expect(refresh).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(1);

    stop();
    await vi.advanceTimersByTimeAsync(SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("stops permanently on background and requires a new explicit opt-in to resume", async () => {
    vi.useFakeTimers();
    const targets = makeLifecycleTargets();
    const refresh = vi.fn(async () => {});
    const onLifecycleStop = vi.fn();
    const stop = startScannerSnapshotAutoRefresh(refresh, SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS, {
      document: targets.document,
      window: targets.window,
      onLifecycleStop,
    });

    targets.setVisibility("hidden");
    targets.dispatchDocument("visibilitychange");
    targets.setVisibility("visible");
    await vi.advanceTimersByTimeAsync(SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS * 2);

    expect(refresh).not.toHaveBeenCalled();
    expect(onLifecycleStop).toHaveBeenCalledOnce();
    expect(targets.listenerCount("document", "visibilitychange")).toBe(0);
    expect(targets.listenerCount("window", "pagehide")).toBe(0);
    stop();
  });

  it("stops and notifies the caller when the page is leaving", async () => {
    vi.useFakeTimers();
    const targets = makeLifecycleTargets();
    const refresh = vi.fn(async () => {});
    const onLifecycleStop = vi.fn();
    startScannerSnapshotAutoRefresh(refresh, SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS, {
      document: targets.document,
      window: targets.window,
      onLifecycleStop,
    });

    targets.dispatchWindow("pagehide");
    await vi.advanceTimersByTimeAsync(SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS * 2);

    expect(refresh).not.toHaveBeenCalled();
    expect(onLifecycleStop).toHaveBeenCalledOnce();
    expect(targets.listenerCount("document", "visibilitychange")).toBe(0);
    expect(targets.listenerCount("window", "pagehide")).toBe(0);
  });

  it("does not start when the scanner is opted in while already backgrounded", async () => {
    vi.useFakeTimers();
    const targets = makeLifecycleTargets("hidden");
    const refresh = vi.fn(async () => {});
    const onLifecycleStop = vi.fn();
    startScannerSnapshotAutoRefresh(refresh, SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS, {
      document: targets.document,
      window: targets.window,
      onLifecycleStop,
    });

    await vi.advanceTimersByTimeAsync(SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
    expect(onLifecycleStop).toHaveBeenCalledOnce();
  });

  it("does not overlap slow REST refreshes", async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const refresh = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    startScannerSnapshotAutoRefresh(refresh);
    await vi.advanceTimersByTimeAsync(SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS);
    await vi.advanceTimersByTimeAsync(SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS * 3);
    expect(refresh).toHaveBeenCalledOnce();
    finish();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("reports refresh failures without creating unhandled rejections or stopping future polling", async () => {
    vi.useFakeTimers();
    const failure = new Error("REST unavailable");
    const refresh = vi.fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValue(undefined);
    const onRefreshError = vi.fn();
    startScannerSnapshotAutoRefresh(refresh, SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS, { onRefreshError });
    await vi.advanceTimersByTimeAsync(SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS);
    await Promise.resolve();
    expect(onRefreshError).toHaveBeenCalledWith(failure);
    await vi.advanceTimersByTimeAsync(SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("rejects intervals shorter than the quota-conscious minimum", () => {
    expect(() => startScannerSnapshotAutoRefresh(() => {}, 1_000)).toThrow(
      "at least 15 seconds",
    );
  });
});
