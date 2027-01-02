import { marketCalibrationProfileFromBinanceSpotSymbol, type MarketCalibrationProfile } from "../glpe/universalMarketCalibration";

const MAX_SPOT_CATALOGUE_INSTRUMENTS = 2_000;
const MAX_SPOT_CATALOGUE_RESPONSE_BYTES = 2 * 1024 * 1024;
export const SPOT_CATALOGUE_REQUEST_TIMEOUT_MS = 12_000;

async function readBoundedSpotJson(response: Response): Promise<unknown> {
  const declaredLength = response.headers?.get("content-length");
  if (declaredLength && /^\d+$/.test(declaredLength) &&
      Number(declaredLength) > MAX_SPOT_CATALOGUE_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("Spot catalogue response exceeds the 2 MiB safety limit.");
  }

  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_SPOT_CATALOGUE_RESPONSE_BYTES) {
      throw new Error("Spot catalogue response exceeds the 2 MiB safety limit.");
    }
    try { return JSON.parse(text); } catch { return null; }
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_SPOT_CATALOGUE_RESPONSE_BYTES) {
        await reader.cancel("Spot catalogue response exceeded the byte limit.");
        throw new Error("Spot catalogue response exceeds the 2 MiB safety limit.");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    try { return JSON.parse(text); } catch { return null; }
  } catch (error) {
    try { await reader.cancel(error); } catch {}
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function fetchSpotCatalogue(
  url: string,
  init: RequestInit,
  externalSignal?: AbortSignal,
): Promise<{ response: Response; payload: unknown }> {
  const controller = new AbortController();
  let timedOut = false;
  const forwardAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal?.aborted) forwardAbort();
  else externalSignal?.addEventListener("abort", forwardAbort, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("Spot catalogue request timed out."));
  }, SPOT_CATALOGUE_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const payload = await readBoundedSpotJson(response);
    return { response, payload };
  } catch (error) {
    if (timedOut) {
      throw new Error(`Spot catalogue request timed out after ${SPOT_CATALOGUE_REQUEST_TIMEOUT_MS} ms.`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", forwardAbort);
  }
}

export interface SpotInstrument {
  canonicalInstrumentId: string;
  symbol: string;
  rawSymbol: string;
  baseAsset: string;
  quoteAsset: string;
  venue: string;
  /** Provider-published tick, precision and quantity rules; absent means unverified. */
  calibrationProfile?: MarketCalibrationProfile;
}

export async function fetchSpotInstruments(options: {
  baseUrl: string;
  idToken?: string;
  signal?: AbortSignal;
}): Promise<SpotInstrument[]> {
  if (options.idToken !== undefined && !options.idToken.trim()) {
    throw new Error("Firebase identity token must not be empty.");
  }
  let endpoint: URL;
  try { endpoint = new URL(options.baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && endpoint.protocol !== "https:") {
    throw new Error("Production market-data requests must use HTTPS.");
  }
  endpoint.pathname = options.idToken ? "/v1/spot/instruments" : "/v1/public/spot/instruments";
  endpoint.search = "";
  endpoint.hash = "";
  const { response, payload } = await fetchSpotCatalogue(endpoint.toString(), {
    headers: options.idToken
      ? { Authorization: `Bearer ${options.idToken}`, Accept: "application/json" }
      : { Accept: "application/json" },
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  }, options.signal);
  if (response.status === 401) throw new Error("Firebase authentication is required for the owner-only Spot catalogue.");
  if (response.status === 503) throw new Error("Spot catalogue backend is not ready or its metadata store is unavailable.");
  if (!response.ok) throw new Error("Spot instrument catalogue is unavailable.");
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw new Error("Spot catalogue response is invalid.");
  const value = payload as Record<string, unknown>;
  if (value.provider !== "binance_spot" || value.dataset !== "SPOT" || value.marketType !== "spot" ||
      (options.idToken === undefined && value.access !== "public-read-only") ||
      !Array.isArray(value.instruments) || value.instruments.length > MAX_SPOT_CATALOGUE_INSTRUMENTS) {
    throw new Error("Spot catalogue identity or size is invalid.");
  }
  const canonicalIds = new Set<string>();
  const rawSymbols = new Set<string>();
  return value.instruments.map((item): SpotInstrument => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) throw new Error("Spot instrument entry is invalid.");
    const row = item as Record<string, unknown>;
    if (typeof row.canonicalInstrumentId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.canonicalInstrumentId) ||
        typeof row.rawSymbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(row.rawSymbol) ||
        typeof row.baseAsset !== "string" || !/^[A-Z0-9]{1,16}$/.test(row.baseAsset) ||
        typeof row.quoteAsset !== "string" || !/^[A-Z0-9]{1,16}$/.test(row.quoteAsset) ||
        row.rawSymbol !== row.baseAsset + row.quoteAsset ||
        (row.symbol !== undefined && row.symbol !== row.rawSymbol) ||
        row.venue !== "binance" ||
        canonicalIds.has(row.canonicalInstrumentId.toLowerCase()) ||
        rawSymbols.has(row.rawSymbol)) throw new Error("Spot instrument failed canonical identity validation.");
    canonicalIds.add(row.canonicalInstrumentId.toLowerCase());
    rawSymbols.add(row.rawSymbol);
    let calibrationProfile: MarketCalibrationProfile | undefined;
    const metadata = row.calibrationMetadata;
    if (typeof metadata === "object" && metadata !== null && !Array.isArray(metadata)) {
      const sourceMetadata = metadata as Record<string, unknown>;
      if (sourceMetadata.symbol === row.rawSymbol && sourceMetadata.status === "TRADING") {
        try {
          calibrationProfile = marketCalibrationProfileFromBinanceSpotSymbol(sourceMetadata);
        } catch {
          // Invalid or incomplete provider metadata remains uncalibrated; it must not
          // prevent the identity-only instrument catalogue from loading.
        }
      }
    }
    return {
      canonicalInstrumentId: row.canonicalInstrumentId,
      symbol: typeof row.symbol === "string" ? row.symbol : row.rawSymbol,
      rawSymbol: row.rawSymbol,
      baseAsset: row.baseAsset,
      quoteAsset: row.quoteAsset,
      venue: row.venue,
      ...(calibrationProfile ? { calibrationProfile } : {}),
    };
  });
}


