const SERVICE = "dezzta-chart-wss-origin";
const BUILD = "origin-fastapi-service-binding-2026-12-11";
const ROUTES = new Map([
  ["/health", new Set(["GET"])],
  ["/ready", new Set(["GET"])],
  ["/v1/auth/websocket-ticket", new Set(["POST"])],
  ["/v1/owner/websocket/server", new Set(["GET", "POST"])],
  ["/ws/market-data", new Set(["GET"])],
]);
const QUERY_KEYS = new Map([
  ["/health", new Set()],
  ["/ready", new Set()],
  ["/v1/auth/websocket-ticket", new Set(["client"])],
  ["/v1/owner/websocket/server", new Set()],
  ["/ws/market-data", new Set(["seriesKey"])],
]);
const CREDENTIAL_QUERY_KEYS = new Set([
  "accesstoken", "apikey", "authorization", "bearertoken",
  "clientsecret", "credential", "credentials", "firebaseidtoken",
  "firebasetoken", "idtoken", "jwt", "ticket", "token",
  "websocketticket",
]);
const MAX_SERIES_KEY_LENGTH = 128;
const SERIES_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;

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

  if (url.pathname === "/ws/market-data") {
    const seriesKey = url.searchParams.get("seriesKey");
    if (seriesKey !== null && (
      seriesKey.length < 1 ||
      seriesKey.length > MAX_SERIES_KEY_LENGTH ||
      !SERIES_KEY_PATTERN.test(seriesKey)
    )) {
      return { ok: false, response: json({ error: "invalid_series_key" }, 400) };
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return { ok: false, response: json({ error: "websocket_upgrade_required" }, 426) };
    }
  } else if (request.headers.has("Upgrade")) {
    return { ok: false, response: json({ error: "unexpected_protocol_upgrade" }, 400) };
  }

  return { ok: true, websocket: url.pathname === "/ws/market-data" };
}

function backendBinding(env) {
  const binding = env?.FASTAPI_BACKEND;
  return binding !== null && typeof binding === "object" &&
    typeof binding.fetch === "function" ? binding : null;
}

export default {
  async fetch(request, env) {
    const validation = validateRequest(request);
    if (!validation.ok) return validation.response;

    const backend = backendBinding(env);
    if (!backend) {
      return json({
        service: SERVICE,
        build: BUILD,
        status: "not_ready",
        productionMarketData: false,
        reason: "fastapi_service_binding_not_configured",
      }, 503);
    }

    let upstream;
    try {
      // Keep the original Request intact so Cloudflare can carry the
      // WebSocket upgrade through the Service Binding.
      upstream = await backend.fetch(request);
    } catch {
      return json({ error: "fastapi_backend_unavailable" }, 502);
    }

    if (validation.websocket) {
      if (upstream.status !== 101 || !upstream.webSocket) {
        return json({ error: "fastapi_websocket_handshake_failed" }, 502);
      }
      return upstream;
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
