const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const SPOT_WEBSOCKET_TICKET_TIMEOUT_MS = 10_000;

export async function requestSpotWebSocketTicket(
  baseUrl: string,
  idToken: string,
  symbol: string,
  canonicalInstrumentId: string,
): Promise<string> {
  if (typeof idToken !== "string" || !idToken.trim()) throw new Error("Firebase identity token is required.");
  if (typeof symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(symbol) ||
      typeof canonicalInstrumentId !== "string" || !CANONICAL_UUID.test(canonicalInstrumentId)) {
    throw new Error("A validated Spot symbol and canonical instrument ID are required.");
  }
  let endpoint: URL;
  try { endpoint = new URL(baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && endpoint.protocol !== "https:") {
    throw new Error("Production Spot ticket requests must use HTTPS.");
  }
  endpoint.pathname = "/v1/auth/spot-websocket-ticket";
  endpoint.search = "";
  endpoint.hash = "";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SPOT_WEBSOCKET_TICKET_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(endpoint.toString(), {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ symbol, canonicalInstrumentId }),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) throw new Error("Spot WebSocket ticket request timed out.");
      throw new Error("Spot WebSocket ticket service is temporarily unavailable.");
    }
    if (response.status === 401) {
      const error = new Error("Firebase authentication was rejected for Spot WebSocket.") as Error & { status?: number; retryable?: boolean };
      error.status = 401;
      error.retryable = false;
      throw error;
    }
    if (!response.ok) {
      const failure: unknown = await response.json().catch(() => null);
      const code = typeof failure === "object" && failure !== null && !Array.isArray(failure)
        ? String((failure as Record<string, unknown>).error ?? "") : "";
      const transientStatus = [408, 425, 429, 500, 502, 503, 504].includes(response.status);
      if (code === "spot_market_data_disabled") {
        const error = new Error("Global Spot server is OFF. Automatic reconnect is disabled until an owner intentionally enables it.") as Error & { status?: number; retryable?: boolean };
        error.status = response.status;
        error.retryable = false;
        throw error;
      }
      if (code === "spot_upstream_not_running_for_symbol") {
        const error = new Error("Spot upstream is not running for this symbol. An owner must start the approved read-only stream first.") as Error & { status?: number; retryable?: boolean };
        error.status = response.status;
        error.retryable = false;
        throw error;
      }
      if (code === "spot_source_terms_or_zero_cost_billing_not_verified") {
        const error = new Error("Spot live data is disabled until source, provider-terms and zero-cost billing gates are verified.") as Error & { status?: number; retryable?: boolean };
        error.status = response.status;
        error.retryable = false;
        throw error;
      }
      const error = new Error("Spot WebSocket ticket service is temporarily unavailable.") as Error & { status?: number; retryable?: boolean };
      error.status = response.status;
      error.retryable = transientStatus;
      throw error;
    }
    const payload: unknown = await response.json().catch(() => null);
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      throw new Error("Spot WebSocket ticket response is invalid.");
    }
    const value = payload as Record<string, unknown>;
    if (typeof value.ticket !== "string" || !/^[a-f0-9]{64}$/.test(value.ticket) ||
        value.purpose !== "binance-spot-market-data" || value.expiresIn !== 90 || value.symbol !== symbol) {
      throw new Error("Spot WebSocket ticket response failed validation.");
    }
    return value.ticket;
  } finally {
    clearTimeout(timeout);
  }
}
