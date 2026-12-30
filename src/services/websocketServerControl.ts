export interface WebSocketServerState {
  schema_version: 1;
  enabled: boolean;
  revision: number;
  updatedAtMs: number;
  scope: 'shared' | 'process_local';
  storage?: 'd1' | 'redis';
  effectiveState?: 'enabled' | 'provider_stopped_confirmed' | 'provider_stop_pending';
  registeredInstanceCount?: number;
  acknowledgedInstances?: number;
  pendingInstances?: string[];
}

export function isWebSocketOnActionDisabled(state: Pick<WebSocketServerState, 'enabled'> | null): boolean {
  // ON requires a known OFF state; unknown state must fail closed.
  return state === null || state.enabled;
}

export function isWebSocketOffActionDisabled(_state: Pick<WebSocketServerState, 'enabled'> | null): boolean {
  // Master OFF also shuts down provider feeds that can remain active while the quote
  // gateway is already OFF. Only the in-flight UI state may disable this action.
  return false;
}

export class WebSocketServerControlError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = 'WebSocketServerControlError';
  }
}

// The backend may wait up to 12 seconds for every production replica to ACK OFF.
// Keep the client deadline above that server-side bound so a valid drain can return its result.
export const WEBSOCKET_SERVER_CONTROL_TIMEOUT_MS = 18_000;

function endpointFor(baseUrl: string): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(baseUrl);
  } catch {
    throw new WebSocketServerControlError('Alamat backend WebSocket tidak valid.');
  }
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new WebSocketServerControlError('Alamat backend harus menggunakan HTTP(S) tanpa kredensial tertanam.');
  }
  if (import.meta.env.PROD && endpoint.protocol !== 'https:') {
    throw new WebSocketServerControlError('Kontrol WebSocket produksi wajib menggunakan HTTPS.');
  }
  endpoint.pathname = '/v1/owner/websocket/server';
  endpoint.search = '';
  endpoint.hash = '';
  return endpoint;
}

function parseState(payload: unknown): WebSocketServerState {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new WebSocketServerControlError('Respons kontrol WebSocket tidak valid.');
  }
  const value = payload as Record<string, unknown>;
  if (
    value.schema_version !== 1 ||
    typeof value.enabled !== 'boolean' ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 0 ||
    !Number.isSafeInteger(value.updatedAtMs) ||
    (value.updatedAtMs as number) < 0 ||
    !['shared', 'process_local'].includes(String(value.scope))
  ) {
    throw new WebSocketServerControlError('Respons kontrol WebSocket tidak lolos validasi.');
  }

  const hasReplicaMetadata =
    value.registeredInstanceCount !== undefined ||
    value.acknowledgedInstances !== undefined ||
    value.pendingInstances !== undefined;
  if (value.effectiveState !== undefined || hasReplicaMetadata) {
    const registered = value.registeredInstanceCount;
    const acknowledged = value.acknowledgedInstances;
    const pending = value.pendingInstances;
    const validCounts =
      Number.isSafeInteger(registered) &&
      (registered as number) >= 0 &&
      Number.isSafeInteger(acknowledged) &&
      (acknowledged as number) >= 0 &&
      (acknowledged as number) <= (registered as number);
    const validPending =
      Array.isArray(pending) &&
      pending.every((item) => typeof item === 'string' && item.length > 0) &&
      new Set(pending).size === pending.length;
    if (
      !['enabled', 'provider_stopped_confirmed', 'provider_stop_pending'].includes(String(value.effectiveState)) ||
      !validCounts ||
      !validPending
    ) {
      throw new WebSocketServerControlError('Status efektif replica WebSocket tidak lolos validasi.');
    }

    const registeredCount = registered as number;
    const acknowledgedCount = acknowledged as number;
    const pendingIds = pending as string[];
    const pendingCount = pendingIds.length;
    const consistent =
      value.effectiveState === 'enabled'
        ? value.enabled === true &&
          acknowledgedCount === 0 &&
          pendingCount === registeredCount
        : value.effectiveState === 'provider_stopped_confirmed'
          ? value.enabled === false &&
            registeredCount > 0 &&
            pendingCount === 0 &&
            acknowledgedCount === registeredCount
          : value.enabled === false &&
            (registeredCount === 0
              ? acknowledgedCount === 0 && pendingIds.length === 1 && pendingIds[0] === 'no_registered_instances'
              : pendingCount === registeredCount - acknowledgedCount && pendingCount > 0);
    if (!consistent) {
      throw new WebSocketServerControlError('Status efektif replica WebSocket tidak konsisten dengan jumlah ACK.');
    }
  }
  return value as unknown as WebSocketServerState;
}

