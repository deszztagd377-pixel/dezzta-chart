import { bindSpotMarketEventToInstrument, normalizeSpotInstrumentIdentity, isValidSpotSymbol } from "./spot-instrument-contract.mjs";
import { parseBinanceSpotAllowlist } from "./binance-spot-allowlist.mjs";
import { BinanceSpotUpstream } from "./binance-spot-upstream.mjs";
import { parseBinanceSpotMessage } from "./binance-spot-adapter.mjs";

const MAX_EVENTS_PER_SYMBOL = 30;
const MAX_EVENT_BYTES = 32_768;
const MAX_CLIENTS_TOTAL = 20;
const MAX_CLIENTS_PER_SYMBOL = 5;
const MAX_SOCKET_BUFFERED_BYTES = 262_144;
const MAX_INITIAL_SNAPSHOT_EVENTS = 10;
const MAX_PENDING_SOCKET_EVENTS = 256;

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
  let timeoutId;
  try {
    const timedOut = new Promise(resolve => {
      timeoutId = setTimeout(() => resolve(false), SOCKET_CLOSE_CONFIRM_TIMEOUT_MS);
    });
    await Promise.race([closed, timedOut]);
    return socket.readyState === 3;
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const canonical = value => JSON.stringify(Object.fromEntries(
  Object.entries(value).sort(([left], [right]) => left.localeCompare(right)),
));

const MAX_KLINE_SNAPSHOT_BYTES = 262_144;
const MAX_INITIAL_KLINE_BARS = 500;

export function sendInitialSpotMessages(server, messages) {
  const unique = new Map();
  for (const message of messages) {
    const event = message?.event;
    const eventIdentity = event && typeof event === "object"
      ? event.type === "kline" ? event.openTimeMs
        : event.type === "trade" ? event.tradeId
        : event.type === "depth_update" ? event.finalUpdateId
        : event.type === "book_ticker" ? event.updateId
        : null
      : null;
    const key = eventIdentity === null || eventIdentity === undefined
      ? JSON.stringify(message)
      : [message.symbol, event.type, eventIdentity].join(":");
    // Later buffered live frames replace their matching REST/backfill candle
    // without changing the candle's chronological position in the snapshot.
    unique.set(key, message);
  }
  for (const message of unique.values()) server.send(JSON.stringify(message));
}

export function normalizeBinanceRestKlineSnapshot(row, symbol, nowMs = Date.now()) {
  if (!Array.isArray(row) || row.length < 12 ||
      typeof symbol !== "string" || !isValidSpotSymbol(symbol)) {
    throw new TypeError("Invalid Binance REST kline snapshot");
  }
  const event = parseBinanceSpotMessage({
    e: "kline",
    E: nowMs,
    s: symbol,
    k: {
      s: symbol, i: "1m", t: row[0], T: row[6],
      o: row[1], h: row[2], l: row[3], c: row[4],
      v: row[5], n: row[8], q: row[7],
      V: row[9], Q: row[10], x: Number(row[6]) < nowMs,
    },
  }, { allowedSymbols: new Set([symbol]) });
  return Object.freeze({ ...event, stream: "rest_snapshot", receivedAtMs: nowMs });
}

export class SpotMarketHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.eventsByInstrument = new Map();
    this.pendingSocketEvents = new WeakMap();
    this.pendingConnects = 0;
    this.upstreamStartPromise = null;
    this.shutdownInProgress = false;
    this.lifecycleGeneration = 0;
    this.stopPromise = null;
    this.mappingCache = new Map();
    this.controlCache = { enabled: false, expiresAtMs: 0 };
    this.upstream = new BinanceSpotUpstream(ctx, env, envelope => this.ingest(new Request("https://spot-hub.internal/internal/ingest", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(envelope),
    })));

  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/upstream/health" && request.method === "GET") {
      return this.upstream.fetch(new Request("https://spot-upstream.internal/internal/health"));
    }
    if (url.pathname === "/internal/upstream/start" && request.method === "POST") {
      if (this.shutdownInProgress) return json({ error: "spot_owner_shutdown_in_progress" }, 503);
      return this.upstream.fetch(new Request("https://spot-upstream.internal/internal/start", request));
    }
    if (url.pathname === "/internal/upstream/stop" && request.method === "POST") {
      return this.upstream.fetch(new Request("https://spot-upstream.internal/internal/stop", request));
    }
    if (url.pathname === "/internal/stop-all" && request.method === "POST") {
      return this.stopAll();
    }
    if (url.pathname === "/internal/disconnect-subject" && request.method === "POST") {
      return this.disconnectSubject(request);
    }
    if (url.pathname === "/internal/ingest" && request.method === "POST") return this.ingest(request);
    if (url.pathname === "/internal/snapshot" && request.method === "POST") return this.snapshot(request);
    if (url.pathname === "/connect" && request.method === "GET") return this.connect(request);
    if (url.pathname === "/internal/health" && request.method === "GET") {
      return json({ status: "ready", scope: "spot-ingest-store", downstreamWebSocket: "implemented-not-activated" });
    }
    return json({ error: "not_found" }, 404);
  }

  async disconnectSubject(request) {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    const subject = body?.subject;
    if (typeof subject !== "string" || subject.length < 1 || subject.length > 128 || Object.keys(body).length !== 1) return json({ error: "invalid_subject" }, 400);
    const sockets = this.ctx.getWebSockets().filter(socket => {
      try { return socket.deserializeAttachment()?.subject === subject && socket.readyState !== 3; }
      catch { return false; }
    });
    const results = await Promise.all(sockets.map(socket => closeWebSocketAndConfirm(socket, 1001, "account_feed_disabled")));
    const remaining = this.ctx.getWebSockets().some(socket => socket.readyState === 1 && socket.deserializeAttachment()?.subject === subject);
    let upstreamCloseConfirmed = true;
    if (!this.ctx.getWebSockets().some(socket => socket.readyState === 1) && this.pendingConnects === 0 &&
        (this.upstream.running || this.upstream.socket || this.upstream.symbols?.length > 0)) {
      try { upstreamCloseConfirmed = (await this.upstream.stop()) === true; } catch { upstreamCloseConfirmed = false; }
    }
    const confirmed = !remaining && results.every(Boolean) && upstreamCloseConfirmed;
    return json({ subjectDisconnected: !remaining, closedSockets: results.length, upstreamCloseConfirmed, confirmed }, confirmed ? 200 : 503);
  }

  async enabled() {
    if (!this.env?.DB) return false;
    const now = Date.now();
    if (now < this.controlCache.expiresAtMs) return this.controlCache.enabled;
    try {
      const row = await this.env.DB.prepare(
        "SELECT enabled FROM spot_market_data_control WHERE id=1",
      ).first();
      this.controlCache = { enabled: row?.enabled === 1, expiresAtMs: now + 1_000 };
      return this.controlCache.enabled;
    } catch {
      this.controlCache = { enabled: false, expiresAtMs: now + 1_000 };
      return false;
    }
  }

  async ingest(request) {
    const lifecycleGeneration = this.lifecycleGeneration;
    if (this.shutdownInProgress) {
      return json({ error: "spot_market_data_disabled_during_ingest" }, 409);
    }
    if (this.env.BINANCE_SPOT_SOURCE_APPROVED !== "true" ||
        this.env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED !== "true" ||
        this.env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED !== "true" ||
        !(await this.enabled())) {
      return json({ error: "spot_source_unapproved_or_disabled" }, 409);
    }
    if (this.shutdownInProgress || lifecycleGeneration !== this.lifecycleGeneration) {
      return json({ error: "spot_market_data_disabled_during_ingest" }, 409);
    }
    let body;
    try { body = await request.json(); }
    catch { return json({ error: "invalid_json" }, 400); }
    if (!body || Object.keys(body).sort().join(",") !== "event,identity") {
      return json({ error: "invalid_spot_ingest_body" }, 400);
    }

    let identity;
    let event;
    try {
      const allowlist = parseBinanceSpotAllowlist(this.env.BINANCE_SPOT_ALLOWED_SYMBOLS);
      if (!allowlist.valid) return json({ error: "spot_symbol_allowlist_not_configured" }, 503);
      // ALL_TRADING_SPOT is a catalogue mode, not a literal symbol. In that
      // mode, validate the requested symbol's shape here and let the active
      // canonical D1 provider mapping below remain the authorization boundary.
      const allowed = allowlist.allTradingSpot
        ? new Set([body.identity?.symbol])
        : new Set(allowlist.symbols);
      identity = normalizeSpotInstrumentIdentity(body.identity, { allowedSymbols: allowed });
      event = bindSpotMarketEventToInstrument(body.event, identity, { allowedSymbols: allowed });
      if (new TextEncoder().encode(JSON.stringify(event)).byteLength > MAX_EVENT_BYTES) {
        throw new TypeError("Spot event exceeds byte limit");
      }
      if (!Number.isSafeInteger(event.receivedAtMs) || event.receivedAtMs <= 0) {
        throw new TypeError("Invalid receive timestamp");
      }
      const hasValidProviderTime = Number.isSafeInteger(event.eventTimeMs) &&
        event.eventTimeMs > 0 && event.eventTimeMs <= event.receivedAtMs;
      const requiresProviderTime = ["trade", "kline", "depth_update"].includes(event.type);
      if ((requiresProviderTime && !hasValidProviderTime) ||
          (event.eventTimeMs !== undefined && event.eventTimeMs !== null && !hasValidProviderTime)) {
        throw new TypeError("Invalid provider event timestamp");
      }
    } catch (error) {
      return json({
        error: "invalid_spot_market_event",
        detail: error instanceof Error ? error.message : "invalid",
      }, 400);
    }

    const mappingKey = identity.symbol + ":" + identity.canonicalInstrumentId;
    const nowMs = Date.now();
    let mapping = this.mappingCache.get(mappingKey);
    if (!mapping || nowMs >= mapping.expiresAtMs) {
      const nowNs = (BigInt(nowMs) * 1_000_000n).toString();
      const row = await this.env.DB.prepare(
        "SELECT canonical_id AS canonicalId FROM spot_provider_mappings " +
        "WHERE provider='binance_spot' AND dataset='SPOT' AND market_type='spot' " +
        "AND raw_symbol=? AND base_asset=? AND quote_asset=? AND canonical_id=? " +
        "AND valid_from_ns<=? AND (valid_to_ns IS NULL OR valid_to_ns>?) LIMIT 1",
      ).bind(
        identity.symbol, identity.baseAsset, identity.quoteAsset,
        identity.canonicalInstrumentId, nowNs, nowNs,
      ).first();
      // D1 mapping lookup yields. A Global OFF may complete while this request
      // is suspended; do not cache or publish a frame from the old generation.
      if (this.shutdownInProgress || lifecycleGeneration !== this.lifecycleGeneration) {
        return json({ error: "spot_market_data_disabled_during_ingest" }, 409);
      }
      mapping = { canonicalId: row?.canonicalId ?? null, expiresAtMs: nowMs + 30_000 };
      this.mappingCache.set(mappingKey, mapping);
    }
    if (this.shutdownInProgress || lifecycleGeneration !== this.lifecycleGeneration) {
      return json({ error: "spot_market_data_disabled_during_ingest" }, 409);
    }
    if (mapping.canonicalId !== identity.canonicalInstrumentId) {
      return json({ error: "spot_provider_mapping_inactive" }, 403);
    }

    const eventId = event.type === "trade" ? "trade:" + event.tradeId
      : event.type === "depth_update" ? "depth_update:" + event.finalUpdateId
      : event.type === "book_ticker" ? "book_ticker:" + event.updateId
      : "kline:" + event.openTimeMs;
    const payload = canonical(event);
    const cacheKey = identity.symbol + ":" + identity.canonicalInstrumentId;
    const recent = this.eventsByInstrument.get(cacheKey) || [];
    const existingIndex = recent.findIndex(item => item.eventId === eventId);
    if (existingIndex >= 0 && recent[existingIndex].payload === payload) {
      return json({ accepted: true, duplicate: true, symbol: identity.symbol });
    }
    // Trades, depth deltas and book-ticker updates are immutable provider
    // events: the same provider ID with different content is an integrity
    // conflict, not a replacement. Klines are intentionally mutable while
    // their candle window is open, so later updates may replace that window.
    if (existingIndex >= 0 && event.type !== "kline") {
      return json({ error: "spot_event_id_payload_conflict", eventType: event.type, eventId }, 409);
    }
    const stored = { eventId, payload, event };
    if (existingIndex >= 0) recent[existingIndex] = stored;
    else recent.push(stored);
    if (recent.length > MAX_EVENTS_PER_SYMBOL) recent.splice(0, recent.length - MAX_EVENTS_PER_SYMBOL);
    this.eventsByInstrument.set(cacheKey, recent);

    this.broadcast(identity.symbol, identity.canonicalInstrumentId, {
      type: "market_data",
      provider: "binance_spot",
      dataset: "SPOT",
      marketType: "spot",
      symbol: identity.symbol,
      event,
    });

    return json({
      accepted: true, duplicate: false, symbol: identity.symbol,
      eventType: event.type, eventId,
    });
  }


  async fetchKlineHistorySnapshot(symbol) {
    const response = await fetch(
      "https://data-api.binance.vision/api/v3/klines?symbol=" +
        encodeURIComponent(symbol) + "&interval=1m&limit=" + MAX_INITIAL_KLINE_BARS,
      { method: "GET", redirect: "error", headers: { accept: "application/json" },
        signal: AbortSignal.timeout(5_000) },
    );
    if (!response.ok) throw new Error("binance_kline_history_http_" + response.status);
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_KLINE_SNAPSHOT_BYTES) {
      throw new TypeError("Binance kline history exceeds byte limit");
    }
    const rows = JSON.parse(text);
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_INITIAL_KLINE_BARS) {
      throw new TypeError("Binance kline history is unavailable");
    }
    const receivedAtMs = Date.now();
    const candles = rows.map(row => normalizeBinanceRestKlineSnapshot(row, symbol, receivedAtMs));
    for (let index = 1; index < candles.length; index += 1) {
      if (candles[index].openTimeMs <= candles[index - 1].openTimeMs) {
        throw new TypeError("Binance kline history is not strictly chronological");
      }
    }
    return candles;
  }

  async ensureUpstream(symbol, lifecycleGeneration = this.lifecycleGeneration) {
    if (this.shutdownInProgress || lifecycleGeneration !== this.lifecycleGeneration) {
      return { ok: false, status: 503, error: "spot_owner_shutdown_in_progress" };
    }
    if (this.upstream.running &&
        this.upstream.symbols.length === 1 && this.upstream.symbols[0] === symbol) {
      return { ok: true, reused: true };
    }
    if (this.upstreamStartPromise) {
      const result = await this.upstreamStartPromise;
      if (this.shutdownInProgress || lifecycleGeneration !== this.lifecycleGeneration) {
        return { ok: false, status: 503, error: "spot_owner_shutdown_in_progress" };
      }
      if (!result.ok) return result;
      if (this.upstream.running && this.upstream.socket?.readyState === 1 &&
          this.upstream.symbols.length === 1 && this.upstream.symbols[0] === symbol) {
        return { ok: true, reused: true };
      }
      return { ok: false, status: 409, error: "spot_upstream_start_identity_conflict" };
    }
    const startPromise = this.upstream.start([symbol]);
    this.upstreamStartPromise = startPromise;
    try {
      const result = await startPromise;
      if (this.shutdownInProgress || lifecycleGeneration !== this.lifecycleGeneration) {
        return { ok: false, status: 503, error: "spot_owner_shutdown_in_progress" };
      }
      return result;
    } finally {
      if (this.upstreamStartPromise === startPromise) this.upstreamStartPromise = null;
    }
  }

  async connect(request) {
    const lifecycleGeneration = this.lifecycleGeneration;
    if (this.shutdownInProgress) return json({ error: "spot_owner_shutdown_in_progress" }, 503);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "websocket_upgrade_required" }, 426);
    }
    if (request.headers.get("sec-websocket-protocol") !== "dezzta.spot.v1") {
      return json({ error: "spot_websocket_protocol_required" }, 400);
    }
    const symbol = request.headers.get("x-spot-symbol");
    const canonicalId = request.headers.get("x-spot-canonical-id");
    const subject = request.headers.get("x-spot-subject");
    if (typeof symbol !== "string" || !isValidSpotSymbol(symbol) ||
        typeof canonicalId !== "string" || !/^[0-9a-f-]{36}$/i.test(canonicalId) ||
        typeof subject !== "string" || subject.length < 1 || subject.length > 128) {
      return json({ error: "verified_spot_subscription_required" }, 401);
    }
    if (this.env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED !== "true" ||
        !(await this.enabled())) return json({ error: "spot_market_data_disabled_or_zero_cost_gate_missing" }, 503);
    if (this.shutdownInProgress || lifecycleGeneration !== this.lifecycleGeneration) {
      return json({ error: "spot_owner_shutdown_in_progress" }, 503);
    }

    const sockets = this.ctx.getWebSockets().filter(socket => socket.readyState === 1);
    const sameSymbol = sockets.filter(socket => {
      const attachment = socket.deserializeAttachment();
      return attachment?.symbol === symbol && attachment?.canonicalId === canonicalId;
    });
    if (sockets.length + this.pendingConnects >= MAX_CLIENTS_TOTAL ||
        sameSymbol.length + this.pendingConnects >= MAX_CLIENTS_PER_SYMBOL) {
      return json({ error: "spot_subscriber_capacity_reached" }, 429);
    }

    if (this.shutdownInProgress) return json({ error: "spot_owner_shutdown_in_progress" }, 503);
    this.pendingConnects += 1;
    try {
    // This Durable Object is sharded by canonical instrument ID. Its single
    // upstream is therefore scoped to one instrument and is started only when
    // the first authorized downstream subscriber opens that instrument.
    const started = await this.ensureUpstream(symbol, lifecycleGeneration);
    if (!started.ok) return json({ error: started.error }, started.status || 503);
    if (this.shutdownInProgress || lifecycleGeneration !== this.lifecycleGeneration ||
        !(await this.enabled())) {
      return json({ error: "spot_market_data_disabled_during_connect" }, 503);
    }
    if (this.upstream.identities.get(symbol)?.canonicalInstrumentId !== canonicalId) {
      if (this.ctx.getWebSockets().every(socket => socket.readyState !== 1)) {
        await this.upstream.stop();
      }
      return json({ error: "spot_upstream_identity_mismatch" }, 403);
    }

    let restCandles;
    try {
      restCandles = await this.fetchKlineHistorySnapshot(symbol);
    } catch {
      if (this.ctx.getWebSockets().every(socket => socket.readyState !== 1)) {
        await this.upstream.stop();
      }
      return json({ error: "spot_initial_kline_history_unavailable" }, 503);
    }
    if (this.shutdownInProgress || lifecycleGeneration !== this.lifecycleGeneration ||
        !(await this.enabled())) {
      return json({ error: "spot_market_data_disabled_during_connect" }, 503);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const attachment = { symbol, canonicalId, subject, initializing: true };
    server.serializeAttachment(attachment);
    this.pendingSocketEvents.set(server, []);
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({
      type: "subscribed", provider: "binance_spot",
      dataset: "SPOT", marketType: "spot", symbol,
    }));

    const recent = (this.eventsByInstrument.get(symbol + ":" + canonicalId) || [])
      .slice(-MAX_INITIAL_SNAPSHOT_EVENTS);
    const historyByOpenTime = new Map(restCandles.map(candle => [candle.openTimeMs, candle]));
    const pending = this.pendingSocketEvents.get(server) || [];
    for (const message of [...recent.map(row => ({ event: row.event })), ...pending]) {
      const candle = message.event;
      if (!candle || candle.type !== "kline") continue;
      const previous = historyByOpenTime.get(candle.openTimeMs);
      if (!previous || candle.receivedAtMs > previous.receivedAtMs) {
        historyByOpenTime.set(candle.openTimeMs, candle);
      }
    }
    const historicalCandles = [...historyByOpenTime.values()]
      .sort((left, right) => left.openTimeMs - right.openTimeMs)
      .slice(-MAX_INITIAL_KLINE_BARS);
    const initialMessages = [{
      type: "market_data_snapshot",
      provider: "binance_spot", dataset: "SPOT", marketType: "spot",
      symbol, interval: "1m", events: historicalCandles,
    }];
    for (const row of recent) {
      if (row.event.type === "kline") continue;
      initialMessages.push({
        type: "market_data", provider: "binance_spot",
        dataset: "SPOT", marketType: "spot", symbol, event: row.event,
      });
    }
    for (const message of pending) {
      if (message.event && message.event.type === "kline") continue;
      initialMessages.push(message);
    }
    sendInitialSpotMessages(server, initialMessages);
    this.pendingSocketEvents.delete(server);
    server.serializeAttachment({ ...attachment, initializing: false });
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": "dezzta.spot.v1" } });
    } finally {
      this.pendingConnects = Math.max(0, this.pendingConnects - 1);
      const active = this.ctx.getWebSockets().some(socket => socket.readyState === 1);
      if (!active && this.pendingConnects === 0 &&
          (this.upstream.running || this.upstream.socket || this.upstream.symbols?.length > 0)) {
        await this.upstream.stop();
      }
    }
  }

  broadcast(symbol, canonicalId, message) {
    const payload = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        const attachment = socket.deserializeAttachment();
        if (attachment?.symbol !== symbol || attachment?.canonicalId !== canonicalId ||
            socket.readyState !== 1) continue;
        if (attachment.initializing === true) {
          const pending = this.pendingSocketEvents.get(socket) || [];
          if (pending.length >= MAX_PENDING_SOCKET_EVENTS) {
            socket.close(1013, "initial_snapshot_backpressure");
            this.pendingSocketEvents.delete(socket);
            continue;
          }
          pending.push(message);
          this.pendingSocketEvents.set(socket, pending);
          continue;
        }
        if (socket.bufferedAmount > MAX_SOCKET_BUFFERED_BYTES) {
          socket.close(1013, "slow_consumer");
          continue;
        }
        socket.send(payload);
      } catch {
        try { socket.close(1011, "delivery_failed"); } catch {}
      }
    }
  }

  webSocketMessage(socket) {
    try { socket.close(1008, "client_messages_not_supported"); } catch {}
  }

  async stopAll() {
    if (this.stopPromise) return this.stopPromise.then(response => response.clone());
    this.lifecycleGeneration += 1;
    this.shutdownInProgress = true;
    this.controlCache = { enabled: false, expiresAtMs: Number.POSITIVE_INFINITY };
    const operation = (async () => {
      const sockets = this.ctx.getWebSockets();
      const downstream = sockets.filter(socket => socket.readyState !== 3);
      const downstreamCloseRequests = downstream.length;
      const downstreamResults = await Promise.all(downstream.map(socket =>
        closeWebSocketAndConfirm(socket, 1001, "owner_spot_shutdown"),
      ));
      const downstreamCloseFailures = downstreamResults.filter(confirmed => !confirmed).length;

      if (this.upstreamStartPromise) {
        try { await this.upstreamStartPromise; } catch {}
      }
      let upstreamCloseConfirmed = false;
      try { upstreamCloseConfirmed = (await this.upstream.stop()) === true; }
      catch { upstreamCloseConfirmed = false; }
      this.pendingSocketEvents = new WeakMap();
      // D1 remains authoritative. Clear only the temporary in-memory fence
      // after upstream closure has been confirmed or reported unconfirmed.
      this.shutdownInProgress = false;
      this.controlCache = { enabled: false, expiresAtMs: 0 };
      return json({
        status: upstreamCloseConfirmed && downstreamCloseFailures === 0 ? "stopped" : "stop_unconfirmed",
        confirmed: upstreamCloseConfirmed && downstreamCloseFailures === 0,
        upstreamCloseConfirmed,
        downstreamCloseRequests,
        downstreamCloseFailures,
      }, upstreamCloseConfirmed && downstreamCloseFailures === 0 ? 200 : 503);
    })();
    this.stopPromise = operation;
    try { return await operation; }
    finally { if (this.stopPromise === operation) this.stopPromise = null; }
  }

  async webSocketClose() {
    const active = this.ctx.getWebSockets().some(socket => socket.readyState === 1);
    if (!active && this.pendingConnects === 0 &&
        (this.upstream.running || this.upstream.socket || this.upstream.symbols?.length > 0)) {
      await this.upstream.stop();
    }
  }
  async webSocketError(socket) {
    try { socket.close(1011, "socket_error"); } catch {}
    const active = this.ctx.getWebSockets().some(item => item !== socket && item.readyState === 1);
    if (!active && this.pendingConnects === 0 &&
        (this.upstream.running || this.upstream.socket || this.upstream.symbols?.length > 0)) {
      await this.upstream.stop();
    }
  }

  async alarm() {
    const active = this.ctx.getWebSockets().some(socket => socket.readyState === 1);
    if (!active && this.pendingConnects === 0) {
      // A previous stop may have requested closure but not received a close
      // confirmation yet. Retry whenever upstream state remains to be cleaned.
      if (this.upstream.running || this.upstream.socket || this.upstream.symbols?.length > 0) {
        await this.upstream.stop();
      }
      return;
    }
    await this.upstream.alarm();
  }

  async snapshot(request) {
    if (!(await this.enabled())) return json({ error: "spot_market_data_disabled" }, 503);
    let body;
    try { body = await request.json(); }
    catch { return json({ error: "invalid_json" }, 400); }
    const symbol = body?.symbol;
    const canonicalId = body?.canonicalInstrumentId;
    const limit = Number.isSafeInteger(body?.limit) ? Math.max(1, Math.min(body.limit, 100)) : 50;
    if (typeof symbol !== "string" || !isValidSpotSymbol(symbol) ||
        typeof canonicalId !== "string" || !/^[0-9a-f-]{36}$/i.test(canonicalId)) {
      return json({ error: "invalid_symbol_or_canonical_id" }, 400);
    }
    const rows = (this.eventsByInstrument.get(symbol + ":" + canonicalId) || []).slice(-limit);
    return json({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot",
      symbol, count: rows.length,
      events: rows.map(row => row.event),
    });
  }
}