export interface SpotCatalogSyncResult {
  syncedSymbols: string[];
  symbolCount: number;
  source: "binance_public_exchange_info";
}

/**
 * A successful POST is not proof that D1 persisted the catalogue. Compare the
 * subsequent authenticated GET read-back with the exact symbols acknowledged
 * by the owner sync endpoint before presenting the bootstrap as complete.
 */
export function assertSpotCatalogReadback(
  syncResult: Pick<SpotCatalogSyncResult, "syncedSymbols" | "symbolCount">,
  instruments: readonly SpotInstrument[],
): void {
  const expected = new Set(syncResult.syncedSymbols);
  const actual = new Set(instruments.map(instrument => instrument.rawSymbol));
  if (syncResult.symbolCount !== syncResult.syncedSymbols.length ||
      instruments.length !== syncResult.symbolCount ||
      actual.size !== instruments.length ||
      expected.size !== syncResult.syncedSymbols.length ||
      [...expected].some(symbol => !actual.has(symbol))) {
    throw new Error(
      `Binance Spot D1 read-back mismatch: expected ${syncResult.symbolCount} instruments, received ${instruments.length}.`,
    );
  }
}

export interface OwnerBrowserSpotCatalogSnapshot {
  source: "binance_public_exchange_info";
  receivedAtMs: number;
  instruments: readonly {
    rawSymbol: string;
    baseAsset: string;
    quoteAsset: string;
    calibrationMetadata?: {
      symbol: string;
      status: "TRADING";
      filters: readonly Readonly<Record<string, unknown>>[];
    };
  }[];
}

const BINANCE_SPOT_EXCHANGE_INFO_SOURCE =
  "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false";

