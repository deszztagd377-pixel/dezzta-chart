const MAX_CONTROL_BODY_BYTES = 16 * 1024;
const MAX_SPOT_CATALOG_SYNC_BODY_BYTES = 4 * 1024 * 1024;
const MAX_SERIES_KEY_LENGTH = 128;
const SERIES_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;
const ROUTES = new Map([
  ["/health", new Set(["GET", "OPTIONS"])],
  ["/ready", new Set(["GET", "OPTIONS"])],
  ["/v1/auth/websocket-ticket", new Set(["POST", "OPTIONS"])],
  ["/v1/ohlcv", new Set(["GET", "OPTIONS"])],
  ["/v1/instruments", new Set(["GET", "OPTIONS"])],
  ["/v1/public/auth/config", new Set(["GET", "OPTIONS"])],
  ["/v1/providers/health", new Set(["GET", "OPTIONS"])],
  ["/v1/biquote/instruments", new Set(["GET", "OPTIONS"])],
  ["/v1/spot/instruments", new Set(["GET", "OPTIONS"])],
  ["/v1/public/spot/instruments", new Set(["GET", "OPTIONS"])],
  ["/v1/auth/spot-websocket-ticket", new Set(["POST", "OPTIONS"])],
  ["/v1/auth/mpofae-websocket-ticket", new Set(["POST", "OPTIONS"])],
  ["/v1/owner/market-feeds/control", new Set(["POST", "OPTIONS"])],
  ["/v1/owner/websocket/server", new Set(["GET", "POST", "OPTIONS"])],
  ["/v1/owner/ohlcv/server", new Set(["GET", "POST", "OPTIONS"])],
  ["/v1/owner/spot/upstream", new Set(["GET", "POST", "OPTIONS"])],
  ["/v1/owner/spot/catalog/sync", new Set(["POST", "OPTIONS"])],
  ["/v1/internal/spot/catalog/sync", new Set(["POST"])],
  ["/v1/owner/ctrader/server", new Set(["GET", "POST", "OPTIONS"])],
  ["/v1/owner/market-feeds/off", new Set(["POST", "OPTIONS"])],
  ["/v1/admin/market-feeds/global", new Set(["GET", "POST", "OPTIONS"])],
  ["/v1/auth/ctrader-websocket-ticket", new Set(["POST", "OPTIONS"])],
]);
const ROUTE_QUERY_KEYS = new Map([
  ["/health", new Set()],
  ["/ready", new Set()],
  ["/v1/auth/websocket-ticket", new Set(["client"])],
  ["/v1/ohlcv", new Set(["provider","dataset","publisher_id","instrument_id","raw_symbol","timeframe","bucket_policy","calendar_id","calendar_version","limit","seriesKey"])],
  ["/v1/instruments", new Set(["root"])],
  ["/v1/public/auth/config", new Set()],
  ["/v1/providers/health", new Set()],
  ["/v1/biquote/instruments", new Set()],
  ["/v1/spot/instruments", new Set()],
  ["/v1/public/spot/instruments", new Set()],
  ["/v1/auth/spot-websocket-ticket", new Set()],
  ["/v1/auth/mpofae-websocket-ticket", new Set()],
  ["/v1/owner/market-feeds/control", new Set()],
  ["/v1/owner/websocket/server", new Set()],
  ["/v1/owner/ohlcv/server", new Set()],
  ["/v1/owner/spot/upstream", new Set()],
  ["/v1/owner/spot/catalog/sync", new Set()],
  ["/v1/internal/spot/catalog/sync", new Set()],
  ["/v1/owner/ctrader/server", new Set()],
  ["/v1/owner/market-feeds/off", new Set()],
  ["/v1/admin/market-feeds/global", new Set()],
  ["/v1/auth/ctrader-websocket-ticket", new Set()],
]);
const CREDENTIAL_QUERY_KEYS = new Set([
  "accesstoken",
  "apikey",
  "authorization",
  "bearertoken",
  "clientsecret",
  "credential",
  "credentials",
  "firebaseidtoken",
  "firebasetoken",
  "idtoken",
  "jwt",
  "ticket",
  "token",
  "websocketticket",
]);
const UPSTREAM_HEADER_ALLOWLIST = new Set([
  "accept",
  "access-control-request-headers",
  "access-control-request-method",
  "authorization",
  "content-type",
  "origin",
  "user-agent",
]);
function json(payload, status) {
  return new Response(JSON.stringify(payload), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  }});
}

const ALLOWED_HTTP_ORIGINS = new Set([
  "https://dezzta-chart.vercel.app",
  // Capacitor Android uses https://localhost by default when no custom scheme/hostname is configured.
  "https://localhost",
]);
function isAllowedHttpOrigin(request) {
  const origin = request.headers.get("Origin");
  return origin !== null && ALLOWED_HTTP_ORIGINS.has(origin);
}

