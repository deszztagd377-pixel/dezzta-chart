import { disableSpotGlobalUpstream } from "./spotUpstreamControl";
import { setCtraderServerEnabled } from "./ctraderServerControl";

export interface MarketFeedShutdownResult {
  spotOffConfirmed: boolean;
  ctraderOffConfirmed: boolean;
}

export async function disableAllMarketFeeds(
  baseUrl: string,
  idToken: string,
): Promise<MarketFeedShutdownResult> {
  const results = await Promise.allSettled([
    disableSpotGlobalUpstream(baseUrl, idToken, { keepalive: true }),
    setCtraderServerEnabled(baseUrl, idToken, false, { keepalive: true }),
  ]);
  return {
    spotOffConfirmed: results[0].status === "fulfilled",
    ctraderOffConfirmed: results[1].status === "fulfilled",
  };
}
