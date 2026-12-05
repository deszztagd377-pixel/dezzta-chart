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
const MAX_REQUEST_URL_LENGTH = 2048;
const MAX_QUERY_VALUE_LENGTH = 256;
const MAX_TICKET_REQUEST_BODY_BYTES = 16 * 1024;
const ORIGIN_FETCH_TIMEOUT_MS = 10_000;

export async function fetchOriginWithTimeout(upstreamRequest, options = {}) {
  const timeoutMs = options.timeoutMs ?? ORIGIN_FETCH_TIMEOUT_MS;
  const clientSignal = options.clientSignal;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) {
    throw new RangeError("Origin fetch timeout must be an integer between 1 and 30000 ms.");
  }

  const controller = new AbortController();
  let timedOut = false;
  const abortForClientDisconnect = () => controller.abort();
  if (clientSignal?.aborted) {
    abortForClientDisconnect();
  } else {
    clientSignal?.addEventListener("abort", abortForClientDisconnect, { once: true });
  }
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(upstreamRequest, {
      redirect: "manual",
      signal: controller.signal,
    });
    // A fetch implementation may settle at the same event-loop boundary as
    // the deadline. Never return a late handshake just because it resolved.
    if (timedOut) {
      const timeoutError = new Error("Origin fetch deadline exceeded.");
      timeoutError.name = "OriginFetchTimeoutError";
      throw timeoutError;
    }
    if (clientSignal?.aborted) {
      const disconnectError = new Error("Client disconnected during origin fetch.");
      disconnectError.name = "AbortError";
      throw disconnectError;
    }
    return response;
  } catch (error) {
    if (timedOut) {
      const timeoutError = new Error("Origin fetch deadline exceeded.");
      timeoutError.name = "OriginFetchTimeoutError";
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    clientSignal?.removeEventListener("abort", abortForClientDisconnect);
  }
}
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
  if (origin.protocol !== "https:" || !origin.hostname || origin.username || origin.password ||
      origin.search || origin.hash || (origin.pathname !== "/" && origin.pathname !== "") ||
      (origin.port !== "" && origin.port !== "443") || origin.hostname.endsWith(".") ||
      origin.hostname === "localhost" || origin.hostname.endsWith(".localhost") ||
      origin.hostname.endsWith(".local") || origin.hostname.endsWith(".workers.dev") ||
      origin.hostname.startsWith("127.") || origin.hostname === "0.0.0.0" ||
      origin.hostname.startsWith("10.") || origin.hostname.startsWith("192.168.") ||
      /^172\.(1[6-9]|2[0-9]|3[01])\./.test(origin.hostname) ||
      origin.hostname.includes(":") || origin.hostname.startsWith("[") ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(origin.hostname) || !origin.hostname.includes(".")) return null;
  return origin;
}
export function validateIngressRequest(request, env) {
  if (typeof request?.url !== "string" || request.url.length > MAX_REQUEST_URL_LENGTH) {
    return { ok: false, response: json({ error: "request_url_too_long" }, 414) };
  }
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
    const value = incoming.searchParams.get(key);
    if (value.length === 0 || value.length > MAX_QUERY_VALUE_LENGTH || /[\u0000-\u001f\u007f]/.test(value)) {
      return { ok: false, response: json({ error: "query_parameter_value_invalid" }, 400) };
    }
  }
  if (incoming.pathname === "/v1/auth/websocket-ticket") {
    const mediaType = (request.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
    if (mediaType !== "application/json") {
      return { ok: false, response: json({ error: "json_content_type_required" }, 415) };
    }
    const contentLength = request.headers.get("content-length");
    if (contentLength !== null) {
      if (!/^\d+$/.test(contentLength)) {
        return { ok: false, response: json({ error: "invalid_content_length" }, 400) };
      }
      if (Number(contentLength) > MAX_TICKET_REQUEST_BODY_BYTES) {
        return { ok: false, response: json({ error: "ticket_request_body_too_large" }, 413) };
      }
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

async function readBoundedBody(request, maximumBytes) {
  if (!request.body) return { ok: true, body: null };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        return { ok: false, tooLarge: true };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, tooLarge: false };
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, body };
}
const worker = {
  async fetch(request, env) {
    const validation = validateIngressRequest(request, env);
    if (!validation.ok) return validation.response;
    try {
      let upstreamRequest;
      if (request.method === "POST" && new URL(request.url).pathname === "/v1/auth/websocket-ticket") {
        const bounded = await readBoundedBody(request, MAX_TICKET_REQUEST_BODY_BYTES);
        if (!bounded.ok) {
          return bounded.tooLarge
            ? json({ error: "ticket_request_body_too_large" }, 413)
            : json({ error: "ticket_request_body_unreadable" }, 400);
        }
        const headers = new Headers(request.headers);
        for (const name of [...headers.keys()]) {
          if (!UPSTREAM_HEADER_ALLOWLIST.has(name.toLowerCase())) headers.delete(name);
        }
        // Never trust a caller-supplied Content-Length after streaming validation.
        headers.delete("content-length");
        upstreamRequest = new Request(validation.target.toString(), {
          method: "POST",
          headers,
          body: bounded.body,
        });
      } else {
        upstreamRequest = new Request(validation.target.toString(), request);
        for (const name of [...upstreamRequest.headers.keys()]) {
          if (!UPSTREAM_HEADER_ALLOWLIST.has(name.toLowerCase())) {
            upstreamRequest.headers.delete(name);
          }
        }
      }
      const upstreamResponse = await fetchOriginWithTimeout(upstreamRequest, { clientSignal: request.signal });
      // API and WebSocket endpoints must never redirect clients around the ingress.
      // Reject redirects so the configured origin hostname is not exposed to clients.
      if (upstreamResponse.status >= 300 && upstreamResponse.status < 400 && upstreamResponse.status !== 304) {
        return json({ error: "origin_redirect_not_allowed" }, 502);
      }
      return upstreamResponse;
    } catch (error) {
      if (error instanceof Error && error.name === "OriginFetchTimeoutError") {
        return json({ error: "origin_timeout" }, 504);
      }
      return json({ error: "origin_unavailable" }, 502);
    }
  },
};
export default worker;