function varyOnOrigin(headers) {
  const values = (headers.get("Vary") || "").split(",").map(value => value.trim()).filter(Boolean);
  if (!values.some(value => value.toLowerCase() === "origin")) values.push("Origin");
  headers.set("Vary", values.join(", "));
}
function withIngressCors(response, request) {
  if (!isAllowedHttpOrigin(request)) return response;
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", request.headers.get("Origin"));
  varyOnOrigin(headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
function withIngressResponseHeaders(response, request) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  if (isAllowedHttpOrigin(request)) {
    headers.set("Access-Control-Allow-Origin", request.headers.get("Origin"));
    varyOnOrigin(headers);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function configuredOrigin(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return null;
  let origin;
  try { origin = new URL(value); } catch { return null; }
  // DNS absolute names may carry a terminal dot. Normalize it before
  // private/local-host checks so localhost. and backend.local. cannot bypass
  // the same restrictions applied to their undotted forms.
  const hostname = origin.hostname.toLowerCase().replace(/\.$/, "");
  const nonPublicHostSuffixes = [".localhost", ".local", ".internal", ".lan", ".test", ".invalid", ".example", ".workers.dev", ".home.arpa", ".onion", ".alt"];
  if (origin.protocol !== "https:" || origin.port !== "" || !hostname || hostname.endsWith(".") || origin.username || origin.password ||
      origin.search || origin.hash || (origin.pathname !== "/" && origin.pathname !== "") ||
      hostname === "localhost" || hostname === "local" || hostname === "home.arpa" ||
      nonPublicHostSuffixes.some((suffix) => hostname.endsWith(suffix)) ||
      hostname.startsWith("127.") || hostname === "0.0.0.0" ||
      hostname.startsWith("10.") || hostname.startsWith("192.168.") ||
      /^172\.(1[6-9]|2[0-9]|3[01])\./.test(hostname) ||
      hostname.includes(":") || hostname.startsWith("[") ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || !hostname.includes(".")) return null;
  return origin;
}
async function readBoundedControlBody(request, maxBytes = MAX_CONTROL_BODY_BYTES) {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    if (!/^(0|[1-9][0-9]*)$/.test(declaredLength)) {
      return { ok: false, response: json({ error: "invalid_content_length" }, 400) };
    }
    if (Number(declaredLength) > maxBytes) {
      return { ok: false, response: json({ error: "request_body_too_large" }, 413) };
    }
  }
  if (!request.body) return { ok: true, body: new Uint8Array() };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel("request body exceeds ingress limit"); } catch {}
        return { ok: false, response: json({ error: "request_body_too_large" }, 413) };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, response: json({ error: "request_body_unreadable" }, 400) };
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, body };
}

function readProductionServiceBinding(env) {
  const configured = env !== null && typeof env === "object" &&
    Object.prototype.hasOwnProperty.call(env, "PRODUCTION_ORIGIN");
  if (!configured) return { configured: false, valid: false, binding: null };
  const binding = env.PRODUCTION_ORIGIN;
  const valid = binding !== null &&
    typeof binding === "object" &&
    typeof binding.fetch === "function";
  return { configured: true, valid, binding: valid ? binding : null };
}

