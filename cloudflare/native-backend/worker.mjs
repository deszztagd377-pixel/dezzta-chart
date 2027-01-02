import { BiquoteQuoteHub } from "./quote-hub.mjs";
import { getBiquoteProviderGate } from "./biquote-provider-gates.mjs";
import { OhlcvHub } from "./ohlcv-hub.mjs";
import { SpotMarketHub } from "./spot-market-hub.mjs";
import { BinanceSpotUpstream } from "./binance-spot-upstream.mjs";
import { MpoFaeProviderSession } from "./mpofae-provider-session.mjs";
import { CtraderMarketHub } from "./ctrader-market-hub.mjs";
import { normalizeOhlcvSeriesIdentity } from "./ohlcv-contract.mjs";
import { parseBinanceSpotAllowlist } from "./binance-spot-allowlist.mjs";
import { isValidSpotSymbol, isValidSpotAsset } from "./spot-instrument-contract.mjs";
const SERVICE = "dezzta-chart-native-backend";
const BUILD = "native-d1-durable-spot-upstream-2026-12-13";
const CATALOG_LIMIT = 500;
const SPOT_CATALOG_LIMIT = 2_000;
const MAX_SYNCED_SPOT_SYMBOLS = 2_000;
const SPOT_CATALOG_BATCH_STATEMENTS = 90;
const TICKET_TTL_MS = 90_000;
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const GITHUB_OIDC_JWKS_URL = "https://token.actions.githubusercontent.com/.well-known/jwks";
const GITHUB_CATALOG_INGEST_AUDIENCE = "dezzta-chart-catalog-ingest";
const GITHUB_CATALOG_INGEST_REPOSITORY = "deszztagd377-pixel/dezzta-chart";
const GITHUB_CATALOG_INGEST_REPOSITORY_ID = "1439885950";
const GITHUB_CATALOG_INGEST_OWNER_ID = "350345825";
const GITHUB_CATALOG_INGEST_REF = "refs/heads/work/cloudflare-native-backend";
const GITHUB_CATALOG_INGEST_WORKFLOW_REF =
  "deszztagd377-pixel/dezzta-chart/.github/workflows/deploy-wss-production.yml@refs/heads/work/cloudflare-native-backend";

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function getInstrumentDefinitionsStatus(request) {
  const url = new URL(request.url);
  const roots = url.searchParams.getAll("root");
  if (roots.length !== 1 || [...url.searchParams.keys()].some(key => key !== "root") ||
      !/^[A-Z0-9]{1,12}$/.test(roots[0])) {
    return json({ error: "invalid_instrument_catalog_query" }, 400);
  }
  // No futures-definition provider is approved in this build. Return an
  // explicit empty/unavailable state; never manufacture contract definitions.
  return json({
    dataset: "unavailable",
    requested_root: roots[0],
    state: "definitions_unavailable",
    supported_products: [
      { root: "ES", product_name: "E-mini S&P 500 Futures" },
      { root: "NQ", product_name: "E-mini Nasdaq-100 Futures" },
      { root: "GC", product_name: "Gold Futures" },
    ],
    contract_count: 0,
    contracts: [],
    selection_policy: "No contracts are selectable until an approved provider supplies verified futures definitions.",
  });
}

function validDbBinding(value) {
  return value !== null && typeof value === "object" &&
    typeof value.prepare === "function" &&
    typeof value.batch === "function";
}

function validDurableObjectNamespace(value) {
  return value !== null && typeof value === "object" &&
    typeof value.idFromName === "function" &&
    typeof value.get === "function";
}

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new TypeError("Invalid base64url segment");
  }
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function decodeJsonSegment(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function verifyFirebaseIdToken(token, env, fetchImpl = fetch) {
  const projectId = env?.FIREBASE_PROJECT_ID;
  const apiKey = env?.FIREBASE_WEB_API_KEY;
  if (typeof projectId !== "string" || !/^[a-z0-9-]{3,64}$/.test(projectId) ||
      typeof apiKey !== "string" || apiKey.length < 20 || apiKey.length > 256) {
    throw new Error("firebase_verifier_not_configured");
  }

  const parts = token.split(".");
  if (parts.length !== 3 || parts.some(part => part.length > 8192)) {
    throw new Error("invalid_identity_token");
  }
  const header = decodeJsonSegment(parts[0]);
  const claims = decodeJsonSegment(parts[1]);
  if (header?.alg !== "RS256" || typeof header.kid !== "string" ||
      claims?.aud !== projectId ||
      claims?.iss !== `https://securetoken.google.com/${projectId}` ||
      typeof claims.sub !== "string" || claims.sub.length < 1 || claims.sub.length > 128 ||
      !Number.isSafeInteger(claims.exp) || !Number.isSafeInteger(claims.iat) ||
      !Number.isSafeInteger(claims.auth_time)) {
    throw new Error("invalid_identity_claims");
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (claims.exp <= nowSeconds || claims.iat > nowSeconds + 60 ||
      claims.auth_time > nowSeconds + 60 || claims.auth_time > claims.iat + 60) {
    throw new Error("identity_token_expired_or_not_yet_valid");
  }

  const jwksResponse = await fetchImpl(FIREBASE_JWKS_URL, {
    headers: { Accept: "application/json" },
    redirect: "error",
  });
  if (!jwksResponse.ok) throw new Error("firebase_signing_keys_unavailable");
  const jwks = await jwksResponse.json();
  const jwk = Array.isArray(jwks.keys) ? jwks.keys.find(key =>
    key.kid === header.kid && key.kty === "RSA" && key.alg === "RS256"
  ) : null;
  if (!jwk) throw new Error("firebase_signing_key_not_found");

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signedBytes = new TextEncoder().encode(parts[0] + "." + parts[1]);
  const signature = decodeBase64Url(parts[2]);
  const signatureValid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    signature,
    signedBytes,
  );
  if (!signatureValid) throw new Error("firebase_signature_invalid");

  // Firebase's account lookup is required to enforce disabled-user and
  // refresh-token revocation semantics, not just JWT signature and expiry.
  const lookupResponse = await fetchImpl(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken: token }),
      redirect: "error",
    },
  );
  if (!lookupResponse.ok) throw new Error("firebase_account_status_unavailable");
  const lookup = await lookupResponse.json();
  const user = Array.isArray(lookup.users) && lookup.users.length === 1
    ? lookup.users[0]
    : null;
  const validSinceRaw = user?.validSince;
  const validSince = typeof validSinceRaw === "string" &&
      /^(0|[1-9][0-9]*)$/.test(validSinceRaw)
    ? Number(validSinceRaw)
    : NaN;
  if (!user || user.localId !== claims.sub || user.disabled !== false ||
      !Number.isSafeInteger(validSince) || claims.auth_time < validSince) {
    throw new Error("firebase_user_disabled_revoked_or_missing");
  }

  return { subject: claims.sub, authTime: claims.auth_time };
}

async function readSmallJson(request, maximumBytes = 4096) {
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^(0|[1-9][0-9]*)$/.test(declared) ||
      Number(declared) > maximumBytes)) return null;
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maximumBytes) {
      try { await reader.cancel("body limit"); } catch {}
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { return null; }
}

async function checkSchema(db) {
  const requiredTables = [
    "instruments",
    "provider_symbol_mappings",
    "instrument_entitlements",
    "websocket_tickets",
    "websocket_server_control",
    "active_quote_hubs",
    "provider_hub_leases",
    "ohlcv_provider_mappings",
    "ohlcv_websocket_tickets",
    "ohlcv_server_control",
    "spot_provider_mappings",
    "spot_market_data_control",
    "spot_websocket_tickets",
    "spot_instrument_shards",
    "provider_catalog_sync_state",
    "account_market_data_daily_quota",
    "account_market_feed_controls",
    "mpofae_market_data_control",
    "provider_instrument_mappings",
    "mpofae_websocket_tickets",
  ];
  const rows = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' " +
    "AND name IN ('instruments', 'provider_symbol_mappings', " +
    "'instrument_entitlements', 'websocket_tickets', 'websocket_server_control', 'active_quote_hubs', 'provider_hub_leases', 'ohlcv_provider_mappings', 'ohlcv_websocket_tickets', 'ohlcv_server_control', 'spot_provider_mappings', 'spot_market_data_control', 'spot_websocket_tickets', 'spot_instrument_shards', 'provider_catalog_sync_state', 'account_market_data_daily_quota', 'account_market_feed_controls', 'mpofae_market_data_control', 'provider_instrument_mappings', 'mpofae_websocket_tickets') ORDER BY name",
  ).all();
  const names = new Set((rows.results || []).map(row => row.name));
  const missingTables = requiredTables.filter(name => !names.has(name));
  const requiredColumns = [
    ["websocket_tickets", "origin"],
    ["active_quote_hubs", "lease_token"],
    ["provider_hub_leases", "hub_key"],
    ["provider_hub_leases", "lease_token"],
    ["provider_hub_leases", "updated_at_ms"],
    ["ohlcv_provider_mappings", "publisher_id"],
    ["ohlcv_provider_mappings", "instrument_id"],
    ["ohlcv_provider_mappings", "bucket_policy"],
    ["ohlcv_websocket_tickets", "series_identity_json"],
    ["spot_provider_mappings", "market_type"],
    ["spot_provider_mappings", "calibration_metadata_json"],
    ["spot_market_data_control", "updated_by"],
    ["spot_websocket_tickets", "raw_symbol"],
    ["spot_instrument_shards", "last_seen_at_ms"],
    ["provider_catalog_sync_state", "sync_state"],
    ["provider_catalog_sync_state", "last_success_at_ms"],
    ["provider_catalog_sync_state", "last_error_detail"],
    ["account_market_data_daily_quota", "day_utc"],
    ["account_market_data_daily_quota", "reserved_request_units"],
    ["account_market_data_daily_quota", "reserved_active_ms"],
    ["account_market_data_daily_quota", "exhausted"],
    ["account_market_data_daily_quota", "updated_at_ms"],
    ["account_market_feed_controls", "subject_id"],
    ["account_market_feed_controls", "provider"],
    ["account_market_feed_controls", "enabled"],
    ["account_market_feed_controls", "revision"],
    ["account_market_feed_controls", "updated_at_ms"],
    ["mpofae_market_data_control", "enabled"],
    ["mpofae_market_data_control", "revision"],
    ["mpofae_market_data_control", "updated_at_ms"],
    ["mpofae_market_data_control", "updated_by"],
    ["provider_instrument_mappings", "provider_market_id"],
    ["provider_instrument_mappings", "provider_symbol"],
    ["provider_instrument_mappings", "sequence_mode"],
    ["provider_instrument_mappings", "status"],
    ["mpofae_websocket_tickets", "ticket_hash"],
    ["mpofae_websocket_tickets", "providers_json"],
    ["mpofae_websocket_tickets", "expires_at_ms"],
    ["mpofae_websocket_tickets", "consumed_at_ms"],
  ];
  const missingColumns = [];
  for (const [table, column] of requiredColumns) {
    if (!names.has(table)) continue;
    try {
      await db.prepare(`SELECT ${column} FROM ${table} LIMIT 0`).all();
    } catch {
      missingColumns.push(`${table}.${column}`);
    }
  }
  return {
    ready: missingTables.length === 0 && missingColumns.length === 0,
    tables: [...names].sort(),
    missingTables,
    missingColumns,
  };
}

export async function verifyGitHubActionsOidcToken(token, fetchImpl = fetch, nowMs = Date.now()) {
  if (typeof token !== "string" || token.length < 100 || token.length > 8192) {
    throw new Error("github_oidc_token_invalid");
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some(part => part.length > 8192)) {
    throw new Error("github_oidc_token_invalid");
  }
  let header;
  let claims;
  try {
    header = decodeJsonSegment(parts[0]);
    claims = decodeJsonSegment(parts[1]);
  } catch {
    throw new Error("github_oidc_token_invalid");
  }
  const audienceValid = claims?.aud === GITHUB_CATALOG_INGEST_AUDIENCE ||
    (Array.isArray(claims?.aud) && claims.aud.includes(GITHUB_CATALOG_INGEST_AUDIENCE));
  if (header?.alg !== "RS256" || typeof header.kid !== "string" ||
      claims?.iss !== "https://token.actions.githubusercontent.com" ||
      !audienceValid ||
      claims.repository !== GITHUB_CATALOG_INGEST_REPOSITORY ||
      String(claims.repository_id) !== GITHUB_CATALOG_INGEST_REPOSITORY_ID ||
      String(claims.repository_owner_id) !== GITHUB_CATALOG_INGEST_OWNER_ID ||
      claims.ref !== GITHUB_CATALOG_INGEST_REF ||
      claims.ref_type !== "branch" ||
      claims.workflow_ref !== GITHUB_CATALOG_INGEST_WORKFLOW_REF ||
      !["push", "workflow_dispatch"].includes(claims.event_name) ||
      claims.runner_environment !== "github-hosted" ||
      !Number.isSafeInteger(claims.exp) ||
      !Number.isSafeInteger(claims.iat)) {
    throw new Error("github_oidc_claims_invalid");
  }
  const nowSeconds = Math.floor(nowMs / 1000);
  if (claims.exp <= nowSeconds || claims.exp > nowSeconds + 900 ||
      claims.iat > nowSeconds + 60 || nowSeconds - claims.iat > 600 ||
      (claims.nbf !== undefined &&
        (!Number.isSafeInteger(claims.nbf) || claims.nbf > nowSeconds + 60))) {
    throw new Error("github_oidc_token_expired_or_not_yet_valid");
  }

  let jwksResponse;
  try {
    jwksResponse = await fetchImpl(GITHUB_OIDC_JWKS_URL, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new Error("github_oidc_jwks_unavailable");
  }
  if (!jwksResponse.ok) throw new Error("github_oidc_jwks_unavailable");
  let jwks;
  try { jwks = await jwksResponse.json(); } catch {
    throw new Error("github_oidc_jwks_invalid");
  }
  const jwk = Array.isArray(jwks?.keys) ? jwks.keys.find(key =>
    key?.kid === header.kid && key.kty === "RSA" &&
    (key.alg === undefined || key.alg === "RS256") &&
    (key.use === undefined || key.use === "sig")
  ) : null;
  if (!jwk) throw new Error("github_oidc_signing_key_not_found");

  let signatureValid = false;
  try {
    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    signatureValid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1]),
    );
  } catch {
    throw new Error("github_oidc_signature_invalid");
  }
  if (!signatureValid) throw new Error("github_oidc_signature_invalid");
  return claims;
}

async function authenticateRequest(request, env, fetchImpl = fetch) {
  const origin = request.headers.get("Origin");
  if (origin && !allowedOrigins(env).includes(origin)) {
    return { response: json({ error: "origin_not_allowed" }, 403) };
  }
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._-]{100,8192})$/.exec(authorization);
  if (!match) return { response: json({ error: "authentication_required" }, 401) };
  try {
    return { principal: await verifyFirebaseIdToken(match[1], env, fetchImpl) };
  } catch (error) {
    const code = error instanceof Error ? error.message : "identity_verification_failed";
    if (code === "firebase_verifier_not_configured" ||
        code === "firebase_signing_keys_unavailable" ||
        code === "firebase_account_status_unavailable") {
      return { response: json({ error: "identity_service_unavailable" }, 503) };
    }
    return { response: json({ error: "invalid_identity" }, 401) };
  }
}

async function listAuthorizedBiquoteInstruments(request, env) {
  if (!validDbBinding(env?.DB)) return json({ error: "catalogue_unavailable" }, 503);
  const authentication = await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;
  if (!getBiquoteProviderGate(env).approved) return json({ error: "quote_source_not_approved" }, 503);
  const nowNs = (BigInt(Date.now()) * 1_000_000n).toString();
  try {
    const result = await env.DB.prepare(
      "SELECT i.canonical_id AS canonicalInstrumentId, i.symbol, i.name, " +
      "lower(i.venue) AS venue, i.base_currency AS baseCurrency, " +
      "i.quote_currency AS quoteCurrency " +
      "FROM instruments i JOIN provider_symbol_mappings p " +
      "ON p.canonical_id = i.canonical_id " +
      "JOIN instrument_entitlements e ON e.canonical_id = i.canonical_id " +
      "WHERE i.is_active = 1 AND p.provider = 'biquote' AND p.dataset = 'INDICATIVE' " +
      "AND p.valid_from_ns <= ? AND (p.valid_to_ns IS NULL OR p.valid_to_ns > ?) " +
      "AND e.subject_id = ? AND e.status = 'active' " +
      "ORDER BY i.symbol, i.canonical_id LIMIT ?",
    ).bind(nowNs, nowNs, authentication.principal.subject, CATALOG_LIMIT).all();
    return json({
      provider: "biquote",
      dataset: "INDICATIVE",
      quoteType: "indicative",
      instruments: result.results,
    });
  } catch {
    return json({ error: "catalogue_unavailable" }, 503);
  }
}

