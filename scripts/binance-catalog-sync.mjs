import { pathToFileURL } from "node:url";

const BINANCE_SPOT_EXCHANGE_INFO_URL =
  "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false";
const GITHUB_OIDC_AUDIENCE = "dezzta-chart-catalog-ingest";
const EXPECTED_REPOSITORY = "deszztagd377-pixel/dezzta-chart";
const EXPECTED_REF = "refs/heads/work/cloudflare-native-backend";
const MAX_CATALOGUE_SYMBOLS = 2_000;

function calibrationMetadataFromBinanceRow(row) {
  if (!Array.isArray(row?.filters)) return undefined;
  const allowedFields = {
    PRICE_FILTER: ["minPrice", "maxPrice", "tickSize"],
    LOT_SIZE: ["minQty", "maxQty", "stepSize"],
    MARKET_LOT_SIZE: ["minQty", "maxQty", "stepSize"],
    MIN_NOTIONAL: ["minNotional", "notional"],
    NOTIONAL: ["minNotional", "notional", "maxNotional"],
  };
  if (row.filters.length > 32) return undefined;
  const filters = [];
  const seenFilterTypes = new Set();
  for (const raw of row.filters) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    if (typeof raw.filterType !== "string" || !Object.prototype.hasOwnProperty.call(allowedFields, raw.filterType)) continue;
    if (seenFilterTypes.has(raw.filterType)) return undefined;
    seenFilterTypes.add(raw.filterType);
    const fields = allowedFields[raw.filterType];
    const normalized = { filterType: raw.filterType };
    for (const field of fields) {
      if (raw[field] === undefined) continue;
      if (typeof raw[field] !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw[field])) {
        return undefined;
      }
      normalized[field] = raw[field];
    }
    filters.push(normalized);
  }
  if (!filters.some(item => item.filterType === "PRICE_FILTER") ||
      !filters.some(item => item.filterType === "LOT_SIZE" && typeof item.stepSize === "string")) {
    return undefined;
  }
  return { symbol: row.symbol, status: row.status, filters };
}

export function buildBinanceSpotCatalogSnapshot(exchangeInfo, receivedAtMs = Date.now(), includeCalibrationMetadata = process.env.BINANCE_SPOT_CALIBRATION_METADATA_APPROVED === "true") {
  if (!exchangeInfo || typeof exchangeInfo !== "object" ||
      !Array.isArray(exchangeInfo.symbols) ||
      !Number.isSafeInteger(receivedAtMs) || receivedAtMs < 0) {
    throw new Error("Binance exchangeInfo payload is invalid.");
  }
  const instruments = [];
  const seen = new Set();
  for (const row of exchangeInfo.symbols) {
    const isSpot = row?.isSpotTradingAllowed === true ||
      (Array.isArray(row?.permissions) && row.permissions.includes("SPOT"));
    if (row?.status !== "TRADING" || row?.isSpotTradingAllowed === false || !isSpot) continue;
    const invalidReasons = [];
    if (typeof row.symbol !== "string" || !/^[\p{Lu}\p{Lt}\p{Lo}\p{N}]{2,24}$/u.test(row.symbol)) {
      invalidReasons.push("symbol_format_invalid");
    }
    if (typeof row.baseAsset !== "string" || !/^[\p{Lu}\p{Lt}\p{Lo}\p{N}]{1,16}$/u.test(row.baseAsset)) {
      invalidReasons.push("base_asset_format_invalid");
    }
    if (typeof row.quoteAsset !== "string" || !/^[\p{Lu}\p{Lt}\p{Lo}\p{N}]{1,16}$/u.test(row.quoteAsset)) {
      invalidReasons.push("quote_asset_format_invalid");
    }
    if (typeof row.symbol === "string" && typeof row.baseAsset === "string" &&
        typeof row.quoteAsset === "string" && row.symbol !== row.baseAsset + row.quoteAsset) {
      invalidReasons.push("symbol_asset_concat_mismatch");
    }
    if (typeof row.baseAsset === "string" && row.baseAsset === row.quoteAsset) {
      invalidReasons.push("base_quote_asset_identical");
    }
    if (invalidReasons.length) {
      const diagnostic = {
        symbol: typeof row.symbol === "string" ? row.symbol.slice(0, 64) : null,
        baseAsset: typeof row.baseAsset === "string" ? row.baseAsset.slice(0, 32) : null,
        quoteAsset: typeof row.quoteAsset === "string" ? row.quoteAsset.slice(0, 32) : null,
        reasons: invalidReasons,
      };
      throw new Error("Binance exchangeInfo contains an invalid eligible Spot instrument: " +
        JSON.stringify(diagnostic));
    }
    if (seen.has(row.symbol)) throw new Error("Binance exchangeInfo contains a duplicate Spot symbol.");
    seen.add(row.symbol);
    const calibrationMetadata = includeCalibrationMetadata ? calibrationMetadataFromBinanceRow(row) : undefined;
    instruments.push({
      rawSymbol: row.symbol,
      baseAsset: row.baseAsset,
      quoteAsset: row.quoteAsset,
      ...(calibrationMetadata ? { calibrationMetadata } : {}),
    });
  }
  instruments.sort((left, right) => left.rawSymbol.localeCompare(right.rawSymbol));
  if (instruments.length < 1 || instruments.length > MAX_CATALOGUE_SYMBOLS) {
    throw new Error("Binance active Spot catalogue count is outside the supported 1–2000 range.");
  }
  return {
    source: "binance_public_exchange_info",
    sourceEndpoint: BINANCE_SPOT_EXCHANGE_INFO_URL,
    receivedAtMs,
    instruments,
  };
}

