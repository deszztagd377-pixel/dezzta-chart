import { disableAllMarketFeeds, type MarketFeedShutdownResult } from "./marketFeedShutdown";

export interface MarketFeedLifecycleOptions {
  apiBaseUrl: string;
  getIdToken: () => Promise<string>;
  onCachedTokenChange?: (token: string | null) => void;
  onShutdownResult?: (result: MarketFeedShutdownResult) => void;
  onShutdownError?: (error: unknown) => void;
  shutdown?: typeof disableAllMarketFeeds;
  windowTarget?: Window;
  documentTarget?: Document;
}

export function installMarketFeedLifecycleShutdown({
  apiBaseUrl,
  getIdToken,
  onCachedTokenChange,
  onShutdownResult,
  onShutdownError,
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

  let offRequired = false;
  let shutdownRetryCount = 0;
  let shutdownRetryTimer: number | null = null;
  const MAX_SHUTDOWN_RETRIES = 2;

  const scheduleShutdownRetry = () => {
    if (disposed || !offRequired || shutdownRetryTimer !== null ||
        shutdownRetryCount >= MAX_SHUTDOWN_RETRIES) return;
    shutdownRetryCount += 1;
    offRequestSent = false;
    shutdownRetryTimer = windowTarget.setTimeout(() => {
      shutdownRetryTimer = null;
      if (offRequired && !disposed) sendGlobalOff();
    }, shutdownRetryCount === 1 ? 500 : 1_500);
  };

  const runShutdown = async (token: string) => {
    try {
      const result = await shutdown(apiBaseUrl, token);
      if (!disposed) {
        onShutdownResult?.(result);
        const fullyConfirmed = result.websocketOffConfirmed && result.ohlcvOffConfirmed &&
          result.spotOffConfirmed && result.ctraderOffConfirmed;
        if (fullyConfirmed) shutdownRetryCount = 0;
        else scheduleShutdownRetry();
      }
    } catch (error) {
      if (!disposed) {
        onShutdownError?.(error);
        scheduleShutdownRetry();
      }
    }
  };

  const sendGlobalOff = () => {
    if (disposed || offRequestSent) return;
    offRequired = true;
    offRequestSent = true;

    const token = cachedToken;
    if (token) {
      void runShutdown(token);
      return;
    }

    // Best-effort fallback only when the cached token is not ready.
    void getIdToken()
      .then(runShutdown)
      .catch(error => {
        if (!disposed) {
          onShutdownError?.(error);
          scheduleShutdownRetry();
        }
      });
  };

  const handleVisibility = () => {
    if (documentTarget.visibilityState !== "visible") {
      sendGlobalOff();
      return;
    }

    // Returning to the foreground refreshes credentials, never feed state.
    offRequired = false;
    shutdownRetryCount = 0;
    if (shutdownRetryTimer !== null) windowTarget.clearTimeout(shutdownRetryTimer);
    shutdownRetryTimer = null;
    offRequired = false;
    shutdownRetryCount = 0;
    if (shutdownRetryTimer !== null) windowTarget.clearTimeout(shutdownRetryTimer);
    shutdownRetryTimer = null;
    offRequestSent = false;
    void refreshOffToken();
  };

  const handlePageShow = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    // A BFCache restore starts a new page lifecycle, but never re-enables feeds.
    offRequestSent = false;
    void refreshOffToken();
  };

  void refreshOffToken();
  const tokenRefreshTimer = windowTarget.setInterval(() => {
    void refreshOffToken();
  }, 45 * 60 * 1000);

  documentTarget.addEventListener("visibilitychange", handleVisibility);
  windowTarget.addEventListener("pagehide", sendGlobalOff);
  windowTarget.addEventListener("pageshow", handlePageShow);

  return () => {
    // React cleanup also covers owner sign-out and app unmount. Send the same
    // authenticated global OFF before dropping the cached token/listeners.
    sendGlobalOff();
    disposed = true;
    if (shutdownRetryTimer !== null) windowTarget.clearTimeout(shutdownRetryTimer);
    shutdownRetryTimer = null;
    windowTarget.clearInterval(tokenRefreshTimer);
    documentTarget.removeEventListener("visibilitychange", handleVisibility);
    windowTarget.removeEventListener("pagehide", sendGlobalOff);
    windowTarget.removeEventListener("pageshow", handlePageShow);
    cachedToken = null;
    onCachedTokenChange?.(null);
  };
}