async function issueBiquoteTicket(request, env) {
  if (!validDbBinding(env?.DB)) return json({ error: "identity_service_unavailable" }, 503);
  if (!getBiquoteProviderGate(env).approved) return json({ error: "quote_source_not_approved" }, 503);
  try {
    const server = await env.DB.prepare("SELECT enabled FROM websocket_server_control WHERE id = 1").first();
    if (server?.enabled !== 1) return json({ error: "websocket_server_disabled" }, 503);
  } catch {
    return json({ error: "server_control_unavailable" }, 503);
  }
  const authentication = await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;

  const accountControl = await readAccountFeedControl(env.DB, authentication.principal.subject, "biquote");
  if (accountControl?.enabled !== 1) return json({ error: "account_feed_disabled" }, 409);
  const body = await readSmallJson(request);
  const quote = body?.quote;
  const identityKeys = quote && typeof quote === "object" && !Array.isArray(quote)
    ? Object.keys(quote).sort().join(",")
    : "";
  if (body?.purpose !== "biquote-quote" ||
      identityKeys !== "canonicalInstrumentId,dataset,provider,venue" ||
      quote.provider !== "biquote" || quote.dataset !== "INDICATIVE" ||
      typeof quote.venue !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(quote.venue) ||
      typeof quote.canonicalInstrumentId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(quote.canonicalInstrumentId)) {
    return json({ error: "invalid_ticket_request" }, 400);
  }

  const nowMs = Date.now();
  const nowNs = (BigInt(nowMs) * 1_000_000n).toString();
  let instrument;
  try {
    instrument = await env.DB.prepare(
      "SELECT i.canonical_id AS canonicalInstrumentId, lower(i.venue) AS venue " +
      "FROM instruments i JOIN provider_symbol_mappings p " +
      "ON p.canonical_id = i.canonical_id " +
      "WHERE i.canonical_id = ? AND lower(i.venue) = ? AND i.is_active = 1 " +
      "AND p.provider = 'biquote' AND p.dataset = 'INDICATIVE' " +
      "AND p.valid_from_ns <= ? AND (p.valid_to_ns IS NULL OR p.valid_to_ns > ?) " +
      "AND EXISTS (SELECT 1 FROM instrument_entitlements e " +
      "WHERE e.subject_id = ? AND e.canonical_id = i.canonical_id AND e.status = 'active') " +
      "LIMIT 1",
    ).bind(quote.canonicalInstrumentId, quote.venue, nowNs, nowNs, authentication.principal.subject).first();
  } catch {
    return json({ error: "entitlement_store_unavailable" }, 503);
  }
  if (!instrument || instrument.venue !== quote.venue) {
    return json({ error: "instrument_not_entitled" }, 403);
  }

  const ticketBytes = crypto.getRandomValues(new Uint8Array(32));
  const ticket = Array.from(ticketBytes, byte => byte.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
  const ticketHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const expiresAtMs = nowMs + TICKET_TTL_MS;
  try {
    await env.DB.prepare(
      "INSERT INTO websocket_tickets " +
      "(ticket_hash, subject_id, canonical_id, purpose, origin, expires_at_ms, consumed_at_ms, created_at_ms) " +
      "VALUES (?, ?, ?, 'biquote-quote', ?, ?, NULL, ?)",
    ).bind(ticketHash, authentication.principal.subject, instrument.canonicalInstrumentId, request.headers.get("Origin") || "native", expiresAtMs, nowMs).run();
  } catch {
    return json({ error: "ticket_store_unavailable" }, 503);
  }

  return json({
    ticket,
    purpose: "biquote-quote",
    expiresIn: 90,
    quoteIdentity: {
      provider: "biquote",
      dataset: "INDICATIVE",
      venue: instrument.venue,
      canonicalInstrumentId: instrument.canonicalInstrumentId,
    },
  });
}



function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

async function resolveOhlcvAccess(env, subject, identity) {
  if (!validDbBinding(env?.DB)) return null;
  const validAtNs = (BigInt(Date.now()) * 1_000_000n).toString();
  const row = await env.DB.prepare(
    "SELECT m.canonical_id AS canonicalInstrumentId FROM ohlcv_provider_mappings m " +
    "JOIN instruments i ON i.canonical_id=m.canonical_id " +
    "JOIN instrument_entitlements e ON e.canonical_id=i.canonical_id " +
    "WHERE m.provider=? AND m.dataset=? AND m.publisher_id=? AND m.instrument_id=? " +
    "AND m.raw_symbol=? AND m.series_type=? AND m.canonical_id=? AND m.bucket_policy=? " +
    "AND m.calendar_id=? AND m.calendar_version=? AND m.valid_from_ns<=? " +
    "AND (m.valid_to_ns IS NULL OR m.valid_to_ns>?) AND i.is_active=1 " +
    "AND e.subject_id=? AND e.status='active' LIMIT 1",
  ).bind(identity.provider, identity.dataset, identity.publisherId, identity.instrumentId,
    identity.rawSymbol, identity.seriesType, identity.canonicalInstrumentId, identity.bucketPolicy,
    identity.calendarId, identity.calendarVersion, validAtNs, validAtNs, subject).first();
  return row?.canonicalInstrumentId === identity.canonicalInstrumentId ? row : null;
}

async function issueOhlcvTicket(request, env) {
  if (!validDbBinding(env?.DB)) return json({ error: "ohlcv_ticket_store_unavailable" }, 503);
  try {
    const server = await env.DB.prepare("SELECT enabled FROM ohlcv_server_control WHERE id=1").first();
    if (server?.enabled !== 1) return json({ error: "ohlcv_server_disabled" }, 503);
  } catch {
    return json({ error: "ohlcv_server_control_unavailable" }, 503);
  }
  const authentication = await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;
  const body = await readSmallJson(request, 4096);
  let identity;
  try {
    if (!body || Object.keys(body).sort().join(",") !== "canonicalInstrumentId,series" || typeof body.canonicalInstrumentId !== "string" || !body.series) {
      throw new TypeError("Canonical OHLCV series identity is required");
    }
    identity = normalizeOhlcvSeriesIdentity({ ...body.series, canonicalInstrumentId: body.canonicalInstrumentId });
  } catch {
    return json({ error: "invalid_ohlcv_series_identity" }, 422);
  }
  const origin = request.headers.get("Origin") || "native";
  if (origin !== "native" && !allowedOrigins(env).includes(origin)) return json({ error: "origin_not_allowed" }, 403);
  try {
    if (!(await resolveOhlcvAccess(env, authentication.principal.subject, identity))) {
      return json({ error: "instrument_not_entitled_or_mapping_inactive" }, 403);
    }
  } catch {
    return json({ error: "ohlcv_entitlement_store_unavailable" }, 503);
  }
  const ticket = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const ticketHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket))),
    byte => byte.toString(16).padStart(2, "0")).join("");
  const now = Date.now();
  try {
    await env.DB.prepare(
      "INSERT INTO ohlcv_websocket_tickets(ticket_hash,subject_id,canonical_id,purpose,origin,series_identity_json,expires_at_ms,consumed_at_ms,created_at_ms) " +
      "VALUES(?,?,?,'market-data',?,?,?,NULL,?)",
    ).bind(ticketHash, authentication.principal.subject, identity.canonicalInstrumentId, origin,
      JSON.stringify(Object.fromEntries(Object.entries(identity).sort(([a],[b])=>a.localeCompare(b)))), now + TICKET_TTL_MS, now).run();
  } catch {
    return json({ error: "ohlcv_ticket_store_unavailable" }, 503);
  }
  return json({ ticket, expiresIn: 90, purpose: "market-data" });
}

function ohlcvControlPayload(row) {
  return {
    schema_version: 1,
    enabled: row.enabled === 1,
    revision: row.revision,
    updatedAtMs: row.updatedAtMs,
    scope: "ohlcv",
    storage: "d1",
  };
}

async function hasActiveOhlcvCatalogue(env) {
  if (!validDbBinding(env?.DB)) return false;
  const nowNs = (BigInt(Date.now()) * 1_000_000n).toString();
  const row = await env.DB.prepare(
    "SELECT COUNT(DISTINCT m.canonical_id) AS active_instruments " +
    "FROM ohlcv_provider_mappings m " +
    "JOIN instruments i ON i.canonical_id=m.canonical_id " +
    "JOIN instrument_entitlements e ON e.canonical_id=i.canonical_id " +
    "WHERE m.valid_from_ns<=? AND (m.valid_to_ns IS NULL OR m.valid_to_ns>?) " +
    "AND i.is_active=1 AND e.status='active'",
  ).bind(nowNs, nowNs).first();
  return Number.isSafeInteger(row?.active_instruments) && row.active_instruments > 0;
}

async function ownerOhlcvControl(request, env, authenticatedPrincipal = null) {
  if (!validDbBinding(env?.DB)) return json({ error: "ohlcv_server_control_unavailable" }, 503);
  if (typeof env.WEBSOCKET_OWNER_UID !== "string" || !env.WEBSOCKET_OWNER_UID.trim()) {
    return json({ error: "owner_control_not_configured" }, 503);
  }
  const authentication = authenticatedPrincipal
    ? { principal: authenticatedPrincipal }
    : await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;
  if (authentication.principal.subject !== env.WEBSOCKET_OWNER_UID) return json({ error: "owner_access_required" }, 403);
  if (request.method === "GET") {
    const row = await env.DB.prepare("SELECT enabled,revision,updated_at_ms AS updatedAtMs FROM ohlcv_server_control WHERE id=1").first();
    if (!row) return json({ error: "ohlcv_server_control_state_missing" }, 503);
    return json(ohlcvControlPayload(row));
  }
  const body = await readSmallJson(request, 1024);
  if (!body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean") {
    return json({ error: "invalid_ohlcv_server_control_request" }, 400);
  }
  if (body.enabled && (env.OHLCV_SOURCE_APPROVED !== "true" ||
      env.OHLCV_PROVIDER_TERMS_VERIFIED !== "true" ||
      typeof env.OHLCV_INGEST_SECRET !== "string" || env.OHLCV_INGEST_SECRET.length < 32)) {
    return json({ error: "ohlcv_provider_approval_terms_or_ingest_secret_missing" }, 409);
  }
  if (body.enabled) {
    let catalogueReady = false;
    try { catalogueReady = await hasActiveOhlcvCatalogue(env); }
    catch { return json({ error: "ohlcv_catalogue_readiness_unavailable" }, 503); }
    if (!catalogueReady) return json({ error: "ohlcv_catalogue_not_bootstrapped" }, 409);
  }
  const now = Date.now();
  const row = await env.DB.prepare(
    "UPDATE ohlcv_server_control SET enabled=?,revision=revision+1,updated_at_ms=?,updated_by=? WHERE id=1 " +
    "RETURNING enabled,revision,updated_at_ms AS updatedAtMs",
  ).bind(body.enabled ? 1 : 0, now, authentication.principal.subject).first();
  if (!row) return json({ error: "ohlcv_server_control_state_missing" }, 503);
  if (!body.enabled) {
    if (!env.OHLCV_HUB) return json({ error: "ohlcv_server_disabled_stop_unconfirmed" }, 503);
    try {
      const stub = env.OHLCV_HUB.get(env.OHLCV_HUB.idFromName("ohlcv:global:v1"));
      const stopped = await stub.fetch("https://ohlcv-hub.internal/internal/stop", { method: "POST" });
      if (!stopped.ok) return json({ error: "ohlcv_server_disabled_stop_unconfirmed" }, 503);
      const drain = await stopped.json();
      if (drain?.stopped !== true || drain?.confirmed !== true ||
          drain.remaining !== 0 || drain.closing !== 0) {
        return json({ error: "ohlcv_server_disabled_drain_incomplete" }, 503);
      }
    } catch {
      return json({ error: "ohlcv_server_disabled_stop_unconfirmed" }, 503);
    }
  }
  return json({ ...ohlcvControlPayload(row),
    ...(body.enabled ? {} : { shutdownConfirmed: true }) });
}

async function getOhlcvSnapshot(request, env) {
  if (!validDbBinding(env?.DB) || !env?.OHLCV_HUB) return json({ error: "ohlcv_data_plane_unavailable" }, 503);
  const authentication = await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;
  const url = new URL(request.url);
  const queryKeys = [...url.searchParams.keys()];
  if (new Set(queryKeys).size !== queryKeys.length) return json({ error: "invalid_ohlcv_query" }, 400);
  const provider = url.searchParams.get("provider") || "databento";
  const dataset = url.searchParams.get("dataset");
  const publisherId = Number(url.searchParams.get("publisher_id"));
  const instrumentId = Number(url.searchParams.get("instrument_id"));
  const rawSymbol = url.searchParams.get("raw_symbol");
  const timeframe = url.searchParams.get("timeframe");
  const bucketPolicy = url.searchParams.get("bucket_policy") || (["1d","1w","1M","3M"].includes(timeframe) ? "UTC_LEGACY" : "UTC_FIXED_V1");
  const calendarId = url.searchParams.get("calendar_id") || "";
  const calendarVersion = url.searchParams.get("calendar_version") || "";
  if ([...url.searchParams.keys()].some(key => !["provider","dataset","publisher_id","instrument_id","raw_symbol","timeframe","bucket_policy","calendar_id","calendar_version","limit","seriesKey"].includes(key)) ||
      !Number.isSafeInteger(publisherId) || publisherId <= 0 || !Number.isSafeInteger(instrumentId) || instrumentId <= 0 ||
      typeof dataset !== "string" || typeof rawSymbol !== "string" || typeof timeframe !== "string" ||
      (url.searchParams.has("seriesKey") && !/^[A-Za-z0-9._:-]{1,128}$/.test(url.searchParams.get("seriesKey") || ""))) {
    return json({ error: "invalid_ohlcv_query" }, 400);
  }
  const limitRaw = url.searchParams.get("limit");
  if (limitRaw !== null && (!/^[1-9][0-9]{0,3}$/.test(limitRaw) || Number(limitRaw) > 5000)) {
    return json({ error: "invalid_ohlcv_query" }, 400);
  }
  const control = await env.DB.prepare("SELECT enabled FROM ohlcv_server_control WHERE id=1").first();
  if (control?.enabled !== 1) return json({ error: "ohlcv_server_disabled" }, 503);
  const validAtNs = (BigInt(Date.now()) * 1_000_000n).toString();
  const mappings = await env.DB.prepare(
    "SELECT m.canonical_id AS canonicalInstrumentId FROM ohlcv_provider_mappings m " +
    "JOIN instruments i ON i.canonical_id=m.canonical_id JOIN instrument_entitlements e ON e.canonical_id=i.canonical_id " +
    "WHERE m.provider=? AND m.dataset=? AND m.publisher_id=? AND m.instrument_id=? AND m.raw_symbol=? " +
    "AND m.bucket_policy=? AND m.calendar_id=? AND m.calendar_version=? AND m.valid_from_ns<=? " +
    "AND (m.valid_to_ns IS NULL OR m.valid_to_ns>?) AND i.is_active=1 AND e.subject_id=? AND e.status='active' LIMIT 2",
  ).bind(provider,dataset,publisherId,instrumentId,rawSymbol,bucketPolicy,calendarId,calendarVersion,
    validAtNs,validAtNs,authentication.principal.subject).all();
  if (!Array.isArray(mappings.results) || mappings.results.length !== 1) return json({ error: "instrument_not_entitled_or_mapping_ambiguous" }, 403);
  const identity = normalizeOhlcvSeriesIdentity({ provider,dataset,publisherId,instrumentId,seriesType:"contract",
    rawSymbol,timeframe,bucketPolicy,calendarId,calendarVersion,canonicalInstrumentId:mappings.results[0].canonicalInstrumentId });
  const stub = env.OHLCV_HUB.get(env.OHLCV_HUB.idFromName("ohlcv:global:v1"));
  const response = await stub.fetch("https://ohlcv-hub.internal/internal/snapshot", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ series: identity, limit: limitRaw === null ? 5000 : Number(limitRaw) }),
  });
  return response;
}

