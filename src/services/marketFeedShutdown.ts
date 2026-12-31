export interface MarketFeedShutdownResult {
  spotOffConfirmed: boolean;
  biquoteOffConfirmed: boolean;
  mpoFaeOffConfirmed: boolean;
  legacySessionOffConfirmed: boolean;
}

interface MarketFeedShutdownPayload {
  status?: string;
  enabled?: boolean;
  confirmed?: boolean;
  providers?: Array<{ provider?: string; confirmed?: boolean }>;
}

const REQUIRED_PROVIDERS = ["binanceSpot", "biquote", "mpofae", "ctrader"] as const;
// The server's bounded replica drain is 12 seconds; leave 6 seconds for transport/response.
export const GLOBAL_FEED_SHUTDOWN_TIMEOUT_MS = 18_000;

function unconfirmedShutdown(): MarketFeedShutdownResult {
  return {
    spotOffConfirmed: false,
    biquoteOffConfirmed: false,
    mpoFaeOffConfirmed: false,
    legacySessionOffConfirmed: false,
  };
}

export async function disableAllMarketFeeds(
  baseUrl: string,
  idToken: string,
): Promise<MarketFeedShutdownResult> {
  if (typeof idToken !== "string" || !idToken.trim()) {
    throw new Error("Firebase identity token is required for feed shutdown.");
  }
  let endpoint: URL;
  try { endpoint = new URL(baseUrl); }
  catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && endpoint.protocol !== "https:") {
    throw new Error("Production feed shutdown requires HTTPS.");
  }
  endpoint.pathname = "/v1/owner/market-feeds/off";
  endpoint.search = "";
  endpoint.hash = "";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GLOBAL_FEED_SHUTDOWN_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      keepalive: true,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("Per-account market-feed shutdown exceeded its 18-second confirmation deadline.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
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
    spotOffConfirmed: confirmed.get("binanceSpot") === true,
    biquoteOffConfirmed: confirmed.get("biquote") === true,
    mpoFaeOffConfirmed: confirmed.get("mpofae") === true,
    legacySessionOffConfirmed: confirmed.get("ctrader") === true,
  };
}
