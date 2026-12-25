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
    // A bounded OFF retry must survive listener cleanup: the first shutdown
    // request may still be in flight when the WebView unmounts.
    if (!offRequired || shutdownRetryTimer !== null ||
        shutdownRetryCount >= MAX_SHUTDOWN_RETRIES) return;
    shutdownRetryCount += 1;
    offRequestSent = false;
    shutdownRetryTimer = windowTarget.setTimeout(() => {
      shutdownRetryTimer = null;
      if (offRequired) sendGlobalOff(true);
    }, shutdownRetryCount === 1 ? 500 : 1_500);
  };

  const runShutdown = async (token: string) => {
    try {
      const result = await shutdown(apiBaseUrl, token);
      const fullyConfirmed = result.websocketOffConfirmed && result.ohlcvOffConfirmed &&
        result.spotOffConfirmed && result.ctraderOffConfirmed;
      if (!disposed) onShutdownResult?.(result);
      if (fullyConfirmed) {
        shutdownRetryCount = 0;
        offRequired = false;
      } else {
        scheduleShutdownRetry();
      }
    } catch (error) {
      if (!disposed) onShutdownError?.(error);
      scheduleShutdownRetry();
    }
  };

  const sendGlobalOff = (allowAfterDispose = false) => {
    if ((disposed && !allowAfterDispose) || offRequestSent) return;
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
        if (!disposed) onShutdownError?.(error);
        scheduleShutdownRetry();
      });
  };

  const handleVisibility = () => {
    if (documentTarget.visibilityState !== "visible") {
      sendGlobalOff();
      return;
    }

    // Returning to the foreground never sends ON. If OFF was not yet
    // confirmed, keep its bounded retry alive across the foreground transition.
    if (!offRequired) {
      shutdownRetryCount = 0;
      if (shutdownRetryTimer !== null) windowTarget.clearTimeout(shutdownRetryTimer);
      shutdownRetryTimer = null;
      offRequestSent = false;
    }
    void refreshOffToken();
  };

  const handlePageHide = () => sendGlobalOff();

  const handlePageShow = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    // A BFCache restore never re-enables feeds or cancels an unconfirmed OFF.
    if (!offRequired) offRequestSent = false;
    void refreshOffToken();
  };

  void refreshOffToken();
  const tokenRefreshTimer = windowTarget.setInterval(() => {
    void refreshOffToken();
  }, 45 * 60 * 1000);

  documentTarget.addEventListener("visibilitychange", handleVisibility);
  windowTarget.addEventListener("pagehide", handlePageHide);
  windowTarget.addEventListener("pageshow", handlePageShow);

  return () => {
    // React cleanup also covers owner sign-out and app unmount. Send the same
    // authenticated global OFF before dropping the cached token/listeners.
    sendGlobalOff();
    disposed = true;
    // Keep an already-scheduled bounded OFF retry alive after unmount. It is
    // the only work allowed to continue once listeners and token cache stop.
    windowTarget.clearInterval(tokenRefreshTimer);
    documentTarget.removeEventListener("visibilitychange", handleVisibility);
    windowTarget.removeEventListener("pagehide", handlePageHide);
    windowTarget.removeEventListener("pageshow", handlePageShow);
    cachedToken = null;
    onCachedTokenChange?.(null);
  };
}
