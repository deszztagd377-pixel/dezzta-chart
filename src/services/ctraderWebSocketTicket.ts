export const CTRADER_WEBSOCKET_TICKET_TIMEOUT_MS = 10_000;
export async function requestCtraderWebSocketTicket(
  baseUrl: string, idToken: string, symbol: string,
): Promise<string> {
  if (typeof idToken !== "string" || !idToken.trim()) throw new Error("Firebase identity token is required.");
  if (typeof symbol !== "string" || !/^[A-Z0-9._-]{2,32}$/.test(symbol)) throw new Error("A valid cTrader symbol is required.");
  let endpoint: URL;
  try { endpoint = new URL(baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && endpoint.protocol !== "https:") throw new Error("Production cTrader ticket requests require HTTPS.");
  endpoint.pathname = "/v1/auth/ctrader-websocket-ticket";
  endpoint.search = "";
  endpoint.hash = "";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CTRADER_WEBSOCKET_TICKET_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(endpoint.toString(), {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ symbol }), cache: "no-store", credentials: "omit",
        redirect: "error", signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) throw new Error("cTrader WebSocket ticket request timed out.");
      throw new Error("cTrader WebSocket ticket service is temporarily unavailable.");
    }
    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => null);
      const code = typeof payload === "object" && payload !== null && !Array.isArray(payload)
        ? String((payload as Record<string, unknown>).error ?? "") : "";
      if (code === "ctrader_feed_not_configured") throw new Error("cTrader Open API credentials and provider gates are not configured.");
      if (code === "ctrader_market_data_disabled") throw new Error("cTrader live market data is OFF; an owner must explicitly turn it ON.");
      if (response.status === 401 || response.status === 403) throw new Error("cTrader ticket authorization was rejected.");
      throw new Error("cTrader WebSocket ticket service is temporarily unavailable.");
    }
    const payload: unknown = await response.json().catch(() => null);
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw new Error("cTrader WebSocket ticket response is invalid.");
    const value = payload as Record<string, unknown>;
    if (typeof value.ticket !== "string" || !/^[a-f0-9]{64}$/.test(value.ticket) ||
        value.provider !== "ctrader_open_api" || value.expiresIn !== 90 || value.symbol !== symbol) {
      throw new Error("cTrader WebSocket ticket response failed validation.");
    }
    return value.ticket;
  } finally { clearTimeout(timeout); }
}