async function ingestOhlcv(request, env) {
  const secret = env.OHLCV_INGEST_SECRET;
  if (env.OHLCV_SOURCE_APPROVED !== "true" || env.OHLCV_PROVIDER_TERMS_VERIFIED !== "true" || typeof secret !== "string" || secret.length < 32) {
    return json({ error: "ohlcv_ingest_not_configured" }, 503);
  }
  const authorization = request.headers.get("authorization") || "";
  if (!constantTimeEqual(authorization, "Bearer " + secret)) return json({ error: "ingest_authentication_failed" }, 401);
  if (!env.OHLCV_HUB) return json({ error: "ohlcv_data_plane_unavailable" }, 503);
  const body = await readSmallJson(request, 16_384);
  if (!body || Object.keys(body).sort().join(",") !== "bar,series") return json({ error: "invalid_ohlcv_ingest_body" }, 400);
  const stub = env.OHLCV_HUB.get(env.OHLCV_HUB.idFromName("ohlcv:global:v1"));
  return stub.fetch("https://ohlcv-hub.internal/internal/ingest", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
}




async function canonicalBinanceSpotInstrumentId(symbol) {
  const digest = new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode("dezzta:binance_spot:SPOT:spot:" + symbol),
  ));
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
}

/**
 * Owner-only metadata bootstrap from Binance's real Spot exchangeInfo endpoint.
 * It creates canonical metadata/mappings and grants only the authenticated owner
 * an entitlement. It never starts a stream or changes the global OFF control.
 */
const MAX_BINANCE_EXCHANGE_INFO_BYTES = 4 * 1024 * 1024;

async function readBoundedBinanceExchangeInfo(response) {
  const declaredLength = response.headers?.get("content-length");
  if (declaredLength && /^\d+$/.test(declaredLength) &&
      Number(declaredLength) > MAX_BINANCE_EXCHANGE_INFO_BYTES) {
    try { await response.body?.cancel(); } catch {}
    throw new Error("binance_exchange_info_exceeds_size_limit");
  }

  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BINANCE_EXCHANGE_INFO_BYTES) {
      throw new Error("binance_exchange_info_exceeds_size_limit");
    }
    return JSON.parse(text);
  }

  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BINANCE_EXCHANGE_INFO_BYTES) {
        try { await reader.cancel("Binance exchangeInfo response exceeds the size limit."); } catch {}
        throw new Error("binance_exchange_info_exceeds_size_limit");
      }
      chunks.push(value);
    }

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } finally {
    reader.releaseLock();
  }
}

function normalizeBinanceSpotCalibrationMetadata(value, expectedSymbol, allowMetadata = false) {
  if (!allowMetadata) return "{}";
  const row = value && typeof value === "object" && !Array.isArray(value) &&
    value.calibrationMetadata && typeof value.calibrationMetadata === "object"
    ? value.calibrationMetadata : value;
  if (!row || typeof row !== "object" || Array.isArray(row) ||
      row.symbol !== expectedSymbol || row.status !== "TRADING" || !Array.isArray(row.filters)) return "{}";
  const allowedFields = {
    PRICE_FILTER: ["minPrice", "maxPrice", "tickSize"],
    LOT_SIZE: ["minQty", "maxQty", "stepSize"],
    MARKET_LOT_SIZE: ["minQty", "maxQty", "stepSize"],
    MIN_NOTIONAL: ["minNotional", "notional"],
    NOTIONAL: ["minNotional", "notional", "maxNotional"],
  };
  if (row.filters.length > 32) return "{}";
  const filters = [];
  const seenFilterTypes = new Set();
  for (const raw of row.filters) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "{}";
    if (typeof raw.filterType !== "string" || !Object.prototype.hasOwnProperty.call(allowedFields, raw.filterType)) continue;
    if (seenFilterTypes.has(raw.filterType)) return "{}";
    seenFilterTypes.add(raw.filterType);
    const fields = allowedFields[raw.filterType];
    const normalized = { filterType: raw.filterType };
    for (const field of fields) {
      if (raw[field] === undefined) continue;
      if (typeof raw[field] !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw[field])) return "{}";
      normalized[field] = raw[field];
    }
    filters.push(normalized);
  }
  if (!filters.some(item => item.filterType === "PRICE_FILTER") ||
      !filters.some(item => item.filterType === "LOT_SIZE" && typeof item.stepSize === "string")) return "{}";
  const serialized = JSON.stringify({ symbol: expectedSymbol, status: "TRADING", filters });
  return serialized.length <= 8_192 ? serialized : "{}";
}

async function syncBinanceSpotCatalog(request, env, fetchImpl = fetch, nowMs = Date.now(), trustedPrincipal = null) {
  if (!validDbBinding(env?.DB)) return json({ error: "spot_catalogue_store_unavailable" }, 503);
  if (typeof env.WEBSOCKET_OWNER_UID !== "string" || !env.WEBSOCKET_OWNER_UID.trim()) {
    return json({ error: "owner_control_not_configured" }, 503);
  }
  let principal = trustedPrincipal;
  if (principal === null) {
    const authentication = await authenticateRequest(request, env, fetchImpl);
    if (authentication.response) return authentication.response;
    principal = authentication.principal;
  }
  if (principal?.subject !== env.WEBSOCKET_OWNER_UID) {
    return json({ error: "owner_access_required" }, 403);
  }

  const allowlist = parseBinanceSpotAllowlist(env.BINANCE_SPOT_ALLOWED_SYMBOLS);
  const allowedSymbols = allowlist.symbols;
  if (!allowlist.valid) {
    return json({ error: "spot_catalogue_allowlist_missing_or_malformed" }, 409);
  }

  let payload;
  if (request.body !== null) {
    // Owner-only browser bootstrap avoids Worker egress failures while preserving
    // server-side validation, canonical IDs, D1 persistence and the OFF state.
    let submitted;
    try {
      const clonedRequest = request.clone();
      submitted = await readBoundedBinanceExchangeInfo(
        new Response(clonedRequest.body, { headers: clonedRequest.headers }),
      );
    } catch {
      return json({ error: "spot_catalogue_snapshot_invalid" }, 400);
    }
    const expectedSourceEndpoint =
      "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false";
    if (submitted?.source !== "binance_public_exchange_info" ||
        submitted.sourceEndpoint !== expectedSourceEndpoint) {
      return json({ error: "spot_catalogue_snapshot_source_invalid" }, 409);
    }
    if (!Number.isSafeInteger(submitted.receivedAtMs) ||
        submitted.receivedAtMs > nowMs + 60_000 ||
        nowMs - submitted.receivedAtMs > 5 * 60_000) {
      return json({ error: "spot_catalogue_snapshot_stale" }, 409);
    }
    if (!Array.isArray(submitted.instruments) ||
        submitted.instruments.length < 1 ||
        submitted.instruments.length > MAX_SYNCED_SPOT_SYMBOLS) {
      return json({ error: "spot_catalogue_snapshot_symbols_invalid" }, 409);
    }
    const seen = new Set();
    const symbols = [];
    for (const item of submitted.instruments) {
      if (!item || typeof item !== "object" || Array.isArray(item) ||
          typeof item.rawSymbol !== "string" || !isValidSpotSymbol(item.rawSymbol) ||
          typeof item.baseAsset !== "string" || !isValidSpotAsset(item.baseAsset) ||
          typeof item.quoteAsset !== "string" || !isValidSpotAsset(item.quoteAsset) ||
          item.rawSymbol !== item.baseAsset + item.quoteAsset ||
          item.baseAsset === item.quoteAsset) {
        return json({ error: "spot_catalogue_snapshot_symbol_invalid" }, 502);
      }
      if (seen.has(item.rawSymbol)) {
        return json({ error: "binance_exchange_info_duplicate_symbol", symbol: item.rawSymbol }, 502);
      }
      seen.add(item.rawSymbol);
      symbols.push({
        symbol: item.rawSymbol,
        status: "TRADING",
        baseAsset: item.baseAsset,
        quoteAsset: item.quoteAsset,
        isSpotTradingAllowed: true,
        ...(item.calibrationMetadata ? { calibrationMetadata: item.calibrationMetadata } : {}),
      });
    }
    payload = { symbols };
  } else {
    // Scheduled refreshes retain Worker-side provider fetch; interactive owner
    // sync uses the browser snapshot so D1 bootstrap is not blocked by egress.
    let response = null;
    let lastHttpStatus = null;
    const endpointFailures = [];
    for (const endpoint of [
      "https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false",
      "https://api.binance.com/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false",
      "https://api-gcp.binance.com/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false",
      "https://api1.binance.com/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false",
      "https://api2.binance.com/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false",
      "https://api3.binance.com/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false",
      "https://api4.binance.com/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false",
    ]) {
      const host = new URL(endpoint).hostname;
      try {
        const candidate = await fetchImpl(endpoint, {
          method: "GET",
          headers: { Accept: "application/json" },
          redirect: "error",
          signal: AbortSignal.timeout(8_000),
        });
        if (candidate.ok) {
          response = candidate;
          break;
        }
        lastHttpStatus = candidate.status;
        endpointFailures.push({ host, outcome: "http_error", status: candidate.status });
        try { await candidate.body?.cancel(); } catch {}
      } catch (error) {
        const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
        const errorName = error instanceof Error && /^[A-Za-z0-9_]{1,64}$/.test(error.name)
          ? error.name : "Error";
        const causeCode = typeof error?.cause?.code === "string" &&
            /^[A-Z0-9_-]{1,64}$/.test(error.cause.code)
          ? error.cause.code : null;
        const errorMessage = error instanceof Error
          ? error.message.replace(/[\r\n\t]/g, " ").replace(/[^\x20-\x7E]/g, "?").slice(0, 180)
          : "unknown_fetch_error";
        endpointFailures.push({
          host,
          outcome: timedOut ? "timeout" : "network_error",
          errorName,
          ...(causeCode ? { causeCode } : {}),
          errorMessage,
        });
      }
    }
    if (!response) {
      const failureCode = lastHttpStatus === null
        ? "binance_exchange_info_unavailable"
        : "binance_exchange_info_http_error";
      const failureDetail = JSON.stringify({
        endpointFailures: endpointFailures.slice(0, 7),
        upstreamStatus: lastHttpStatus,
      });
      await recordScheduledBinanceCatalogFailure(env.DB, failureCode, failureDetail);
      console.error("binance_exchange_info_endpoints_exhausted", JSON.stringify(endpointFailures));
      return lastHttpStatus === null
        ? json({ error: failureCode, endpointFailures }, 503)
        : json({ error: failureCode, upstreamStatus: lastHttpStatus, endpointFailures }, 503);
    }
    try {
      payload = await readBoundedBinanceExchangeInfo(response);
    } catch (error) {
      return json({
        error: error?.message === "binance_exchange_info_exceeds_size_limit"
          ? "binance_exchange_info_exceeds_size_limit"
          : "binance_exchange_info_invalid_json",
      }, 502);
    }
  }
  if (!Array.isArray(payload?.symbols) || payload.symbols.length > 20_000) {
    return json({ error: "binance_exchange_info_schema_invalid" }, 502);
  }

  const sourceBySymbol = new Map();
  for (const row of payload.symbols) {
    if (!row || typeof row !== "object" || Array.isArray(row) ||
        row.status !== "TRADING" || row.isSpotTradingAllowed === false ||
        !(row.isSpotTradingAllowed === true ||
          (Array.isArray(row.permissions) && row.permissions.includes("SPOT"))) ||
        typeof row.symbol !== "string" || !isValidSpotSymbol(row.symbol) ||
        typeof row.baseAsset !== "string" || !isValidSpotAsset(row.baseAsset) ||
        typeof row.quoteAsset !== "string" || !isValidSpotAsset(row.quoteAsset) ||
        row.symbol !== row.baseAsset + row.quoteAsset || row.baseAsset === row.quoteAsset) continue;
    if (sourceBySymbol.has(row.symbol)) {
      return json({ error: "binance_exchange_info_duplicate_symbol", symbol: row.symbol }, 502);
    }
    sourceBySymbol.set(row.symbol, row);
  }
  const selected = allowlist.allTradingSpot
    ? [...sourceBySymbol.values()]
      .map(row => ({
        symbol: row.symbol,
        baseAsset: row.baseAsset,
        quoteAsset: row.quoteAsset,
        calibrationMetadataJson: normalizeBinanceSpotCalibrationMetadata(row, row.symbol, env.BINANCE_SPOT_CALIBRATION_METADATA_APPROVED === "true"),
      }))
      .sort((left, right) => left.symbol.localeCompare(right.symbol))
    : allowedSymbols.map(symbol => {
      const row = sourceBySymbol.get(symbol);
      return row ? {
        symbol,
        baseAsset: row.baseAsset,
        quoteAsset: row.quoteAsset,
        calibrationMetadataJson: normalizeBinanceSpotCalibrationMetadata(row, symbol, env.BINANCE_SPOT_CALIBRATION_METADATA_APPROVED === "true"),
      } : null;
    });
  if (selected.some(row => row === null)) {
    return json({
      error: "allowlisted_binance_spot_symbol_not_trading_or_missing",
      missingSymbols: allowedSymbols.filter(symbol => !sourceBySymbol.has(symbol)),
    }, 409);
  }

  if (selected.length === 0) {
    return json({ error: "binance_exchange_info_has_no_trading_spot_symbols" }, 409);
  }
  if (selected.length > MAX_SYNCED_SPOT_SYMBOLS) {
    return json({ error: "spot_catalogue_exceeds_2000_symbol_sync_limit", symbolCount: selected.length }, 409);
  }

  let syncedSymbolCount = 0;
  try {
    const pendingState = await env.DB.prepare(
      "UPDATE provider_catalog_sync_state SET sync_state='pending',last_attempt_at_ms=?,last_error_code=NULL,last_error_detail=NULL,updated_at_ms=? " +
      "WHERE provider='binance_spot' AND dataset='SPOT'",
    ).bind(nowMs, nowMs).run();
    if (pendingState?.success === false || pendingState?.meta?.changes !== 1) {
      return json({ error: "spot_catalogue_sync_state_pending_write_unconfirmed" }, 503);
    }
  } catch {
    return json({ error: "spot_catalogue_sync_state_pending_write_failed" }, 503);
  }
  try {
    const symbolsPerBatch = Math.floor(SPOT_CATALOG_BATCH_STATEMENTS / 3);
    for (let offset = 0; offset < selected.length; offset += symbolsPerBatch) {
      const batchItems = selected.slice(offset, offset + symbolsPerBatch);
      const statements = [];
      for (const item of batchItems) {
      const canonicalId = await canonicalBinanceSpotInstrumentId(item.symbol);
      const name = item.baseAsset + "/" + item.quoteAsset;
      statements.push(env.DB.prepare(
        "INSERT INTO instruments(canonical_id,asset_class,instrument_type,symbol,name,venue,base_currency,quote_currency,is_active,created_at_ms,updated_at_ms) " +
        "VALUES(?,'crypto','spot',?,?,'binance',?,?,1,?,?) " +
        "ON CONFLICT(canonical_id) DO UPDATE SET asset_class='crypto',instrument_type='spot',symbol=excluded.symbol," +
        "name=excluded.name,venue='binance',base_currency=excluded.base_currency,quote_currency=excluded.quote_currency," +
        "is_active=1,updated_at_ms=excluded.updated_at_ms",
      ).bind(canonicalId, item.symbol, name, item.baseAsset, item.quoteAsset, nowMs, nowMs));
      statements.push(env.DB.prepare(
        "INSERT INTO spot_provider_mappings(provider,dataset,market_type,raw_symbol,base_asset,quote_asset,canonical_id,valid_from_ns,valid_to_ns,created_at_ms,calibration_metadata_json) " +
        "VALUES('binance_spot','SPOT','spot',?,?,?,?, '0',NULL,?,?) " +
        "ON CONFLICT(provider,dataset,raw_symbol,valid_from_ns) DO UPDATE SET base_asset=excluded.base_asset," +
        "quote_asset=excluded.quote_asset,canonical_id=excluded.canonical_id,valid_to_ns=NULL,created_at_ms=excluded.created_at_ms," +
        "calibration_metadata_json=excluded.calibration_metadata_json",
      ).bind(item.symbol, item.baseAsset, item.quoteAsset, canonicalId, nowMs, item.calibrationMetadataJson));
      statements.push(env.DB.prepare(
        "INSERT INTO instrument_entitlements(subject_id,canonical_id,status,granted_at_ms,revoked_at_ms) " +
        "VALUES('__public__',?,'active',?,NULL) ON CONFLICT(subject_id,canonical_id) DO UPDATE SET " +
        "status='active',granted_at_ms=excluded.granted_at_ms,revoked_at_ms=NULL",
      ).bind(canonicalId, nowMs));
      }
      const results = await env.DB.batch(statements);
      if (!Array.isArray(results) || results.length !== statements.length ||
          results.some(result => result?.success === false)) {
        return json({
          error: "spot_catalogue_batch_unconfirmed",
          syncedSymbolCount,
          requestedSymbolCount: selected.length,
        }, 503);
      }
      syncedSymbolCount += batchItems.length;
    }
  } catch {
    return json({
      error: "spot_catalogue_sync_failed",
      syncedSymbolCount,
      requestedSymbolCount: selected.length,
    }, 503);
  }

  const catalogueBytes = new TextEncoder().encode(JSON.stringify(selected));
  const catalogueDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", catalogueBytes));
  const contentHash = Array.from(catalogueDigest, byte => byte.toString(16).padStart(2, "0")).join("");
  const sourceVersion = Number.isSafeInteger(payload.serverTime) && payload.serverTime >= 0
    ? String(payload.serverTime) : null;
  try {
    const stateUpdate = await env.DB.prepare(
      "UPDATE provider_catalog_sync_state SET sync_state='ready',item_count=?,source_version=?,content_hash=?," +
      "last_attempt_at_ms=?,last_success_at_ms=?,last_error_code=NULL,last_error_detail=NULL,updated_at_ms=? " +
      "WHERE provider='binance_spot' AND dataset='SPOT'",
    ).bind(selected.length, sourceVersion, contentHash, nowMs, nowMs, nowMs).run();
    if (stateUpdate?.success === false || stateUpdate?.meta?.changes !== 1) {
      return json({ error: "spot_catalogue_sync_state_write_unconfirmed", syncedSymbolCount }, 503);
    }
  } catch {
    return json({ error: "spot_catalogue_sync_state_write_failed", syncedSymbolCount }, 503);
  }

  return json({
    provider: "binance_spot",
    dataset: "SPOT",
    marketType: "spot",
    source: "binance_public_exchange_info",
    sourceVersion,
    contentHash,
    syncedSymbols: selected.map(item => item.symbol),
    symbolCount: selected.length,
    catalogueMode: allowlist.allTradingSpot ? "all_trading_spot" : "explicit_allowlist",
    entitlementScope: "public-spot-catalog",
    marketDataControlChanged: false,
    providerActivationChanged: false,
  });
}

