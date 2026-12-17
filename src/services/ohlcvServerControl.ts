export interface OhlcvServerState {
  schema_version: 1;
  enabled: boolean;
  revision: number;
  updatedAtMs: number;
  scope: 'ohlcv';
  storage: 'd1';
}

export class OhlcvServerControlError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message);
    this.name = 'OhlcvServerControlError';
  }
}

function endpointFor(baseUrl: string): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(baseUrl);
  } catch {
    throw new OhlcvServerControlError('Alamat Cloudflare market-data backend tidak valid.');
  }
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new OhlcvServerControlError('Backend harus menggunakan HTTP(S) tanpa kredensial tertanam.');
  }
  if (import.meta.env.PROD && endpoint.protocol !== 'https:') {
    throw new OhlcvServerControlError('Kontrol produksi wajib menggunakan HTTPS.');
  }
  endpoint.pathname = '/v1/owner/ohlcv/server';
  endpoint.search = '';
  endpoint.hash = '';
  return endpoint;
}

function parseState(payload: unknown): OhlcvServerState {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new OhlcvServerControlError('Respons kontrol OHLCV tidak valid.');
  }
  const value = payload as Record<string, unknown>;
  if (
    value.schema_version !== 1 ||
    typeof value.enabled !== 'boolean' ||
    !Number.isSafeInteger(value.revision) || (value.revision as number) < 0 ||
    !Number.isSafeInteger(value.updatedAtMs) || (value.updatedAtMs as number) < 0 ||
    value.scope !== 'ohlcv' || value.storage !== 'd1'
  ) {
    throw new OhlcvServerControlError('Respons kontrol OHLCV tidak lolos validasi.');
  }
  return value as unknown as OhlcvServerState;
}

async function request(baseUrl: string, idToken: string, enabled?: boolean, options: { keepalive?: boolean } = {}): Promise<OhlcvServerState> {
  if (!idToken.trim()) throw new OhlcvServerControlError('Token Firebase diperlukan.', 401);
  const endpoint = endpointFor(baseUrl);
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 18_000);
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
      throw new OhlcvServerControlError(controller.signal.aborted
        ? 'Kontrol OHLCV melewati batas waktu.'
        : 'Layanan kontrol OHLCV tidak dapat dijangkau.');
    }
    if (response.status === 401) throw new OhlcvServerControlError('Sesi Firebase tidak valid; autentikasi ulang diperlukan.', 401);
    if (response.status === 403) throw new OhlcvServerControlError('Akun ini bukan pemilik WebSocket OHLCV.', 403);
    if (response.status === 409) throw new OhlcvServerControlError('ON ditolak: persetujuan sumber, verifikasi hak data, atau ingest secret belum lengkap.', 409);
    if (response.status === 503) throw new OhlcvServerControlError('Kontrol OHLCV belum siap: periksa Worker binding, D1 migration, dan konfigurasi owner.', 503);
    if (!response.ok) throw new OhlcvServerControlError('Permintaan kontrol OHLCV ditolak.', response.status);
    let payload: unknown;
    try { payload = await response.json(); }
    catch { throw new OhlcvServerControlError('Respons kontrol OHLCV bukan JSON valid.'); }
    return parseState(payload);
  } finally {
    window.clearTimeout(timeout);
  }
}

export function getOhlcvServerState(baseUrl: string, idToken: string): Promise<OhlcvServerState> {
  return request(baseUrl, idToken);
}

export function setOhlcvServerEnabled(baseUrl: string, idToken: string, enabled: boolean, options: { keepalive?: boolean } = {}): Promise<OhlcvServerState> {
  if (typeof enabled !== 'boolean') return Promise.reject(new OhlcvServerControlError('Status OHLCV harus boolean.'));
  return request(baseUrl, idToken, enabled, options);
}
