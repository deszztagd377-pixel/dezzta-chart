import { QuoteSubscriptionRegistry } from "./quote-subscription-registry.mjs";
const SIGNALR_RECORD_SEPARATOR = "\u001e";
const HUB_URL = "https://biquote.io/hubs/tick";
const AUTH_TIMEOUT_MS = 8_000;
const CONTROL_STOP_TIMEOUT_MS = 5_000;
// Strike documents at most 10 concurrent L3 WSS connections per IP.
// Keep two slots of headroom; the global control DO enforces this across sessions.
// One active MPOFAE control socket per subject; enforce the product's 20-user concurrent ceiling globally.
const MAX_ACTIVE_MPOFAE_SESSIONS = 20;
const MAX_ACTIVE_STRIKE_L3_SESSIONS = 8;

export function parseSignalRFrames(payload) {
  if (typeof payload !== "string") throw new TypeError("SignalR frame must be text");
  const frames = [];
  for (const raw of payload.split(SIGNALR_RECORD_SEPARATOR)) {
    if (!raw) continue;
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new TypeError("SignalR frame must be a JSON object");
    }
    frames.push(value);
  }
  return frames;
}

export function parseBiquoteTick(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("BIQUOTE tick must be an object");
  }
  const symbol = value.symbol;
  const bid = value.bid;
  const ask = value.ask;
  const timestamp = value.timestamp;
  if (typeof symbol !== "string" || !/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(symbol) ||
      typeof bid !== "number" || !Number.isFinite(bid) || bid <= 0 ||
      typeof ask !== "number" || !Number.isFinite(ask) || ask < bid ||
      typeof timestamp !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(timestamp)) {
    throw new TypeError("BIQUOTE tick failed validation");
  }
  const providerTimestampSeconds = Date.parse(timestamp) / 1000;
  if (!Number.isSafeInteger(providerTimestampSeconds) || providerTimestampSeconds <= 0) {
    throw new TypeError("BIQUOTE provider timestamp is invalid");
  }
  return {
    symbol,
    bid: String(bid),
    ask: String(ask),
    mid: String((bid + ask) / 2),
    providerTimestampSeconds,
  };
}

const SOCKET_CLOSE_CONFIRM_TIMEOUT_MS = 1_000;

async function closeWebSocketAndConfirm(socket, code, reason) {
  if (!socket || socket.readyState === 3) return true;
  let resolveClosed;
  const closed = new Promise(resolve => { resolveClosed = resolve; });
  try {
    socket.addEventListener?.("close", () => resolveClosed(true), { once: true });
  } catch {}
  try {
    if (socket.readyState < 2) socket.close(code, reason);
  } catch {
    return false;
  }
  if (socket.readyState === 3) return true;
  const timedOut = new Promise(resolve =>
    setTimeout(() => resolve(false), SOCKET_CLOSE_CONFIRM_TIMEOUT_MS),
  );
  await Promise.race([closed, timedOut]);
  return socket.readyState === 3;
}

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

function validQuoteIdentity(value, canonicalId) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value).sort().join(",");
  return keys === "canonicalInstrumentId,dataset,provider,venue" &&
    value.provider === "biquote" &&
    value.dataset === "INDICATIVE" &&
    value.canonicalInstrumentId === canonicalId &&
    typeof value.venue === "string" &&
    /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value.venue);
}

const validFirebaseSubject = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);