async function syncBinanceSpotCatalogFromGitHub(request, env, fetchImpl = fetch, nowMs = Date.now()) {
  if (request.body === null) return json({ error: "spot_catalogue_snapshot_required" }, 400);
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    return json({ error: "spot_catalogue_snapshot_content_type_invalid" }, 415);
  }
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._-]{100,8192})$/.exec(authorization);
  if (!match) return json({ error: "github_actions_identity_required" }, 401);
  try {
    await verifyGitHubActionsOidcToken(match[1], fetchImpl, nowMs);
  } catch (error) {
    const unavailable = error?.message === "github_oidc_jwks_unavailable";
    return json({
      error: unavailable ? "github_oidc_verification_unavailable" : "github_actions_identity_invalid",
    }, unavailable ? 503 : 401);
  }
  // The OIDC trust policy pins this exact repository, immutable repository IDs,
  // branch, and deploy workflow. Map that trusted workflow identity to the
  // existing server-owned principal; never expose this path to the Android APK.
  return syncBinanceSpotCatalog(
    request,
    env,
    fetchImpl,
    nowMs,
    { subject: env.WEBSOCKET_OWNER_UID },
  );
}

async function listPublicSpotInstruments(env) {
  if (!validDbBinding(env?.DB)) return json({ error: "spot_catalogue_unavailable" }, 503);
  const nowNs = (BigInt(Date.now()) * 1_000_000n).toString();
  try {
    const state = await env.DB.prepare(
      "SELECT sync_state,item_count,last_success_at_ms,last_error_code FROM provider_catalog_sync_state " +
      "WHERE provider='binance_spot' AND dataset='SPOT' LIMIT 1",
    ).first();
    if (state?.sync_state !== "ready" || !Number.isSafeInteger(state.item_count) ||
        state.item_count < 1 || state.item_count > SPOT_CATALOG_LIMIT) {
      return json({ error: "spot_catalogue_not_ready", state: state?.sync_state ?? "missing" }, 503);
    }
    const result = await env.DB.prepare(
      "SELECT i.canonical_id AS canonicalInstrumentId, i.symbol, m.raw_symbol AS rawSymbol, " +
      "m.base_asset AS baseAsset, m.quote_asset AS quoteAsset, lower(i.venue) AS venue, " +
      "m.calibration_metadata_json AS calibrationMetadataJson " +
      "FROM spot_provider_mappings m JOIN instruments i ON i.canonical_id=m.canonical_id " +
      "WHERE m.provider='binance_spot' AND m.dataset='SPOT' AND m.market_type='spot' " +
      "AND m.valid_from_ns<=? AND (m.valid_to_ns IS NULL OR m.valid_to_ns>?) " +
      "AND i.is_active=1 ORDER BY m.raw_symbol,m.canonical_id LIMIT ?",
    ).bind(nowNs, nowNs, SPOT_CATALOG_LIMIT).all();
    const instruments = (Array.isArray(result.results) ? result.results : []).map(row => {
      let calibrationMetadata = null;
      if (env.BINANCE_SPOT_CALIBRATION_METADATA_APPROVED === "true") {
        try {
          const parsed = typeof row.calibrationMetadataJson === "string"
            ? JSON.parse(row.calibrationMetadataJson) : null;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
              parsed.symbol === row.rawSymbol && parsed.status === "TRADING" && Array.isArray(parsed.filters)) {
            calibrationMetadata = parsed;
          }
        } catch {}
      }
      const { calibrationMetadataJson, ...identity } = row;
      return calibrationMetadata ? { ...identity, calibrationMetadata } : identity;
    });
    if (instruments.length !== state.item_count) {
      return json({ error: "spot_catalogue_readback_mismatch", expected: state.item_count,
        actual: instruments.length }, 503);
    }
    const lastSuccessAtMs = Number.isSafeInteger(state.last_success_at_ms)
      ? state.last_success_at_ms : null;
    const catalogueStale = typeof state.last_error_code === "string" ||
      lastSuccessAtMs === null || Date.now() - lastSuccessAtMs > 24 * 60 * 60 * 1000;
    return json({
      provider: "binance_spot",
      dataset: "SPOT",
      marketType: "spot",
      access: "public-read-only",
      catalogueStatus: catalogueStale ? "stale" : "fresh",
      lastSuccessAtMs,
      lastSyncError: typeof state.last_error_code === "string" ? state.last_error_code : null,
      instruments,
    });
  } catch { return json({ error: "spot_catalogue_unavailable" }, 503); }
}

async function listAuthorizedSpotInstruments(request, env, fetchImpl = fetch) {
  if (!validDbBinding(env?.DB)) return json({ error: "spot_catalogue_unavailable" }, 503);
  const authentication = await authenticateRequest(request, env, fetchImpl);
  if (authentication.response) return authentication.response;
  const nowNs = (BigInt(Date.now()) * 1_000_000n).toString();
  try {
    const result = await env.DB.prepare(
      "SELECT i.canonical_id AS canonicalInstrumentId, i.symbol, m.raw_symbol AS rawSymbol, " +
      "m.base_asset AS baseAsset, m.quote_asset AS quoteAsset, lower(i.venue) AS venue, " +
      "m.calibration_metadata_json AS calibrationMetadataJson " +
      "FROM spot_provider_mappings m JOIN instruments i ON i.canonical_id=m.canonical_id " +
      "JOIN instrument_entitlements e ON e.canonical_id=i.canonical_id " +
      "WHERE m.provider='binance_spot' AND m.dataset='SPOT' AND m.market_type='spot' " +
      "AND m.valid_from_ns<=? AND (m.valid_to_ns IS NULL OR m.valid_to_ns>?) " +
      "AND i.is_active=1 AND e.subject_id='__public__' AND e.status='active' " +
      "AND EXISTS (SELECT 1 FROM provider_catalog_sync_state s " +
      "WHERE s.provider='binance_spot' AND s.dataset='SPOT' AND s.sync_state='ready') " +
      "ORDER BY m.raw_symbol,m.canonical_id LIMIT ?",
    ).bind(nowNs, nowNs, SPOT_CATALOG_LIMIT).all();
    const instruments = (result.results || []).map(row => {
      let calibrationMetadata = null;
      if (env.BINANCE_SPOT_CALIBRATION_METADATA_APPROVED === "true") {
        try {
          const parsed = typeof row.calibrationMetadataJson === "string"
            ? JSON.parse(row.calibrationMetadataJson) : null;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
              parsed.symbol === row.rawSymbol && parsed.status === "TRADING" && Array.isArray(parsed.filters)) {
            calibrationMetadata = parsed;
          }
        } catch {}
      }
      const { calibrationMetadataJson, ...identity } = row;
      return calibrationMetadata ? { ...identity, calibrationMetadata } : identity;
    });
    return json({ provider: "binance_spot", dataset: "SPOT", marketType: "spot", instruments });
  } catch { return json({ error: "spot_catalogue_unavailable" }, 503); }
}

function spotInstrumentHub(env, canonicalId) {
  if (!validDurableObjectNamespace(env?.SPOT_HUB) ||
      typeof canonicalId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(canonicalId)) {
    return null;
  }
  return env.SPOT_HUB.get(env.SPOT_HUB.idFromName(
    "binance-spot:instrument:" + canonicalId.toLowerCase(),
  ));
}

const MPOFAE_PROVIDER_DATASETS = Object.freeze({
  lighter: "L2_AND_TRADES",
  strike_finance: "MBO_L3",
  alcor_exchange: "MBO_L3",
  hibachi: "L2_AND_TRADES",
});
const MPOFAE_PROVIDER_NAMES = Object.freeze(Object.keys(MPOFAE_PROVIDER_DATASETS));

async function getMpoFaeProviderMapping(env, provider, canonicalId, nowNs) {
  const dataset = MPOFAE_PROVIDER_DATASETS[provider];
  if (!dataset || !providerRightsApproved(env, provider)) return { blocked: "rights_verification_required" };
  try {
    const catalog = await env.DB.prepare(
      "SELECT sync_state,item_count,last_error_code FROM provider_catalog_sync_state WHERE provider=? AND dataset=? LIMIT 1",
    ).bind(provider, dataset).first();
    if (catalog?.sync_state !== "ready" || Number(catalog.item_count) < 1) {
      return { blocked: catalog?.last_error_code || "provider_catalog_not_ready" };
    }
    const mapping = await env.DB.prepare(
      "SELECT provider,provider_market_id,provider_symbol,market_type,venue,sequence_mode " +
      "FROM provider_instrument_mappings WHERE provider=? AND canonical_id=? AND status='active' " +
      "AND valid_from_ns<=? AND (valid_to_ns IS NULL OR valid_to_ns>?) " +
      "ORDER BY valid_from_ns DESC LIMIT 1",
    ).bind(provider, canonicalId, nowNs, nowNs).first();
    return mapping ? { mapping } : { blocked: "provider_instrument_mapping_unavailable" };
  } catch {
    return { error: "provider_mapping_store_unavailable" };
  }
}

async function issueMpoFaeWebSocketTicket(request, env) {
  if (!validDbBinding(env?.DB)) return json({ error: "mpofae_ticket_store_unavailable" }, 503);
  const authentication = await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;
  const body = await readSmallJson(request, 2048);
  const keys = body && typeof body === "object" && !Array.isArray(body)
    ? Object.keys(body).sort().join(",") : "";
  if (keys !== "canonicalInstrumentId,providers" ||
      typeof body.canonicalInstrumentId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.canonicalInstrumentId) ||
      !Array.isArray(body.providers) || body.providers.length < 1 || body.providers.length > 4 ||
      body.providers.some(provider => !MPOFAE_PROVIDER_NAMES.includes(provider)) ||
      new Set(body.providers).size !== body.providers.length) {
    return json({ error: "invalid_mpofae_ticket_request" }, 400);
  }
  const origin = request.headers.get("Origin") || "native";
  if (origin !== "native" && !allowedOrigins(env).includes(origin)) return json({ error: "origin_not_allowed" }, 403);
  let globalControl;
  try { globalControl = await env.DB.prepare("SELECT enabled FROM mpofae_market_data_control WHERE id=1").first(); }
  catch { return json({ error: "mpofae_global_control_unavailable" }, 503); }
  if (globalControl?.enabled !== 1) return json({ error: "mpofae_global_control_off" }, 409);

  const subject = authentication.principal.subject;
  const nowMs = Date.now();
  const nowNs = (BigInt(nowMs) * 1_000_000n).toString();
  let instrument;
  try {
    instrument = await env.DB.prepare(
      "SELECT i.canonical_id AS canonicalInstrumentId FROM instruments i " +
      "JOIN instrument_entitlements e ON e.canonical_id=i.canonical_id " +
      "WHERE i.canonical_id=? AND i.is_active=1 AND e.subject_id=? AND e.status='active' LIMIT 1",
    ).bind(body.canonicalInstrumentId, subject).first();
  } catch { return json({ error: "mpofae_entitlement_store_unavailable" }, 503); }
  if (!instrument) return json({ error: "instrument_not_entitled" }, 403);

  const available = [];
  const blocked = [];
  for (const provider of body.providers) {
    let accountControl;
    try { accountControl = await readAccountFeedControl(env.DB, subject, provider); }
    catch { return json({ error: "account_feed_control_unavailable", provider }, 503); }
    if (accountControl?.enabled !== 1) {
      blocked.push({ provider, reason: "account_feed_disabled" });
      continue;
    }
    const result = await getMpoFaeProviderMapping(env, provider, body.canonicalInstrumentId, nowNs);
    if (result.error) return json({ error: result.error, provider }, 503);
    if (result.blocked) blocked.push({ provider, reason: result.blocked });
    else available.push(provider);
  }
  if (available.length === 0) {
    return json({ error: "no_provider_feed_available", canonicalInstrumentId: body.canonicalInstrumentId, blockedProviders: blocked }, 409);
  }

  const ticket = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
  const ticketHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const expiresAtMs = nowMs + TICKET_TTL_MS;
  try {
    await env.DB.prepare(
      "INSERT INTO mpofae_websocket_tickets(ticket_hash,subject_id,canonical_id,providers_json,origin,issued_at_ms,expires_at_ms,consumed_at_ms) " +
      "VALUES(?,?,?,?,?,?,?,NULL)",
    ).bind(ticketHash, subject, body.canonicalInstrumentId, JSON.stringify(available), origin, nowMs, expiresAtMs).run();
  } catch { return json({ error: "mpofae_ticket_store_unavailable" }, 503); }
  return json({
    ticket, expiresIn: Math.floor(TICKET_TTL_MS / 1000),
    purpose: "mpofae-market-data",
    canonicalInstrumentId: body.canonicalInstrumentId,
    providers: available,
    blockedProviders: blocked,
  });
}