export function validateIngressRequest(request, env) {
  // Prefer a Cloudflare Service Binding when configured. This permits a
  // same-account Worker origin without a public origin hostname or tunnel.
  // A present but malformed binding is a deployment error: never silently
  // fall back to a public URL origin in that state.
  const service = readProductionServiceBinding(env);
  if (service.configured && !service.valid) {
    return { ok: false, response: json({ error: "production_origin_unavailable" }, 503) };
  }
  const hasServiceBinding = service.valid;
  const origin = hasServiceBinding
    ? new URL("https://dezzta-chart-origin.internal")
    : configuredOrigin(env?.PRODUCTION_ORIGIN_URL);
  if (!origin) return { ok: false, response: json({ error: "production_origin_unavailable" }, 503) };
  let incoming;
  try { incoming = new URL(request.url); }
  catch { return { ok: false, response: json({ error: "invalid_request_url" }, 400) }; }
  if (!hasServiceBinding && incoming.origin === origin.origin) return { ok: false, response: json({ error: "ingress_loop_blocked" }, 508) };
  const methods = ROUTES.get(incoming.pathname);
  if (!methods) return { ok: false, response: json({ error: "route_not_exposed" }, 404) };
  if (!methods.has(request.method)) return { ok: false, response: json({ error: "method_not_allowed" }, 405) };
  if (request.method === "OPTIONS") {
    const requestedMethod = request.headers.get("access-control-request-method");
    if (requestedMethod && !methods.has(requestedMethod)) {
      return { ok: false, response: json({ error: "method_not_allowed" }, 405) };
    }
  }

  const allowedQueryKeys = ROUTE_QUERY_KEYS.get(incoming.pathname);
  for (const key of incoming.searchParams.keys()) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (CREDENTIAL_QUERY_KEYS.has(normalizedKey)) {
      return { ok: false, response: json({ error: "credentials_in_query_not_allowed" }, 400) };
    }
    if (!allowedQueryKeys.has(key)) {
      return { ok: false, response: json({ error: "query_parameter_not_allowed" }, 400) };
    }
    if (incoming.searchParams.getAll(key).length !== 1) {
      return { ok: false, response: json({ error: "duplicate_query_parameter_not_allowed" }, 400) };
    }
  }
  const seriesKey = incoming.searchParams.get("seriesKey");
  if (seriesKey !== null &&
      (seriesKey.length === 0 || seriesKey.length > MAX_SERIES_KEY_LENGTH ||
       !SERIES_KEY_PATTERN.test(seriesKey))) {
    return { ok: false, response: json({ error: "invalid_series_key" }, 400) };
  }
  if (request.headers.has("Upgrade")) {
    return { ok: false, response: json({ error: "protocol_upgrade_not_supported" }, 400) };
  }
  return { ok: true, target: new URL(incoming.pathname + incoming.search, origin) };
}
const worker = {
  async fetch(request, env) {
    const requestOrigin = request.headers.get("Origin");
    if (requestOrigin && !ALLOWED_HTTP_ORIGINS.has(requestOrigin)) {
      return json({ error: "origin_not_allowed" }, 403);
    }
    const validation = validateIngressRequest(request, env);
    if (!validation.ok) return withIngressCors(validation.response, request);
    if (request.method === "OPTIONS") {
      const origin = request.headers.get("Origin");
      const requestedMethod = request.headers.get("Access-Control-Request-Method");
      const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")
        .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
      const allowedOrigin = origin;
      const allowedHeaders = new Set(["authorization", "content-type", "accept"]);
      if (!origin || !ALLOWED_HTTP_ORIGINS.has(origin)) return json({ error: "origin_not_allowed" }, 403);
      if (!requestedMethod || !ROUTES.get(new URL(request.url).pathname)?.has(requestedMethod)) {
        return withIngressCors(json({ error: "method_not_allowed" }, 405), request);
      }
      if (requestedHeaders.some(header => !allowedHeaders.has(header))) {
        return withIngressCors(json({ error: "cors_header_not_allowed" }, 403), request);
      }
      return new Response(null, { status: 204, headers: {
        "Access-Control-Allow-Origin": allowedOrigin,
        "Access-Control-Allow-Methods": [...ROUTES.get(new URL(request.url).pathname)].filter(method => method !== "OPTIONS").join(", "),
        "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept",
        "Access-Control-Max-Age": "600",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Vary": "Origin",
      }});
    }
    try {
      let upstreamRequest;
      if (request.method === "POST") {
        const requestPath = new URL(request.url).pathname;
        const maxBodyBytes = requestPath === "/v1/owner/spot/catalog/sync"
          ? MAX_SPOT_CATALOG_SYNC_BODY_BYTES
          : MAX_CONTROL_BODY_BYTES;
        const bounded = await readBoundedControlBody(request, maxBodyBytes);
        if (!bounded.ok) return withIngressCors(bounded.response, request);
        upstreamRequest = new Request(validation.target.toString(), {
          method: request.method,
          headers: request.headers,
          body: bounded.body.byteLength ? bounded.body : null,
          redirect: "manual",
        });
      } else {
        upstreamRequest = new Request(validation.target.toString(), {
          method: request.method,
          headers: request.headers,
          redirect: "manual",
        });
      }
      // The ingress remains the public CORS boundary. Preserve Origin only
      // for the single-use Spot ticket endpoint: the backend binds the ticket
      // to this validated browser/Capacitor origin and the WSS handshake must
      // present the same value. All other HTTP routes keep Origin internal.
      const requestPath = new URL(request.url).pathname;
      if (requestPath !== "/v1/auth/spot-websocket-ticket" && requestPath !== "/v1/auth/mpofae-websocket-ticket") {
        upstreamRequest.headers.delete("Origin");
      }
      // The public catalogue is read-only; do not forward caller credentials upstream.
      if (requestPath === "/v1/public/spot/instruments") {
        upstreamRequest.headers.delete("Authorization");
      }
      for (const name of [...upstreamRequest.headers.keys()]) {
        if (!UPSTREAM_HEADER_ALLOWLIST.has(name.toLowerCase())) {
          upstreamRequest.headers.delete(name);
        }
      }
      const serviceBinding = env?.PRODUCTION_ORIGIN;
      const upstreamResponse = serviceBinding !== null &&
        typeof serviceBinding === "object" &&
        typeof serviceBinding.fetch === "function"
        ? await serviceBinding.fetch(upstreamRequest)
        : await fetch(upstreamRequest, { redirect: "manual" });
      // This dedicated public ingress is HTTP-only; WebSocket upgrades are rejected before forwarding.
      // Never expose an origin redirect (including its Location header) to clients.
      if (upstreamResponse.status >= 300 && upstreamResponse.status < 400) {
        return withIngressCors(json({ error: "origin_redirect_rejected" }, 502), request);
      }
      return withIngressResponseHeaders(upstreamResponse, request);
    } catch {
      return withIngressCors(json({ error: "origin_unavailable" }, 502), request);
    }
  },
};
export default worker;
