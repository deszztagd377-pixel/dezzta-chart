import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SCANNER_SNAPSHOT_AUTO_REFRESH_INTERVAL_MS,
  startScannerSnapshotAutoRefresh,
} from "./scannerSnapshotAutoRefresh";

afterEach(() => vi.useRealTimers());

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

  it("rejects intervals shorter than the quota-conscious minimum", () => {
    expect(() => startScannerSnapshotAutoRefresh(() => {}, 1_000)).toThrow(
      "at least 15 seconds",
    );
  });
});
