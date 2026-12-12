const SIGNALR_RECORD_SEPARATOR = "\u001e";
const HUB_URL = "https://biquote.io/hubs/tick";
const AUTH_TIMEOUT_MS = 8_000;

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

    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS latest_quotes (" +
      "canonical_id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL, " +
      "provider_timestamp_seconds INTEGER NOT NULL, received_at_ns TEXT NOT NULL)",
    );
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment();
      if (attachment?.authorized === true) {
        this.rawSymbol = attachment.rawSymbol;
        this.quoteIdentity = attachment.quoteIdentity;
      }
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/stop" && request.method === "POST") {
      await this.closeAuthorizedSockets(1012, "WebSocket server is disabled");
      await this.stopUpstream("server_master_off", 1012);
      return json({ stopped: true });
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
        await this.ensureUpstream(ticket.rawSymbol, payload.quoteIdentity);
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

  async ensureUpstream(symbol, quoteIdentity = this.quoteIdentity) {
    const canonicalId = quoteIdentity?.canonicalInstrumentId;
    if (!canonicalId || !validQuoteIdentity(quoteIdentity, canonicalId)) {
      throw new Error("Canonical quote identity is unavailable or invalid");
    }
    const requestKey = JSON.stringify([canonicalId, quoteIdentity.venue, symbol]);
    if (this.upstream && this.upstream.readyState === 1) {
      if (this.upstreamKey !== requestKey) {
        throw new Error("Active BIQUOTE connection is bound to another quote identity; multiplexing is not enabled");
      }
      return;
    }
    if (this.starting) {
      if (this.startingKey !== requestKey) {
        throw new Error("BIQUOTE connection startup is already bound to another quote identity");
      }
      return this.starting;
    }
    this.startingKey = requestKey;
    this.starting = this.startUpstream(symbol, quoteIdentity, requestKey);
    try {
      await this.starting;
    } catch (error) {
      await this.stopUpstream("provider_start_failed", 1013);
      throw error;
    } finally {
      this.starting = null;
      this.startingKey = null;
    }
  }

  async startUpstream(symbol, quoteIdentity, requestKey) {
    const generation = this.generation;
    const canonicalId = quoteIdentity?.canonicalInstrumentId;
    if (!canonicalId) throw new Error("Canonical quote identity is unavailable");
    const leaseToken = crypto.randomUUID();
    const claim = await this.env.DB.prepare(
      "INSERT INTO active_quote_hubs (id, canonical_id, updated_at_ms, lease_token) VALUES (1, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET updated_at_ms = excluded.updated_at_ms, " +
      "lease_token = excluded.lease_token " +
      "WHERE active_quote_hubs.canonical_id = excluded.canonical_id RETURNING canonical_id, lease_token",
    ).bind(canonicalId, Date.now(), leaseToken).first();
    if (!claim) throw new Error("Another BIQUOTE quote hub is already active");
    this.leaseToken = claim.lease_token;
    await this.ctx.storage.put("activeHubLease", {
      canonicalId,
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
    socket.addEventListener("message", event => this.receiveUpstream(event.data));
    socket.addEventListener("close", () => {
      if (this.upstream === socket && !this.stopping) {
        this.upstream = null;
        this.upstreamKey = null;
        this.upstreamRawSymbol = null;
        this.upstreamQuoteIdentity = null;
        this.closeAuthorizedSockets(1013, "BIQUOTE provider disconnected");
        this.clearActiveHub();
      }
    });
    socket.addEventListener("error", () => {
      if (this.upstream === socket && !this.stopping) {
        this.upstream = null;
        this.upstreamKey = null;
        this.upstreamRawSymbol = null;
        this.upstreamQuoteIdentity = null;
        this.closeAuthorizedSockets(1013, "BIQUOTE provider transport failed");
        this.clearActiveHub();
      }
    });

    socket.send(JSON.stringify({ protocol: "json", version: 1 }) + SIGNALR_RECORD_SEPARATOR);
    const handshake = await this.waitForFrame(frame => Object.keys(frame).length === 0, 10_000);
    if (!handshake) throw new Error("BIQUOTE SignalR handshake was rejected");
    if (generation !== this.generation || !(await this.serverEnabled()) || this.env.BIQUOTE_SOURCE_APPROVED !== "true") {
      throw new Error("BIQUOTE quote server was disabled during provider handshake");
    }
    socket.send(JSON.stringify({
      type: 1,
      invocationId: "1",
      target: "Subscribe",
      arguments: [[symbol]],
    }) + SIGNALR_RECORD_SEPARATOR);
    const acknowledgement = await this.waitForFrame(
      frame => frame.type === 3 && String(frame.invocationId) === "1",
      10_000,
    );
    if (!acknowledgement || acknowledgement.error) {
      throw new Error("BIQUOTE symbol subscription was rejected");
    }
    this.upstreamKey = requestKey;
    this.upstreamRawSymbol = symbol;
    this.upstreamQuoteIdentity = quoteIdentity;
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
      if (tick.symbol !== this.upstreamRawSymbol || !this.upstreamQuoteIdentity) return;
      const receivedAtNs = (BigInt(Date.now()) * 1_000_000n).toString();
      const event = {
        type: "market_data.quote.tick",
        version: 1,
        provider: "biquote",
        dataset: "INDICATIVE",
        venue: this.upstreamQuoteIdentity.venue,
        canonicalInstrumentId: this.upstreamQuoteIdentity.canonicalInstrumentId,
        quoteType: "indicative",
        bid: tick.bid,
        ask: tick.ask,
        mid: tick.mid,
        providerTimestampSeconds: tick.providerTimestampSeconds,
        receivedAtNs,
        deliveryMode: "live",
      };
      this.ctx.storage.sql.exec(
        "INSERT INTO latest_quotes (canonical_id, payload, provider_timestamp_seconds, received_at_ns) " +
        "VALUES (?, ?, ?, ?) ON CONFLICT(canonical_id) DO UPDATE SET " +
        "payload = excluded.payload, provider_timestamp_seconds = excluded.provider_timestamp_seconds, " +
        "received_at_ns = excluded.received_at_ns",
        this.upstreamQuoteIdentity.canonicalInstrumentId,
        JSON.stringify(event),
        tick.providerTimestampSeconds,
        receivedAtNs,
      );
      for (const socket of this.ctx.getWebSockets()) {
        const attachment = socket.deserializeAttachment();
        if (attachment?.authorized === true &&
            attachment.canonicalId === this.upstreamQuoteIdentity.canonicalInstrumentId) {
          try { socket.send(JSON.stringify(event)); } catch {}
        }
      }
    } catch {
      // Malformed upstream data is discarded; no quote is fabricated.
    }
  }

  async closeAuthorizedSockets(code, reason) {
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment();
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
      return;
    }
    const canonicalId = persistedLease?.canonicalId || this.upstreamQuoteIdentity?.canonicalInstrumentId || this.quoteIdentity?.canonicalInstrumentId;
    const leaseToken = this.leaseToken || persistedLease?.leaseToken;
    if (!canonicalId || !leaseToken) return;
    try {
      await this.env.DB.prepare(
        "DELETE FROM active_quote_hubs WHERE canonical_id = ? AND lease_token = ?",
      ).bind(canonicalId, leaseToken).run();
      if (this.leaseToken === leaseToken) this.leaseToken = null;
      if (persistedLease?.leaseToken === leaseToken) {
        await this.ctx.storage.delete("activeHubLease");
      }
    } catch {}
  }

  async stopUpstream(reason, code = 1000) {
    this.generation += 1;
    this.stopping = true;
    const socket = this.upstream;
    this.upstream = null;
    this.upstreamKey = null;
    this.upstreamRawSymbol = null;
    this.upstreamQuoteIdentity = null;
    if (socket) {
      try { socket.close(code, reason); } catch {}
    }
    for (const waiter of this.frameWaiters) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error(reason));
    }
    this.frameWaiters = [];
    await this.clearActiveHub();
    this.stopping = false;
  }

  async refreshAuthAlarm() {
    const pending = this.ctx.getWebSockets().filter(socket =>
      socket.deserializeAttachment()?.authorized !== true
    );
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
      if (attachment?.authorized !== true &&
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
    const active = this.ctx.getWebSockets().some(item =>
      item !== socket && item.deserializeAttachment()?.authorized === true
    );
    if (!active) await this.stopUpstream("no_active_quote_consumers", 1000);
    await this.refreshAuthAlarm();
  }

  async webSocketError(socket) {
    try { socket.close(1011, "Quote socket error"); } catch {}
    const active = this.ctx.getWebSockets().some(item =>
      item !== socket && item.deserializeAttachment()?.authorized === true
    );
    if (!active) await this.stopUpstream("no_active_quote_consumers", 1000);
    await this.refreshAuthAlarm();
  }
}
