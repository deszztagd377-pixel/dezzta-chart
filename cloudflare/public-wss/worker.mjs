const TICKET_TTL_MS = 30_000;
const MAX_MESSAGE_BYTES = 4_096;
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let jwksCache = { expiresAt: 0, keys: [] };

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}
function corsJson(payload, status, request) {
  const response = json(payload, status);
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", request.headers.get("origin") || "null");
  headers.set("vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
}
function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}
async function firebaseKeys(now = Date.now()) {
  if (jwksCache.expiresAt > now && jwksCache.keys.length) return jwksCache.keys;
  const response = await fetch(FIREBASE_JWKS_URL, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("Firebase signing keys unavailable.");
  const payload = await response.json();
  if (!Array.isArray(payload.keys)) throw new Error("Firebase signing keys malformed.");
  const cacheControl = response.headers.get("cache-control") || "";
  const match = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = Math.min(Number(match?.[1] || 3600), 3600) * 1000;
  jwksCache = { keys: payload.keys, expiresAt: now + Math.max(60_000, maxAgeMs) };
  return jwksCache.keys;
}
export async function verifyFirebaseIdToken(token, projectId, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof token !== "string" || token.length > 8_192 || typeof projectId !== "string" || !/^[a-z0-9-]{3,64}$/.test(projectId)) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = decodeJsonPart(parts[0]);
    const claims = decodeJsonPart(parts[1]);
    if (header.alg !== "RS256" || typeof header.kid !== "string" ||
        claims.aud !== projectId || claims.iss !== "https://securetoken.google.com/" + projectId ||
        typeof claims.sub !== "string" || claims.sub.length < 1 || claims.sub.length > 128 ||
        !Number.isSafeInteger(claims.exp) || !Number.isSafeInteger(claims.iat) ||
        claims.exp <= nowSeconds - 60 || claims.iat > nowSeconds + 60 ||
        claims.exp - claims.iat > 3_700) return null;
    const jwk = (await firebaseKeys()).find((key) => key.kid === header.kid && key.kty === "RSA" && key.use === "sig");
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const signed = new TextEncoder().encode(parts[0] + "." + parts[1]);
    const signature = decodeBase64Url(parts[2]);
    if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed)) return null;
    return { uid: claims.sub };
  } catch {
    return null;
  }
}
function bearerToken(request) {
  const value = request.headers.get("authorization") || "";
  return value.startsWith("Bearer ") ? value.slice(7) : "";
}
function validOrigin(request, env) {
  const origin = request.headers.get("origin");
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean);
  return typeof origin === "string" && allowed.includes(origin);
}
function hasCredentialQuery(url) {
  return [...url.searchParams.keys()].some((key) => /token|ticket|key|secret|auth/i.test(key));
}
const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (hasCredentialQuery(url)) return json({ error: "credentials_in_query_not_allowed" }, 400);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
      "access-control-allow-origin": validOrigin(request, env) ? request.headers.get("origin") : "null",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "Authorization, Content-Type",
      "vary": "Origin",
    }});
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ status: "ok", transport: "websocket", providerConnected: false, dataStatus: "provider_not_configured" });
    }
    if (url.pathname === "/v1/auth/websocket-ticket" && request.method === "POST") {
      if (!validOrigin(request, env)) return json({ error: "origin_not_allowed" }, 403);
      const identity = await verifyFirebaseIdToken(bearerToken(request), env.FIREBASE_PROJECT_ID);
      if (!identity) return corsJson({ error: "unauthorized" }, 401, request);
      const session = env.ACCOUNT_SESSION.get(env.ACCOUNT_SESSION.idFromName(identity.uid));
      const issued = await session.fetch("https://session.internal/ticket", { method: "POST" });
      if (!issued.ok) return corsJson({ error: "ticket_unavailable" }, 503, request);
      return corsJson({ ...(await issued.json()), uid: identity.uid }, 200, request);
    }
    if (url.pathname === "/ws/market-data" && request.method === "GET") {
      if (!validOrigin(request, env)) return json({ error: "origin_not_allowed" }, 403);
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return json({ error: "websocket_upgrade_required" }, 426);
      const protocols = (request.headers.get("sec-websocket-protocol") || "").split(",").map((value) => value.trim());
      if (!protocols.includes("dezzta.v1")) return json({ error: "protocol_required" }, 400);
      const ticketProtocol = protocols.find((value) => value.startsWith("dezzta-ticket."));
      if (!ticketProtocol || ticketProtocol.length > 256) return json({ error: "ticket_required" }, 401);
      const ticketParts = ticketProtocol.slice("dezzta-ticket.".length).split(".");
      if (ticketParts.length !== 2 || !/^[A-Za-z0-9_-]{1,180}$/.test(ticketParts[0]) ||
          !/^[0-9a-f]{64}$/.test(ticketParts[1])) return json({ error: "invalid_ticket" }, 401);
      let uid;
      try { uid = new TextDecoder().decode(decodeBase64Url(ticketParts[0])); } catch { return json({ error: "invalid_ticket" }, 401); }
      if (!uid || uid.length > 128 || !/^[\x21-\x7E]+$/.test(uid)) return json({ error: "invalid_ticket" }, 401);
      const ticket = ticketParts[1];
      const session = env.ACCOUNT_SESSION.get(env.ACCOUNT_SESSION.idFromName(uid));
      const headers = new Headers(request.headers);
      headers.set("x-dezzta-internal-ticket", ticket);
      headers.set("x-dezzta-internal-protocol", "dezzta.v1");
      return session.fetch(new Request("https://session.internal/connect", { method: "GET", headers }));
    }
    return json({ error: "not_found" }, 404);
  },
};
export class AccountSession {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/ticket" && request.method === "POST") {
      const ticket = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
      const key = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const now = Date.now();
      const existing = await this.ctx.storage.list({ prefix: "ticket:" });
      for (const [name, record] of existing) if (!record || record.expiresAt <= now) await this.ctx.storage.delete(name);
      await this.ctx.storage.put("ticket:" + key, { expiresAt: now + TICKET_TTL_MS });
      return json({ ticket, expiresAt: now + TICKET_TTL_MS, purpose: "market-data" });
    }
    if (url.pathname === "/connect" && request.method === "GET") {
      const ticket = request.headers.get("x-dezzta-internal-ticket") || "";
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
      const key = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const recordKey = "ticket:" + key;
      const record = await this.ctx.storage.get(recordKey);
      if (!record || record.expiresAt <= Date.now()) return json({ error: "ticket_expired_or_replayed" }, 401);
      await this.ctx.storage.delete(recordKey);
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return json({ error: "websocket_upgrade_required" }, 426);
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      for (const socket of this.ctx.getWebSockets()) if (socket !== server) socket.close(4001, "replaced_by_reconnect");
      server.send(JSON.stringify({ type: "market_data.status", version: 1, connected: true, providerConnected: false, dataStatus: "provider_not_configured" }));
      return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": "dezzta.v1" } });
    }
    return json({ error: "not_found" }, 404);
  }
  webSocketMessage(socket, message) {
    const bytes = typeof message === "string" ? new TextEncoder().encode(message).byteLength : message.byteLength;
    if (bytes > MAX_MESSAGE_BYTES) { socket.close(1009, "message_too_large"); return; }
    let payload;
    try { payload = JSON.parse(String(message)); } catch { socket.close(1003, "invalid_json"); return; }
    if (!payload || payload.type !== "market_data.subscribe" || payload.version !== 1 ||
        typeof payload.seriesKey !== "string" || payload.seriesKey.length > 128 ||
        !/^[A-Za-z0-9._:-]+$/.test(payload.seriesKey)) {
      socket.send(JSON.stringify({ type: "market_data.error", version: 1, code: "invalid_request", retryable: false }));
      return;
    }
    socket.send(JSON.stringify({ type: "market_data.error", version: 1, code: "provider_not_configured", retryable: true }));
  }
  webSocketClose() {}
  webSocketError(socket) { try { socket.close(1011, "websocket_runtime_error"); } catch {} }
}
export default worker;
