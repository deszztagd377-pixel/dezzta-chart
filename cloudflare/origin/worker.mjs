const SERVICE = "dezzta-chart-wss-origin";
const BUILD = "origin-native-ohclv-wss-service-binding-2026-12-12";
const ROUTES = new Map([
  ["/health", new Set(["GET", "OPTIONS"])],
  ["/ready", new Set(["GET", "OPTIONS"])],
  ["/v1/auth/websocket-ticket", new Set(["POST", "OPTIONS"])],
  ["/v1/ohlcv", new Set(["GET", "OPTIONS"])],
  ["/v1/biquote/instruments", new Set(["GET", "OPTIONS"])],
  ["/v1/spot/instruments", new Set(["GET", "OPTIONS"])],
  ["/v1/auth/spot-websocket-ticket", new Set(["POST", "OPTIONS"])],
  ["/v1/owner/websocket/server", new Set(["GET", "POST", "OPTIONS"])],
  ["/v1/owner/ohlcv/server", new Set(["GET", "POST", "OPTIONS"])],
  ["/v1/owner/spot/upstream", new Set(["GET", "POST", "OPTIONS"])],
  ["/ws/market-data", new Set(["GET", "OPTIONS"])],
  ["/ws/biquote-quotes", new Set(["GET", "OPTIONS"])],
  ["/ws/spot-market-data", new Set(["GET", "OPTIONS"])],
]);
const QUERY_KEYS = new Map([
  ["/health", new Set()],
  ["/ready", new Set()],
  ["/v1/auth/websocket-ticket", new Set(["client"])],
  ["/v1/ohlcv", new Set(["provider","dataset","publisher_id","instrument_id","raw_symbol","timeframe","bucket_policy","calendar_id","calendar_version","limit","seriesKey"])],
  ["/v1/biquote/instruments", new Set()],
  ["/v1/spot/instruments", new Set()],
  ["/v1/auth/spot-websocket-ticket", new Set()],
  ["/v1/owner/websocket/server", new Set()],
  ["/v1/owner/ohlcv/server", new Set()],
  ["/v1/owner/spot/upstream", new Set()],
  ["/ws/market-data", new Set(["seriesKey"])],
  ["/ws/biquote-quotes", new Set(["canonicalInstrumentId"])],
  ["/ws/spot-market-data", new Set()],
]);
const CREDENTIAL_QUERY_KEYS = new Set([
  "accesstoken", "apikey", "authorization", "bearertoken",
  "clientsecret", "credential", "credentials", "firebaseidtoken",
  "firebasetoken", "idtoken", "jwt", "ticket", "token",
  "websocketticket",
]);
const MAX_SERIES_KEY_LENGTH = 128;
const SERIES_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;
const CANONICAL_INSTRUMENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(body, status = 503) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function validateRequest(request) {
  const url = new URL(request.url);
  const methods = ROUTES.get(url.pathname);
  if (!methods) return { ok: false, response: json({ error: "route_not_exposed" }, 404) };
  if (!methods.has(request.method)) {
    return { ok: false, response: json({ error: "method_not_allowed" }, 405) };
  }
  if (request.method === "OPTIONS") {
    const requestedMethod = request.headers.get("access-control-request-method");
    if (requestedMethod && !methods.has(requestedMethod)) {
      return { ok: false, response: json({ error: "method_not_allowed" }, 405) };
    }
  }

  const allowed = QUERY_KEYS.get(url.pathname);
  for (const key of url.searchParams.keys()) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (CREDENTIAL_QUERY_KEYS.has(normalized)) {
      return { ok: false, response: json({ error: "credentials_in_query_not_allowed" }, 400) };
    }
    if (!allowed.has(key)) {
      return { ok: false, response: json({ error: "query_parameter_not_allowed" }, 400) };
    }
    if (url.searchParams.getAll(key).length !== 1) {
      return { ok: false, response: json({ error: "duplicate_query_parameter_not_allowed" }, 400) };
    }
  }

  const websocketRoute = url.pathname === "/ws/market-data" ||
    url.pathname === "/ws/biquote-quotes" || url.pathname === "/ws/spot-market-data";
  if (url.pathname === "/ws/market-data") {
    const seriesKey = url.searchParams.get("seriesKey");
    if (seriesKey !== null && (
      seriesKey.length < 1 ||
      seriesKey.length > MAX_SERIES_KEY_LENGTH ||
      !SERIES_KEY_PATTERN.test(seriesKey)
    )) {
      return { ok: false, response: json({ error: "invalid_series_key" }, 400) };
    }
  }
  if (url.pathname === "/ws/biquote-quotes") {
    const canonicalInstrumentId = url.searchParams.get("canonicalInstrumentId");
    if (!canonicalInstrumentId || !CANONICAL_INSTRUMENT_ID_PATTERN.test(canonicalInstrumentId)) {
      return { ok: false, response: json({ error: "invalid_canonical_instrument" }, 400) };
    }
  }
  if (websocketRoute && request.method !== "OPTIONS" && request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return { ok: false, response: json({ error: "websocket_upgrade_required" }, 426) };
  }
  if (!websocketRoute && request.headers.has("Upgrade")) {
    return { ok: false, response: json({ error: "unexpected_protocol_upgrade" }, 400) };
  }

  return { ok: true, websocket: websocketRoute };
}

