import { createBinanceSpotIngestEnvelope } from "./binance-spot-adapter.mjs";

const MAX_SYMBOLS = 10;
const ROTATE_AFTER_MS = 14 * 60_000;
const MIN_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 30_000;
const MAX_FRAME_BYTES = 256 * 1024;
const MAX_PENDING_EVENTS = 256;
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

/**
 * Server-only, read-only Binance Spot market-data connector.
 * It never uses account credentials, signed endpoints, user streams, or order APIs.
 * It remains inert unless source approval, terms verification and the D1 control are ON.
 */
export class BinanceSpotUpstream {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.socket = null;
    this.running = false;
    this.reconnectDelayMs = MIN_RECONNECT_MS;
    this.pendingEvents = 0;
    this.eventQueue = Promise.resolve();
    this.depthStates = new Map();
    this.connectedAtMs = null;
    this.symbols = [];
    this.identities = new Map();
    this.metrics = {
      connections: 0, reconnects: 0, receivedFrames: 0, acceptedEvents: 0,
      rejectedEvents: 0, upstreamErrors: 0, downstreamIngestErrors: 0,
      lastEventAtMs: null, lastError: null,
    };
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/health" && request.method === "GET") {
      return json({
        status: this.running ? "running" : "stopped",
        connected: this.socket?.readyState === 1,
        symbols: this.symbols,
        connectedAtMs: this.connectedAtMs,
        metrics: this.metrics,
      });
    }
    if (url.pathname === "/internal/start" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
      if (!body || Object.keys(body).sort().join(",") !== "symbols" ||
          !Array.isArray(body.symbols) || body.symbols.length < 1 ||
          body.symbols.length > MAX_SYMBOLS ||
          body.symbols.some(symbol => typeof symbol !== "string" || !/^[A-Z0-9]{5,24}$/.test(symbol)) ||
          new Set(body.symbols).size !== body.symbols.length) {
        return json({ error: "invalid_spot_symbol_set" }, 400);
      }
      const started = await this.start(body.symbols);
      return started.ok ? json({ status: "running", symbols: this.symbols }) : json({ error: started.error }, started.status);
    }
    if (url.pathname === "/internal/stop" && request.method === "POST") {
      await this.stop();
      return json({ status: "stopped", confirmed: this.socket === null });
    }
    return json({ error: "not_found" }, 404);
  }

  async start(symbols) {
    if (this.running && this.socket?.readyState === 1 &&
        JSON.stringify(this.symbols) === JSON.stringify(symbols)) return { ok: true };
    if (this.running) await this.stop();
    if (this.env.BINANCE_SPOT_SOURCE_APPROVED !== "true" ||
        this.env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED !== "true" ||
        this.env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED !== "true") {
      return { ok: false, status: 409, error: "spot_source_terms_or_zero_cost_billing_not_verified" };
    }
    if (!this.env.DB || !this.env.SPOT_HUB) {
      return { ok: false, status: 503, error: "spot_upstream_bindings_unavailable" };
    }
    let control;
    try {
      control = await this.env.DB.prepare("SELECT enabled FROM spot_market_data_control WHERE id=1").first();
    } catch {
      return { ok: false, status: 503, error: "spot_control_unavailable" };
    }
    if (control?.enabled !== 1) return { ok: false, status: 409, error: "spot_market_data_disabled" };

    const allowlist = new Set(
      (typeof this.env.BINANCE_SPOT_ALLOWED_SYMBOLS === "string" ? this.env.BINANCE_SPOT_ALLOWED_SYMBOLS : "")
        .split(",").map(value => value.trim()).filter(value => /^[A-Z0-9]{5,24}$/.test(value)),
    );
    if (!allowlist.size || symbols.some(symbol => !allowlist.has(symbol))) {
      return { ok: false, status: 403, error: "spot_symbol_not_allowlisted" };
    }

    const nowNs = (BigInt(Date.now()) * 1_000_000n).toString();
    const identities = new Map();
    try {
      for (const symbol of symbols) {
        const row = await this.env.DB.prepare(
          "SELECT canonical_id AS canonicalInstrumentId, raw_symbol AS symbol, " +
          "base_asset AS baseAsset, quote_asset AS quoteAsset FROM spot_provider_mappings " +
          "WHERE provider='binance_spot' AND dataset='SPOT' AND market_type='spot' " +
          "AND raw_symbol=? AND valid_from_ns<=? AND (valid_to_ns IS NULL OR valid_to_ns>?) LIMIT 1",
        ).bind(symbol, nowNs, nowNs).first();
        if (!row || row.symbol !== symbol || typeof row.canonicalInstrumentId !== "string" ||
            row.baseAsset + row.quoteAsset !== symbol) {
          return { ok: false, status: 409, error: "active_spot_mapping_missing:" + symbol };
        }
        identities.set(symbol, {
          provider: "binance_spot", dataset: "SPOT", marketType: "spot",
          symbol, baseAsset: row.baseAsset, quoteAsset: row.quoteAsset,
          canonicalInstrumentId: row.canonicalInstrumentId,
        });
      }
    } catch {
      return { ok: false, status: 503, error: "spot_mapping_lookup_failed" };
    }

    this.symbols = [...symbols];
    this.identities = identities;
    this.running = true;
    this.reconnectDelayMs = MIN_RECONNECT_MS;
    const connected = await this.connect();
    if (!connected) {
      this.running = false;
      return { ok: false, status: 502, error: "binance_spot_websocket_handshake_failed" };
    }
    return { ok: true };
  }

  async connect() {
    if (!this.running || this.socket?.readyState === 1) return Boolean(this.socket);
    const streams = this.symbols.flatMap(symbol => {
      const lower = symbol.toLowerCase();
      return [`${lower}@trade`, `${lower}@bookTicker`, `${lower}@kline_1m`, `${lower}@depth@100ms`];
    });
    const url = "https://stream.binance.com:9443/stream?streams=" + streams.join("/");
    let response;
    try {
      response = await fetch(url, {
        method: "GET",
        headers: { Upgrade: "websocket" },
        redirect: "error",
      });
    } catch (error) {
      this.noteError("upstream_fetch_failed:" + (error instanceof Error ? error.message : "unknown"));
      return false;
    }
    if (response.status !== 101 || !response.webSocket) {
      this.noteError("upstream_upgrade_rejected:" + response.status);
      return false;
    }

    const socket = response.webSocket;
    socket.accept();
    this.socket = socket;
    this.connectedAtMs = Date.now();
    this.metrics.connections += 1;
    this.metrics.reconnects = Math.max(0, this.metrics.connections - 1);
    this.reconnectDelayMs = MIN_RECONNECT_MS;
    socket.addEventListener("message", event => {
      this.enqueueMessage(event.data, socket);
    });
    socket.addEventListener("error", () => {
      this.metrics.upstreamErrors += 1;
      this.noteError("upstream_socket_error");
    });
    socket.addEventListener("close", () => {
      if (this.socket === socket) {
        this.socket = null;
        if (this.running) this.ctx.waitUntil(this.scheduleReconnect().catch(error => {
          this.noteError("reconnect_alarm_failed:" + (error instanceof Error ? error.message : "unknown"));
        }));
      }
    });
    await this.ctx.storage.setAlarm(Date.now() + ROTATE_AFTER_MS);
    return true;
  }

  enqueueMessage(data, socket = this.socket) {
    if (this.pendingEvents >= MAX_PENDING_EVENTS) {
      this.metrics.upstreamErrors += 1;
      this.noteError("upstream_ingest_backpressure_limit");
      try { socket?.close(1013, "ingest_backpressure"); } catch {}
      return false;
    }
    this.pendingEvents += 1;
    const task = this.eventQueue.then(() => this.handleMessage(data)).catch(error => {
      this.metrics.rejectedEvents += 1;
      this.noteError("frame_processing_failed:" + (error instanceof Error ? error.message : "unknown"));
    }).finally(() => { this.pendingEvents = Math.max(0, this.pendingEvents - 1); });
    this.eventQueue = task.catch(() => {});
    this.ctx.waitUntil(task);
    return true;
  }

  async handleMessage(data) {
    let frame;
    if (typeof data === "string") {
      if (new TextEncoder().encode(data).byteLength > MAX_FRAME_BYTES) throw new TypeError("Binance frame too large");
      frame = data;
    } else if (data instanceof ArrayBuffer) {
      if (data.byteLength > MAX_FRAME_BYTES) throw new TypeError("Binance frame too large");
      frame = new TextDecoder().decode(data);
    } else {
      throw new TypeError("Unsupported Binance WebSocket frame");
    }
    const decoded = JSON.parse(frame);
    const payload = decoded?.data ?? decoded;
    if (payload?.e === "serverShutdown") {
      try { this.socket?.close(1001, "binance_server_shutdown"); } catch {}
      return;
    }
    const symbol = payload?.s ?? payload?.k?.s;
    if (typeof symbol !== "string" || !this.identities.has(symbol)) {
      throw new TypeError("Unmapped Binance Spot event symbol");
    }
    const allowlist = new Set(this.symbols);
    const envelope = createBinanceSpotIngestEnvelope(frame, {
      allowedSymbols: allowlist,
      identity: this.identities.get(symbol),
      maxBytes: MAX_FRAME_BYTES,
    });
    const stub = this.env.SPOT_HUB.get(this.env.SPOT_HUB.idFromName("binance-spot:market-data:v1"));
    const response = await stub.fetch("https://spot-hub.internal/internal/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(envelope),
    });
    if (!response.ok) {
      this.metrics.downstreamIngestErrors += 1;
      throw new Error("spot_hub_ingest_rejected:" + response.status);
    }
    const result = await response.json();
    if (result?.accepted !== true) throw new Error("spot_hub_ingest_not_accepted");
    this.metrics.receivedFrames += 1;
    this.metrics.acceptedEvents += 1;
    this.metrics.lastEventAtMs = Date.now();
  }

  noteError(message) {
    this.metrics.lastError = String(message).slice(0, 240);
  }

  async scheduleReconnect() {
    if (!this.running) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(MAX_RECONNECT_MS, this.reconnectDelayMs * 2);
    const jitter = Math.floor(Math.random() * Math.max(1, delay * 0.25));
    await this.ctx.storage.setAlarm(Date.now() + delay + jitter);
  }

  async alarm() {
    if (!this.running) return;
    if (this.socket?.readyState === 1) {
      const socket = this.socket;
      this.socket = null;
      try { socket.close(1000, "scheduled_provider_rotation"); } catch {}
    }
    await this.connect();
    if (!this.socket && this.running) await this.scheduleReconnect();
  }

  async stop() {
    this.running = false;
    await this.ctx.storage.deleteAlarm();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try { socket.close(1000, "upstream_stopped"); } catch {}
    }
    this.symbols = [];
    this.identities.clear();
    this.depthStates.clear();
    return true;
  }
}