async function connectMpoFaeWebSocket(request, env) {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return json({ error: "websocket_upgrade_required" }, 426);
  }
  if (!validDbBinding(env?.DB) || !validDurableObjectNamespace(env?.QUOTE_HUB)) {
    return json({ error: "mpofae_data_plane_unavailable" }, 503);
  }
  const origin = request.headers.get("Origin") || "native";
  if (origin !== "native" && !allowedOrigins(env).includes(origin)) return json({ error: "origin_not_allowed" }, 403);
  const protocols = (request.headers.get("Sec-WebSocket-Protocol") || "").split(",").map(value => value.trim()).filter(Boolean);
  const ticketProtocol = protocols.find(value => value.startsWith("dezzta.mpofae-ticket."));
  if (!protocols.includes("dezzta.mpofae.v1") || !ticketProtocol) {
    return json({ error: "mpofae_websocket_ticket_required" }, 401);
  }
  const ticket = ticketProtocol.slice("dezzta.mpofae-ticket.".length);
  if (!/^[0-9a-f]{64}$/i.test(ticket)) return json({ error: "invalid_mpofae_websocket_ticket" }, 401);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
  const ticketHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const nowMs = Date.now();
  let ticketRow;
  try {
    ticketRow = await env.DB.prepare(
      "UPDATE mpofae_websocket_tickets SET consumed_at_ms=? " +
      "WHERE ticket_hash=? AND consumed_at_ms IS NULL AND expires_at_ms>? AND origin=? " +
      "RETURNING subject_id,canonical_id,providers_json",
    ).bind(nowMs, ticketHash, nowMs, origin).first();
  } catch { return json({ error: "mpofae_ticket_store_unavailable" }, 503); }
  if (!ticketRow) return json({ error: "invalid_or_expired_mpofae_ticket" }, 401);

  let providerNames;
  try { providerNames = JSON.parse(ticketRow.providers_json); } catch { return json({ error: "invalid_mpofae_ticket_payload" }, 401); }
  if (!Array.isArray(providerNames) || providerNames.length < 1 || providerNames.length > 4 ||
      providerNames.some(provider => !MPOFAE_PROVIDER_NAMES.includes(provider)) ||
      new Set(providerNames).size !== providerNames.length) {
    return json({ error: "invalid_mpofae_ticket_payload" }, 401);
  }
  let globalControl;
  try { globalControl = await env.DB.prepare("SELECT enabled FROM mpofae_market_data_control WHERE id=1").first(); }
  catch { return json({ error: "mpofae_global_control_unavailable" }, 503); }
  if (globalControl?.enabled !== 1) return json({ error: "mpofae_global_control_off" }, 503);

  const nowNs = (BigInt(nowMs) * 1_000_000n).toString();
  const providerConfigs = [];
  for (const provider of providerNames) {
    let accountControl;
    try { accountControl = await readAccountFeedControl(env.DB, ticketRow.subject_id, provider); }
    catch { return json({ error: "account_feed_control_unavailable", provider }, 503); }
    if (accountControl?.enabled !== 1) return json({ error: "account_feed_disabled", provider }, 409);
    const result = await getMpoFaeProviderMapping(env, provider, ticketRow.canonical_id, nowNs);
    if (result.error) return json({ error: result.error, provider }, 503);
    if (result.blocked) return json({ error: result.blocked, provider }, 409);
    providerConfigs.push({
      provider,
      marketId: result.mapping.provider_market_id,
      symbol: result.mapping.provider_symbol,
      marketType: result.mapping.market_type,
      venue: result.mapping.venue,
      sequenceMode: result.mapping.sequence_mode,
    });
  }

  const sessionId = crypto.randomUUID();
  const controlStub = env.QUOTE_HUB.get(env.QUOTE_HUB.idFromName("biquote:indicative:global"));
  let controlResponse;
  try {
    controlResponse = await controlStub.fetch("https://quote-hub.internal/internal/mpofae-control", {
      method: "GET",
      headers: {
        Upgrade: "websocket",
        "X-Session-Subject": ticketRow.subject_id,
        "X-Session-Id": sessionId,
        "X-Session-Providers": JSON.stringify(providerNames),
      },
    });
  } catch { return json({ error: "mpofae_control_channel_unavailable" }, 503); }
  if (controlResponse.status === 429) {
    return json({ error: "provider_connection_capacity_reached" }, 429);
  }
  if (controlResponse.status !== 101 || !controlResponse.webSocket) {
    return json({ error: "mpofae_control_channel_unavailable" }, 503);
  }

  const controlSocket = controlResponse.webSocket;
  let pair;
  let client;
  let server;
  try {
    controlSocket.accept();
    pair = new WebSocketPair();
    [client, server] = Object.values(pair);
    server.accept();
    new MpoFaeProviderSession({
      downstreamSocket: server,
      controlSocket,
      canonicalInstrumentId: ticketRow.canonical_id,
      providers: providerConfigs,
    }).start();
  } catch {
    try { controlSocket.close(1011, "MPOFAE session setup failed"); } catch {}
    try { server?.close(1011, "MPOFAE session setup failed"); } catch {}
    return json({ error: "mpofae_session_setup_failed" }, 503);
  }
  return new Response(null, {
    status: 101,
    webSocket: client,
    headers: { "Sec-WebSocket-Protocol": "dezzta.mpofae.v1" },
  });
}

async function issueSpotWebSocketTicket(request, env) {
  if (!validDbBinding(env?.DB)) return json({ error: "spot_ticket_store_unavailable" }, 503);
  if (env.BINANCE_SPOT_SOURCE_APPROVED !== "true" ||
      env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED !== "true" ||
      env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED !== "true") {
    return json({ error: "spot_source_terms_or_zero_cost_billing_not_verified" }, 503);
  }
  let control;
  try { control = await env.DB.prepare("SELECT enabled FROM spot_market_data_control WHERE id=1").first(); }
  catch { return json({ error: "spot_control_unavailable" }, 503); }
  if (control?.enabled !== 1) return json({ error: "spot_market_data_disabled" }, 503);
  const authentication = await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;
  let accountControl;
  try { accountControl = await readAccountFeedControl(env.DB, authentication.principal.subject, "binance_spot"); }
  catch { return json({ error: "spot_account_control_unavailable" }, 503); }
  if (accountControl.enabled !== 1) return json({ error: "spot_account_feed_disabled" }, 503);
  const body = await readSmallJson(request, 2048);
  if (!body || Object.keys(body).sort().join(",") !== "canonicalInstrumentId,symbol" ||
      typeof body.symbol !== "string" || !isValidSpotSymbol(body.symbol) ||
      typeof body.canonicalInstrumentId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.canonicalInstrumentId)) {
    return json({ error: "invalid_spot_ticket_request" }, 400);
  }
  const origin = request.headers.get("Origin") || "native";
  if (origin !== "native" && !allowedOrigins(env).includes(origin)) return json({ error: "origin_not_allowed" }, 403);
  const nowMs = Date.now();
  const nowNs = (BigInt(nowMs) * 1_000_000n).toString();
  let mapping;
  try {
    mapping = await env.DB.prepare(
      "SELECT m.canonical_id AS canonicalInstrumentId FROM spot_provider_mappings m " +
      "JOIN instruments i ON i.canonical_id=m.canonical_id " +
      "JOIN instrument_entitlements e ON e.canonical_id=i.canonical_id " +
      "WHERE m.provider='binance_spot' AND m.dataset='SPOT' AND m.market_type='spot' " +
      "AND m.raw_symbol=? AND m.canonical_id=? AND m.valid_from_ns<=? " +
      "AND (m.valid_to_ns IS NULL OR m.valid_to_ns>?) AND i.is_active=1 " +
      "AND e.subject_id='__public__' AND e.status='active' LIMIT 1",
    ).bind(body.symbol, body.canonicalInstrumentId, nowNs, nowNs).first();
  } catch { return json({ error: "spot_entitlement_store_unavailable" }, 503); }
  if (mapping?.canonicalInstrumentId !== body.canonicalInstrumentId) {
    return json({ error: "spot_instrument_not_entitled_or_mapping_inactive" }, 403);
  }
  // The feed is intentionally not started at ticket issuance. The authenticated
  // WebSocket handshake activates the canonical-instrument shard on demand.
  const ticket = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const ticketHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket))),
    byte => byte.toString(16).padStart(2, "0")).join("");
  try {
    await env.DB.prepare("DELETE FROM spot_websocket_tickets WHERE expires_at_ms < ?").bind(nowMs - 86_400_000).run();
    await env.DB.prepare(
      "INSERT INTO spot_websocket_tickets(ticket_hash,subject_id,canonical_id,raw_symbol,origin,expires_at_ms,consumed_at_ms,created_at_ms) " +
      "VALUES(?,?,?,?,?,?,NULL,?)",
    ).bind(ticketHash, authentication.principal.subject, body.canonicalInstrumentId, body.symbol, origin, nowMs + TICKET_TTL_MS, nowMs).run();
  } catch { return json({ error: "spot_ticket_store_unavailable" }, 503); }
  return json({ ticket, expiresIn: 90, purpose: "binance-spot-market-data", symbol: body.symbol });
}

async function connectSpotWebSocket(request, env) {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "websocket_upgrade_required" }, 426);
  if (!validDbBinding(env?.DB) || !validDurableObjectNamespace(env?.SPOT_HUB)) return json({ error: "spot_data_plane_unavailable" }, 503);
  const origin = request.headers.get("Origin") || "native";
  if (origin !== "native" && !allowedOrigins(env).includes(origin)) return json({ error: "origin_not_allowed" }, 403);
  // Evaluate the provider gate and the server-wide Global OFF gate in one
  // read before inspecting or consuming one-time ticket material. The EXISTS
  // predicate prevents legacy Spot master state from bypassing Global OFF.
  let control;
  try {
    control = await env.DB.prepare(
      "SELECT enabled FROM spot_market_data_control WHERE id=1 " +
      "AND EXISTS (SELECT 1 FROM websocket_server_control WHERE id=1 AND enabled=1)",
    ).first();
  } catch { return json({ error: "spot_control_unavailable" }, 503); }
  const spotBlockReason = control?.enabled !== 1 ? "market_data_disabled" :
    env.BINANCE_SPOT_SOURCE_APPROVED !== "true" ? "source_not_approved" :
    env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED !== "true" ? "provider_terms_not_verified" :
    env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED !== "true" ? "zero_cost_billing_not_verified" : null;
  if (spotBlockReason !== null) {
    return json({
      error: "spot_market_data_disabled_or_zero_cost_gate_missing",
      reason: spotBlockReason,
    }, 503);
  }
  const queryKeys = [...new URL(request.url).searchParams.keys()];
  const offeredProtocols = (request.headers.get("sec-websocket-protocol") || "")
    .split(",").map(value => value.trim()).filter(Boolean);
  const ticketProtocols = offeredProtocols.filter(value => value.startsWith("dezzta.spot-ticket."));
  const ticketProtocol = ticketProtocols[0] || "";
  const ticket = ticketProtocol.slice("dezzta.spot-ticket.".length);
  if (queryKeys.length !== 0 || offeredProtocols.length !== 2 ||
      !offeredProtocols.includes("dezzta.spot.v1") || ticketProtocols.length !== 1 ||
      !/^[a-f0-9]{64}$/.test(ticket)) {
    return json({ error: "single_use_spot_ticket_subprotocol_required" }, 401);
  }
  const ticketHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket))),
    byte => byte.toString(16).padStart(2, "0")).join("");
  let row;
  try {
    row = await env.DB.prepare(
      "UPDATE spot_websocket_tickets SET consumed_at_ms=? WHERE ticket_hash=? AND origin=? " +
      "AND consumed_at_ms IS NULL AND expires_at_ms>? RETURNING subject_id AS subject,canonical_id AS canonicalId,raw_symbol AS symbol",
    ).bind(Date.now(), ticketHash, origin, Date.now()).first();
  } catch { return json({ error: "spot_ticket_store_unavailable" }, 503); }
  if (!row) return json({ error: "spot_ticket_invalid_expired_or_consumed" }, 401);
  let accountControl;
  try { accountControl = await env.DB.prepare("SELECT enabled FROM account_market_feed_controls WHERE subject_id=? AND provider='binance_spot'").bind(row.subject).first(); }
  catch { return json({ error: "spot_account_control_unavailable" }, 503); }
  if (accountControl?.enabled !== 1) return json({ error: "spot_account_feed_disabled" }, 503);
  // Re-check current entitlement/mapping after single-use consumption, not only at issuance.
  const nowNs = (BigInt(Date.now()) * 1_000_000n).toString();
  let stillAuthorized;
  try {
    stillAuthorized = await env.DB.prepare(
      "SELECT 1 AS allowed FROM spot_provider_mappings m JOIN instruments i ON i.canonical_id=m.canonical_id " +
      "JOIN instrument_entitlements e ON e.canonical_id=i.canonical_id " +
      "WHERE m.provider='binance_spot' AND m.dataset='SPOT' AND m.market_type='spot' " +
      "AND m.raw_symbol=? AND m.canonical_id=? AND m.valid_from_ns<=? AND (m.valid_to_ns IS NULL OR m.valid_to_ns>?) " +
      "AND i.is_active=1 AND e.subject_id='__public__' AND e.status='active' LIMIT 1",
    ).bind(row.symbol, row.canonicalId, nowNs, nowNs).first();
  } catch { return json({ error: "spot_entitlement_store_unavailable" }, 503); }
  if (!stillAuthorized) return json({ error: "spot_entitlement_revoked" }, 403);
  // Register the canonical shard atomically with the global ON control. The
  // owner OFF path flips this control before enumerating the persistent registry.
  let registered;
  try {
    registered = await env.DB.prepare(
      "INSERT INTO spot_instrument_shards(canonical_id,raw_symbol,first_seen_at_ms,last_seen_at_ms) " +
      "SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM spot_market_data_control WHERE id=1 AND enabled=1) " +
      "AND ((SELECT COUNT(*) FROM spot_instrument_shards) < 500 OR EXISTS (SELECT 1 FROM spot_instrument_shards WHERE canonical_id=?)) " +
      "ON CONFLICT(canonical_id) DO UPDATE SET raw_symbol=excluded.raw_symbol,last_seen_at_ms=excluded.last_seen_at_ms " +
      "RETURNING canonical_id",
    ).bind(row.canonicalId, row.symbol, Date.now(), Date.now(), row.canonicalId).first();
  } catch {
    return json({ error: "spot_shard_registry_unavailable" }, 503);
  }
  if (registered?.canonical_id !== row.canonicalId) {
    return json({ error: "spot_market_data_disabled" }, 503);
  }
  const stub = spotInstrumentHub(env, row.canonicalId);
  if (!stub) return json({ error: "spot_instrument_hub_unavailable" }, 503);
  const headers = new Headers(request.headers);
  headers.set("x-spot-subject", row.subject);
  headers.set("x-spot-canonical-id", row.canonicalId);
  headers.set("x-spot-symbol", row.symbol);
  headers.set("sec-websocket-protocol", "dezzta.spot.v1");
  const target = new URL("https://spot-hub.internal/connect");
  return stub.fetch(new Request(target.toString(), { method: "GET", headers, redirect: "error" }));
}

