import type { SpotWebSocketConnection } from './spotWebSocketClient';
import type { SpotGlobalControlState } from './spotUpstreamControl';

export function shouldRetrySpotStreamAfterControlCheck(
  control: Pick<SpotGlobalControlState, 'enabled' | 'canEnable'>,
): boolean {
  return control.enabled && control.canEnable;
}

const pendingSpotCloseByConnection = new WeakMap<object, Promise<void>>();

export async function waitForPreviousSpotStreamShutdown(
  connection: Pick<SpotWebSocketConnection, 'closeAndWait'> | null | undefined,
): Promise<void> {
  if (!connection) return;
  const key = connection as object;
  const pending = pendingSpotCloseByConnection.get(key);
  if (pending) return pending;

  const closing = (async () => {
    const confirmed = await connection.closeAndWait(1_500);
    if (!confirmed) {
      throw new Error('Previous Spot stream shutdown was not confirmed; activation of the next pair is blocked.');
    }
  })();
  pendingSpotCloseByConnection.set(key, closing);
  try {
    await closing;
  } finally {
    // A failed close must be retryable; only coalesce concurrent waiters.
    if (pendingSpotCloseByConnection.get(key) === closing) {
      pendingSpotCloseByConnection.delete(key);
    }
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

/**
 * cTrader keeps its lifecycle observers installed while the panel is active.
 * Returning to the foreground only rearms shutdown detection; it never opens
 * a socket. A new connection still requires an explicit user Connect action.
 */
export function observeCtraderStreamBackground(
  onStop: () => void,
  targets: SpotStreamLifecycleTargets = { document, window },
): () => void {
  let stopped = false;
  const stopOnce = () => {
    if (stopped) return;
    stopped = true;
    onStop();
  };
  const handleVisibilityChange = () => {
    if (targets.document.visibilityState === "visible") stopped = false;
    else stopOnce();
  };
  const handlePageHide = () => stopOnce();
  const handleOffline = () => stopOnce();
  // Network recovery never opens a socket. It only rearms shutdown detection
  // so a later offline transition also stops a stream explicitly reconnected
  // by the user while the document remained in the foreground.
  const handleOnline = () => {
    if (targets.document.visibilityState === "visible") stopped = false;
  };

  targets.document.addEventListener("visibilitychange", handleVisibilityChange);
  targets.window.addEventListener("pagehide", handlePageHide);
  targets.window.addEventListener("offline", handleOffline);
  targets.window.addEventListener("online", handleOnline);

  if (targets.document.visibilityState !== "visible") stopOnce();

  return () => {
    targets.document.removeEventListener("visibilitychange", handleVisibilityChange);
    targets.window.removeEventListener("pagehide", handlePageHide);
    targets.window.removeEventListener("offline", handleOffline);
    targets.window.removeEventListener("online", handleOnline);
  };
}
