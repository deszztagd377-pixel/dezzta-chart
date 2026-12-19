export interface MarketFeedShutdownResult {
  websocketOffConfirmed: boolean;
  ohlcvOffConfirmed: boolean;
  spotOffConfirmed: boolean;
  ctraderOffConfirmed: boolean;
}

interface MarketFeedShutdownPayload {
  status?: string;
  enabled?: boolean;
  confirmed?: boolean;
  providers?: Array<{ provider?: string; confirmed?: boolean }>;
}

const REQUIRED_PROVIDERS = ["websocket", "ohlcv", "binanceSpot", "ctrader"] as const;

function unconfirmedShutdown(): MarketFeedShutdownResult {
  return {
    websocketOffConfirmed: false,
    ohlcvOffConfirmed: false,
    spotOffConfirmed: false,
    ctraderOffConfirmed: false,
  };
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
  if ((payload?.status !== "stopped" && payload?.status !== "partial_failure") ||
      payload.enabled !== false || !Array.isArray(providers) ||
      providers.length !== REQUIRED_PROVIDERS.length ||
      providers.some(item => item === null || typeof item !== "object" ||
        typeof item.provider !== "string" || typeof item.confirmed !== "boolean")) {
    return unconfirmedShutdown();
  }

  const providerNames = providers.map(item => item.provider as string);
  const uniqueProviderNames = new Set(providerNames);
  if (uniqueProviderNames.size !== REQUIRED_PROVIDERS.length ||
      REQUIRED_PROVIDERS.some(provider => !uniqueProviderNames.has(provider))) {
    return unconfirmedShutdown();
  }

  const confirmed = new Map<string, boolean>(
    providers.map(item => [item.provider as string, item.confirmed as boolean] as const),
  );
  const allProvidersConfirmed = REQUIRED_PROVIDERS.every(provider => confirmed.get(provider) === true);
  if (payload.confirmed !== allProvidersConfirmed || response.ok !== payload.confirmed) {
    return unconfirmedShutdown();
  }

  return {
    websocketOffConfirmed: confirmed.get("websocket") === true,
    ohlcvOffConfirmed: confirmed.get("ohlcv") === true,
    spotOffConfirmed: confirmed.get("binanceSpot") === true,
    ctraderOffConfirmed: confirmed.get("ctrader") === true,
  };
}