async function ingestSpot(request, env) {
  const secret = env.SPOT_INGEST_SECRET;
  if (env.BINANCE_SPOT_SOURCE_APPROVED !== "true" ||
      env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED !== "true" ||
      env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED !== "true" ||
      typeof secret !== "string" || secret.length < 32) {
    return json({ error: "spot_ingest_not_configured" }, 503);
  }
  const authorization = request.headers.get("authorization") || "";
  if (!constantTimeEqual(authorization, "Bearer " + secret)) {
    return json({ error: "spot_ingest_authentication_failed" }, 401);
  }
  if (!validDbBinding(env?.DB) || !validDurableObjectNamespace(env?.SPOT_HUB)) {
    return json({ error: "spot_data_plane_unavailable" }, 503);
  }
  let control;
  try { control = await env.DB.prepare("SELECT enabled FROM spot_market_data_control WHERE id=1").first(); }
  catch { return json({ error: "spot_control_unavailable" }, 503); }
  if (control?.enabled !== 1) return json({ error: "spot_market_data_disabled" }, 503);
  const body = await readSmallJson(request, 32_768);
  if (!body || Object.keys(body).sort().join(",") !== "event,identity") {
    return json({ error: "invalid_spot_ingest_body" }, 400);
  }
  const canonicalId = body.identity?.canonicalInstrumentId;
  const stub = spotInstrumentHub(env, canonicalId);
  if (!stub) return json({ error: "invalid_spot_instrument_identity" }, 400);
  return stub.fetch("https://spot-hub.internal/internal/ingest", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
}

async function authenticateOwnerControl(request, env, authenticatedPrincipal = null) {
  // App operations require a verified Firebase identity, not a special owner UID.
  // Provider credentials and approval gates remain server-side and are not exposed
  // through this operational control surface.
  if (authenticatedPrincipal) return { principal: authenticatedPrincipal };
  return authenticateRequest(request, env);
}

async function readAccountFeedControl(db, subject, provider) {
  const row = await db.prepare("SELECT enabled,revision,updated_at_ms AS updatedAtMs FROM account_market_feed_controls WHERE subject_id=? AND provider=?").bind(subject, provider).first();
  return row || { enabled: 0, revision: 0, updatedAtMs: 0 };
}
async function writeAccountFeedControl(db, subject, provider, enabled) {
  return db.prepare("INSERT INTO account_market_feed_controls(subject_id,provider,enabled,revision,updated_at_ms) VALUES(?,?,?,1,?) ON CONFLICT(subject_id,provider) DO UPDATE SET enabled=excluded.enabled,revision=account_market_feed_controls.revision+1,updated_at_ms=excluded.updated_at_ms RETURNING enabled,revision,updated_at_ms AS updatedAtMs").bind(subject, provider, enabled ? 1 : 0, Date.now()).first();
}

async function ownerSpotUpstreamControl(request, env, authenticatedPrincipal = null) {
  if (!validDbBinding(env?.DB) || !validDurableObjectNamespace(env?.SPOT_HUB)) return json({ error: "spot_upstream_control_unavailable" }, 503);
  const auth = await authenticateOwnerControl(request, env, authenticatedPrincipal);
  if (auth.response) return auth.response;
  const subject = auth.principal.subject;
  let master, account;
  try {
    master = await env.DB.prepare("SELECT enabled FROM spot_market_data_control WHERE id=1").first();
    account = await readAccountFeedControl(env.DB, subject, "binance_spot");
  } catch { return json({ error: "spot_upstream_control_state_unavailable" }, 503); }
  if (!master) return json({ error: "spot_control_state_missing" }, 503);
  const canEnable = master.enabled === 1 && env.BINANCE_SPOT_SOURCE_APPROVED === "true" &&
    env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED === "true" && env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED === "true" &&
    parseBinanceSpotAllowlist(env.BINANCE_SPOT_ALLOWED_SYMBOLS).valid;
  if (request.method === "GET") return json({
    status: account.enabled === 1 ? "enabled" : "disabled", enabled: account.enabled === 1,
    canEnable, revision: account.revision, updatedAtMs: account.updatedAtMs,
    scope: "authenticated-user-only", providerGateEnabled: master.enabled === 1,
  });
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = await readSmallJson(request, 2048);
  if (!body || Object.keys(body).join(",") !== "enabled" || typeof body.enabled !== "boolean") return json({ error: "invalid_spot_upstream_control_request" }, 400);
  if (body.enabled && !canEnable) return json({ error: "spot_provider_gate_or_approval_not_ready", enabled: false }, 409);
  let control;
  try { control = await writeAccountFeedControl(env.DB, subject, "binance_spot", body.enabled); }
  catch { return json({ error: "spot_account_control_persistence_failed" }, 503); }
  if (!control || control.enabled !== (body.enabled ? 1 : 0)) return json({ error: "spot_account_control_unconfirmed" }, 503);
  if (!body.enabled) {
    let shards;
    try { shards = await env.DB.prepare("SELECT canonical_id AS canonicalId FROM spot_instrument_shards ORDER BY canonical_id LIMIT 501").all(); }
    catch { return json({ error: "spot_shard_registry_unavailable", enabled: false }, 503); }
    const shardRows = Array.isArray(shards?.results) ? shards.results : [];
    if (shardRows.length > 500) {
      return json({ error: "spot_shard_registry_overflow", enabled: false, revision: control.revision }, 503);
    }
    const rows = shardRows;
    const outcomes = await Promise.all(rows.map(async row => {
      const stub = spotInstrumentHub(env, row.canonicalId);
      if (!stub) return false;
      try {
        const response = await stub.fetch("https://spot-hub.internal/internal/disconnect-subject", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subject }),
        });
        const result = await response.json().catch(() => null);
        return response.ok && result?.confirmed === true;
      } catch { return false; }
    }));
    const legacySpot = env.SPOT_HUB.get(env.SPOT_HUB.idFromName("binance-spot:market-data:v1"));
    try {
      const response = await legacySpot.fetch("https://spot-hub.internal/internal/disconnect-subject", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subject }),
      });
      const result = await response.json().catch(() => null);
      outcomes.push(response.ok && result?.confirmed === true);
    } catch { outcomes.push(false); }
    if (outcomes.some(value => !value)) return json({ error: "spot_account_shutdown_unconfirmed", enabled: false, revision: control.revision }, 503);
  }
  return json({ status: body.enabled ? "enabled" : "disabled", enabled: control.enabled === 1,
    canEnable, revision: control.revision, updatedAtMs: control.updatedAtMs,
    scope: "authenticated-user-only", ...(body.enabled ? {} : { shutdownConfirmed: true }) });
}

function ctraderConfigReady() {
  return { ready: false, retired: true, provider: "ctrader_open_api",
    reason: "provider_retired", missingConfiguration: [] };
}

async function ownerCtraderControl() {
  return json({ error: "provider_retired", provider: "ctrader_open_api", status: "retired" }, 410);
}

async function issueCtraderWebSocketTicket() {
  return json({ error: "provider_retired", provider: "ctrader_open_api", status: "retired" }, 410);
}

async function connectCtraderWebSocket() {
  return json({ error: "provider_retired", provider: "ctrader_open_api", status: "retired" }, 410);
}

function allowedOrigins(env) {
  const configured = typeof env?.CORS_ALLOWED_ORIGINS === "string"
    ? env.CORS_ALLOWED_ORIGINS.split(",").map(value => value.trim()).filter(Boolean)
    : [];
  // Capacitor 7's generated Android wrapper serves the bundled app from this
  // fixed origin. Firebase Bearer authentication remains mandatory for APIs.
  return [...new Set([...configured, "https://localhost"])];
}

function withCors(response, request, env) {
  if (response.status === 101) return response;
  const origin = request.headers.get("Origin");
  if (!origin) return response;
  if (!allowedOrigins(env).includes(origin)) return json({ error: "origin_not_allowed" }, 403);
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept");
  headers.set("Access-Control-Max-Age", "600");
  headers.append("Vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
}


async function confirmProviderShutdowns(handlers) {
  const providers = await Promise.all(handlers.map(async ([provider, run]) => {
    try {
      const response = await run();
      const payload = await response.json().catch(() => null);
      return {
        provider,
        confirmed: response.ok && payload?.enabled === false &&
          (payload?.shutdownConfirmed === true || payload?.confirmed === true),
        status: response.status,
        error: response.ok ? null : payload?.error || "shutdown_unconfirmed",
      };
    } catch {
      return { provider, confirmed: false, status: 503, error: "shutdown_request_failed" };
    }
  }));
  return { confirmed: providers.every(result => result.confirmed), providers };
}

async function stopLegacyCtraderForSubject(env, subject) {
  if (!validDurableObjectNamespace(env?.CTRADER_HUB)) {
    return json({ enabled: false, shutdownConfirmed: false, error: "legacy_shutdown_binding_missing" }, 503);
  }
  try {
    const control = await writeAccountFeedControl(env.DB, subject, "ctrader_open_api", false);
    if (!control || control.enabled !== 0) {
      return json({ enabled: false, shutdownConfirmed: false, error: "legacy_account_control_unconfirmed" }, 503);
    }
    const stub = env.CTRADER_HUB.get(env.CTRADER_HUB.idFromName("ctrader:user:" + subject));
    const response = await stub.fetch("https://ctrader-hub.internal/internal/stop", { method: "POST" });
    const result = await response.json().catch(() => null);
    const confirmed = response.ok && result?.confirmed === true && result?.retired === true;
    return json({
      enabled: false,
      shutdownConfirmed: confirmed,
      legacyShutdownOnly: true,
    }, confirmed ? 200 : 503);
  } catch {
    return json({ enabled: false, shutdownConfirmed: false, error: "legacy_shutdown_unconfirmed" }, 503);
  }
}

async function disconnectQuoteHubSubject(env, subject, mode) {
  if (!validDurableObjectNamespace(env?.QUOTE_HUB)) {
    return json({ enabled: false, shutdownConfirmed: false, error: "quote_hub_binding_missing" }, 503);
  }
  try {
    const stub = env.QUOTE_HUB.get(env.QUOTE_HUB.idFromName("biquote:indicative:global"));
    const response = await stub.fetch("https://quote-hub.internal/internal/disconnect-subject", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subject, mode }),
    });
    const result = await response.json().catch(() => null);
    const confirmed = response.ok && result?.shutdownConfirmed === true;
    return json({ enabled: false, shutdownConfirmed: confirmed }, confirmed ? 200 : 503);
  } catch {
    return json({ enabled: false, shutdownConfirmed: false, error: "quote_hub_disconnect_unconfirmed" }, 503);
  }
}

async function stopBiquoteForSubject(env, subject) {
  try {
    const control = await writeAccountFeedControl(env.DB, subject, "biquote", false);
    if (!control || control.enabled !== 0) return json({ enabled: false, shutdownConfirmed: false }, 503);
    await env.DB.prepare(
      "DELETE FROM websocket_tickets WHERE subject_id = ? AND purpose = 'biquote-quote' AND consumed_at_ms IS NULL",
    ).bind(subject).run();
  } catch { return json({ enabled: false, shutdownConfirmed: false }, 503); }
  return disconnectQuoteHubSubject(env, subject, "quotes");
}

async function disableMpoFaeAccountFeed(env, subject, providers) {
  const controlResults = await Promise.all(providers.map(async provider => {
    try {
      const control = await writeAccountFeedControl(env.DB, subject, provider, false);
      return Boolean(control && control.enabled === 0);
    } catch { return false; }
  }));
  const controlPersistenceConfirmed = controlResults.every(Boolean);
  // A failed D1 write must never prevent a best-effort close of the live sockets.
  let transportShutdownConfirmed = false;
  try {
    const shutdownResponse = await disconnectQuoteHubSubject(env, subject, "mpofae");
    const shutdownPayload = await shutdownResponse.json().catch(() => null);
    transportShutdownConfirmed = shutdownResponse.ok && shutdownPayload?.shutdownConfirmed === true;
  } catch {
    transportShutdownConfirmed = false;
  }
  const confirmed = controlPersistenceConfirmed && transportShutdownConfirmed;
  return json({
    enabled: false,
    shutdownConfirmed: confirmed,
    controlPersistenceConfirmed,
    transportShutdownConfirmed,
  }, confirmed ? 200 : 503);
}

async function stopMpoFaeForSubject(env, subject) {
  return disableMpoFaeAccountFeed(env, subject, ["lighter", "strike_finance", "alcor_exchange", "hibachi"]);
}

function providerRightsApproved(env, provider) {
  if (provider === "lighter") return env.LIGHTER_SOURCE_APPROVED === "true" &&
    env.LIGHTER_PROVIDER_TERMS_VERIFIED === "true" && env.LIGHTER_ZERO_COST_BILLING_VERIFIED === "true";
  if (provider === "strike_finance") return env.STRIKE_SOURCE_APPROVED === "true" &&
    env.STRIKE_PROVIDER_TERMS_VERIFIED === "true" && env.STRIKE_ZERO_COST_BILLING_VERIFIED === "true";
  if (provider === "alcor_exchange") return env.ALCOR_SOURCE_APPROVED === "true" &&
    env.ALCOR_PROVIDER_TERMS_VERIFIED === "true" && env.ALCOR_ZERO_COST_BILLING_VERIFIED === "true";
  if (provider === "hibachi") return env.HIBACHI_SOURCE_APPROVED === "true" &&
    env.HIBACHI_PROVIDER_TERMS_VERIFIED === "true" && env.HIBACHI_ZERO_COST_BILLING_VERIFIED === "true";
  return false;
}

async function ownerMarketFeedControl(request, env) {
  const authentication = await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = await readSmallJson(request, 1024);
  const allowed = ["binance_spot", "binance_perpetual", "biquote", "mpofae", "lighter", "strike_finance", "alcor_exchange", "hibachi"];
  if (!body || Object.keys(body).sort().join(",") !== "enabled,provider" ||
      typeof body.provider !== "string" || !allowed.includes(body.provider) ||
      typeof body.enabled !== "boolean") {
    return json({ error: "invalid_market_feed_control_request" }, 400);
  }
  const subject = authentication.principal.subject;
  const provider = body.provider;
  if (!body.enabled) {
    if (provider === "binance_spot") {
      return ownerSpotUpstreamControl(new Request(request.url, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      }), env, authentication.principal);
    }
    if (provider === "biquote") return stopBiquoteForSubject(env, subject);
    if (provider === "mpofae") return stopMpoFaeForSubject(env, subject);
    if (["lighter", "strike_finance", "alcor_exchange", "hibachi"].includes(provider)) {
      return disableMpoFaeAccountFeed(env, subject, [provider]);
    }
    if (!validDbBinding(env?.DB)) return json({ error: "market_feed_control_unavailable" }, 503);
    return json({ enabled: false, shutdownConfirmed: false, error: "provider_adapter_unavailable" }, 409);
  }

  if (!validDbBinding(env?.DB)) return json({ error: "market_feed_control_unavailable" }, 503);
  if (provider === "binance_spot") {
    return ownerSpotUpstreamControl(new Request(request.url, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    }), env, authentication.principal);
  }
  if (provider === "binance_perpetual") {
    return json({ enabled: false, error: "provider_adapter_unavailable" }, 409);
  }
  if (provider === "biquote") {
    if (!getBiquoteProviderGate(env).approved) return json({ enabled: false, error: "provider_gate_blocked" }, 409);
    const server = await env.DB.prepare("SELECT enabled FROM websocket_server_control WHERE id=1").first();
    if (server?.enabled !== 1) return json({ enabled: false, error: "global_websocket_server_off" }, 409);
  } else if (provider === "mpofae") {
    return json({ enabled: false, error: "provider_group_enable_not_supported" }, 409);
  } else {
    const global = await env.DB.prepare("SELECT enabled FROM mpofae_market_data_control WHERE id=1").first();
    if (global?.enabled !== 1) return json({ enabled: false, error: "mpofae_global_control_off" }, 409);
    if (!providerRightsApproved(env, provider)) {
      return json({ enabled: false, provider, error: "provider_rights_or_zero_cost_gate_blocked" }, 409);
    }
  }
  try {
    const control = await writeAccountFeedControl(env.DB, subject, provider, true);
    if (!control || control.enabled !== 1) return json({ enabled: false, error: "account_feed_enable_unconfirmed" }, 503);
    return json({ provider, enabled: true, scope: "authenticated-user-only", accountFeedEnabled: true });
  } catch {
    return json({ enabled: false, error: "account_feed_enable_unconfirmed" }, 503);
  }
}

async function ownerMarketFeedsOff(request, env) {
  const authentication = await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;
  if (!validDurableObjectNamespace(env?.QUOTE_HUB)) return json({ error: "market_feed_shutdown_unavailable" }, 503);
  const internalRequest = () => new Request(request.url, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled: false }),
  });
  const subject = authentication.principal.subject;
  const handlers = [
    ["binanceSpot", () => ownerSpotUpstreamControl(internalRequest(), env, authentication.principal)],
    ["biquote", () => stopBiquoteForSubject(env, subject)],
    ["mpofae", () => stopMpoFaeForSubject(env, subject)],
    ["ctrader", () => stopLegacyCtraderForSubject(env, subject)],
  ];
  const shutdown = await confirmProviderShutdowns(handlers);
  return json({
    status: shutdown.confirmed ? "stopped" : "partial_failure",
    enabled: false, confirmed: shutdown.confirmed, scope: "authenticated-user-only",
    providers: shutdown.providers,
  }, shutdown.confirmed ? 200 : 503);
}