async function request(
  baseUrl: string,
  idToken: string,
  enabled?: boolean,
  options: { keepalive?: boolean } = {},
): Promise<WebSocketServerState> {
  if (typeof idToken !== 'string' || !idToken.trim()) {
    throw new WebSocketServerControlError('Token identitas Firebase diperlukan.', 401);
  }
  const endpoint = endpointFor(baseUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), WEBSOCKET_SERVER_CONTROL_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(endpoint.toString(), {
        method: enabled === undefined ? 'GET' : 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          ...(enabled === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(enabled === undefined ? {} : { body: JSON.stringify({ enabled }) }),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
        ...(options.keepalive ? { keepalive: true } : {}),
      });
    } catch {
      if (controller.signal.aborted) {
        throw new WebSocketServerControlError('Permintaan kontrol WebSocket melewati batas waktu.');
      }
      throw new WebSocketServerControlError('Layanan kontrol WebSocket sementara tidak tersedia.');
    }

    if (response.status === 401) {
      throw new WebSocketServerControlError('Sesi Firebase tidak valid. Silakan autentikasi ulang.', 401);
    }
    if (response.status === 403) {
      throw new WebSocketServerControlError('Akun ini tidak memiliki hak pemilik WebSocket Server.', 403);
    }
    if (response.status === 503) {
      throw new WebSocketServerControlError('Kontrol pemilik belum dikonfigurasi atau penyimpanan bersama tidak tersedia.', 503);
    }
    if (!response.ok) {
      throw new WebSocketServerControlError('Permintaan kontrol WebSocket ditolak.', response.status);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new WebSocketServerControlError('Respons kontrol WebSocket bukan JSON yang valid.');
    }
    return parseState(payload);
  } finally {
    clearTimeout(timeout);
  }
}

export function getWebSocketServerState(baseUrl: string, idToken: string): Promise<WebSocketServerState> {
  return request(baseUrl, idToken);
}

export async function setWebSocketServerEnabled(
  baseUrl: string,
  idToken: string,
  enabled: boolean,
  options: { keepalive?: boolean } = {},
): Promise<WebSocketServerState> {
  if (typeof enabled !== 'boolean') {
    throw new WebSocketServerControlError('Status WebSocket harus boolean.');
  }

  // Global OFF is an administrator-only emergency override. Daily account controls
  // use the separate per-account feed endpoints and never invoke this path.
  if (!enabled) {
    const endpoint = endpointFor(baseUrl);
    endpoint.pathname = '/v1/admin/market-feeds/global';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), WEBSOCKET_SERVER_CONTROL_TIMEOUT_MS);
    try {
      let response: Response;
      try {
        response = await fetch(endpoint.toString(), {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: false }),
          cache: 'no-store', credentials: 'omit', redirect: 'error',
          signal: controller.signal, ...(options.keepalive ? { keepalive: true } : {}),
        });
      } catch {
        if (controller.signal.aborted) throw new WebSocketServerControlError('Permintaan Global OFF melewati batas waktu.');
        throw new WebSocketServerControlError('Layanan Global OFF sementara tidak tersedia.');
      }
      if (response.status === 401) throw new WebSocketServerControlError('Sesi Firebase tidak valid.', 401);
      if (response.status === 403) throw new WebSocketServerControlError('Akun ini tidak memiliki hak administrator Global OFF.', 403);
      const payload: unknown = await response.json().catch(() => null);
      const value = typeof payload === 'object' && payload !== null && !Array.isArray(payload)
        ? payload as Record<string, unknown> : null;
      if (!response.ok || value?.enabled !== false ||
          value?.scope !== 'administrator-global-override' || value?.confirmed !== true) {
        throw new WebSocketServerControlError('Global OFF belum terkonfirmasi untuk seluruh provider.', response.status);
      }
    } finally {
      clearTimeout(timeout);
    }
    return getWebSocketServerState(baseUrl, idToken);
  }

  return request(baseUrl, idToken, true, options);
}
