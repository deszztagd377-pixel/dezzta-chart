const MAX_CONTROL_BODY_BYTES = 16 * 1024;
const MAX_SERIES_KEY_LENGTH = 128;
const SERIES_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;
const CANONICAL_INSTRUMENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROUTES = new Map([
  ["/health", new Set(["GET"])],
  ["/ready", new Set(["GET"])],
  ["/v1/auth/websocket-ticket", new Set(["OPTIONS", "POST"])],
  ["/v1/ohlcv", new Set(["GET", "OPTIONS"])],
  ["/v1/biquote/instruments", new Set(["GET", "OPTIONS"])],
  ["/v1/instruments", new Set(["GET", "OPTIONS"])],
  ["/v1/spot/instruments", new Set(["GET", "OPTIONS"])],
  ["/v1/auth/spot-websocket-ticket", new Set(["OPTIONS", "POST"])],
  ["/v1/auth/mpofae-websocket-ticket", new Set(["OPTIONS", "POST"])],
  ["/v1/owner/market-feeds/control", new Set(["OPTIONS", "POST"])],
  ["/v1/owner/websocket/server", new Set(["GET", "OPTIONS", "POST"])],
  ["/v1/owner/ohlcv/server", new Set(["GET", "OPTIONS", "POST"])],
  ["/v1/owner/spot/upstream", new Set(["GET", "OPTIONS", "POST"])],
  ["/v1/owner/spot/catalog/sync", new Set(["OPTIONS", "POST"])],
  ["/v1/owner/ctrader/server", new Set(["GET", "OPTIONS", "POST"])],
  ["/v1/owner/market-feeds/off", new Set(["OPTIONS", "POST"])],
  ["/v1/auth/ctrader-websocket-ticket", new Set(["OPTIONS", "POST"])],
  ["/ws/market-data", new Set(["GET"])],
  ["/ws/biquote-quotes", new Set(["GET"])],
  ["/ws/spot-market-data", new Set(["GET"])],
  ["/ws/mpofae-market-data", new Set(["GET"])],
  ["/ws/ctrader-market-data", new Set(["GET"])],
]);
const ROUTE_QUERY_KEYS = new Map([
  ["/health", new Set()],
  ["/ready", new Set()],
  ["/v1/auth/websocket-ticket", new Set(["client"])],
  ["/v1/ohlcv", new Set(["provider","dataset","publisher_id","instrument_id","raw_symbol","timeframe","bucket_policy","calendar_id","calendar_version","limit","seriesKey"])],
  ["/v1/biquote/instruments", new Set()],
  ["/v1/instruments", new Set(["root"])],
  ["/v1/spot/instruments", new Set()],
  ["/v1/auth/spot-websocket-ticket", new Set()],
  ["/v1/auth/mpofae-websocket-ticket", new Set()],
  ["/v1/owner/market-feeds/control", new Set()],
  ["/v1/owner/websocket/server", new Set()],
  ["/v1/owner/ohlcv/server", new Set()],
  ["/v1/owner/spot/upstream", new Set()],
  ["/v1/owner/spot/catalog/sync", new Set()],
  ["/v1/owner/ctrader/server", new Set()],
  ["/v1/owner/market-feeds/off", new Set()],
  ["/v1/auth/ctrader-websocket-ticket", new Set()],
  ["/ws/market-data", new Set(["seriesKey"])],
  ["/ws/biquote-quotes", new Set(["canonicalInstrumentId"])],
  ["/ws/spot-market-data", new Set()],
  ["/ws/mpofae-market-data", new Set()],
  ["/ws/ctrader-market-data", new Set()],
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
  "sec-websocket-protocol",
  "upgrade",
  "user-agent",
]);
function json(payload, status) {
  return new Response(JSON.stringify(payload), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  }});
}
function configuredOrigin(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return null;
  let origin;
  try { origin = new URL(value); } catch { return null; }
  // DNS absolute names may carry a terminal dot. Normalize it before
  // private/local-host checks so localhost. and backend.local. cannot bypass
  // the same restrictions applied to their undotted forms.
  const hostname = origin.hostname.toLowerCase().replace(/\.$/, "");
  const nonPublicHostSuffixes = [
    ".localhost", ".local", ".internal", ".lan", ".test", ".invalid",
    ".example", ".workers.dev", ".home.arpa", ".onion", ".alt",
  ];
  if (origin.protocol !== "https:" || origin.port !== "" || !hostname || hostname.endsWith(".") || origin.username || origin.password ||
      origin.search || origin.hash || (origin.pathname !== "/" && origin.pathname !== "") ||
      hostname === "localhost" || hostname === "local" || hostname === "home.arpa" ||
      nonPublicHostSuffixes.some(suffix => hostname.endsWith(suffix)) ||
      hostname.startsWith("127.") || hostname === "0.0.0.0" ||
      hostname.startsWith("10.") || hostname.startsWith("192.168.") ||
      /^172\.(1[6-9]|2[0-9]|3[01])\./.test(hostname) ||
      hostname.includes(":") || hostname.startsWith("[") ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || !hostname.includes(".")) return null;
  return origin;
}

