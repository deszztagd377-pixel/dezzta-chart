export async function ensureSpotUpstream(
  baseUrl: string,
  idToken: string,
  symbol: string,
): Promise<"started" | "already-running-or-not-owner"> {
  if (typeof idToken !== "string" || !idToken.trim()) {
    throw new Error("Firebase identity token is required.");
  }
  if (typeof symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(symbol)) {
    throw new Error("A validated Spot symbol is required.");
  }
  let endpoint: URL;
  try { endpoint = new URL(baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && endpoint.protocol !== "https:") {
    throw new Error("Production Spot upstream control must use HTTPS.");
  }
  endpoint.pathname = "/v1/owner/spot/upstream";
  endpoint.search = "";
  endpoint.hash = "";
  let response: Response;
  try {
    response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ enabled: true, symbols: [symbol] }),
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
  } catch {
    throw new Error("Spot upstream control service is temporarily unavailable.");
  }
  if (response.status === 403) return "already-running-or-not-owner";
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = typeof payload === "object" && payload !== null && !Array.isArray(payload)
      ? String((payload as Record<string, unknown>).error ?? "")
      : "";
    if (response.status === 409) {
      throw new Error("Spot live stream is disabled until source, provider-terms and zero-cost gates are verified.");
    }
    throw new Error(error || "Spot upstream could not be started.");
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("Spot upstream control response is invalid.");
  }
  const value = payload as Record<string, unknown>;
  if (value.status !== "running" || !Array.isArray(value.symbols) || !value.symbols.includes(symbol)) {
    throw new Error("Spot upstream did not confirm the selected symbol.");
  }
  return "started";
}
