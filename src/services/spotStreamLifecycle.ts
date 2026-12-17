import type { SpotWebSocketConnection } from './spotWebSocketClient';

export async function waitForPreviousSpotStreamShutdown(
  connection: Pick<SpotWebSocketConnection, 'closeAndWait'> | null | undefined,
): Promise<void> {
  if (!connection) return;
  const confirmed = await connection.closeAndWait(1_500);
  if (!confirmed) {
    throw new Error('Previous Spot stream shutdown was not confirmed; activation of the next pair is blocked.');
  }
}

export interface SpotStreamLifecycleTargets {
  document: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  window: Pick<Window, "addEventListener" | "removeEventListener">;
}

/**
 * Stop the read-only Spot stream when the app's document is backgrounded or
 * the page is being hidden. The stop callback is invoked at most once, and
 * listeners are detached immediately after the first stop condition.
 */
export function observeSpotStreamBackground(
  onStop: () => void,
  targets: SpotStreamLifecycleTargets = { document, window },
): () => void {
  let stopped = false;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    targets.document.removeEventListener("visibilitychange", handleVisibilityChange);
    targets.window.removeEventListener("pagehide", handlePageHide);
    targets.window.removeEventListener("offline", handleOffline);
  };

  const stopOnce = () => {
    if (stopped) return;
    stopped = true;
    cleanup();
    onStop();
  };

  const handleVisibilityChange = () => {
    if (targets.document.visibilityState !== "visible") stopOnce();
  };
  const handlePageHide = () => stopOnce();
  // An offline transition invalidates the active transport. Do not auto-resume
  // on "online"; the user must explicitly re-enable the selected pair.
  const handleOffline = () => stopOnce();

  // Close the race where the app becomes backgrounded between the caller's
  // initial visibility check and listener registration.
  if (targets.document.visibilityState !== "visible") {
    stopOnce();
    return cleanup;
  }

  targets.document.addEventListener("visibilitychange", handleVisibilityChange);
  targets.window.addEventListener("pagehide", handlePageHide);
  targets.window.addEventListener("offline", handleOffline);

  return cleanup;
}
