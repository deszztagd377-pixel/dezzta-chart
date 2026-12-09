const ROUTES = new Map([
  ["/health", new Set(["GET"])],
  ["/v1/auth/websocket-ticket", new Set(["POST"])],
  ["/ws/market-data", new Set(["GET"])],
]);
const ROUTE_QUERY_KEYS = new Map([
  ["/health", new Set()],
  ["/v1/auth/websocket-ticket", new Set(["client"])],
  ["/ws/market-data", new Set(["seriesKey"])],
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
  "authorization",
  "connection",
  "content-type",
  "origin",
  "sec-websocket-extensions",
  "sec-websocket-key",
  "sec-websocket-protocol",
  "sec-websocket-version",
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
  const hostname = origin.hostname.toLowerCase().replace(/\.$/, "");
  const nonPublicSuffixes = [".localhost", ".local", ".internal", ".lan", ".test", ".invalid", ".example", ".workers.dev"];
  if (origin.protocol !== "https:" || !hostname || origin.username || origin.password ||
      origin.search || origin.hash || (origin.pathname !== "/" && origin.pathname !== "") ||
      hostname === "localhost" || hostname === "local" || hostname === "home.arpa" ||
      hostname.endsWith(".home.arpa") || hostname.endsWith(".onion") || hostname.endsWith(".alt") ||
      nonPublicSuffixes.some((suffix) => hostname.endsWith(suffix)) ||
      hostname.startsWith("127.") || hostname === "0.0.0.0" ||
      hostname.startsWith("10.") || hostname.startsWith("192.168.") ||
      /^172\.(1[6-9]|2[0-9]|3[01])\./.test(hostname) ||
      hostname.includes(":") || hostname.startsWith("[") ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || !hostname.includes(".")) return null;
  return origin;
}
export function validateIngressRequest(request, env) {
  const origin = configuredOrigin(env?.PRODUCTION_ORIGIN_URL);
  if (!origin) return { ok: false, response: json({ error: "production_origin_unavailable" }, 503) };
  let incoming;
  try { incoming = new URL(request.url); }
  catch { return { ok: false, response: json({ error: "invalid_request_url" }, 400) }; }
  if (incoming.origin === origin.origin) return { ok: false, response: json({ error: "ingress_loop_blocked" }, 508) };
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
  if (incoming.pathname === "/ws/market-data" && request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return { ok: false, response: json({ error: "websocket_upgrade_required" }, 426) };
  }
  if (incoming.pathname !== "/ws/market-data" && request.headers.has("Upgrade")) {
    return { ok: false, response: json({ error: "unexpected_protocol_upgrade" }, 400) };
  }
  return { ok: true, target: new URL(incoming.pathname + incoming.search, origin) };
}
const worker = {
  async fetch(request, env) {
    const validation = validateIngressRequest(request, env);
    if (!validation.ok) return validation.response;
    try {
      const upstreamRequest = new Request(validation.target.toString(), request);
      for (const name of [...upstreamRequest.headers.keys()]) {
        if (!UPSTREAM_HEADER_ALLOWLIST.has(name.toLowerCase())) {
          upstreamRequest.headers.delete(name);
        }
      }
      const upstreamResponse = await fetch(upstreamRequest, { redirect: "manual" });
      const websocketRequest = validation.target.pathname === "/ws/market-data";

      // A WebSocket route is successful only when the origin completes RFC 6455
      // upgrade. Do not pass an ordinary HTTP response through as a live socket.
      if (websocketRequest) {
        if (upstreamResponse.status !== 101 || !upstreamResponse.webSocket) {
          return json({ error: "origin_websocket_handshake_failed" }, 502);
        }
        return upstreamResponse;
      }

      // Never expose an origin redirect (including its Location header) to clients.
      // The configured origin is an internal upstream, not a public redirect target.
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
