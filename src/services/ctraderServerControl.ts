export interface CtraderReadiness {
  credentialsConfigured: boolean;
  sourceApproved: boolean;
  providerTermsVerified: boolean;
  zeroCostBillingVerified: boolean;
  symbolsConfigured: boolean;
  missingConfiguration: string[];
  ready: boolean;
}
export interface CtraderServerState {
  schema_version: 1;
  provider: "ctrader_open_api";
  enabled: boolean;
  revision: number;
  updatedAtMs: number;
  readiness: CtraderReadiness;
}

export type CtraderOperationalState = "unknown" | "off_healthy" | "on_ready" | "on_unready";

/** OFF is a healthy request-saving operating mode; ON readiness is evaluated separately. */
export function getCtraderOperationalState(
  state: Pick<CtraderServerState, "enabled" | "readiness"> | null,
): CtraderOperationalState {
  if (!state) return "unknown";
  if (!state.enabled) return "off_healthy";
  return state.readiness.ready ? "on_ready" : "on_unready";
}
export class CtraderServerControlError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message); this.name = "CtraderServerControlError";
  }
}
function endpointFor(baseUrl: string): URL {
  let endpoint: URL;
  try { endpoint = new URL(baseUrl); } catch { throw new CtraderServerControlError("Alamat backend cTrader tidak valid."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new CtraderServerControlError("Alamat backend harus menggunakan HTTP(S) tanpa kredensial tertanam.");
  }
  if (import.meta.env.PROD && endpoint.protocol !== "https:") {
    throw new CtraderServerControlError("Kontrol cTrader produksi wajib menggunakan HTTPS.");
  }
  endpoint.pathname = "/v1/owner/ctrader/server"; endpoint.search = ""; endpoint.hash = "";
  return endpoint;
}
function parseState(payload: unknown): CtraderServerState {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw new CtraderServerControlError("Respons kontrol cTrader tidak valid.");
  const value = payload as Record<string, unknown>;
  const readiness = value.readiness as Record<string, unknown> | undefined;
  if (value.schema_version !== 1 || value.provider !== "ctrader_open_api" ||
      typeof value.enabled !== "boolean" || !Number.isSafeInteger(value.revision) ||
      !Number.isSafeInteger(value.updatedAtMs) || !readiness ||
      !["credentialsConfigured", "sourceApproved", "providerTermsVerified", "zeroCostBillingVerified", "symbolsConfigured", "ready"]
        .every(key => typeof readiness[key] === "boolean") ||
      !Array.isArray(readiness.missingConfiguration) ||
      readiness.missingConfiguration.some(key => typeof key !== "string" || !/^CTRADER_[A-Z0-9_]+$/.test(key))) {
    throw new CtraderServerControlError("Respons kontrol atau readiness cTrader tidak lolos validasi.");
  }
  const calculatedReady = readiness.credentialsConfigured === true &&
    readiness.sourceApproved === true && readiness.providerTermsVerified === true &&
    readiness.zeroCostBillingVerified === true && readiness.symbolsConfigured === true &&
    (readiness.missingConfiguration as string[]).length === 0;
  if (readiness.ready !== calculatedReady) throw new CtraderServerControlError("Status readiness cTrader tidak konsisten.");
  return value as unknown as CtraderServerState;
}
async function request(baseUrl: string, idToken: string, enabled?: boolean, options: { keepalive?: boolean } = {}): Promise<CtraderServerState> {
  if (typeof idToken !== "string" || !idToken.trim()) throw new CtraderServerControlError("Token identitas Firebase diperlukan.", 401);
  const endpoint = endpointFor(baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    let response: Response;
    try {
      response = await fetch(endpoint.toString(), {
        method: enabled === undefined ? "GET" : "POST",
        headers: { Authorization: `Bearer ${idToken}`, ...(enabled === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(enabled === undefined ? {} : { body: JSON.stringify({ enabled }) }),
        cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal,
        ...(options.keepalive ? { keepalive: true } : {}),
      });
    } catch {
      if (controller.signal.aborted) throw new CtraderServerControlError("Permintaan kontrol cTrader melewati batas waktu.");
      throw new CtraderServerControlError("Layanan kontrol cTrader sementara tidak tersedia.");
    }
    if (response.status === 401) throw new CtraderServerControlError("Sesi Firebase tidak valid.", 401);
    if (response.status === 403) throw new CtraderServerControlError("Akun Firebase tidak diizinkan untuk kontrol feed cTrader.", 403);
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const code = typeof payload === "object" && payload !== null && !Array.isArray(payload)
        ? String((payload as Record<string, unknown>).error ?? "") : "";
      if (code === "ctrader_provider_gate_or_configuration_not_ready") {
        throw new CtraderServerControlError("cTrader belum dapat ON: kredensial, persetujuan sumber, terms, atau zero-cost gate belum lengkap.", response.status);
      }
      throw new CtraderServerControlError("Permintaan kontrol cTrader ditolak.", response.status);
    }
    return parseState(payload);
  } finally { clearTimeout(timer); }
}
export function getCtraderServerState(baseUrl: string, idToken: string): Promise<CtraderServerState> {
  return request(baseUrl, idToken);
}
export function isCtraderOffActionDisabled(_state: Pick<CtraderServerState, "enabled"> | null): boolean {
  // The desired state can already be OFF while a provider socket still needs stopping.
  return false;
}
export function setCtraderServerEnabled(baseUrl: string, idToken: string, enabled: boolean, options: { keepalive?: boolean } = {}): Promise<CtraderServerState> {
  if (typeof enabled !== "boolean") return Promise.reject(new CtraderServerControlError("Status cTrader harus boolean."));
  return request(baseUrl, idToken, enabled, options);
}
