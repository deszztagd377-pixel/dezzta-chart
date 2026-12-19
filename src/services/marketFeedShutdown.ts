export interface MarketFeedShutdownResult {
  websocketOffConfirmed: boolean;
  ohlcvOffConfirmed: boolean;
  spotOffConfirmed: boolean;
  ctraderOffConfirmed: boolean;
}

interface MarketFeedShutdownPayload {
  status?: "stopped" | "partial_failure" | string;
  enabled?: boolean;
  confirmed?: boolean;
  providers?: Array<{ provider?: string; confirmed?: boolean }>;
}

export async function disableAllMarketFeeds(
  baseUrl: string,
  idToken: string,
): Promise<MarketFeedShutdownResult> {
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/v1/owner/market-feeds/off`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: "{}",
    keepalive: true,
  });
  const payload = await response.json().catch(() => null) as MarketFeedShutdownPayload | null;
  const providers = payload?.providers;
  const validStatus = payload?.status === "stopped" || payload?.status === "partial_failure";
  const validShape = validStatus && payload?.enabled === false &&
    Array.isArray(providers) && providers.every(item =>
      item !== null && typeof item === "object" &&
      typeof item.provider === "string" && typeof item.confirmed === "boolean") &&
    typeof payload?.confirmed === "boolean";
  if (!validShape) {
    return {
      websocketOffConfirmed: false,
      ohlcvOffConfirmed: false,
      spotOffConfirmed: false,
      ctraderOffConfirmed: false,
    };
  }

  const confirmed = new Map<string, boolean>(
    providers.map(item => [item.provider as string, item.confirmed as boolean] as const),
  );
  const allProvidersConfirmed = ["websocket", "ohlcv", "binanceSpot", "ctrader"]
    .every(provider => confirmed.get(provider) === true);
  // Preserve per-provider confirmations for an intentional partial-failure
  // response, but reject contradictory HTTP/top-level status combinations.
  if (payload.confirmed !== allProvidersConfirmed || response.ok !== payload.confirmed) {
    return {
      websocketOffConfirmed: false,
      ohlcvOffConfirmed: false,
      spotOffConfirmed: false,
      ctraderOffConfirmed: false,
    };
  }
  return {
    websocketOffConfirmed: confirmed.get("websocket") === true,
    ohlcvOffConfirmed: confirmed.get("ohlcv") === true,
    spotOffConfirmed: confirmed.get("binanceSpot") === true,
    ctraderOffConfirmed: confirmed.get("ctrader") === true,
  };
}
