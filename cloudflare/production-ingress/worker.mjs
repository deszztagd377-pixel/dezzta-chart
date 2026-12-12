const MAX_CONTROL_BODY_BYTES = 16 * 1024;
const MAX_SERIES_KEY_LENGTH = 128;
const SERIES_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;
const ROUTES = new Map([
  ["/health", new Set(["GET"])],
  ["/v1/auth/websocket-ticket", new Set(["POST"])],
  ["/v1/owner/websocket/server", new Set(["GET", "POST"])],
  ["/ws/market-data", new Set(["GET"])],
]);
const ROUTE_QUERY_KEYS = new Map([
  ["/health", new Set()],
  ["/v1/auth/websocket-ticket", new Set(["client"])],
  ["/v1/owner/websocket/server", new Set()],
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
const SERVICE_ORIGIN = "https://production-origin.internal";

function hasProductionOriginBinding(env) {
  return typeof env?.PRODUCTION_ORIGIN?.fetch === "function";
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

export function validateIngressRequest(request, env) {
  if (!hasProductionOriginBinding(env)) {
    return { ok: false, response: json({ error: "production_origin_unavailable" }, 503) };
  }
  let incoming;
  try { incoming = new URL(request.url); }
  catch { return { ok: false, response: json({ error: "invalid_request_url" }, 400) }; }
  if (incoming.hostname === "production-origin.internal") {
    return { ok: false, response: json({ error: "ingress_loop_blocked" }, 508) };
  }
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
  if (incoming.pathname === "/ws/market-data" && request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return { ok: false, response: json({ error: "websocket_upgrade_required" }, 426) };
  }
  if (incoming.pathname !== "/ws/market-data" && request.headers.has("Upgrade")) {
    return { ok: false, response: json({ error: "unexpected_protocol_upgrade" }, 400) };
  }
  return { ok: true, target: new URL(incoming.pathname + incoming.search, SERVICE_ORIGIN) };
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
        upstreamRequest = new Request(validation.target.toString(), request);
      }
      for (const name of [...upstreamRequest.headers.keys()]) {
        if (!UPSTREAM_HEADER_ALLOWLIST.has(name.toLowerCase())) {
          upstreamRequest.headers.delete(name);
        }
      }
      // Use the configured Cloudflare service binding. This avoids a public
      // workers.dev origin URL and keeps origin traffic inside the account.
      const upstreamResponse = await env.PRODUCTION_ORIGIN.fetch(upstreamRequest);
      const websocketRequest = validation.target.pathname === "/ws/market-data";
      // Never report a live socket unless the upstream completed RFC 6455 (101 + WebSocket).

      // A WebSocket route is successful only when the origin completes RFC 6455
      // upgrade. Do not pass an ordinary HTTP response through as a live socket.
      if (websocketRequest) {
        if (upstreamResponse.status !== 101 || !upstreamResponse.webSocket) {
          return json({ error: "origin_websocket_handshake_failed" }, 502);
        }
        return upstreamResponse;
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
