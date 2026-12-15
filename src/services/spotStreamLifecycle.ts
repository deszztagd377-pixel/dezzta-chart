export interface SpotStreamLifecycleTargets {
  document: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  window: Pick<Window, "addEventListener" | "removeEventListener">;
}

/**
 * Stop the read-only Spot stream when the app's document is backgrounded or
 * the page is being hidden. The caller must make stop idempotent and must not
 * reconnect automatically when the page becomes visible again.
 */
export function observeSpotStreamBackground(
  onStop: () => void,
  targets: SpotStreamLifecycleTargets = { document, window },
): () => void {
  // Close the race where the app becomes backgrounded between the caller's
  // initial visibility check and listener registration.
  if (targets.document.visibilityState !== "visible") {
    onStop();
    return () => {};
  }

  const handleVisibilityChange = () => {
    if (targets.document.visibilityState !== "visible") onStop();
  };
  const handlePageHide = () => onStop();

  targets.document.addEventListener("visibilitychange", handleVisibilityChange);
  targets.window.addEventListener("pagehide", handlePageHide);

  return () => {
    targets.document.removeEventListener("visibilitychange", handleVisibilityChange);
    targets.window.removeEventListener("pagehide", handlePageHide);
  };
}