async function ownerServerControl(request, env, authenticatedPrincipal = null) {
  if (!validDbBinding(env?.DB) || !validDurableObjectNamespace(env?.QUOTE_HUB)) return json({ error: "websocket_server_control_unavailable" }, 503);
  const authentication = authenticatedPrincipal ? { principal: authenticatedPrincipal } : await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;
  if (typeof env.WEBSOCKET_OWNER_UID !== "string" || authentication.principal.subject !== env.WEBSOCKET_OWNER_UID) {
    return json({ error: "owner_access_required" }, 403);
  }
  if (request.method === "GET") {
    const row = await env.DB.prepare("SELECT enabled,revision,updated_at_ms AS updatedAtMs FROM websocket_server_control WHERE id=1").first();
    if (!row) return json({ error: "websocket_server_control_state_missing" }, 503);
    return json({ schema_version: 1, enabled: row.enabled === 1, revision: row.revision,
      updatedAtMs: row.updatedAtMs, scope: "administrator-global-override" });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = await readSmallJson(request, 1024);
  if (!body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean") return json({ error: "invalid_websocket_server_control_request" }, 400);
  if (body.enabled && !getBiquoteProviderGate(env).approved) return json({ error: "quote_source_not_approved" }, 409);
  const row = await env.DB.prepare(
    "UPDATE websocket_server_control SET enabled=?,revision=revision+1,updated_at_ms=?,updated_by=? WHERE id=1 RETURNING enabled,revision,updated_at_ms AS updatedAtMs",
  ).bind(body.enabled ? 1 : 0, Date.now(), authentication.principal.subject).first();
  if (!row) return json({ error: "websocket_server_control_state_missing" }, 503);
  if (!body.enabled) {
    try {
      const stub = env.QUOTE_HUB.get(env.QUOTE_HUB.idFromName("biquote:indicative:global"));
      const response = await stub.fetch("https://quote-hub.internal/internal/stop", { method: "POST" });
      const result = await response.json().catch(() => null);
      const confirmed = response.ok && result?.stopped === true && result?.downstreamCloseFailures === 0 &&
        result?.upstreamCloseFailed !== true && result?.leaseCleanup?.confirmed === true;
      if (!confirmed) return json({ error: "websocket_server_disabled_stop_unconfirmed" }, 503);
    } catch { return json({ error: "websocket_server_disabled_stop_unconfirmed" }, 503); }
  }
  return json({ schema_version: 1, enabled: row.enabled === 1, revision: row.revision,
    updatedAtMs: row.updatedAtMs, scope: "administrator-global-override" });
}

async function adminGlobalMarketFeedControl(request, env) {
  if (!validDbBinding(env?.DB) || !validDurableObjectNamespace(env?.SPOT_HUB) ||
      !validDurableObjectNamespace(env?.CTRADER_HUB) || !validDurableObjectNamespace(env?.QUOTE_HUB) ||
      !validDurableObjectNamespace(env?.OHLCV_HUB)) return json({ error: "admin_global_feed_control_unavailable" }, 503);
  const auth = await authenticateRequest(request, env);
  if (auth.response) return auth.response;
  if (typeof env.WEBSOCKET_OWNER_UID !== "string" || auth.principal.subject !== env.WEBSOCKET_OWNER_UID) {
    return json({ error: "admin_owner_required" }, 403);
  }
  if (request.method === "GET") {
    const [websocket, ohlcv, spot, mpofae] = await Promise.all([
      env.DB.prepare("SELECT enabled FROM websocket_server_control WHERE id=1").first(),
      env.DB.prepare("SELECT enabled FROM ohlcv_server_control WHERE id=1").first(),
      env.DB.prepare("SELECT enabled FROM spot_market_data_control WHERE id=1").first(),
      env.DB.prepare("SELECT enabled FROM mpofae_market_data_control WHERE id=1").first(),
    ]);
    const providers = { websocket: websocket?.enabled === 1, ohlcv: ohlcv?.enabled === 1,
      binanceSpot: spot?.enabled === 1, mpofae: mpofae?.enabled === 1, ctrader: false };
    return json({ scope: "administrator-global-override",
      enabled: providers.websocket && providers.ohlcv && providers.binanceSpot && providers.mpofae,
      providers, retiredProviders: ["ctrader"] });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = await readSmallJson(request, 1024);
  if (!body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean") return json({ error: "invalid_admin_global_feed_request" }, 400);
  const internalRequest = () => new Request(request.url, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: body.enabled }),
  });
  if (body.enabled) {
    const [websocketResponse, ohlcvResponse] = await Promise.all([
      ownerServerControl(internalRequest(), env, auth.principal),
      ownerOhlcvControl(internalRequest(), env, auth.principal),
    ]);
    if (!websocketResponse.ok || !ohlcvResponse.ok) {
      const [websocketDetail, ohlcvDetail] = await Promise.all([
        websocketResponse.json().catch(() => null), ohlcvResponse.json().catch(() => null),
      ]);
      return json({ error: "admin_global_provider_enable_not_ready", websocket: websocketDetail, ohlcv: ohlcvDetail }, 409);
    }
    const now = Date.now();
    try {
      await env.DB.batch([
        env.DB.prepare("UPDATE spot_market_data_control SET enabled=1,revision=revision+1,updated_at_ms=?,updated_by=? WHERE id=1").bind(now, auth.principal.subject),
        env.DB.prepare("UPDATE mpofae_market_data_control SET enabled=1,revision=revision+1,updated_at_ms=?,updated_by=? WHERE id=1").bind(now, auth.principal.subject),
      ]);
    } catch { return json({ error: "admin_global_feed_state_persistence_failed" }, 503); }
    return json({ enabled: true, scope: "administrator-global-override", accountFeedsRemainOff: true });
  }
  const now = Date.now();
  try {
    await env.DB.batch([
      env.DB.prepare("UPDATE spot_market_data_control SET enabled=0,revision=revision+1,updated_at_ms=?,updated_by=? WHERE id=1").bind(now, auth.principal.subject),
      env.DB.prepare("UPDATE mpofae_market_data_control SET enabled=0,revision=revision+1,updated_at_ms=?,updated_by=? WHERE id=1").bind(now, auth.principal.subject),
      env.DB.prepare("UPDATE ctrader_market_data_control SET enabled=0,revision=revision+1,updated_at_ms=?,updated_by=? WHERE id=1").bind(now, auth.principal.subject),
      env.DB.prepare("UPDATE account_market_feed_controls SET enabled=0,revision=revision+1,updated_at_ms=? WHERE enabled=1").bind(now),
    ]);
  } catch { return json({ error: "admin_global_feed_state_persistence_failed" }, 503); }
  let shards, users;
  try {
    [shards, users] = await Promise.all([
      env.DB.prepare("SELECT canonical_id AS canonicalId FROM spot_instrument_shards ORDER BY canonical_id LIMIT 501").all(),
      env.DB.prepare("SELECT subject_id AS subject FROM account_market_feed_controls WHERE provider='ctrader_open_api' ORDER BY subject_id LIMIT 501").all(),
    ]);
  } catch { return json({ error: "admin_global_feed_registry_unavailable", enabled: false }, 503); }
  const shardRows = Array.isArray(shards?.results) ? shards.results : [];
  const userRows = Array.isArray(users?.results) ? users.results : [];
  if (shardRows.length > 500 || userRows.length > 500) return json({ error: "admin_global_feed_registry_overflow", enabled: false }, 503);
  const [websocketResponse, ohlcvResponse] = await Promise.all([
    ownerServerControl(internalRequest(), env, auth.principal),
    ownerOhlcvControl(internalRequest(), env, auth.principal),
  ]);
  const outcomes = await Promise.all([
    ...shardRows.map(async row => {
      const stub = spotInstrumentHub(env, row.canonicalId);
      if (!stub) return false;
      try {
        const response = await stub.fetch("https://spot-hub.internal/internal/stop-all", { method: "POST" });
        const result = await response.json().catch(() => null);
        return response.ok && result?.confirmed === true && result?.upstreamCloseConfirmed === true && result?.downstreamCloseFailures === 0;
      } catch { return false; }
    }),
    ...userRows.map(async row => {
      const stub = env.CTRADER_HUB.get(env.CTRADER_HUB.idFromName("ctrader:user:" + row.subject));
      try {
        const response = await stub.fetch("https://ctrader-hub.internal/internal/stop", { method: "POST" });
        const result = await response.json().catch(() => null);
        return response.ok && result?.confirmed === true;
      } catch { return false; }
    }),
  ]);
  const legacyStops = await Promise.all([
    (async () => {
      try {
        const stub = env.SPOT_HUB.get(env.SPOT_HUB.idFromName("binance-spot:market-data:v1"));
        const response = await stub.fetch("https://spot-hub.internal/internal/stop-all", { method: "POST" });
        const result = await response.json().catch(() => null);
        return response.ok && result?.confirmed === true && result?.upstreamCloseConfirmed === true && result?.downstreamCloseFailures === 0;
      } catch { return false; }
    })(),
    (async () => {
      try {
        const stub = env.CTRADER_HUB.get(env.CTRADER_HUB.idFromName("ctrader:market-data:global:v1"));
        const response = await stub.fetch("https://ctrader-hub.internal/internal/stop", { method: "POST" });
        const result = await response.json().catch(() => null);
        return response.ok && result?.confirmed === true;
      } catch { return false; }
    })(),
  ]);
  const spotShardOutcomes = outcomes.slice(0, shardRows.length);
  const legacyCtraderAccountOutcomes = outcomes.slice(shardRows.length);
  const shutdowns = {
    websocket: websocketResponse.ok,
    ohlcv: ohlcvResponse.ok,
    binanceSpot: legacyStops[0] === true && spotShardOutcomes.every(Boolean),
    legacyCtrader: legacyStops[1] === true && legacyCtraderAccountOutcomes.every(Boolean),
  };
  const confirmed = Object.values(shutdowns).every(Boolean);
  return json({ enabled: false, scope: "administrator-global-override", confirmed, shutdowns,
    stoppedSpotShards: shardRows.length, stoppedCtraderAccounts: userRows.length,
    websocketOffConfirmed: websocketResponse.ok, ohlcvOffConfirmed: ohlcvResponse.ok }, confirmed ? 200 : 503);
}

async function getProviderHealth(env) {
  if (!validDbBinding(env?.DB)) return json({ error: "provider_health_unavailable" }, 503);
  try {
    const [catalogs, mappings, mpofaeGlobal, websocketControl, spotControl, biquoteMappings, spotMappings] = await Promise.all([
      env.DB.prepare("SELECT provider,dataset,sync_state,item_count,last_error_code FROM provider_catalog_sync_state WHERE provider IN ('lighter','strike_finance','alcor_exchange','hibachi') ORDER BY provider").all(),
      env.DB.prepare("SELECT provider,COUNT(*) AS mapping_count FROM provider_instrument_mappings WHERE status='active' AND (valid_to_ns IS NULL OR valid_to_ns > ?) GROUP BY provider").bind(String(Date.now() * 1_000_000)).all(),
      env.DB.prepare("SELECT enabled FROM mpofae_market_data_control WHERE id=1").first(),
      env.DB.prepare("SELECT enabled FROM websocket_server_control WHERE id=1").first(),
      env.DB.prepare("SELECT enabled FROM spot_market_data_control WHERE id=1").first(),
      env.DB.prepare("SELECT COUNT(*) AS mapping_count FROM provider_symbol_mappings WHERE provider='biquote' AND dataset='INDICATIVE'").first(),
      env.DB.prepare("SELECT COUNT(*) AS mapping_count FROM spot_provider_mappings WHERE market_type='spot'").first(),
    ]);
    const catalogByProvider = new Map((catalogs.results || []).map(row => [row.provider, row]));
    const mappingByProvider = new Map((mappings.results || []).map(row => [row.provider, row.mapping_count]));
    const newProvider = (provider, label, marketScope, dataTypes) => {
      const catalog = catalogByProvider.get(provider);
      const mappingCount = Number(mappingByProvider.get(provider) || 0);
      const rightsApproved = providerRightsApproved(env, provider);
      const ready = rightsApproved && catalog?.sync_state === "ready" &&
        Number(catalog.item_count) > 0 && mappingCount > 0;
      const reason = !rightsApproved ? "rights_verification_required" :
        !catalog || catalog.sync_state !== "ready" ? (catalog?.last_error_code || "catalogue_not_ready") :
        mappingCount < 1 ? "instrument_mapping_unavailable" : null;
      return {
        id: provider, label, status: ready ? "ready" : rightsApproved ? "pending" : "blocked",
        reason, marketScope, dataTypes, venueIdentityPreserved: true,
        rightsApproved, catalogState: catalog?.sync_state || "missing",
        catalogItemCount: Number(catalog?.item_count || 0), activeMappingCount: mappingCount,
        wssEventVerified: false, workerIntegrated: true, androidE2EVerified: false,
      };
    };
    const biquoteCount = Number(biquoteMappings?.mapping_count || 0);
    const spotCount = Number(spotMappings?.mapping_count || 0);
    const binanceSpotReady = env.BINANCE_SPOT_SOURCE_APPROVED === "true" &&
      env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED === "true" &&
      env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED === "true" && spotCount > 0;
    const biquoteGate = getBiquoteProviderGate(env);
    const biquoteReady = biquoteGate.approved && biquoteCount > 0;
    return json({
      schemaVersion: 1,
      globalControls: {
        mpofaeEnabled: mpofaeGlobal?.enabled === 1,
        biquoteWebSocketServerEnabled: websocketControl?.enabled === 1,
        binanceSpotEnabled: spotControl?.enabled === 1,
      },
      providers: [
        {
          id: "binance",
          label: "Binance",
          status: binanceSpotReady ? "partial" : "blocked",
          reason: binanceSpotReady ? null : "source_terms_or_mapping_not_ready",
          datasets: {
            spot: {
              status: binanceSpotReady ? "ready" : "pending",
              marketScope: "crypto_spot",
              dataTypes: ["L2", "executed_trades"],
              activeMappingCount: spotCount,
              workerIntegrated: true,
              wssEventVerified: false,
              androidE2EVerified: false,
            },
            perpetual: {
              status: "not_integrated",
              marketScope: "crypto_perpetual",
              dataTypes: [],
              workerIntegrated: false,
              wssEventVerified: false,
              androidE2EVerified: false,
            },
          },
          venueIdentityPreserved: true,
        },
        {
          id: "biquote",
          label: "BiQuote",
          status: biquoteReady ? "partial" : "blocked",
          reason: biquoteReady ? null : "source_approval_or_mapping_not_ready",
          marketScope: "FX/metals/energy/indices/equities reference quotes per catalogue",
          dataTypes: ["L1_bid_ask", "spread", "mid_reference"],
          activeMappingCount: biquoteCount,
          executedTrades: false,
          mbo: false,
          workerIntegrated: true,
          wssEventVerified: false,
          androidE2EVerified: false,
          sourceApproved: biquoteGate.sourceApproved,
          sourceApprovalReason: biquoteGate.sourceApprovalReason,
          providerTermsVerified: biquoteGate.providerTermsVerified,
          zeroCostBillingVerified: biquoteGate.zeroCostBillingVerified,
          venueIdentityPreserved: true,
        },
        newProvider("lighter", "Lighter", "perpetual_contracts", ["L2", "trades"]),
        newProvider("strike_finance", "Strike Finance", "perpetual_contracts", ["MBO/L3"]),
        newProvider("alcor_exchange", "Alcor Exchange", "Telos DEX spot", ["MBO/L3"]),
        newProvider("hibachi", "Hibachi", "perpetual_contracts", ["L2", "trades"]),
      ],
      legacyProviders: { ctrader: "retired" },
    });
  } catch {
    return json({ error: "provider_health_read_failed" }, 503);
  }
}

async function handleRequest(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  const url = new URL(request.url);
  if (url.pathname === "/health" && request.method === "GET") {
    // Liveness is independent from data-plane readiness; /ready owns that contract.
    return json({ status: "ok", service: SERVICE, build: BUILD,
      backend: "cloudflare-workers" });
  }
  if (url.pathname === "/v1/public/auth/config" && request.method === "GET") {
    const projectId = env?.FIREBASE_PROJECT_ID;
    const apiKey = env?.FIREBASE_WEB_API_KEY;
    const appId = env?.FIREBASE_APP_ID;
    if (typeof projectId !== "string" || !/^[a-z0-9-]{3,64}$/.test(projectId) ||
        typeof apiKey !== "string" || apiKey.length < 20 || apiKey.length > 256 ||
        typeof appId !== "string" || appId.length < 8 || appId.length > 160 ||
        /\s/.test(appId)) {
      return json({ error: "firebase_client_config_not_configured" }, 503);
    }
    return json({ apiKey, authDomain: projectId + ".firebaseapp.com", projectId, appId });
  }
  if (url.pathname === "/ready" && request.method === "GET") {
    if (!validDbBinding(env?.DB)) return json({ status: "not_ready", reason: "d1_binding_missing" }, 503);
    if (!validDurableObjectNamespace(env?.QUOTE_HUB) ||
        !validDurableObjectNamespace(env?.OHLCV_HUB) ||
        !validDurableObjectNamespace(env?.SPOT_HUB)) {
      return json({ status: "not_ready", reason: "durable_object_binding_missing" }, 503);
    }
    try {
      const schema = await checkSchema(env.DB);
      if (!schema.ready) return json({
        status: "not_ready",
        reason: "d1_schema_incomplete",
        tables: schema.tables,
        missingTables: schema.missingTables,
        missingColumns: schema.missingColumns,
      }, 503);
      const authConfigured = typeof env.FIREBASE_PROJECT_ID === "string" &&
        env.FIREBASE_PROJECT_ID.trim().length > 0 &&
        typeof env.FIREBASE_WEB_API_KEY === "string" &&
        env.FIREBASE_WEB_API_KEY.trim().length >= 20;
      const ownerConfigured = typeof env.WEBSOCKET_OWNER_UID === "string" &&
        env.WEBSOCKET_OWNER_UID.trim().length > 0;
      const corsConfigured = allowedOrigins(env).length > 0;
      if (!authConfigured) return json({ status: "not_ready", reason: "firebase_verifier_not_configured" }, 503);
      if (!ownerConfigured) return json({ status: "not_ready", reason: "owner_control_not_configured" }, 503);
      if (!corsConfigured) return json({ status: "not_ready", reason: "cors_origin_not_configured" }, 503);
      const d1MigrationState = await env.DB.prepare(
        "SELECT COUNT(*) AS appliedCount, MAX(id) AS latestId FROM d1_migrations",
      ).first();
      if (!Number.isSafeInteger(d1MigrationState?.appliedCount) ||
          !Number.isSafeInteger(d1MigrationState?.latestId)) {
        return json({ status: "not_ready", reason: "d1_migration_ledger_unavailable" }, 503);
      }
      const websocketControl = await env.DB.prepare("SELECT enabled FROM websocket_server_control WHERE id=1").first();
      const ohlcvControl = await env.DB.prepare("SELECT enabled FROM ohlcv_server_control WHERE id=1").first();
      const spotControl = await env.DB.prepare("SELECT enabled FROM spot_market_data_control WHERE id=1").first();
      const spotIngestEnabled = spotControl?.enabled === 1;
      const spotSourceApproved = env.BINANCE_SPOT_SOURCE_APPROVED === "true";
      const spotProviderTermsVerified = env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED === "true";
      const spotZeroCostBillingVerified = env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED === "true";
      const spotReady = spotIngestEnabled && spotSourceApproved &&
        spotProviderTermsVerified && spotZeroCostBillingVerified;
      const spotBlockReason = !spotSourceApproved ? "source_not_approved" :
        !spotProviderTermsVerified ? "provider_terms_not_verified" :
        !spotZeroCostBillingVerified ? "zero_cost_billing_not_verified" :
        !spotIngestEnabled ? "market_data_disabled" : null;
      // cTrader is retired. Its legacy tables and DO class are retained only
      // for migration/shutdown compatibility, not for readiness or Stage 1.
      return json({ status: "ready", service: SERVICE, storage: "d1", schema: "native-v2",
        d1Migrations: { appliedCount: d1MigrationState.appliedCount, latestId: d1MigrationState.latestId },
        firebaseVerifierConfigured: true, ownerControlConfigured: true,
        websocket: "durable-object", websocketServerEnabled: websocketControl?.enabled === 1,
        biquoteSourceApproved: getBiquoteProviderGate(env).sourceApproved,
        biquoteProviderTermsVerified: getBiquoteProviderGate(env).providerTermsVerified,
        biquoteZeroCostBillingVerified: getBiquoteProviderGate(env).zeroCostBillingVerified,
        spot: { status: spotReady ? "ready" : "blocked", reason: spotBlockReason,
          ingestEnabled: spotIngestEnabled, sourceApproved: spotSourceApproved,
          providerTermsVerified: spotProviderTermsVerified,
          zeroCostBillingVerified: spotZeroCostBillingVerified },
        legacyProviders: { ctrader: "retired" },
         ohlcv: { serverEnabled: ohlcvControl?.enabled === 1,
          sourceApproved: env.OHLCV_SOURCE_APPROVED === "true",
          providerTermsVerified: env.OHLCV_PROVIDER_TERMS_VERIFIED === "true" } });
    } catch {
      return json({ status: "not_ready", reason: "d1_unavailable" }, 503);
    }
  }
  if (url.pathname === "/v1/providers/health" && request.method === "GET") return getProviderHealth(env);
  if (url.pathname === "/v1/instruments" && request.method === "GET") return getInstrumentDefinitionsStatus(request);
  if (url.pathname === "/v1/ohlcv" && request.method === "GET") return getOhlcvSnapshot(request, env);
  if (url.pathname === "/v1/biquote/instruments" && request.method === "GET") {
    return listAuthorizedBiquoteInstruments(request, env);
  }
  if (url.pathname === "/v1/public/spot/instruments" && request.method === "GET") return listPublicSpotInstruments(env);
  if (url.pathname === "/v1/spot/instruments" && request.method === "GET") return listAuthorizedSpotInstruments(request, env);
  if (url.pathname === "/v1/internal/spot/catalog/sync" && request.method === "POST") {
    return syncBinanceSpotCatalogFromGitHub(request, env);
  }
  if (url.pathname === "/v1/owner/spot/catalog/sync" && request.method === "POST") {
    // Accept the tightly pinned GitHub Actions OIDC principal for unattended
    // catalogue bootstrap, while preserving Firebase owner auth for the app.
    const authorization = request.headers.get("authorization") || "";
    if (request.body !== null && /^Bearer [A-Za-z0-9._-]{100,8192}$/.test(authorization)) {
      const githubResponse = await syncBinanceSpotCatalogFromGitHub(request.clone(), env);
      if (githubResponse.status !== 401) return githubResponse;
    }
    return syncBinanceSpotCatalog(request, env);
  }
  if (url.pathname === "/v1/auth/spot-websocket-ticket" && request.method === "POST") return issueSpotWebSocketTicket(request, env);
  if (url.pathname === "/v1/auth/mpofae-websocket-ticket" && request.method === "POST") return issueMpoFaeWebSocketTicket(request, env);
  if (url.pathname === "/ws/mpofae-market-data") return connectMpoFaeWebSocket(request, env);
  if (url.pathname === "/v1/auth/websocket-ticket" && request.method === "POST") {
    const body = await readSmallJson(request.clone(), 4096);
    if (body?.purpose === "biquote-quote") return issueBiquoteTicket(request, env);
    return issueOhlcvTicket(request, env);
  }
  if (url.pathname === "/v1/owner/market-feeds/off" && request.method === "POST") {
    return ownerMarketFeedsOff(request, env);
  }
  if (url.pathname === "/v1/owner/market-feeds/control" && request.method === "POST") {
    return ownerMarketFeedControl(request, env);
  }
  if (url.pathname === "/v1/admin/market-feeds/global" &&
      (request.method === "GET" || request.method === "POST")) {
    return adminGlobalMarketFeedControl(request, env);
  }
  if (url.pathname === "/v1/owner/ohlcv/server" && (request.method === "GET" || request.method === "POST")) {
    return ownerOhlcvControl(request, env);
  }
  if (url.pathname === "/internal/ohlcv/ingest" && request.method === "POST") return ingestOhlcv(request, env);
  if (url.pathname === "/internal/spot/ingest" && request.method === "POST") return ingestSpot(request, env);
  if (url.pathname === "/v1/owner/spot/upstream" &&
      (request.method === "GET" || request.method === "POST")) {
    return ownerSpotUpstreamControl(request, env);
  }
  if (url.pathname === "/v1/owner/ctrader/server" &&
      (request.method === "GET" || request.method === "POST")) {
    return ownerCtraderControl(request, env);
  }
  if (url.pathname === "/v1/auth/ctrader-websocket-ticket" && request.method === "POST") {
    return issueCtraderWebSocketTicket(request, env);
  }
  if (url.pathname === "/ws/ctrader-market-data") return connectCtraderWebSocket(request, env);
  if (url.pathname === "/v1/owner/websocket/server" &&
      (request.method === "GET" || request.method === "POST")) {
    return ownerServerControl(request, env);
  }

  if (url.pathname === "/ws/spot-market-data") return connectSpotWebSocket(request, env);
  if (url.pathname === "/ws/market-data") {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "websocket_upgrade_required" }, 426);
    const wsQueryKeys = [...url.searchParams.keys()];
    if (new Set(wsQueryKeys).size !== wsQueryKeys.length || wsQueryKeys.some(key => key !== "seriesKey") ||
        (url.searchParams.has("seriesKey") && !/^[A-Za-z0-9._:-]{1,128}$/.test(url.searchParams.get("seriesKey") || ""))) {
      return json({ error: "invalid_ohlcv_query" }, 400);
    }
    const origin = request.headers.get("Origin");
    if (origin && !allowedOrigins(env).includes(origin)) return json({ error: "origin_not_allowed" }, 403);
    if (!validDurableObjectNamespace(env?.OHLCV_HUB) || !validDbBinding(env?.DB)) {
      return json({ error: "ohlcv_data_plane_unavailable" }, 503);
    }
    const control = await env.DB.prepare("SELECT enabled FROM ohlcv_server_control WHERE id=1").first();
    if (control?.enabled !== 1) return json({ error: "ohlcv_server_disabled" }, 503);
    const stub = env.OHLCV_HUB.get(env.OHLCV_HUB.idFromName("ohlcv:global:v1"));
    return stub.fetch(new Request("https://ohlcv-hub.internal/connect", request));
  }
  if (url.pathname === "/ws/biquote-quotes") {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "websocket_upgrade_required" }, 426);
    }
    const canonicalId = url.searchParams.get("canonicalInstrumentId");
    if (typeof canonicalId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(canonicalId) ||
        [...url.searchParams.keys()].some(key => key !== "canonicalInstrumentId")) {
      return json({ error: "canonical_instrument_required" }, 400);
    }
    const origin = request.headers.get("Origin");
    if (origin && !allowedOrigins(env).includes(origin)) return json({ error: "origin_not_allowed" }, 403);
    if (!validDurableObjectNamespace(env?.QUOTE_HUB)) return json({ error: "quote_hub_unavailable" }, 503);
    const stub = env.QUOTE_HUB.get(env.QUOTE_HUB.idFromName("biquote:indicative:global"));
    const target = new URL("https://quote-hub.internal/connect");
    target.searchParams.set("canonicalInstrumentId", canonicalId);
    return stub.fetch(new Request(target.toString(), request));
  }
  return json({ error: "not_found" }, 404);
}

