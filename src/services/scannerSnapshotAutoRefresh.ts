export const SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS = 15_000;

export interface ScannerSnapshotLifecycleTargets {
  document?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  window?: Pick<Window, "addEventListener" | "removeEventListener">;
}

export interface ScannerSnapshotAutoRefreshOptions extends ScannerSnapshotLifecycleTargets {
  onLifecycleStop?: () => void;
  onRefreshError?: (error: unknown) => void;
}

/**
 * Starts bounded REST snapshot polling only after explicit opt-in.
 * Background/pagehide stops the timer permanently for this opt-in session;
 * foreground restoration never silently resumes polling.
 */
export function startScannerSnapshotAutoRefresh(
  refresh: () => void | Promise<void>,
  intervalMs = SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS,
  options: ScannerSnapshotAutoRefreshOptions = {},
): () => void {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS) {
    throw new RangeError("Scanner REST auto-refresh interval must be at least 15 seconds.");
  }

  const documentTarget = options.document ?? (typeof document === "undefined" ? undefined : document);
  const windowTarget = options.window ?? (typeof window === "undefined" ? undefined : window);
  let stopped = false;
  let timer: ReturnType<typeof globalThis.setInterval> | null = null;
  let refreshInFlight = false;

  const clearTimer = () => {
    if (timer === null) return;
    globalThis.clearInterval(timer);
    timer = null;
  };

  const removeListeners = () => {
    documentTarget?.removeEventListener("visibilitychange", handleVisibilityChange);
    windowTarget?.removeEventListener("pagehide", handlePageHide);
  };

  const stopForLifecycle = () => {
    if (stopped) return;
    stopped = true;
    clearTimer();
    removeListeners();
    options.onLifecycleStop?.();
  };

  const handleVisibilityChange = () => {
    if (documentTarget?.visibilityState !== "visible") stopForLifecycle();
  };
  const handlePageHide = () => stopForLifecycle();

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    clearTimer();
    removeListeners();
  };

  if (documentTarget && documentTarget.visibilityState !== "visible") {
    stopForLifecycle();
    return cleanup;
  }

  documentTarget?.addEventListener("visibilitychange", handleVisibilityChange);
  windowTarget?.addEventListener("pagehide", handlePageHide);
  timer = globalThis.setInterval(() => {
    if (stopped || refreshInFlight || (documentTarget && documentTarget.visibilityState !== "visible")) return;
    refreshInFlight = true;
    void Promise.resolve()
      .then(refresh)
      .catch(error => {
        try { options.onRefreshError?.(error); } catch { /* isolate observer failures */ }
      })
      .finally(() => { refreshInFlight = false; });
  }, intervalMs);

  return cleanup;
}
