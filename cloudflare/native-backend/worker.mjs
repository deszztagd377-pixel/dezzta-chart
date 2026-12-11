const SERVICE = "dezzta-chart-native-backend";
const BUILD = "native-d1-foundation-2026-12-11";
const CATALOG_LIMIT = 500;
const TICKET_TTL_MS = 90_000;
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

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

function validDbBinding(value) {
  return value !== null && typeof value === "object" &&
    typeof value.prepare === "function" &&
    typeof value.batch === "function";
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
  const validSince = user && typeof user.validSince === "string"
    ? Number(user.validSince)
    : NaN;
  if (!user || user.localId !== claims.sub || user.disabled === true ||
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
  const rows = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' " +
    "AND name IN ('instruments', 'provider_symbol_mappings', " +
    "'instrument_entitlements', 'websocket_tickets') ORDER BY name",
  ).all();
  const names = new Set((rows.results || []).map(row => row.name));
  return {
    ready: ["instruments", "provider_symbol_mappings",
      "instrument_entitlements", "websocket_tickets"].every(name => names.has(name)),
    tables: [...names].sort(),
  };
}

async function authenticateRequest(request, env) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._-]{100,8192})$/.exec(authorization);
  if (!match) return { response: json({ error: "authentication_required" }, 401) };
  try {
    return { principal: await verifyFirebaseIdToken(match[1], env) };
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
  const authentication = await authenticateRequest(request, env);
  if (authentication.response) return authentication.response;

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
      "(ticket_hash, subject_id, canonical_id, purpose, expires_at_ms, consumed_at_ms, created_at_ms) " +
      "VALUES (?, ?, ?, 'biquote-quote', ?, NULL, ?)",
    ).bind(ticketHash, authentication.principal.subject, instrument.canonicalInstrumentId, expiresAtMs, nowMs).run();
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        status: "ok",
        service: SERVICE,
        build: BUILD,
        backend: "cloudflare-workers",
        dataPlane: "not_ready",
      });
    }

    if (url.pathname === "/ready" && request.method === "GET") {
      if (!validDbBinding(env?.DB)) {
        return json({ status: "not_ready", reason: "d1_binding_missing" }, 503);
      }
      try {
        const schema = await checkSchema(env.DB);
        if (!schema.ready) {
          return json({ status: "not_ready", reason: "d1_schema_incomplete", tables: schema.tables }, 503);
        }
        const authConfigured = typeof env.FIREBASE_PROJECT_ID === "string" &&
          typeof env.FIREBASE_WEB_API_KEY === "string";
        return json({
          status: "ready",
          service: SERVICE,
          storage: "d1",
          schema: "native-v1",
          firebaseVerifierConfigured: authConfigured,
          liveProvider: false,
          websocket: "not_enabled",
        });
      } catch {
        return json({ status: "not_ready", reason: "d1_unavailable" }, 503);
      }
    }

    if (url.pathname === "/v1/biquote/instruments" && request.method === "GET") {
      return listAuthorizedBiquoteInstruments(request, env);
    }

    if (url.pathname === "/v1/auth/websocket-ticket" && request.method === "POST") {
      return issueBiquoteTicket(request, env);
    }

    if (url.pathname === "/ws/biquote-quotes") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return json({ error: "websocket_upgrade_required" }, 426);
      }
      // Ticket issuance is real and entitlement-bound; the stream remains
      // closed until the provider-backed Durable Object is wired and tested.
      return json({
        error: "quote_stream_not_configured",
        providerConnected: false,
        syntheticFallback: false,
      }, 503);
    }

    return json({ error: "not_found" }, 404);
  },
};

export { checkSchema, verifyFirebaseIdToken, listAuthorizedBiquoteInstruments, issueBiquoteTicket };