export class BiquoteQuoteHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.upstream = null;
    this.starting = null;
    this.startingKey = null;
    this.upstreamKey = null;
    this.upstreamRawSymbol = null;
    this.upstreamQuoteIdentity = null;
    this.frameQueue = [];
    this.frameWaiters = [];
    this.rawSymbol = null;
    this.quoteIdentity = null;
    this.stopping = false;
    this.generation = 0;
    this.leaseToken = null;
    this.hubKey = "biquote:indicative:global";
    this.registry = new QuoteSubscriptionRegistry();
    this.subscriptionQueue = Promise.resolve();
    this.nextInvocationId = 1;
    this.subscribedSymbols = new Set();
    this.subscriptionUncertain = false;
    this.pendingControlStops = new Map();

    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS latest_quotes (" +
      "canonical_id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL, " +
      "provider_timestamp_seconds INTEGER NOT NULL, received_at_ns TEXT NOT NULL)",
    );
    const restored = [];
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = typeof socket.deserializeAttachment === "function" ? socket.deserializeAttachment() : null;
      if (attachment?.authorized === true) {
        const consumerId = typeof attachment.consumerId === "string"
          ? attachment.consumerId
          : crypto.randomUUID();
        if (consumerId !== attachment.consumerId) {
          socket.serializeAttachment({ ...attachment, consumerId });
        }
        restored.push({
          consumerId,
          canonicalId: attachment.canonicalId,
          rawSymbol: attachment.rawSymbol,
          identity: attachment.quoteIdentity,
        });
      }
    }
    this.registry.restore(restored);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/mpofae-control" && request.method === "GET") {
      return this.openMpoFaeControlSession(request);
    }
    if (url.pathname === "/internal/disconnect-subject" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
      if (!validFirebaseSubject(body?.subject)) return json({ error: "invalid_subject" }, 400);
      const mode = body.mode || "all";
      if (!["quotes", "mpofae", "all"].includes(mode)) return json({ error: "invalid_disconnect_mode" }, 400);
      const result = await this.disconnectSubject(body.subject, mode);
      return json(result, result.shutdownConfirmed ? 200 : 503);
    }
    if (url.pathname === "/internal/stop" && request.method === "POST") {
      const downstream = await this.closeAllSockets(1012, "WebSocket server is disabled");
      const upstream = await this.stopUpstream("server_master_off", 1012);
      const stopped = downstream.failed === 0 && upstream.leaseCleanup?.confirmed === true &&
        upstream.upstreamCloseFailed !== true;
      return json({
        stopped,
        downstreamCloseRequests: downstream.requested,
        downstreamCloseFailures: downstream.failed,
        upstreamWasPresent: upstream.upstreamWasPresent,
        upstreamCloseRequested: upstream.upstreamCloseRequested,
        upstreamCloseFailed: upstream.upstreamCloseFailed,
        upstreamStateCleared: true,
        leaseCleanup: upstream.leaseCleanup,
      }, stopped ? 200 : 503);
    }
    if (url.pathname !== "/connect" || request.method !== "GET") {
      return json({ error: "not_found" }, 404);
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "websocket_upgrade_required" }, 426);
    }
    const canonicalId = url.searchParams.get("canonicalInstrumentId");
    if (typeof canonicalId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(canonicalId)) {
      return json({ error: "invalid_canonical_instrument" }, 400);
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      canonicalId,
      authorized: false,
      connectedAtMs: Date.now(),
      origin: request.headers.get("Origin") || "native",
    });
    await this.ctx.storage.setAlarm(Date.now() + AUTH_TIMEOUT_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  openMpoFaeControlSession(request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "websocket_upgrade_required" }, 426);
    }
    const subjectId = request.headers.get("X-Session-Subject");
    const sessionId = request.headers.get("X-Session-Id");
    let providers;
    try { providers = JSON.parse(request.headers.get("X-Session-Providers") || "[]"); } catch {
      return json({ error: "invalid_provider_list" }, 400);
    }
    if (!validFirebaseSubject(subjectId) ||
        typeof sessionId !== "string" || !/^[0-9a-f-]{36}$/i.test(sessionId) ||
        !Array.isArray(providers) || providers.length < 1 || providers.length > 4 ||
        providers.some(provider => !["lighter", "strike_finance", "alcor_exchange", "hibachi"].includes(provider)) ||
        new Set(providers).size !== providers.length) {
      return json({ error: "invalid_control_session" }, 400);
    }
    const activeSession = this.ctx.getWebSockets().some(socket => {
      const attachment = typeof socket.deserializeAttachment === "function" ? socket.deserializeAttachment() : null;
      return attachment?.role === "mpofae-control" && attachment.subjectId === subjectId;
    });
    if (activeSession) return json({ error: "mpofae_session_already_active" }, 409);
    const activeMpoFaeSessions = this.ctx.getWebSockets().filter(socket => {
      if (socket.readyState === 3 || typeof socket.deserializeAttachment !== "function") return false;
      return socket.deserializeAttachment()?.role === "mpofae-control";
    }).length;
    if (activeMpoFaeSessions >= MAX_ACTIVE_MPOFAE_SESSIONS) {
      return json({
        error: "mpofae_concurrent_user_capacity_reached",
        limit: MAX_ACTIVE_MPOFAE_SESSIONS,
      }, 429);
    }
    if (providers.includes("strike_finance")) {
      const activeStrikeSessions = this.ctx.getWebSockets().filter(socket => {
        if (socket.readyState === 3 || typeof socket.deserializeAttachment !== "function") return false;
        const attachment = socket.deserializeAttachment();
        return attachment?.role === "mpofae-control" &&
          Array.isArray(attachment.providers) && attachment.providers.includes("strike_finance");
      }).length;
      if (activeStrikeSessions >= MAX_ACTIVE_STRIKE_L3_SESSIONS) {
        return json({
          error: "provider_connection_capacity_reached",
          provider: "strike_finance",
          limit: MAX_ACTIVE_STRIKE_L3_SESSIONS,
        }, 429);
      }
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      role: "mpofae-control", subjectId, sessionId, providers, connectedAtMs: Date.now(),
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  async disconnectSubject(subjectId, mode = "all") {
    const matches = this.ctx.getWebSockets().filter(socket => {
      const attachment = socket.deserializeAttachment();
      if (attachment?.subjectId !== subjectId) return false;
      if (mode === "quotes") return attachment.role !== "mpofae-control";
      if (mode === "mpofae") return attachment.role === "mpofae-control";
      return true;
    });
    const controlSockets = matches.filter(socket => socket.deserializeAttachment()?.role === "mpofae-control");
    const controlResults = await Promise.all(controlSockets.map(socket => this.requestControlStop(socket, "account_off")));
    let releaseFailures = 0;
    for (const socket of matches) {
      const attachment = socket.deserializeAttachment();
      if (attachment?.authorized === true && attachment.consumerId) {
        try { await this.releaseConsumer(attachment.consumerId); } catch { releaseFailures += 1; }
      }
    }
    const closeResults = await Promise.all(matches.map(socket =>
      closeWebSocketAndConfirm(socket, 1012, "Account market feed disabled"),
    ));
    const remaining = this.ctx.getWebSockets().filter(socket => {
      const attachment = socket.deserializeAttachment();
      if (attachment?.subjectId !== subjectId) return false;
      if (mode === "quotes") return attachment.role !== "mpofae-control";
      if (mode === "mpofae") return attachment.role === "mpofae-control";
      return true;
    });
    const shutdownConfirmed = releaseFailures === 0 && controlResults.every(Boolean) && closeResults.every(Boolean) && remaining.length === 0;
    return {
      subjectId, mode, shutdownConfirmed, disconnectedSessions: matches.length,
      closeFailures: closeResults.filter(result => !result).length,
      controlStopFailures: controlResults.filter(result => !result).length,
      releaseFailures, remainingSessions: remaining.length,
    };
  }

  async consumeTicket(ticket, canonicalId, venue, origin) {
    if (typeof ticket !== "string" || !/^[0-9a-f]{64}$/.test(ticket)) return null;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
    const ticketHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    const now = Date.now();
    const validAtNs = (BigInt(now) * 1_000_000n).toString();
    // Resolve the active provider mapping before consuming the one-time ticket.
    // The matching EXISTS in the UPDATE closes the mapping-change race between
    // this read and the atomic ticket consumption.
    const mappingResult = await this.env.DB.prepare(
      "SELECT DISTINCT p.raw_symbol AS rawSymbol FROM provider_symbol_mappings p " +
      "JOIN instruments i ON i.canonical_id = p.canonical_id " +
      "WHERE p.canonical_id = ? AND p.provider = 'biquote' AND p.dataset = 'INDICATIVE' " +
      "AND p.valid_from_ns <= ? AND (p.valid_to_ns IS NULL OR p.valid_to_ns > ?) " +
      "AND i.is_active = 1 AND lower(i.venue) = ? LIMIT 2",
    ).bind(canonicalId, validAtNs, validAtNs, venue).all();
    // Overlapping active mappings are an integrity ambiguity. Never pick an
    // arbitrary row and consume a one-time ticket against uncertain routing.
    const mappings = mappingResult?.results;
    if (!Array.isArray(mappings) || mappings.length !== 1) return null;
    const mapping = mappings[0];
    if (typeof mapping.rawSymbol !== "string" ||
        !/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(mapping.rawSymbol)) return null;

    const consumed = await this.env.DB.prepare(
      "UPDATE websocket_tickets SET consumed_at_ms = ? " +
      "WHERE ticket_hash = ? AND canonical_id = ? AND purpose = 'biquote-quote' " +
      "AND expires_at_ms > ? AND consumed_at_ms IS NULL " +
      "AND origin = ? " +
       "AND EXISTS (SELECT 1 FROM account_market_feed_controls a " +
       "WHERE a.subject_id = websocket_tickets.subject_id AND a.provider = 'biquote' AND a.enabled = 1) " +
      "AND EXISTS (SELECT 1 FROM instrument_entitlements e " +
      "JOIN instruments i ON i.canonical_id = e.canonical_id " +
      "WHERE e.subject_id = websocket_tickets.subject_id " +
      "AND e.canonical_id = websocket_tickets.canonical_id " +
      "AND e.status = 'active' AND i.is_active = 1 AND lower(i.venue) = ?) " +
      "AND EXISTS (SELECT 1 FROM provider_symbol_mappings p " +
      "JOIN instruments i ON i.canonical_id = p.canonical_id " +
      "WHERE p.canonical_id = websocket_tickets.canonical_id " +
      "AND p.provider = 'biquote' AND p.dataset = 'INDICATIVE' " +
      "AND p.raw_symbol = ? AND p.valid_from_ns <= ? " +
      "AND (p.valid_to_ns IS NULL OR p.valid_to_ns > ?) " +
      "AND i.is_active = 1 AND lower(i.venue) = ?) " +
      "RETURNING subject_id, canonical_id",
    ).bind(now, ticketHash, canonicalId, now, origin, venue,
      mapping.rawSymbol, validAtNs, validAtNs, venue).first();
    if (!consumed) return null;
    return { subjectId: consumed.subject_id, canonicalId, rawSymbol: mapping.rawSymbol };
  }

  async serverEnabled() {
    const row = await this.env.DB.prepare(
      "SELECT enabled FROM websocket_server_control WHERE id = 1",
    ).first();
    return row?.enabled === 1;
  }

  async webSocketMessage(socket, message) {
    const attachment = socket.deserializeAttachment();
    if (attachment?.role === "mpofae-control") {
      if (this.resolveControlStop(socket, message)) return;
      if (message === "ping") { try { socket.send("pong"); } catch {} return; }
      socket.close(4400, "Invalid MPOFAE control message");
      return;
    }
    if (!attachment || typeof attachment.canonicalId !== "string") {
      socket.close(4401, "Quote authentication required");
      return;
    }
    if (message === "ping") {
      if (attachment.authorized !== true) {
        socket.close(4401, "Quote authentication required");
        return;
      }
      if (!(await this.serverEnabled())) {
        socket.close(1012, "WebSocket server is disabled");
        await this.stopUpstream("server_master_off", 1012);
        return;
      }
      let accountFeedEnabled = false;
      try {
        const accountControl = await this.env.DB.prepare(
          "SELECT enabled FROM account_market_feed_controls WHERE subject_id = ? AND provider = 'biquote'",
        ).bind(attachment.subjectId).first();
        accountFeedEnabled = accountControl?.enabled === 1;
      } catch {}
      if (!accountFeedEnabled) {
        socket.close(1012, "Account feed is disabled");
        try { await this.releaseConsumer(attachment.consumerId); } catch {}
        return;
      }
      try {
        await this.ensureUpstream(
          attachment.rawSymbol,
          attachment.quoteIdentity,
          attachment.consumerId,
          attachment.canonicalId,
        );
      } catch {
        socket.close(1013, "BIQUOTE provider reconnect failed");
        return;
      }
      if (this.upstream?.readyState === 1) {
        try { this.upstream.send(JSON.stringify({ type: 6 }) + SIGNALR_RECORD_SEPARATOR); } catch {}
      }
      socket.send(JSON.stringify({ type: "market_data.quote.pong", version: 1 }));
      return;
    }

    let payload;
    try {
      if (typeof message !== "string" || message.length > 4096) throw new Error("message_limit");
      payload = JSON.parse(message);
    } catch {
      socket.close(4400, "Invalid quote control message");
      return;
    }

    if (attachment.authorized !== true && payload?.type === "auth") {
      if (!validQuoteIdentity(payload.quoteIdentity, attachment.canonicalId)) {
        socket.close(4403, "BIQUOTE quote identity is invalid");
        return;
      }
      if (this.env.BIQUOTE_SOURCE_APPROVED !== "true") {
        socket.send(JSON.stringify({
          type: "market_data.quote.error",
          version: 1,
          code: "provider_not_approved",
          retryable: false,
        }));
        socket.close(1013, "BIQUOTE source is not approved");
        return;
      }
      if (!(await this.serverEnabled())) {
        socket.close(1012, "WebSocket server is disabled");
        return;
      }
      let ticket;
      try {
        ticket = await this.consumeTicket(
          payload.ticket,
          attachment.canonicalId,
          payload.quoteIdentity.venue,
          attachment.origin || "native",
        );
      } catch {
        socket.close(1013, "Quote ticket protection unavailable");
        return;
      }
      if (!ticket) {
        socket.close(4401, "Quote ticket is invalid, expired or revoked");
        return;
      }
      const nextAttachment = {
        ...attachment,
        authorized: true,
        subjectId: ticket.subjectId,
        rawSymbol: ticket.rawSymbol,
        quoteIdentity: payload.quoteIdentity,
        consumerId: crypto.randomUUID(),
        authenticatedAtMs: Date.now(),
      };
      socket.serializeAttachment(nextAttachment);
      socket.send(JSON.stringify({
        type: "market_data.quote.authenticated",
        version: 1,
        canonicalInstrumentId: attachment.canonicalId,
      }));
      const snapshot = this.ctx.storage.sql.exec(
        "SELECT payload FROM latest_quotes WHERE canonical_id = ?",
        attachment.canonicalId,
      ).toArray()[0];
      if (snapshot) {
        try {
          const event = JSON.parse(snapshot.payload);
          socket.send(JSON.stringify({ ...event, deliveryMode: "snapshot" }));
        } catch {
          socket.close(1011, "Stored quote snapshot is corrupt");
          return;
        }
      }
      try {
        await this.ensureUpstream(
          ticket.rawSymbol,
          payload.quoteIdentity,
          nextAttachment.consumerId,
          attachment.canonicalId,
        );
      } catch {
        socket.send(JSON.stringify({
          type: "market_data.quote.error",
          version: 1,
          code: "provider_unavailable",
          retryable: true,
        }));
        socket.close(1013, "BIQUOTE provider unavailable");
      }
      await this.refreshAuthAlarm();
      return;
    }

    if (attachment.authorized === true && payload?.type === "auth.renew") {
      if (this.env.BIQUOTE_SOURCE_APPROVED !== "true" || !(await this.serverEnabled())) {
        socket.close(1012, "WebSocket server is disabled");
        await this.stopUpstream("server_master_off", 1012);
        return;
      }
      let renewed;
      try {
        renewed = await this.consumeTicket(
          payload.ticket,
          attachment.canonicalId,
          attachment.quoteIdentity?.venue,
          attachment.origin || "native",
        );
      } catch {
        socket.close(1013, "Quote ticket protection unavailable");
        return;
      }
      if (!renewed || renewed.subjectId !== attachment.subjectId) {
        socket.close(4401, "Quote authentication renewal rejected");
        return;
      }
      // A renewed ticket is resolved against the currently active provider
      // mapping. If that mapping changed, this socket's existing subscription
      // and registry demand are stale; force a fresh authenticated handshake
      // rather than silently retaining the old raw symbol.
      if (renewed.rawSymbol !== attachment.rawSymbol) {
        socket.close(4401, "Quote mapping changed; reconnect required");
        return;
      }
      socket.serializeAttachment({ ...attachment, authenticatedAtMs: Date.now() });
      socket.send(JSON.stringify({
        type: "market_data.quote.auth.renewed",
        version: 1,
        canonicalInstrumentId: attachment.canonicalId,
      }));
      return;
    }

    socket.close(1008, "Unsupported quote socket message");
  }

  async enqueueSubscriptionOperation(operation) {
    const pending = this.subscriptionQueue.then(operation, operation);
    this.subscriptionQueue = pending.catch(() => {});
    return pending;
  }

  async ensureUpstream(symbol, quoteIdentity = this.quoteIdentity, consumerId, canonicalId) {
    return this.enqueueSubscriptionOperation(async () => {
      const id = canonicalId || quoteIdentity?.canonicalInstrumentId;
      if (this.env.BIQUOTE_SOURCE_APPROVED !== "true" || !(await this.serverEnabled())) {
        throw new Error("BIQUOTE provider activation or Server Master is disabled");
      }
      if (!id || !validQuoteIdentity(quoteIdentity, id) ||
          typeof consumerId !== "string" || !consumerId) {
        throw new Error("Canonical quote identity or consumer ID is unavailable");
      }
      const acquired = this.registry.acquire(consumerId, id, symbol, quoteIdentity);
      try {
        if (!this.upstream || this.upstream.readyState !== 1) {
          await this.startUpstream();
        }
        // Wire state, not registry mutation, is authoritative here. A restored
        // consumer can already exist in the registry while a newly reconnected
        // upstream has no corresponding subscription yet.
        if (!this.subscribedSymbols.has(symbol)) {
          await this.invokeSubscription("Subscribe", [symbol]);
          this.subscribedSymbols.add(symbol);
        }
      } catch (error) {
        this.registry.release(consumerId);
        await this.closeAuthorizedSockets(1013, "BIQUOTE subscription state could not be confirmed");
        await this.stopUpstream("provider_start_or_subscribe_failed", 1013);
        throw error;
      }
    });
  }

  async invokeHubMethod(target, args = []) {
    if (!this.upstream || this.upstream.readyState !== 1) {
      throw new Error("BIQUOTE provider connection is not ready");
    }
    const invocationId = String(this.nextInvocationId++);
    this.upstream.send(JSON.stringify({
      type: 1,
      invocationId,
      target,
      arguments: args,
    }) + SIGNALR_RECORD_SEPARATOR);
    const acknowledgement = await this.waitForFrame(
      frame => frame.type === 3 && String(frame.invocationId) === invocationId,
      10_000,
    );
    if (!acknowledgement || acknowledgement.error) {
      throw new Error(`BIQUOTE ${target} acknowledgement failed`);
    }
    return acknowledgement.result;
  }

  async invokeSubscription(target, symbols) {
    if (!Array.isArray(symbols) || symbols.length === 0) return;
    if (!["Subscribe", "Unsubscribe"].includes(target)) {
      throw new TypeError("Unsupported BIQUOTE subscription operation");
    }
    if (target === "Subscribe" &&
        (this.env.BIQUOTE_SOURCE_APPROVED !== "true" || !(await this.serverEnabled()))) {
      throw new Error("BIQUOTE provider activation or Server Master is disabled");
    }
    const expected = new Set(this.subscribedSymbols);
    for (const symbol of symbols) {
      if (target === "Subscribe") expected.add(symbol);
      else expected.delete(symbol);
    }
    await this.invokeHubMethod(target, [symbols]);
    await this.reconcileProviderSubscriptions(expected);
  }

  async reconcileProviderSubscriptions(expectedSymbols) {
    const expected = [...expectedSymbols].sort();
    let actual = await this.invokeHubMethod("GetSubscriptions", []);
    const validate = value => {
      if (!Array.isArray(value) ||
          value.some(symbol => typeof symbol !== "string" ||
            !/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(symbol)) ||
          new Set(value).size !== value.length) {
        throw new Error("BIQUOTE GetSubscriptions returned an invalid subscription list");
      }
      return [...value].sort();
    };
    actual = validate(actual);
    const expectedSet = new Set(expected);
    const actualSet = new Set(actual);
    const extras = actual.filter(symbol => !expectedSet.has(symbol));
    const missing = expected.filter(symbol => !actualSet.has(symbol));
    if (extras.length) await this.invokeHubMethod("Unsubscribe", [extras]);
    if (missing.length) await this.invokeHubMethod("Subscribe", [missing]);
    actual = validate(await this.invokeHubMethod("GetSubscriptions", []));
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error("BIQUOTE provider subscriptions did not reconcile to active demand");
    }
  }

  async releaseConsumer(consumerId) {
    return this.enqueueSubscriptionOperation(async () => {
      const released = this.registry.release(consumerId);
      if (!released.released) return released;
      if (released.removedSymbol && this.subscribedSymbols.has(released.rawSymbol)) {
        try {
          await this.invokeSubscription("Unsubscribe", [released.rawSymbol]);
          this.subscribedSymbols.delete(released.rawSymbol);
        } catch (error) {
          this.subscriptionUncertain = true;
          await this.closeAuthorizedSockets(1013, "BIQUOTE unsubscribe state could not be confirmed");
          await this.stopUpstream("provider_unsubscribe_uncertain", 1013);
          throw error;
        }
      }
      if (this.registry.consumerCount === 0) {
        await this.stopUpstream("no_active_quote_consumers", 1000);
      }
      return released;
    });
  }

  async startUpstream() {
    const generation = this.generation;
    if (this.upstream) {
      try { this.upstream.close(1012, "Replacing disconnected BIQUOTE provider socket"); } catch {}
      this.upstream = null;
    }
    this.subscribedSymbols.clear();
    const leaseToken = crypto.randomUUID();
    const claim = await this.env.DB.prepare(
      "INSERT INTO provider_hub_leases (hub_key, lease_token, updated_at_ms) VALUES (?, ?, ?) " +
      "ON CONFLICT(hub_key) DO UPDATE SET lease_token = excluded.lease_token, " +
      "updated_at_ms = excluded.updated_at_ms RETURNING hub_key, lease_token",
    ).bind(this.hubKey, leaseToken, Date.now()).first();
    if (!claim) throw new Error("BIQUOTE global hub lease could not be acquired");
    this.leaseToken = claim.lease_token;
    await this.ctx.storage.put("activeHubLease", {
      hubKey: this.hubKey,
      leaseToken: claim.lease_token,
    });
    const response = await fetch(HUB_URL, {
      headers: { Upgrade: "websocket" },
      redirect: "error",
    });
    if (response.status !== 101 || !response.webSocket) {
      throw new Error("BIQUOTE SignalR WebSocket handshake failed");
    }
    const socket = response.webSocket;
    if (generation !== this.generation || !(await this.serverEnabled()) || this.env.BIQUOTE_SOURCE_APPROVED !== "true") {
      try { socket.close(1012, "Quote server disabled during provider connect"); } catch {}
      throw new Error("BIQUOTE quote server was disabled during provider connect");
    }
    socket.accept();
    this.upstream = socket;
    this.frameQueue = [];
    this.frameWaiters = [];
    this.nextInvocationId = 1;
    socket.addEventListener("message", event => this.receiveUpstream(event.data));
    socket.addEventListener("close", () => {
      if (this.upstream === socket && !this.stopping) {
        this.upstream = null;
        this.subscribedSymbols.clear();
        this.subscriptionUncertain = true;
        void this.closeAuthorizedSockets(1013, "BIQUOTE provider disconnected");
        void this.clearActiveHub();
      }
    });
    socket.addEventListener("error", () => {
      if (this.upstream === socket && !this.stopping) {
        this.upstream = null;
        this.subscribedSymbols.clear();
        this.subscriptionUncertain = true;
        void this.closeAuthorizedSockets(1013, "BIQUOTE provider transport failed");
        void this.clearActiveHub();
      }
    });

    socket.send(JSON.stringify({ protocol: "json", version: 1 }) + SIGNALR_RECORD_SEPARATOR);
    const handshake = await this.waitForFrame(frame => Object.keys(frame).length === 0, 10_000);
    if (!handshake) throw new Error("BIQUOTE SignalR handshake was rejected");
    if (generation !== this.generation || !(await this.serverEnabled()) || this.env.BIQUOTE_SOURCE_APPROVED !== "true") {
      throw new Error("BIQUOTE quote server was disabled during provider handshake");
    }
    await this.restoreProviderDemand();
  }

  async restoreProviderDemand() {
    // Durable Object restart recovery: socket attachments are the durable
    // source of authorized demand; provider subscriptions are reconstructed.
    const demandedSymbols = [...new Set(this.registry.snapshot().map(item => item.rawSymbol))].sort();
    if (demandedSymbols.length) {
      await this.invokeSubscription("Subscribe", demandedSymbols);
      for (const symbol of demandedSymbols) this.subscribedSymbols.add(symbol);
    }
    this.subscriptionUncertain = false;
    return demandedSymbols;
  }

  receiveUpstream(data) {
    let frames;
    try { frames = parseSignalRFrames(String(data)); }
    catch {
      void this.stopUpstream("malformed_signalr_frame", 1011);
      return;
    }
    for (const frame of frames) {
      const waiterIndex = this.frameWaiters.findIndex(waiter => waiter.predicate(frame));
      if (waiterIndex >= 0) {
        const [waiter] = this.frameWaiters.splice(waiterIndex, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(frame);
      } else if (frame.type === 1 && frame.target === "ReceiveTick") {
        void this.publishTick(frame);
      } else if (frame.type === 7) {
        void this.stopUpstream("signalr_close_frame", 1013);
      }
    }
  }

  waitForFrame(predicate, timeoutMs) {
    const queuedIndex = this.frameQueue.findIndex(predicate);
    if (queuedIndex >= 0) return Promise.resolve(this.frameQueue.splice(queuedIndex, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        timer: setTimeout(() => {
          const index = this.frameWaiters.indexOf(waiter);
          if (index >= 0) this.frameWaiters.splice(index, 1);
          reject(new Error("BIQUOTE SignalR frame timed out"));
        }, timeoutMs),
      };
      this.frameWaiters.push(waiter);
    });
  }

  async publishTick(frame) {
    try {
      const args = frame.arguments;
      if (!Array.isArray(args) || args.length !== 1) throw new Error("invalid_receive_tick");
      const tick = parseBiquoteTick(args[0]);
      if (!this.registry.hasRawSymbol(tick.symbol)) return;
      const receivedAtNs = (BigInt(Date.now()) * 1_000_000n).toString();
      for (const identity of this.registry.identitiesForRawSymbol(tick.symbol)) {
        const event = {
          type: "market_data.quote.tick",
          version: 1,
          provider: "biquote",
          dataset: "INDICATIVE",
          venue: identity.venue,
          canonicalInstrumentId: identity.canonicalInstrumentId,
          quoteType: "indicative",
          bid: tick.bid,
          ask: tick.ask,
          mid: tick.mid,
          providerTimestampSeconds: tick.providerTimestampSeconds,
          receivedAtNs,
          deliveryMode: "live",
        };
        const write = this.ctx.storage.sql.exec(
          "INSERT INTO latest_quotes (canonical_id, payload, provider_timestamp_seconds, received_at_ns) " +
          "VALUES (?, ?, ?, ?) ON CONFLICT(canonical_id) DO UPDATE SET " +
          "payload = excluded.payload, provider_timestamp_seconds = excluded.provider_timestamp_seconds, " +
          "received_at_ns = excluded.received_at_ns " +
          "WHERE excluded.provider_timestamp_seconds >= latest_quotes.provider_timestamp_seconds",
          identity.canonicalInstrumentId,
          JSON.stringify(event),
          tick.providerTimestampSeconds,
          receivedAtNs,
        );
        // A stale or duplicate provider tick must not overwrite storage or reach live consumers.
        if (write.rowsWritten === 0) continue;
        for (const socket of this.ctx.getWebSockets()) {
          const attachment = socket.deserializeAttachment();
          if (attachment?.authorized === true &&
              attachment.canonicalId === identity.canonicalInstrumentId &&
              attachment.rawSymbol === tick.symbol) {
            try { socket.send(JSON.stringify(event)); } catch {}
          }
        }
      }
    } catch {
      // Malformed upstream data is discarded; no quote is fabricated.
    }
  }

  async requestControlStop(socket, reason) {
    const attachment = socket.deserializeAttachment();
    if (attachment?.role !== "mpofae-control") return true;
    if (socket.readyState !== 1) return false;
    const requestId = crypto.randomUUID();
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.pendingControlStops.delete(requestId);
        resolve(false);
      }, CONTROL_STOP_TIMEOUT_MS);
      this.pendingControlStops.set(requestId, {
        sessionId: attachment.sessionId,
        timer,
        resolve,
      });
      try {
        socket.send(JSON.stringify({ type: "stop", requestId, reason }));
      } catch {
        clearTimeout(timer);
        this.pendingControlStops.delete(requestId);
        resolve(false);
      }
    });
  }

  resolveControlStop(socket, message) {
    const attachment = typeof socket.deserializeAttachment === "function" ? socket.deserializeAttachment() : null;
    if (attachment?.role !== "mpofae-control" || typeof message !== "string") return false;
    let payload;
    try { payload = JSON.parse(message); } catch { return false; }
    if (payload?.type !== "stopped" || typeof payload.requestId !== "string") return false;
    const pending = this.pendingControlStops.get(payload.requestId);
    if (!pending || pending.sessionId !== attachment.sessionId) return false;
    clearTimeout(pending.timer);
    this.pendingControlStops.delete(payload.requestId);
    pending.resolve(payload.confirmed === true);
    return true;
  }

  async closeAllSockets(code, reason) {
    const sockets = this.ctx.getWebSockets().filter(socket => socket.readyState !== 3);
    const controlSockets = sockets.filter(socket =>
      typeof socket.deserializeAttachment === "function" && socket.deserializeAttachment()?.role === "mpofae-control");
    const controlResults = await Promise.all(controlSockets.map(socket => this.requestControlStop(socket, reason)));
    const results = await Promise.all(sockets.map(socket =>
      closeWebSocketAndConfirm(socket, code, reason),
    ));
    return {
      requested: sockets.length,
      failed: results.filter(confirmed => !confirmed).length + controlResults.filter(confirmed => !confirmed).length,
      controlStopFailures: controlResults.filter(confirmed => !confirmed).length,
    };
  }

  async closeAuthorizedSockets(code, reason) {
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = typeof socket.deserializeAttachment === "function" ? socket.deserializeAttachment() : null;
      if (attachment?.authorized === true) {
        try { socket.close(code, reason); } catch {}
      }
    }
  }

  async clearActiveHub() {
    let persistedLease;
    try {
      persistedLease = await this.ctx.storage.get("activeHubLease");
    } catch {
      return { confirmed: false, reason: "lease_storage_read_failed" };
    }

    const persistedToken = persistedLease?.leaseToken;
    if (persistedToken && this.leaseToken && persistedToken !== this.leaseToken) {
      return { confirmed: false, reason: "lease_token_mismatch" };
    }
    const hubKey = persistedLease?.hubKey || this.hubKey;
    const leaseToken = persistedToken || this.leaseToken;
    if (!hubKey && !leaseToken && !persistedLease) {
      return { confirmed: true, leasePresent: false };
    }
    if (typeof hubKey !== "string" || !hubKey ||
        typeof leaseToken !== "string" || !leaseToken) {
      return { confirmed: false, reason: "lease_identity_incomplete" };
    }

    try {
      await this.env.DB.prepare(
        "DELETE FROM provider_hub_leases WHERE hub_key = ? AND lease_token = ?",
      ).bind(hubKey, leaseToken).run();
      const remaining = await this.env.DB.prepare(
        "SELECT lease_token FROM provider_hub_leases WHERE hub_key = ? AND lease_token = ? LIMIT 1",
      ).bind(hubKey, leaseToken).first();
      if (remaining) {
        return { confirmed: false, reason: "database_lease_still_present" };
      }

      if (persistedLease?.leaseToken === leaseToken) {
        await this.ctx.storage.delete("activeHubLease");
        const remainingStoredLease = await this.ctx.storage.get("activeHubLease");
        if (remainingStoredLease) {
          return { confirmed: false, reason: "durable_object_lease_still_present" };
        }
      }
      if (this.leaseToken === leaseToken) this.leaseToken = null;
      if (this.hubKey === hubKey) this.hubKey = null;
      return { confirmed: true, leasePresent: true };
    } catch {
      return { confirmed: false, reason: "lease_cleanup_failed" };
    }
  }

  async stopUpstream(reason, code = 1000) {
    this.generation += 1;
    this.stopping = true;
    const socket = this.upstream;
    this.upstream = null;
    this.upstreamKey = null;
    this.upstreamRawSymbol = null;
    this.upstreamQuoteIdentity = null;
    this.subscribedSymbols.clear();
    this.subscriptionUncertain = false;
    this.registry.restore([]);
    let upstreamCloseFailed = false;
    if (socket) {
      try { socket.close(code, reason); } catch { upstreamCloseFailed = true; }
    }
    for (const waiter of this.frameWaiters) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error(reason));
    }
    this.frameWaiters = [];
    const leaseCleanup = await this.clearActiveHub();
    this.stopping = false;
    return {
      upstreamWasPresent: Boolean(socket),
      upstreamCloseRequested: Boolean(socket) && !upstreamCloseFailed,
      upstreamCloseFailed,
      leaseCleanup,
    };
  }

  async refreshAuthAlarm() {
    const pending = this.ctx.getWebSockets().filter(socket => {
      const attachment = socket.deserializeAttachment();
      return attachment?.role !== "mpofae-control" && attachment?.authorized !== true;
    });
    if (!pending.length) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const earliest = Math.min(...pending.map(socket =>
      (socket.deserializeAttachment()?.connectedAtMs || Date.now()) + AUTH_TIMEOUT_MS
    ));
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 100, earliest));
  }

  async alarm() {
    const now = Date.now();
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment();
      if (attachment?.role !== "mpofae-control" && attachment?.authorized !== true &&
          now - (attachment?.connectedAtMs || now) >= AUTH_TIMEOUT_MS) {
        try { socket.close(4401, "Quote authentication timeout"); } catch {}
      }
    }
    await this.refreshAuthAlarm();
  }

  async webSocketClose(socket, code, reason) {
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
      try { socket.close(code, reason); } catch {}
    } else {
      try { socket.close(); } catch {}
    }
    const attachment = socket.deserializeAttachment();
    if (attachment?.role === "mpofae-control") {
      for (const [requestId, pending] of this.pendingControlStops) {
        if (pending.sessionId === attachment.sessionId) {
          clearTimeout(pending.timer);
          this.pendingControlStops.delete(requestId);
          pending.resolve(false);
        }
      }
    }
    if (attachment?.authorized === true && attachment.consumerId) {
      try { await this.releaseConsumer(attachment.consumerId); } catch {}
    }
    await this.refreshAuthAlarm();
  }

  async webSocketError(socket) {
    try { socket.close(1011, "Quote socket error"); } catch {}
    const attachment = socket.deserializeAttachment();
    if (attachment?.role === "mpofae-control") {
      for (const [requestId, pending] of this.pendingControlStops) {
        if (pending.sessionId === attachment.sessionId) {
          clearTimeout(pending.timer);
          this.pendingControlStops.delete(requestId);
          pending.resolve(false);
        }
      }
    }
    if (attachment?.authorized === true && attachment.consumerId) {
      try { await this.releaseConsumer(attachment.consumerId); } catch {}
    }
    await this.refreshAuthAlarm();
  }
}
