import { describe, expect, it, vi } from "vitest";
import {
  observeCtraderStreamBackground,
  observeSpotStreamBackground,
  shouldRetrySpotStreamAfterControlCheck,
  waitForPreviousSpotStreamShutdown,
} from "./spotStreamLifecycle";

function makeTarget() {
  const listeners = new Map<string, Set<EventListener>>();
  const target = {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener(type: string, listener: EventListener) {
      const group = listeners.get(type) ?? new Set<EventListener>();
      group.add(listener);
      listeners.set(type, group);
    },
    removeEventListener(type: string, listener: EventListener) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type: string) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(new Event(type));
    },
    count(type: string) { return listeners.get(type)?.size ?? 0; },
  };
  return target;
}

describe("single-pair Spot stream handoff", () => {
  it("waits for the previous pair close confirmation before allowing the next activation", async () => {
    const closeAndWait = vi.fn().mockResolvedValue(true);
    await expect(waitForPreviousSpotStreamShutdown({ closeAndWait })).resolves.toBeUndefined();
    expect(closeAndWait).toHaveBeenCalledWith(1_500);
  });

  it("blocks the next pair when the previous stream close is not confirmed", async () => {
    const closeAndWait = vi.fn().mockResolvedValue(false);
    await expect(waitForPreviousSpotStreamShutdown({ closeAndWait }))
      .rejects.toThrow(/previous Spot stream shutdown was not confirmed/i);
  });

  it("coalesces concurrent close confirmations for the same socket", async () => {
    let confirmClose!: (confirmed: boolean) => void;
    const closeAndWait = vi.fn(() => new Promise<boolean>(resolve => {
      confirmClose = resolve;
    }));
    const connection = { closeAndWait };
    const first = waitForPreviousSpotStreamShutdown(connection);
    const second = waitForPreviousSpotStreamShutdown(connection);
    expect(closeAndWait).toHaveBeenCalledOnce();
    confirmClose(true);
    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined]);
  });

  it("allows a later close retry after an unconfirmed shutdown", async () => {
    const closeAndWait = vi.fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const connection = { closeAndWait };
    await expect(waitForPreviousSpotStreamShutdown(connection))
      .rejects.toThrow(/shutdown was not confirmed/i);
    await expect(waitForPreviousSpotStreamShutdown(connection)).resolves.toBeUndefined();
    expect(closeAndWait).toHaveBeenCalledTimes(2);
  });

  it("treats an absent previous connection as already clear", async () => {
    await expect(waitForPreviousSpotStreamShutdown(null)).resolves.toBeUndefined();
  });
});

describe("Spot stream background shutdown", () => {
  it("stops immediately if the app is already backgrounded during setup", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    doc.visibilityState = "hidden";
    observeSpotStreamBackground(stop, { document: doc, window: win });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(doc.count("visibilitychange")).toBe(0);
    expect(win.count("pagehide")).toBe(0);
  });

  it("stops when the document becomes hidden", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    observeSpotStreamBackground(stop, { document: doc, window: win });
    doc.visibilityState = "hidden";
    doc.dispatch("visibilitychange");
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("stops when the page is hidden during navigation or app exit", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    observeSpotStreamBackground(stop, { document: doc, window: win });
    win.dispatch("pagehide");
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("stops when the browser reports an offline transition", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    observeSpotStreamBackground(stop, { document: doc, window: win });
    win.dispatch("offline");
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("does not stop when the document remains visible", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    observeSpotStreamBackground(stop, { document: doc, window: win });
    doc.dispatch("visibilitychange");
    expect(stop).not.toHaveBeenCalled();
  });

  it("removes lifecycle listeners on cleanup", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    const cleanup = observeSpotStreamBackground(stop, { document: doc, window: win });
    cleanup();
    expect(doc.count("visibilitychange")).toBe(0);
    expect(win.count("pagehide")).toBe(0);
    expect(win.count("offline")).toBe(0);
  });

  it("invokes stop once and detaches all listeners when multiple shutdown events race", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    observeSpotStreamBackground(stop, { document: doc, window: win });
    doc.visibilityState = "hidden";
    doc.dispatch("visibilitychange");
    win.dispatch("pagehide");
    win.dispatch("offline");
    expect(stop).toHaveBeenCalledTimes(1);
    expect(doc.count("visibilitychange")).toBe(0);
    expect(win.count("pagehide")).toBe(0);
    expect(win.count("offline")).toBe(0);
  });
});

describe("cTrader background shutdown", () => {
  it("stops on background and rearms only on foreground without invoking a reconnect", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    const cleanup = observeCtraderStreamBackground(stop, { document: doc, window: win });

    doc.visibilityState = "hidden";
    doc.dispatch("visibilitychange");
    win.dispatch("pagehide");
    expect(stop).toHaveBeenCalledTimes(1);

    doc.visibilityState = "visible";
    doc.dispatch("visibilitychange");
    doc.visibilityState = "hidden";
    doc.dispatch("visibilitychange");
    expect(stop).toHaveBeenCalledTimes(2);

    cleanup();
    expect(doc.count("visibilitychange")).toBe(0);
    expect(win.count("pagehide")).toBe(0);
    expect(win.count("offline")).toBe(0);
    expect(win.count("online")).toBe(0);
  });

  it("rearms offline shutdown detection after network recovery without reconnecting automatically", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    const cleanup = observeCtraderStreamBackground(stop, { document: doc, window: win });
    win.dispatch("offline");
    expect(stop).toHaveBeenCalledTimes(1);
    win.dispatch("online");
    expect(stop).toHaveBeenCalledTimes(1);
    win.dispatch("offline");
    expect(stop).toHaveBeenCalledTimes(2);
    expect(win.count("online")).toBe(1);
    cleanup();
    expect(win.count("online")).toBe(0);
  });

  it("stops immediately when mounted while the app is already backgrounded", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    doc.visibilityState = "hidden";
    const cleanup = observeCtraderStreamBackground(stop, { document: doc, window: win });
    expect(stop).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it("rearms only after foreground return, not on network recovery while hidden", () => {
    const doc = makeTarget();
    const win = makeTarget();
    const stop = vi.fn();
    const cleanup = observeCtraderStreamBackground(stop, { document: doc, window: win });
    doc.visibilityState = "hidden";
    win.dispatch("offline");
    win.dispatch("offline");
    expect(stop).toHaveBeenCalledTimes(1);
    win.dispatch("online");
    win.dispatch("offline");
    expect(stop).toHaveBeenCalledTimes(1);
    doc.visibilityState = "visible";
    doc.dispatch("visibilitychange");
    doc.visibilityState = "hidden";
    doc.dispatch("visibilitychange");
    expect(stop).toHaveBeenCalledTimes(2);
    cleanup();
  });
});


describe("Spot reconnect gate", () => {
  it("retries only while the owner-controlled server is enabled and provider gates remain approved", () => {
    expect(shouldRetrySpotStreamAfterControlCheck({ enabled: true, canEnable: true })).toBe(true);
    expect(shouldRetrySpotStreamAfterControlCheck({ enabled: false, canEnable: true })).toBe(false);
    expect(shouldRetrySpotStreamAfterControlCheck({ enabled: true, canEnable: false })).toBe(false);
    expect(shouldRetrySpotStreamAfterControlCheck({ enabled: false, canEnable: false })).toBe(false);
  });
});
