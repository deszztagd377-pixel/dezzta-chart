const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MPOFAE_WEBSOCKET_TICKET_TIMEOUT_MS = 10_000;
export const MPOFAE_PROVIDERS = ["lighter", "strike_finance", "alcor_exchange", "hibachi"] as const;
export type MpoFaeProvider = typeof MPOFAE_PROVIDERS[number];

export interface MpoFaeBlockedProvider {
  provider: MpoFaeProvider;
  reason: string;
}

export interface MpoFaeWebSocketTicket {
  ticket: string;
  expiresIn: 90;
  canonicalInstrumentId: string;
  providers: MpoFaeProvider[];
  blockedProviders: MpoFaeBlockedProvider[];
}

function isProvider(value: unknown): value is MpoFaeProvider {
  return typeof value === "string" && (MPOFAE_PROVIDERS as readonly string[]).includes(value);
}

export async function requestMpoFaeWebSocketTicket(
  baseUrl: string,
  idToken: string,
  canonicalInstrumentId: string,
  providers: readonly MpoFaeProvider[],
  fetchImpl: typeof fetch = fetch,
): Promise<MpoFaeWebSocketTicket> {
  if (typeof idToken !== "string" || !idToken.trim()) throw new Error("Firebase identity token is required.");
  if (typeof canonicalInstrumentId !== "string" || !CANONICAL_UUID.test(canonicalInstrumentId)) {
    throw new Error("A validated canonical instrument ID is required for MPOFAE.");
  }
  if (!Array.isArray(providers) || providers.length < 1 || providers.length > 4 ||
      providers.some(provider => !isProvider(provider)) || new Set(providers).size !== providers.length) {
    throw new Error("Select one to four unique MPOFAE providers from the approved roster.");
  }

  let endpoint: URL;
  try { endpoint = new URL(baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && endpoint.protocol !== "https:") {
    throw new Error("Production MPOFAE ticket requests must use HTTPS.");
  }
  endpoint.pathname = "/v1/auth/mpofae-websocket-ticket";
  endpoint.search = "";
  endpoint.hash = "";

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MPOFAE_WEBSOCKET_TICKET_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetchImpl(endpoint.toString(), {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ canonicalInstrumentId, providers }),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) throw new Error("MPOFAE WebSocket ticket request timed out.");
      throw new Error("MPOFAE WebSocket ticket service is temporarily unavailable.");
    }

    if (response.status === 401) {
      const error = new Error("Firebase authentication was rejected for MPOFAE WebSocket.") as Error & { status?: number; retryable?: boolean };
      error.status = 401;
      error.retryable = false;
      throw error;
    }

    if (!response.ok) {
      const failure: unknown = await response.json().catch(() => null);
      const body = typeof failure === "object" && failure !== null && !Array.isArray(failure)
        ? failure as Record<string, unknown> : {};
      const code = typeof body.error === "string" ? body.error : "mpofae_ticket_unavailable";
      const error = new Error(code === "no_provider_feed_available"
        ? "MPOFAE has no eligible provider feed for this instrument. Check rights, provider catalogue and account feed controls."
        : code === "mpofae_global_control_off"
          ? "MPOFAE global feed control is OFF."
          : code === "account_feed_disabled"
            ? "MPOFAE account feed is OFF. An intentional ON action is required."
            : "MPOFAE WebSocket ticket service is temporarily unavailable.") as Error & {
              status?: number; retryable?: boolean; code?: string; blockedProviders?: unknown;
            };
      error.status = response.status;
      error.retryable = [408, 425, 429, 500, 502, 503, 504].includes(response.status);
      error.code = code;
      if (Array.isArray(body.blockedProviders)) error.blockedProviders = body.blockedProviders;
      throw error;
    }

    const payload: unknown = await response.json().catch(() => null);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("MPOFAE WebSocket ticket response is invalid.");
    }
    const value = payload as Record<string, unknown>;
    const returnedProviders = value.providers;
    const blockedProviders = value.blockedProviders;
    if (typeof value.ticket !== "string" || !/^[a-f0-9]{64}$/.test(value.ticket) ||
        value.purpose !== "mpofae-market-data" || value.expiresIn !== 90 ||
        value.canonicalInstrumentId !== canonicalInstrumentId ||
        !Array.isArray(returnedProviders) || returnedProviders.length < 1 ||
        returnedProviders.some(provider => !isProvider(provider) || !providers.includes(provider)) ||
        new Set(returnedProviders).size !== returnedProviders.length ||
        !Array.isArray(blockedProviders) ||
        blockedProviders.some(item => !item || typeof item !== "object" || Array.isArray(item) ||
          !isProvider((item as Record<string, unknown>).provider) ||
          typeof (item as Record<string, unknown>).reason !== "string")) {
      throw new Error("MPOFAE WebSocket ticket response failed validation.");
    }
    return {
      ticket: value.ticket,
      expiresIn: 90,
      canonicalInstrumentId,
      providers: returnedProviders as MpoFaeProvider[],
      blockedProviders: blockedProviders as MpoFaeBlockedProvider[],
    };
  } finally {
    clearTimeout(timeout);
  }
}
