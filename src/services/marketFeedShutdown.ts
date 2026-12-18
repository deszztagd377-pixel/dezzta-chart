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
  const response = await fetch(`${baseUrl.replace(/\\/$/, "")}/v1/owner/market-feeds/off`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: "{}",
    keepalive: true,
  });
  const payload = await response.json().catch(() => null) as {
    providers?: Array<{ provider?: string; confirmed?: boolean }>;
  } | null;
  const confirmed = new Map((payload?.providers ?? []).map(item => [item.provider, item.confirmed === true]));
  return {
    websocketOffConfirmed: response.ok && confirmed.get("websocket") === true,
    ohlcvOffConfirmed: response.ok && confirmed.get("ohlcv") === true,
    spotOffConfirmed: response.ok && confirmed.get("binanceSpot") === true,
    ctraderOffConfirmed: response.ok && confirmed.get("ctrader") === true,
  };
}
