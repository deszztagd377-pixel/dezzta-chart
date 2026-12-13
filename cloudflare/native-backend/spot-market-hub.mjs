import { bindSpotMarketEventToInstrument, normalizeSpotInstrumentIdentity } from "./spot-instrument-contract.mjs";

const MAX_EVENTS_PER_SYMBOL = 2_000;
const MAX_EVENT_BYTES = 32_768;
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const canonical = value => JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b))));

export class SpotMarketHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS spot_market_events (symbol TEXT NOT NULL, event_id TEXT NOT NULL, event_type TEXT NOT NULL, provider_sequence INTEGER, event_time_ms INTEGER NOT NULL, received_at_ms INTEGER NOT NULL, payload_json TEXT NOT NULL, PRIMARY KEY(symbol,event_id))");
    this.sql.exec("CREATE INDEX IF NOT EXISTS spot_market_events_recent ON spot_market_events(symbol,received_at_ms DESC)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS spot_market_state (symbol TEXT PRIMARY KEY NOT NULL, last_event_id TEXT NOT NULL, last_event_type TEXT NOT NULL, last_event_at_ms INTEGER NOT NULL)");
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/ingest" && request.method === "POST") return this.ingest(request);
    if (url.pathname === "/internal/snapshot" && request.method === "POST") return this.snapshot(request);
    if (url.pathname === "/internal/health" && request.method === "GET") {
      return json({ status: "ready", scope: "spot-ingest-store", downstreamWebSocket: "not-enabled" });
    }
    return json({ error: "not_found" }, 404);
  }

  async enabled() {
    if (!this.env?.DB) return false;
    const row = await this.env.DB.prepare("SELECT enabled FROM spot_market_data_control WHERE id=1").first();
    return row?.enabled === 1;
  }

  async ingest(request) {
    if (this.env.BINANCE_SPOT_SOURCE_APPROVED !== "true" ||
        this.env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED !== "true" ||
        !(await this.enabled())) return json({ error: "spot_source_unapproved_or_disabled" }, 409);
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    if (!body || Object.keys(body).sort().join(",") !== "event,identity") return json({ error: "invalid_spot_ingest_body" }, 400);
    let identity, event;
    try {
      const allowed = new Set((typeof this.env.BINANCE_SPOT_ALLOWED_SYMBOLS === "string" ? this.env.BINANCE_SPOT_ALLOWED_SYMBOLS : "").split(",").map(value => value.trim()).filter(value => /^[A-Z0-9]{5,24}$/.test(value)));
      if (allowed.size === 0) return json({ error: "spot_symbol_allowlist_not_configured" }, 503);
      identity = normalizeSpotInstrumentIdentity(body.identity, { allowedSymbols: allowed });
      event = bindSpotMarketEventToInstrument(body.event, identity, { allowedSymbols: allowed });
      if (new TextEncoder().encode(JSON.stringify(event)).byteLength > MAX_EVENT_BYTES) throw new TypeError("Spot event exceeds byte limit");
      if (!Number.isSafeInteger(event.receivedAtMs) || event.receivedAtMs < 0) throw new TypeError("Invalid receive timestamp");
    } catch (error) {
      return json({ error: "invalid_spot_market_event", detail: error instanceof Error ? error.message : "invalid" }, 400);
    }
    const nowNs = (BigInt(Date.now()) * 1_000_000n).toString();
    const mapping = await this.env.DB.prepare(
      "SELECT canonical_id AS canonicalId FROM spot_provider_mappings WHERE provider='binance_spot' AND dataset='SPOT' AND market_type='spot' AND raw_symbol=? AND base_asset=? AND quote_asset=? AND canonical_id=? AND valid_from_ns<=? AND (valid_to_ns IS NULL OR valid_to_ns>?) LIMIT 1",
    ).bind(identity.symbol, identity.baseAsset, identity.quoteAsset, identity.canonicalInstrumentId, nowNs, nowNs).first();
    if (mapping?.canonicalId !== identity.canonicalInstrumentId) return json({ error: "spot_provider_mapping_inactive" }, 403);

    const eventId = event.type === "trade" ? String(event.tradeId)
      : event.type === "depth_update" ? String(event.finalUpdateId)
      : event.type === "book_ticker" ? String(event.updateId)
      : String(event.openTimeMs);
    const payload = canonical(event);
    const existing = this.sql.exec("SELECT payload_json AS payload FROM spot_market_events WHERE symbol=? AND event_id=?", identity.symbol, eventId).toArray()[0];
    if (existing?.payload === payload) return json({ accepted: true, duplicate: true, symbol: identity.symbol });
    this.sql.exec(
      "INSERT INTO spot_market_events(symbol,event_id,event_type,provider_sequence,event_time_ms,received_at_ms,payload_json) VALUES(?,?,?,?,?,?,?) ON CONFLICT(symbol,event_id) DO UPDATE SET event_type=excluded.event_type,provider_sequence=excluded.provider_sequence,event_time_ms=excluded.event_time_ms,received_at_ms=excluded.received_at_ms,payload_json=excluded.payload_json",
      identity.symbol, eventId, event.type,
      event.finalUpdateId ?? event.updateId ?? event.tradeId ?? null,
      event.eventTimeMs ?? event.openTimeMs, event.receivedAtMs, payload,
    );
    this.sql.exec(
      "INSERT INTO spot_market_state(symbol,last_event_id,last_event_type,last_event_at_ms) VALUES(?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET last_event_id=excluded.last_event_id,last_event_type=excluded.last_event_type,last_event_at_ms=excluded.last_event_at_ms",
      identity.symbol, eventId, event.type, event.receivedAtMs,
    );
    this.sql.exec(
      "DELETE FROM spot_market_events WHERE symbol=? AND rowid NOT IN (SELECT rowid FROM spot_market_events WHERE symbol=? ORDER BY received_at_ms DESC,rowid DESC LIMIT ?)",
      identity.symbol, identity.symbol, MAX_EVENTS_PER_SYMBOL,
    );
    return json({ accepted: true, duplicate: false, symbol: identity.symbol, eventType: event.type, eventId });
  }

  async snapshot(request) {
    if (!(await this.enabled())) return json({ error: "spot_market_data_disabled" }, 503);
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
    const symbol = body?.symbol;
    const limit = Number.isSafeInteger(body?.limit) ? Math.max(1, Math.min(body.limit, 100)) : 50;
    if (typeof symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(symbol)) return json({ error: "invalid_symbol" }, 400);
    const rows = this.sql.exec(
      "SELECT event_type AS type,event_id AS eventId,event_time_ms AS eventTimeMs,received_at_ms AS receivedAtMs,payload_json AS payload FROM spot_market_events WHERE symbol=? ORDER BY received_at_ms DESC,rowid DESC LIMIT ?",
      symbol, limit,
    ).toArray();
    return json({ provider: "binance_spot", dataset: "SPOT", marketType: "spot", symbol, count: rows.length, events: rows.reverse().map(row => JSON.parse(row.payload)) });
  }
}