export async function syncSpotCatalog(options: {
  baseUrl: string;
  idToken: string;
  catalogSnapshot: OwnerBrowserSpotCatalogSnapshot;
  signal?: AbortSignal;
}): Promise<SpotCatalogSyncResult> {
  if (!options.idToken.trim()) throw new Error("Firebase identity token is required.");
  const snapshot = options.catalogSnapshot;
  const nowMs = Date.now();
  if (snapshot?.source !== "binance_public_exchange_info" ||
      !Number.isSafeInteger(snapshot.receivedAtMs) ||
      snapshot.receivedAtMs > nowMs + 60_000 ||
      nowMs - snapshot.receivedAtMs > 5 * 60_000 ||
      !Array.isArray(snapshot.instruments) ||
      snapshot.instruments.length < 1 ||
      snapshot.instruments.length > 2_000) {
    throw new Error("A fresh, validated Binance public exchangeInfo catalogue is required.");
  }
  const seen = new Set<string>();
  for (const item of snapshot.instruments) {
    if (!item || typeof item.rawSymbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(item.rawSymbol) ||
        typeof item.baseAsset !== "string" || !/^[A-Z0-9]{1,16}$/.test(item.baseAsset) ||
        typeof item.quoteAsset !== "string" || !/^[A-Z0-9]{1,16}$/.test(item.quoteAsset) ||
        item.rawSymbol !== item.baseAsset + item.quoteAsset || item.baseAsset === item.quoteAsset ||
        (item.calibrationMetadata !== undefined &&
          (!item.calibrationMetadata || item.calibrationMetadata.symbol !== item.rawSymbol ||
            item.calibrationMetadata.status !== "TRADING" || !Array.isArray(item.calibrationMetadata.filters))) ||
        seen.has(item.rawSymbol)) {
      throw new Error("Binance public exchangeInfo catalogue failed client-side validation.");
    }
    seen.add(item.rawSymbol);
  }
  let endpoint: URL;
  try { endpoint = new URL(options.baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && endpoint.protocol !== "https:") {
    throw new Error("Production market-data requests must use HTTPS.");
  }
  endpoint.pathname = "/v1/owner/spot/catalog/sync";
  endpoint.search = "";
  endpoint.hash = "";
  const { response, payload } = await fetchSpotCatalogue(endpoint.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.idToken}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      source: snapshot.source,
      sourceEndpoint: BINANCE_SPOT_EXCHANGE_INFO_SOURCE,
      receivedAtMs: snapshot.receivedAtMs,
      instruments: snapshot.instruments,
    }),
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  }, options.signal);
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("Spot catalogue sync response is invalid.");
  }
  const value = payload as Record<string, unknown>;
  if (!response.ok) {
    if (response.status === 401) throw new Error("Firebase authentication is required for catalogue sync.");
    if (response.status === 403 || value.error === "owner_access_required") {
      throw new Error("Catalogue sync is restricted to the configured owner account.");
    }
    if (response.status === 409 && Array.isArray(value.missingSymbols)) {
      throw new Error("Some configured Binance Spot symbols are not currently trading: " +
        value.missingSymbols.filter(item => typeof item === "string").join(", "));
    }
    const endpointFailures = Array.isArray(value.endpointFailures)
      ? value.endpointFailures.filter((item): item is Record<string, unknown> =>
          typeof item === "object" && item !== null && !Array.isArray(item) &&
          typeof item.host === "string" && /^[a-z0-9.-]{1,253}$/.test(item.host) &&
          ["network_error", "timeout", "http_error"].includes(String(item.outcome)) &&
          (item.status === undefined || Number.isSafeInteger(item.status)),
        )
      : [];
    const diagnostic = endpointFailures.map(item =>
      `${item.host}: ${String(item.outcome)}${Number.isSafeInteger(item.status) ? ` (${item.status})` : ""}`,
    ).join("; ");
    const message = typeof value.error === "string" ? value.error : "Binance Spot catalogue sync failed.";
    throw new Error(diagnostic ? `${message} — ${diagnostic}` : message);
  }
  if (value.provider !== "binance_spot" || value.dataset !== "SPOT" || value.marketType !== "spot" ||
      value.source !== "binance_public_exchange_info" || !Array.isArray(value.syncedSymbols) ||
      !Number.isSafeInteger(value.symbolCount) || Number(value.symbolCount) < 1 ||
      Number(value.symbolCount) !== value.syncedSymbols.length ||
      value.marketDataControlChanged !== false || value.providerActivationChanged !== false ||
      value.syncedSymbols.some(symbol => typeof symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(symbol)) ||
      new Set(value.syncedSymbols).size !== value.syncedSymbols.length) {
    throw new Error("Binance Spot catalogue sync response failed validation.");
  }
  return {
    syncedSymbols: value.syncedSymbols as string[],
    symbolCount: Number(value.symbolCount),
    source: "binance_public_exchange_info",
  };
}


/** Prefer BTC/USDT for the default first-run E2E path; never synthesize a catalogue entry. */
export function selectPreferredSpotInstrument(instruments: SpotInstrument[]): SpotInstrument | null {
  return instruments.find((item) => item.rawSymbol === 'BTCUSDT') ?? instruments[0] ?? null;
}