async function requestGitHubOidcToken(fetchImpl, env) {
  const requestUrlRaw = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (typeof requestUrlRaw !== "string" || !requestUrlRaw.startsWith("https://") ||
      typeof requestToken !== "string" || requestToken.length < 20) {
    throw new Error("GitHub Actions OIDC request environment is unavailable.");
  }
  const requestUrl = new URL(requestUrlRaw);
  requestUrl.searchParams.set("audience", GITHUB_OIDC_AUDIENCE);
  const response = await fetchImpl(requestUrl, {
    headers: { authorization: `Bearer ${requestToken}`, accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`GitHub OIDC token request returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (typeof payload?.value !== "string" || payload.value.length < 100) {
    throw new Error("GitHub OIDC token response is invalid.");
  }
  return payload.value;
}

export async function syncBinanceSpotCatalog({
  fetchImpl = fetch,
  env = process.env,
  nowMs = Date.now(),
} = {}) {
  if (env.GITHUB_REPOSITORY !== EXPECTED_REPOSITORY || env.GITHUB_REF !== EXPECTED_REF ||
      !["push", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME)) {
    throw new Error("Binance catalogue sync is restricted to the DEZZTA production branch workflow.");
  }
  const syncUrl = new URL(env.CATALOG_SYNC_URL || "");
  if (syncUrl.protocol !== "https:" ||
      !syncUrl.hostname.endsWith(".workers.dev") ||
      syncUrl.pathname !== "/v1/owner/spot/catalog/sync") {
    throw new Error("The production catalogue sync URL is invalid.");
  }

  const sourceResponse = await fetchImpl(BINANCE_SPOT_EXCHANGE_INFO_URL, {
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!sourceResponse.ok) {
    throw new Error(`Binance exchangeInfo returned HTTP ${sourceResponse.status}.`);
  }
  const snapshot = buildBinanceSpotCatalogSnapshot(await sourceResponse.json(), nowMs);
  const token = await requestGitHubOidcToken(fetchImpl, env);
  const snapshotBody = JSON.stringify(snapshot);
  console.log(JSON.stringify({ status: "catalogue_payload_ready", symbolCount: snapshot.instruments.length, payloadBytes: Buffer.byteLength(snapshotBody, "utf8") }));
  const syncResponse = await fetchImpl(syncUrl, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: snapshotBody,
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  const responseText = await syncResponse.text();
  let result;
  try { result = JSON.parse(responseText); } catch {
    throw new Error("DEZZTA catalogue sync returned invalid JSON.");
  }
  if (!syncResponse.ok) {
    throw new Error(`DEZZTA catalogue sync returned HTTP ${syncResponse.status}: ${result?.error || "unknown_error"}.`);
  }
  if (result.catalogueMode !== "all_trading_spot" ||
      result.symbolCount !== snapshot.instruments.length ||
      result.marketDataControlChanged !== false ||
      result.providerActivationChanged !== false) {
    throw new Error("DEZZTA catalogue sync readback did not confirm all-pair OFF-only semantics.");
  }
  return {
    symbolCount: result.symbolCount,
    contentHash: result.contentHash,
    catalogueMode: result.catalogueMode,
    marketDataControlChanged: result.marketDataControlChanged,
    providerActivationChanged: result.providerActivationChanged,
  };
}

async function main() {
  const result = await syncBinanceSpotCatalog();
  console.log(JSON.stringify({
    status: "catalogue_synced",
    symbolCount: result.symbolCount,
    contentHash: result.contentHash,
    catalogueMode: result.catalogueMode,
    marketDataControlChanged: result.marketDataControlChanged,
    providerActivationChanged: result.providerActivationChanged,
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : "Binance catalogue sync failed.");
    process.exitCode = 1;
  });
}
