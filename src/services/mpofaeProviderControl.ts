import type { MpoFaeProvider } from "./mpofaeWebSocketTicket";

export class MpoFaeProviderControlError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly code: string = "mpofae_provider_control_failed",
    readonly details: {
      category?: string;
      missingFlags?: string[];
      providerRejected?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "MpoFaeProviderControlError";
  }
}

const CONTROL_TIMEOUT_MS = 10_000;

function endpointFor(baseUrl: string): URL {
  let endpoint: URL;
  try { endpoint = new URL(baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && endpoint.protocol !== "https:") {
    throw new Error("Production MPOFAE controls require HTTPS.");
  }
  endpoint.pathname = "/v1/owner/market-feeds/control";
  endpoint.search = "";
  endpoint.hash = "";
  return endpoint;
}

async function postControl(
  baseUrl: string,
  idToken: string,
  body: { provider: string; enabled: boolean },
  fetchImpl: typeof fetch,
): Promise<Record<string, unknown>> {
  if (typeof idToken !== "string" || !idToken.trim()) throw new Error("Firebase identity token is required.");
  const endpoint = endpointFor(baseUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONTROL_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetchImpl(endpoint.toString(), {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) throw new MpoFaeProviderControlError("MPOFAE provider control timed out.", 408, "control_timeout");
      throw new MpoFaeProviderControlError("MPOFAE provider control is temporarily unavailable.", null, "control_transport_error");
    }
    const payload: unknown = await response.json().catch(() => null);
    const value = typeof payload === "object" && payload !== null && !Array.isArray(payload)
      ? payload as Record<string, unknown> : {};
    if (!response.ok) {
      const code = typeof value.error === "string" ? value.error : "mpofae_provider_control_failed";
      const message = value.controlPersistenceConfirmed === false && value.transportShutdownConfirmed === true
        ? "MPOFAE sockets were closed, but OFF was not persisted in D1. Retry OFF before reconnecting."
        : code === "internal_provider_gate_not_configured"
          ? "DEZZTA's internal provider approval gate is not configured. This is not a provider rejection; verify source, terms, redistribution rights and zero-cost approval before enabling."
          : code === "provider_rights_or_zero_cost_gate_blocked"
            ? "Provider approval remains pending in DEZZTA; this does not establish provider rejection."
            : code === "mpofae_global_control_off"
              ? "MPOFAE global control is OFF."
              : "MPOFAE provider control was rejected: " + code;
      const details = {
        category: typeof value.category === "string" ? value.category : undefined,
        missingFlags: Array.isArray(value.missingFlags)
          ? value.missingFlags.filter((flag): flag is string => typeof flag === "string")
          : undefined,
        providerRejected: value.providerRejected === true,
      };
      throw new MpoFaeProviderControlError(
        message,
        response.status,
        code,
        details,
      );
    }
    return value;
  } finally {
    clearTimeout(timeout);
  }
}

export async function setMpoFaeProviderFeedEnabled(
  baseUrl: string,
  idToken: string,
  provider: MpoFaeProvider,
  enabled: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const value = await postControl(baseUrl, idToken, { provider, enabled }, fetchImpl);
  if (enabled) {
    if (value.provider !== provider || value.enabled !== true || value.accountFeedEnabled !== true) {
      throw new MpoFaeProviderControlError("MPOFAE provider ON was not confirmed.", 503, "provider_on_unconfirmed");
    }
    return;
  }
  if (value.enabled !== false || value.shutdownConfirmed !== true ||
      value.controlPersistenceConfirmed !== true || value.transportShutdownConfirmed !== true) {
    throw new MpoFaeProviderControlError("MPOFAE provider OFF was not fully confirmed.", 503, "provider_off_unconfirmed");
  }
}

/** One server-side operation persists OFF for all four providers and drains the subject's MPOFAE session. */
export async function disableMpoFaeProviderFeeds(
  baseUrl: string,
  idToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const value = await postControl(baseUrl, idToken, { provider: "mpofae", enabled: false }, fetchImpl);
  if (value.enabled !== false || value.shutdownConfirmed !== true ||
      value.controlPersistenceConfirmed !== true || value.transportShutdownConfirmed !== true) {
    throw new MpoFaeProviderControlError("MPOFAE account-wide OFF was not fully confirmed.", 503, "mpofae_off_unconfirmed");
  }
}
