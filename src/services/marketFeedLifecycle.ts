import { disableAllMarketFeeds } from "./marketFeedShutdown";

export interface MarketFeedLifecycleOptions {
  apiBaseUrl: string;
  getIdToken: () => Promise<string>;
  onCachedTokenChange?: (token: string | null) => void;
  shutdown?: typeof disableAllMarketFeeds;
  windowTarget?: Window;
  documentTarget?: Document;
}

export function installMarketFeedLifecycleShutdown({
  apiBaseUrl,
  getIdToken,
  onCachedTokenChange,
  shutdown = disableAllMarketFeeds,
  windowTarget = window,
  documentTarget = document,
}: MarketFeedLifecycleOptions): () => void {
  let disposed = false;
  let offRequestSent = false;
  let cachedToken: string | null = null;

  const refreshOffToken = async () => {
    try {
      const token = await getIdToken();
      if (!disposed) {
        cachedToken = token;
        onCachedTokenChange?.(token);
      }
    } catch {
      if (!disposed) {
        cachedToken = null;
        onCachedTokenChange?.(null);
      }
    }
  };

  const sendGlobalOff = () => {
    if (disposed || offRequestSent) return;
    offRequestSent = true;

    const token = cachedToken;
    if (token) {
      void shutdown(apiBaseUrl, token).catch(() => undefined);
      return;
    }

    // Best-effort fallback only when the cached token is not ready.
    void getIdToken()
      .then(idToken => shutdown(apiBaseUrl, idToken))
      .catch(() => undefined);
  };

  const handleVisibility = () => {
    if (documentTarget.visibilityState !== "visible") {
      sendGlobalOff();
      return;
    }

    // Returning to the foreground refreshes credentials, never feed state.
    offRequestSent = false;
    void refreshOffToken();
  };

  void refreshOffToken();
  const tokenRefreshTimer = windowTarget.setInterval(() => {
    void refreshOffToken();
  }, 45 * 60 * 1000);

  documentTarget.addEventListener("visibilitychange", handleVisibility);
  windowTarget.addEventListener("pagehide", sendGlobalOff);

  return () => {
    disposed = true;
    windowTarget.clearInterval(tokenRefreshTimer);
    documentTarget.removeEventListener("visibilitychange", handleVisibility);
    windowTarget.removeEventListener("pagehide", sendGlobalOff);
    cachedToken = null;
    onCachedTokenChange?.(null);
  };
}
