import { setWebSocketServerEnabled } from "./websocketServerControl";
import { setOhlcvServerEnabled } from "./ohlcvServerControl";
import { disableSpotGlobalUpstream } from "./spotUpstreamControl";
import { setCtraderServerEnabled } from "./ctraderServerControl";

export interface MarketFeedShutdownResult {
  websocketOffConfirmed: boolean;
  ohlcvOffConfirmed: boolean;
  spotOffConfirmed: boolean;
  ctraderOffConfirmed: boolean;
}

export async function disableAllMarketFeeds(
  baseUrl: string,
  idToken: string,
): Promise<MarketFeedShutdownResult> {
  // Stop every provider plane in parallel. Each owner API confirms upstream
  // shutdown before its promise resolves; keepalive allows pagehide to finish.
  const results = await Promise.allSettled([
    setWebSocketServerEnabled(baseUrl, idToken, false, { keepalive: true }),
    setOhlcvServerEnabled(baseUrl, idToken, false, { keepalive: true }),
    disableSpotGlobalUpstream(baseUrl, idToken, { keepalive: true }),
    setCtraderServerEnabled(baseUrl, idToken, false, { keepalive: true }),
  ]);
  return {
    websocketOffConfirmed: results[0].status === "fulfilled" && results[0].value.enabled === false,
    ohlcvOffConfirmed: results[1].status === "fulfilled" && results[1].value.enabled === false,
    spotOffConfirmed: results[2].status === "fulfilled" && results[2].value.enabled === false,
    ctraderOffConfirmed: results[3].status === "fulfilled" && results[3].value.enabled === false,
  };
}