async function recordScheduledBinanceCatalogFailure(db, failureCode, failureDetail = null) {
  if (!validDbBinding(db)) return false;
  const attemptedAtMs = Date.now();
  const safeDetail = typeof failureDetail === "string" ? failureDetail.slice(0, 2048) : null;
  try {
    const recorded = await db.prepare(
      "UPDATE provider_catalog_sync_state SET sync_state=CASE WHEN item_count>0 AND last_success_at_ms IS NOT NULL THEN 'ready' ELSE 'pending' END," +
      "last_attempt_at_ms=?,last_error_code=?,last_error_detail=?,updated_at_ms=? " +
      "WHERE provider='binance_spot' AND dataset='SPOT'",
    ).bind(attemptedAtMs, failureCode, safeDetail, attemptedAtMs).run();
    if (recorded?.success === false || recorded?.meta?.changes !== 1) {
      console.error("binance_spot_catalog_failure_state_unconfirmed", failureCode);
      return false;
    }
    return true;
  } catch {
    console.error("binance_spot_catalog_failure_state_write_failed", failureCode);
    return false;
  }
}

export default {
  async scheduled(controller, env, ctx) {
    const task = (async () => {
      if (!validDbBinding(env?.DB)) {
        console.error("binance_spot_catalog_schedule_not_configured");
        return;
      }
      if (typeof env.WEBSOCKET_OWNER_UID !== "string" ||
          !env.WEBSOCKET_OWNER_UID.trim()) {
        await recordScheduledBinanceCatalogFailure(env.DB, "owner_control_not_configured");
        console.error("binance_spot_catalog_schedule_not_configured");
        return;
      }
      let response;
      try {
        response = await syncBinanceSpotCatalog(
          new Request("https://native-backend.internal/v1/owner/spot/catalog/sync", { method: "POST" }),
          env,
          fetch,
          Date.now(),
          { subject: env.WEBSOCKET_OWNER_UID },
        );
      } catch {
        // An unexpected post-fetch/runtime exception must not leave a stale
        // "ready" catalogue state. Record a stable, non-sensitive failure code.
        response = json({ error: "binance_spot_catalog_schedule_exception" }, 503);
      }
      if (!response.ok) {
        let failure = {};
        try { failure = await response.json(); } catch {}
        const failureCode = typeof failure.error === "string" &&
          /^[a-z0-9_]{1,96}$/.test(failure.error)
          ? failure.error : "binance_spot_catalog_schedule_failed";
        const endpointFailures = Array.isArray(failure.endpointFailures)
          ? failure.endpointFailures.slice(0, 7).map(item => ({
              host: typeof item?.host === "string" && /^[a-z0-9.-]{1,253}$/.test(item.host)
                ? item.host : "unknown",
              outcome: ["http_error", "timeout", "network_error"].includes(item?.outcome)
                ? item.outcome : "unknown",
              ...(Number.isInteger(item?.status) && item.status >= 100 && item.status <= 599
                ? { status: item.status } : {}),
            }))
          : [];
        const failureDetail = endpointFailures.length
          ? JSON.stringify({ endpointFailures, upstreamStatus:
              Number.isInteger(failure.upstreamStatus) ? failure.upstreamStatus : null })
          : null;
        const persistedBySync = endpointFailures.length > 0 &&
          (failureCode === "binance_exchange_info_unavailable" ||
            failureCode === "binance_exchange_info_http_error");
        if (!persistedBySync) {
          await recordScheduledBinanceCatalogFailure(env.DB, failureCode, failureDetail);
        }
        console.error("binance_spot_catalog_schedule_failed", response.status, failureCode);
      }
    })();
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(task);
    else await task;
  },
  async fetch(request, env) {
    const response = await handleRequest(request, env);
    return withCors(response, request, env);
  },
};

export { checkSchema, verifyFirebaseIdToken, listAuthorizedBiquoteInstruments, listAuthorizedSpotInstruments, listPublicSpotInstruments, syncBinanceSpotCatalog, issueBiquoteTicket, issueOhlcvTicket, issueSpotWebSocketTicket, connectSpotWebSocket, issueMpoFaeWebSocketTicket, connectMpoFaeWebSocket, MpoFaeProviderSession, ownerSpotUpstreamControl, ownerCtraderControl, issueCtraderWebSocketTicket, connectCtraderWebSocket, ctraderConfigReady, confirmProviderShutdowns, ohlcvControlPayload, hasActiveOhlcvCatalogue, OhlcvHub, BiquoteQuoteHub, SpotMarketHub, CtraderMarketHub, BinanceSpotUpstream };