function backendBinding(env) {
  const binding = env?.FASTAPI_BACKEND;
  return binding !== null && typeof binding === "object" &&
    typeof binding.fetch === "function" ? binding : null;
}

function configuredBackendUrl(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return null;
  let origin;
  try { origin = new URL(value); } catch { return null; }
  const hostname = origin.hostname.toLowerCase().replace(/\.$/, "");
  const nonPublicHostSuffixes = [".localhost", ".local", ".internal", ".lan", ".test", ".invalid", ".example", ".workers.dev", ".home.arpa", ".onion", ".alt"];
  if (
    origin.protocol !== "https:" || origin.port !== "" || !hostname ||
    origin.username || origin.password || origin.search || origin.hash ||
    (origin.pathname !== "/" && origin.pathname !== "") ||
    hostname === "localhost" || hostname === "local" || hostname === "home.arpa" ||
    nonPublicHostSuffixes.some((suffix) => hostname.endsWith(suffix)) ||
    hostname.startsWith("127.") || hostname === "0.0.0.0" ||
    hostname.startsWith("10.") || hostname.startsWith("192.168.") ||
    /^172\.(1[6-9]|2[0-9]|3[01])\./.test(hostname) ||
    hostname.includes(":") || hostname.startsWith("[") ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || !hostname.includes(".")
  ) return null;
  return origin;
}

export default {
  async fetch(request, env) {
    const validation = validateRequest(request);
    if (!validation.ok) return validation.response;

    const backend = backendBinding(env);
    const backendUrl = backend ? null : configuredBackendUrl(env?.FASTAPI_BACKEND_URL);
    if (!backend && !backendUrl) {
      return json({
        service: SERVICE,
        build: BUILD,
        status: "not_ready",
        productionMarketData: false,
        reason: "fastapi_backend_target_not_configured",
      }, 503);
    }

    let upstream;
    try {
      if (backend) {
        // Prefer a same-account Service Binding when the backend is a Worker.
        upstream = await backend.fetch(request);
      } else {
        // The production FastAPI container is reached through its fixed
        // HTTPS Cloudflare Tunnel hostname; clients cannot select the host.
        const incoming = new URL(request.url);
        const target = new URL(incoming.pathname + incoming.search, backendUrl.origin);
        upstream = await fetch(new Request(target, request), { redirect: "manual" });
      }
    } catch {
      return json({ error: "fastapi_backend_unavailable" }, 502);
    }

    if (validation.websocket) {
      if (upstream.status === 101 && upstream.webSocket) return upstream;

      // Preserve an intentional HTTP rejection from the native backend. A
      // disabled provider gate must reach the public client as 503, not be
      // mislabeled as a failed WebSocket handshake.
      const safeRejection = (
        (upstream.status >= 400 && upstream.status < 500) ||
        upstream.status === 503
      ) &&
        upstream.headers.get("content-type")?.toLowerCase().includes("application/json") &&
        !upstream.headers.has("location") &&
        !upstream.headers.has("set-cookie");
      if (safeRejection) return upstream;

      return json({ error: "fastapi_websocket_handshake_failed" }, 502);
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      return json({ error: "fastapi_redirect_rejected" }, 502);
    }
    if (upstream.status === 101 || upstream.webSocket) {
      return json({ error: "unexpected_backend_protocol_upgrade" }, 502);
    }
    return upstream;
  },
};
