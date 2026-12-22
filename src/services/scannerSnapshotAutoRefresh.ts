export const SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS = 15_000;

/**
 * Starts bounded REST snapshot polling only after explicit opt-in.
 * The caller owns lifecycle cleanup and must invoke the returned stop function
 * whenever the scanner becomes inactive or the preference is switched off.
 */
export function startScannerSnapshotAutoRefresh(
  refresh: () => void | Promise<void>,
  intervalMs = SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS,
): () => void {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS) {
    throw new RangeError("Scanner REST auto-refresh interval must be at least 15 seconds.");
  }
  const timer = globalThis.setInterval(() => {
    void refresh();
  }, intervalMs);
  return () => globalThis.clearInterval(timer);
}
