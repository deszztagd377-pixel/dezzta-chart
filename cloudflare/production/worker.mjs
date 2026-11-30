const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
};
const MAX_TICKET_BODY_BYTES = 16 * 1024;
const TICKET_PATH = "/v1/auth/websocket-ticket";
const SOCKET_PATH = "/ws/market-data";
const HOP_BY_HOP_HEADERS = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

function json(payload, status) {
  return new Response(JSON.stringify(payload), { status, headers: JSON_HEADERS });
}

function backendOrigin(env) {
  if (typeof env.BACKEND_ORIGIN !== "string" || !env.BACKEND_ORIGIN.trim()) return null;
  try {
    const parsed = new URL(env.BACKEND_ORIGIN);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
        parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function routeKind(request) {
  const url = new URL(request.url);
  if (url.pathname === SOCKET_PATH) {
    return request.method === "GET" &&
      (request.headers.get("Upgrade") || "").toLowerCase() === "websocket"
      ? "websocket"
      : null;
  }
  if (url.pathname === TICKET_PATH &&
      (request.method === "POST" || request.method === "OPTIONS")) return "ticket";
  return null;
}

function upstreamUrl(request, origin) {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, origin);
  return target.toString();
}

function copySafeHttpHeaders(source) {
  const headers = new Headers(source);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  // Cookie-based authentication is not part of this service contract.
  headers.delete("cookie");
  headers.delete("host");
  headers.delete("content-length");
  headers.set("Cache-Control", "no-store, max-age=0");
  headers.set("Pragma", "no-cache");
  return headers;
}

async function readBoundedBody(request, maximumBytes) {
  if (!request.body) return new ArrayBuffer(0);
  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

function safeUpstreamResponse(response) {
  if (response.status >= 300 && response.status < 400) {
    return json({ error: "upstream_redirect_not_permitted" }, 502);
  }
  // Allowlist only protocol headers needed by the browser client. Do not
  // relay arbitrary origin diagnostics, tracing metadata, or infrastructure headers.
  const headers = new Headers();
  for (const name of [
    "content-type",
    "retry-after",
    "www-authenticate",
    "access-control-allow-origin",
    "access-control-allow-methods",
    "access-control-allow-headers",
    "access-control-max-age",
    "vary",
  ]) {
    const value = response.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  headers.set("Cache-Control", "no-store, max-age=0");
  headers.set("Pragma", "no-cache");
  headers.set("X-Content-Type-Options", "nosniff");
  const body = [204, 205, 304].includes(response.status) ? null : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Production WSS edge proxy. It forwards the authenticated WebSocket handshake
 * to the existing FastAPI contract owner and returns the origin's 101 response
 * untouched. It does not terminate, inspect, synthesize, or persist socket data.
 *
 * The ingress is dormant unless PRODUCTION_INGRESS_ENABLED=true and a valid
 * HTTPS BACKEND_ORIGIN is configured. No Worker/DO is deployed by this module.
 */
export async function handleProductionIngress(request, env, fetchImpl = fetch) {
  const kind = routeKind(request);
  if (!kind) return json({ error: "route_not_found" }, 404);

  if (env.PRODUCTION_INGRESS_ENABLED !== "true") {
    return json({ error: "production_ingress_disabled" }, 503);
  }
  const origin = backendOrigin(env);
  if (!origin) return json({ error: "backend_origin_not_configured" }, 503);

  const target = upstreamUrl(request, origin);
  if (kind === "websocket") {
    try {
      // Cloudflare Workers preserves the Upgrade handshake when a Request is
      // forwarded to an origin. A successful 101 response is returned as-is;
      // the Worker cannot inspect or alter frames on this pass-through path.
      const upstreamRequest = new Request(target, request);
      // The ticket endpoint does not use cookie auth; keep the same boundary on WSS.
      upstreamRequest.headers.delete("cookie");
      const response = await fetchImpl(upstreamRequest);
      if (response.status === 101 && response.webSocket) return response;
      if (response.status >= 400 && response.status <= 599) {
        // Preserve client-actionable 4xx status codes, but never relay origin
        // bodies or headers that may expose internal diagnostics or cookies.
        const status = response.status < 500 ? response.status : 502;
        return json({ error: "upstream_websocket_rejected" }, status);
      }
      return json({ error: "upstream_websocket_upgrade_not_confirmed" }, 502);
    } catch {
      return json({ error: "upstream_websocket_unavailable" }, 502);
    }
  }

  if (request.method === "POST") {
    const contentType = request.headers.get("Content-Type") || "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      return json({ error: "json_content_type_required" }, 415);
    }
    const declaredLength = request.headers.get("Content-Length");
    if (declaredLength !== null && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_TICKET_BODY_BYTES)) {
      return json({ error: "ticket_request_too_large" }, 413);
    }
  }

  let body;
  if (request.method === "POST") {
    try {
      body = await readBoundedBody(request, MAX_TICKET_BODY_BYTES);
    } catch {
      return json({ error: "ticket_request_unreadable" }, 400);
    }
    if (body === null) {
      return json({ error: "ticket_request_too_large" }, 413);
    }
  }

  try {
    const upstreamRequest = new Request(target, {
      method: request.method,
      headers: copySafeHttpHeaders(request.headers),
      ...(body === undefined ? {} : { body }),
      redirect: "manual",
      signal: request.signal,
    });
    const response = await fetchImpl(upstreamRequest);
    return safeUpstreamResponse(response);
  } catch {
    return json({ error: "upstream_http_unavailable" }, 502);
  }
}

export default {
  fetch(request, env) {
    return handleProductionIngress(request, env);
  },
};