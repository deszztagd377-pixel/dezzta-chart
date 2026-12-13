import { bindSpotMarketEventToInstrument, normalizeSpotInstrumentIdentity } from "./spot-instrument-contract.mjs";
import { BinanceSpotUpstream } from "./binance-spot-upstream.mjs";

const MAX_EVENTS_PER_SYMBOL = 2_000;
const MAX_EVENT_BYTES = 32_768;
const MAX_CLIENTS_TOTAL = 20;
const MAX_CLIENTS_PER_SYMBOL = 5;
const MAX_SOCKET_BUFFERED_BYTES = 262_144;
const MAX_INITIAL_SNAPSHOT_EVENTS = 10;

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const canonical = value => JSON.stringify(Object.fromEntries(
  Object.entries(value).sort(([left], [right]) => left.localeCompare(right)),
));

export class SpotMarketHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.upstream = new BinanceSpotUpstream(ctx, env, envelope => this.ingest(new Request("https://spot-hub.internal/internal/ingest", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(envelope),
    })));
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS spot_market_events (" +
      "symbol TEXT NOT NULL, canonical_id TEXT NOT NULL, event_id TEXT NOT NULL, " +
      "event_type TEXT NOT NULL, provider_sequence INTEGER, event_time_ms INTEGER NOT NULL, " +
      "received_at_ms INTEGER NOT NULL, payload_json TEXT NOT NULL, " +
      "PRIMARY KEY(symbol,canonical_id,event_id))",
    );
    this.sql.exec(
      "CREATE INDEX IF NOT EXISTS spot_market_events_recent " +
      "ON spot_market_events(symbol,canonical_id,received_at_ms DESC)",
    );
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/upstream/health" && request.method === "GET") {
      return this.upstream.fetch(new Request("https://spot-upstream.internal/internal/health"));
    }
    if (url.pathname === "/internal/upstream/start" && request.method === "POST") {
      return this.upstream.fetch(new Request("https://spot-upstream.internal/internal/start", request));
    }
    if (url.pathname === "/internal/upstream/stop" && request.method === "POST") {
      return this.upstream.fetch(new Request("https://spot-upstream.internal/internal/stop", request));
    }
    if (url.pathname === "/internal/ingest" && request.method === "POST") return this.ingest(request);
    if (url.pathname === "/internal/snapshot" && request.method === "POST") return this.snapshot(request);
    if (url.pathname === "/connect" && request.method === "GET") return this.connect(request);
    if (url.pathname === "/internal/health" && request.method === "GET") {
      return json({ status: "ready", scope: "spot-ingest-store", downstreamWebSocket: "implemented-not-activated" });
    }
    return json({ error: "not_found" }, 404);
  }

  async enabled() {
    if (!this.env?.DB) return false;
    const row = await this.env.DB.prepare(
      "SELECT enabled FROM spot_market_data_control WHERE id=1",
    ).first();
    return row?.enabled === 1;
  }

  async ingest(request) {
    if (this.env.BINANCE_SPOT_SOURCE_APPROVED !== "true" ||
        this.env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED !== "true" ||
        this.env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED !== "true" ||
        !(await this.enabled())) {
      return json({ error: "spot_source_unapproved_or_disabled" }, 409);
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
      const allowed = new Set(
        (typeof this.env.BINANCE_SPOT_ALLOWED_SYMBOLS === "string"
          ? this.env.BINANCE_SPOT_ALLOWED_SYMBOLS : "")
          .split(",").map(value => value.trim())
          .filter(value => /^[A-Z0-9]{5,24}$/.test(value)),
      );
      if (allowed.size === 0) return json({ error: "spot_symbol_allowlist_not_configured" }, 503);
      identity = normalizeSpotInstrumentIdentity(body.identity, { allowedSymbols: allowed });
      event = bindSpotMarketEventToInstrument(body.event, identity, { allowedSymbols: allowed });
      if (new TextEncoder().encode(JSON.stringify(event)).byteLength > MAX_EVENT_BYTES) {
        throw new TypeError("Spot event exceeds byte limit");
      }
      if (!Number.isSafeInteger(event.receivedAtMs) || event.receivedAtMs < 0) {
        throw new TypeError("Invalid receive timestamp");
      }
    } catch (error) {
      return json({
        error: "invalid_spot_market_event",
        detail: error instanceof Error ? error.message : "invalid",
      }, 400);
    }

    const nowNs = (BigInt(Date.now()) * 1_000_000n).toString();
    const mapping = await this.env.DB.prepare(
      "SELECT canonical_id AS canonicalId FROM spot_provider_mappings " +
      "WHERE provider='binance_spot' AND dataset='SPOT' AND market_type='spot' " +
      "AND raw_symbol=? AND base_asset=? AND quote_asset=? AND canonical_id=? " +
      "AND valid_from_ns<=? AND (valid_to_ns IS NULL OR valid_to_ns>?) LIMIT 1",
    ).bind(
      identity.symbol, identity.baseAsset, identity.quoteAsset,
      identity.canonicalInstrumentId, nowNs, nowNs,
    ).first();
    if (mapping?.canonicalId !== identity.canonicalInstrumentId) {
      return json({ error: "spot_provider_mapping_inactive" }, 403);
    }

    const eventId = event.type === "trade" ? String(event.tradeId)
      : event.type === "depth_update" ? String(event.finalUpdateId)
      : event.type === "book_ticker" ? String(event.updateId)
      : String(event.openTimeMs);
    const payload = canonical(event);
    const existing = this.sql.exec(
      "SELECT payload_json AS payload FROM spot_market_events " +
      "WHERE symbol=? AND canonical_id=? AND event_id=?",
      identity.symbol, identity.canonicalInstrumentId, eventId,
    ).toArray()[0];
    if (existing?.payload === payload) {
      return json({ accepted: true, duplicate: true, symbol: identity.symbol });
    }

    this.sql.exec(
      "INSERT INTO spot_market_events(" +
      "symbol,canonical_id,event_id,event_type,provider_sequence,event_time_ms,received_at_ms,payload_json" +
      ") VALUES(?,?,?,?,?,?,?,?) " +
      "ON CONFLICT(symbol,canonical_id,event_id) DO UPDATE SET " +
      "event_type=excluded.event_type,provider_sequence=excluded.provider_sequence," +
      "event_time_ms=excluded.event_time_ms,received_at_ms=excluded.received_at_ms," +
      "payload_json=excluded.payload_json",
      identity.symbol, identity.canonicalInstrumentId, eventId, event.type,
      event.finalUpdateId ?? event.updateId ?? event.tradeId ?? null,
      event.eventTimeMs ?? event.openTimeMs ?? event.receivedAtMs,
      event.receivedAtMs, payload,
    );

    this.broadcast(identity.symbol, identity.canonicalInstrumentId, {
      type: "market_data",
      provider: "binance_spot",
      dataset: "SPOT",
      marketType: "spot",
      symbol: identity.symbol,
      event,
    });

    this.sql.exec(
      "DELETE FROM spot_market_events WHERE symbol=? AND canonical_id=? " +
      "AND rowid NOT IN (SELECT rowid FROM spot_market_events " +
      "WHERE symbol=? AND canonical_id=? ORDER BY received_at_ms DESC,rowid DESC LIMIT ?)",
      identity.symbol, identity.canonicalInstrumentId,
      identity.symbol, identity.canonicalInstrumentId, MAX_EVENTS_PER_SYMBOL,
    );
    return json({
      accepted: true, duplicate: false, symbol: identity.symbol,
      eventType: event.type, eventId,
    });
  }

  async connect(request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "websocket_upgrade_required" }, 426);
    }
    if (request.headers.get("sec-websocket-protocol") !== "dezzta.spot.v1") {
      return json({ error: "spot_websocket_protocol_required" }, 400);
    }
    const symbol = request.headers.get("x-spot-symbol");
    const canonicalId = request.headers.get("x-spot-canonical-id");
    const subject = request.headers.get("x-spot-subject");
    if (typeof symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(symbol) ||
        typeof canonicalId !== "string" || !/^[0-9a-f-]{36}$/i.test(canonicalId) ||
        typeof subject !== "string" || subject.length < 1 || subject.length > 128) {
      return json({ error: "verified_spot_subscription_required" }, 401);
    }
    if (this.env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED !== "true" ||
        !(await this.enabled())) return json({ error: "spot_market_data_disabled_or_zero_cost_gate_missing" }, 503);

    const sockets = this.ctx.getWebSockets().filter(socket => socket.readyState === 1);
    const sameSymbol = sockets.filter(socket => {
      const attachment = socket.deserializeAttachment();
      return attachment?.symbol === symbol && attachment?.canonicalId === canonicalId;
    });
    if (sockets.length >= MAX_CLIENTS_TOTAL || sameSymbol.length >= MAX_CLIENTS_PER_SYMBOL) {
      return json({ error: "spot_subscriber_capacity_reached" }, 429);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.serializeAttachment({ symbol, canonicalId, subject });
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({
      type: "subscribed", provider: "binance_spot",
      dataset: "SPOT", marketType: "spot", symbol,
    }));

    const snapshot = this.sql.exec(
      "SELECT payload_json AS payload FROM spot_market_events " +
      "WHERE symbol=? AND canonical_id=? " +
      "ORDER BY received_at_ms DESC,rowid DESC LIMIT ?",
      symbol, canonicalId, MAX_INITIAL_SNAPSHOT_EVENTS,
    ).toArray().reverse();
    for (const row of snapshot) {
      server.send(JSON.stringify({
        type: "market_data", provider: "binance_spot",
        dataset: "SPOT", marketType: "spot", symbol,
        event: JSON.parse(row.payload),
      }));
    }
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": "dezzta.spot.v1" } });
  }

  broadcast(symbol, canonicalId, message) {
    const payload = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        const attachment = socket.deserializeAttachment();
        if (attachment?.symbol !== symbol || attachment?.canonicalId !== canonicalId ||
            socket.readyState !== 1) continue;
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

  webSocketClose() {}
  webSocketError(socket) { try { socket.close(1011, "socket_error"); } catch {} }

  async alarm() { await this.upstream.alarm(); }

  async snapshot(request) {
    if (!(await this.enabled())) return json({ error: "spot_market_data_disabled" }, 503);
    let body;
    try { body = await request.json(); }
    catch { return json({ error: "invalid_json" }, 400); }
    const symbol = body?.symbol;
    const canonicalId = body?.canonicalInstrumentId;
    const limit = Number.isSafeInteger(body?.limit) ? Math.max(1, Math.min(body.limit, 100)) : 50;
    if (typeof symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(symbol) ||
        typeof canonicalId !== "string" || !/^[0-9a-f-]{36}$/i.test(canonicalId)) {
      return json({ error: "invalid_symbol_or_canonical_id" }, 400);
    }
    const rows = this.sql.exec(
      "SELECT event_type AS type,event_id AS eventId,event_time_ms AS eventTimeMs," +
      "received_at_ms AS receivedAtMs,payload_json AS payload FROM spot_market_events " +
      "WHERE symbol=? AND canonical_id=? ORDER BY received_at_ms DESC,rowid DESC LIMIT ?",
      symbol, canonicalId, limit,
    ).toArray();
    return json({
      provider: "binance_spot", dataset: "SPOT", marketType: "spot",
      symbol, count: rows.length,
      events: rows.reverse().map(row => JSON.parse(row.payload)),
    });
  }
}