const MAX_SAFE_WEBSOCKET_REJECTION_BYTES = 16 * 1024;

async function readSafeWebSocketRejection(response) {
  const headers = response?.headers;
  if (!headers || typeof headers.get !== "function" || typeof headers.has !== "function") return null;
  const contentType = headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (!(((response.status >= 400 && response.status < 500) || response.status === 503) &&
      contentType === "application/json" && !headers.has("location") && !headers.has("set-cookie"))) return null;
  const declaredLength = headers.get("content-length");
  if (declaredLength !== null && (!/^(0|[1-9][0-9]*)$/.test(declaredLength) ||
      Number(declaredLength) > MAX_SAFE_WEBSOCKET_REJECTION_BYTES)) return null;
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_SAFE_WEBSOCKET_REJECTION_BYTES) {
        try { await reader.cancel("WSS rejection body exceeds limit"); } catch {}
        return null;
      }
      chunks.push(value);
    }
  } catch {
    try { await reader.cancel("WSS rejection body unreadable"); } catch {}
    return null;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let payload;
  try { payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { return null; }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      typeof payload.error !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(payload.error)) return null;
  return json({ error: payload.error }, response.status);
}

async function readBoundedControlBody(request) {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    if (!/^(0|[1-9][0-9]*)$/.test(declaredLength)) {
      return { ok: false, response: json({ error: "invalid_content_length" }, 400) };
    }
    if (Number(declaredLength) > MAX_CONTROL_BODY_BYTES) {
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
      if (total > MAX_CONTROL_BODY_BYTES) {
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
  if (incoming.pathname === "/ws/market-data") {
    const seriesKeys = incoming.searchParams.getAll("seriesKey");
    if (seriesKeys.length === 1 && (seriesKeys[0].length < 1 ||
        seriesKeys[0].length > MAX_SERIES_KEY_LENGTH || !SERIES_KEY_PATTERN.test(seriesKeys[0]))) {
      return { ok: false, response: json({ error: "invalid_series_key" }, 400) };
    }
  }
  const websocketRoute = incoming.pathname === "/ws/market-data" ||
    incoming.pathname === "/ws/biquote-quotes" || incoming.pathname === "/ws/spot-market-data" ||
    incoming.pathname === "/ws/mpofae-market-data" || incoming.pathname === "/ws/ctrader-market-data";
  if (websocketRoute && request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return { ok: false, response: json({ error: "websocket_upgrade_required" }, 426) };
  }
  if (incoming.pathname === "/ws/biquote-quotes") {
    const canonicalInstrumentId = incoming.searchParams.get("canonicalInstrumentId");
    if (!canonicalInstrumentId || !CANONICAL_INSTRUMENT_ID_PATTERN.test(canonicalInstrumentId)) {
      return { ok: false, response: json({ error: "invalid_canonical_instrument" }, 400) };
    }
  }
  if (!websocketRoute && request.headers.has("Upgrade")) {
    return { ok: false, response: json({ error: "unexpected_protocol_upgrade" }, 400) };
  }
  return { ok: true, target: new URL(incoming.pathname + incoming.search, origin) };
}
const worker = {
  async fetch(request, env) {
    const validation = validateIngressRequest(request, env);
    if (!validation.ok) return validation.response;
    try {
      let upstreamRequest;
      if (request.method === "POST") {
        const bounded = await readBoundedControlBody(request);
        if (!bounded.ok) return bounded.response;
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
      const websocketRequest = validation.target.pathname === "/ws/market-data" ||
        validation.target.pathname === "/ws/biquote-quotes" || validation.target.pathname === "/ws/spot-market-data" ||
        validation.target.pathname === "/ws/mpofae-market-data" || validation.target.pathname === "/ws/ctrader-market-data";
      // Never report a live socket unless the upstream completed RFC 6455 (101 + WebSocket).

      // A WebSocket route is successful only when the origin completes RFC 6455
      // upgrade. Do not pass an ordinary HTTP response through as a live socket.
      if (websocketRequest) {
        if (upstreamResponse.status === 101 && upstreamResponse.webSocket) return upstreamResponse;
        const safeRejection = await readSafeWebSocketRejection(upstreamResponse);
        if (safeRejection) return safeRejection;
        return json({ error: "origin_websocket_handshake_failed" }, 502);
      }

      // Never expose an origin redirect (including its Location header) to clients.
      if (upstreamResponse.status >= 300 && upstreamResponse.status < 400) {
        return json({ error: "origin_redirect_rejected" }, 502);
      }
      if (upstreamResponse.status === 101 || upstreamResponse.webSocket) {
        return json({ error: "unexpected_origin_protocol_upgrade" }, 502);
      }
      return upstreamResponse;
    } catch {
      return json({ error: "origin_unavailable" }, 502);
    }
  },
};
export default worker;
