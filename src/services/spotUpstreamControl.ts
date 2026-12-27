export interface SpotGlobalControlState {
  enabled: boolean;
  canEnable: boolean;
  revision: number;
  updatedAtMs: number;
  knownShardCount: number | null;
}

function controlUrl(baseUrl: string): URL {
  let endpoint: URL;
  try { endpoint = new URL(baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && endpoint.protocol !== "https:") {
    throw new Error("Production Spot global control requires HTTPS.");
  }
  endpoint.pathname = "/v1/owner/spot/upstream";
  endpoint.search = "";
  endpoint.hash = "";
  return endpoint;
}

function assertToken(idToken: string): void {
  if (typeof idToken !== "string" || !idToken.trim()) {
    throw new Error("Firebase identity token is required.");
  }
}

async function readPayload(response: Response): Promise<Record<string, unknown>> {
  const payload: unknown = await response.json().catch(() => null);
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("Spot global-control response is invalid.");
  }
  return payload as Record<string, unknown>;
}

export async function fetchSpotGlobalControl(
  baseUrl: string,
  idToken: string,
  signal?: AbortSignal,
): Promise<SpotGlobalControlState> {
  assertToken(idToken);
  const response = await fetch(controlUrl(baseUrl).toString(), {
    method: "GET",
    headers: { Authorization: `Bearer ${idToken}`, Accept: "application/json" },
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal,
  });
  const payload = await readPayload(response);
  if (!response.ok) {
    const code = typeof payload.error === "string" ? payload.error : "";
    if (response.status === 403 || code === "owner_access_required") {
      throw new Error("Global Spot control is restricted to the configured owner account.");
    }
    throw new Error(code || "Spot global-control status is unavailable.");
  }
  if (typeof payload.enabled !== "boolean" || typeof payload.canEnable !== "boolean" ||
      !Number.isSafeInteger(payload.revision) || Number(payload.revision) < 0 ||
      !Number.isSafeInteger(payload.updatedAtMs) || Number(payload.updatedAtMs) < 0 ||
      !(payload.knownShardCount === null ||
        (Number.isSafeInteger(payload.knownShardCount) && Number(payload.knownShardCount) >= 0))) {
    throw new Error("Spot global-control status failed validation.");
  }
  return {
    enabled: payload.enabled,
    canEnable: payload.canEnable,
    revision: Number(payload.revision),
    updatedAtMs: Number(payload.updatedAtMs),
    knownShardCount: payload.knownShardCount === null ? null : Number(payload.knownShardCount),
  };
}

export async function disableSpotGlobalUpstream(
  baseUrl: string,
  idToken: string,
  options: { keepalive?: boolean } = {},
): Promise<SpotGlobalControlState> {
  assertToken(idToken);
  const response = await fetch(controlUrl(baseUrl).toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ enabled: false }),
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    keepalive: options.keepalive === true,
  });
  const payload = await readPayload(response);
  if (!response.ok) {
    const code = typeof payload.error === "string" ? payload.error : "";
    if (response.status === 403 || code === "owner_access_required") {
      throw new Error("Global Spot control is restricted to the configured owner account.");
    }
    throw new Error(code || "Global Spot shutdown was not confirmed.");
  }
  // The backend always stops the legacy shared object in addition to every
  // registered per-instrument shard, hence the extra confirmed stop.
  if (payload.status !== "stopped" || payload.confirmed !== true ||
      payload.enabled !== false || typeof payload.canEnable !== "boolean" ||
      !Number.isSafeInteger(payload.revision) || Number(payload.revision) < 0 ||
      !Number.isSafeInteger(payload.knownShardCount) || Number(payload.knownShardCount) < 0 ||
      !Number.isSafeInteger(payload.stoppedShardCount) || Number(payload.stoppedShardCount) < 0 ||
      Number(payload.stoppedShardCount) !== Number(payload.knownShardCount) + 1) {
    throw new Error("Global Spot shutdown response did not confirm every known shard and the legacy upstream.");
  }
  return {
    enabled: false,
    canEnable: payload.canEnable,
    revision: Number(payload.revision),
    updatedAtMs: Date.now(),
    knownShardCount: Number(payload.knownShardCount),
  };
}


export async function enableSpotGlobalUpstream(
  baseUrl: string,
  idToken: string,
): Promise<SpotGlobalControlState> {
  assertToken(idToken);
  const response = await fetch(controlUrl(baseUrl).toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ enabled: true }),
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  });
  const payload = await readPayload(response);
  if (!response.ok) {
    const code = typeof payload.error === "string" ? payload.error : "";
    if (response.status === 403 || code === "owner_access_required") {
      throw new Error("Global Spot control is restricted to the configured owner account.");
    }
    if (response.status === 409 || code === "spot_source_terms_zero_cost_or_symbol_gate_not_approved") {
      throw new Error("Global Spot ON is blocked: source approval, provider terms, zero-cost verification, and symbol allowlist must all pass.");
    }
    throw new Error(code || "Global Spot enable was not confirmed.");
  }
  if (payload.status !== "enabled" || payload.enabled !== true || payload.canEnable !== true ||
      !Number.isSafeInteger(payload.revision) || Number(payload.revision) < 0 ||
      !Number.isSafeInteger(payload.updatedAtMs) || Number(payload.updatedAtMs) < 0) {
    throw new Error("Global Spot enable response failed validation.");
  }
  return {
    enabled: true,
    canEnable: true,
    revision: Number(payload.revision),
    updatedAtMs: Number(payload.updatedAtMs),
    knownShardCount: null,
  };
}
