import {
  applyBinanceSpotDepthUpdate,
  createBinanceSpotDepthBook,
  getBinanceSpotBestBidAsk,
  createBinanceSpotIngestEnvelope,
  parseBinanceSpotMessage,
} from "./binance-spot-adapter.mjs";
import { bindSpotMarketEventToInstrument } from "./spot-instrument-contract.mjs";
import { SpotDailyQuotaGuard, SPOT_DAILY_QUOTA_POLICY } from "./spot-daily-quota-guard.mjs";
import { parseBinanceSpotAllowlist } from "./binance-spot-allowlist.mjs";
import { isValidSpotSymbol } from "./spot-instrument-contract.mjs";
import { AccountDailyQuotaGuard } from "./account-daily-quota-guard.mjs";

const MAX_SYMBOLS = 1;

export function buildBinanceSpotStreams(symbols) {
  if (!Array.isArray(symbols) || symbols.length < 1 || symbols.length > MAX_SYMBOLS ||
      symbols.some(symbol => typeof symbol !== "string" || !isValidSpotSymbol(symbol))) {
    throw new Error("invalid_spot_symbol_set");
  }
  return symbols.flatMap(symbol => {
    const lower = symbol.toLowerCase();
    return [`${lower}@aggTrade`, `${lower}@kline_1m`, `${lower}@depth@100ms`];
  });
}
// Live CI showed bookTicker as the dominant frame source. Production derives
// best bid/ask from the sequence-synchronized depth book instead of subscribing
// to the redundant high-volume bookTicker stream. The derived event is source-labelled.
// The per-minute frame fuse remains an overload guard, not a daily quota guarantee.
const MAX_FRAMES_PER_MINUTE_PER_INSTRUMENT = 36_000;
const ROTATE_AFTER_MS = 14 * 60_000;
const MIN_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 30_000;
const MAX_FRAME_BYTES = 256 * 1024;

// Read the REST depth snapshot with a hard streaming byte cap. Checking size
// after response.text() would already have allocated an unbounded payload.
async function readBoundedResponseText(response, maxBytes) {
  const declaredLength = response.headers?.get("content-length");
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxBytes) {
    await response.body?.cancel("Binance depth snapshot exceeds byte limit");
    throw new TypeError("Binance depth snapshot exceeds byte limit");
  }
  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new TypeError("Binance depth snapshot exceeds byte limit");
    }
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel("Binance depth snapshot exceeds byte limit");
        throw new TypeError("Binance depth snapshot exceeds byte limit");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (error) {
    try { await reader.cancel(error); } catch {}
    throw error;
  } finally {
    reader.releaseLock();
  }
}

const SOCKET_CLOSE_CONFIRM_TIMEOUT_MS = 1_000;
const STOP_RETRY_MS = 5_000;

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
  const timedOut = new Promise(resolve => setTimeout(() => resolve(false), SOCKET_CLOSE_CONFIRM_TIMEOUT_MS));
  const closeEventConfirmed = await Promise.race([closed, timedOut]);
  return closeEventConfirmed === true || socket.readyState === 3;
}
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
  constructor(ctx, env, ingestEnvelope, options = {}) {
    this.ctx = ctx;
    this.env = env;
    this.ingestEnvelope = ingestEnvelope;
    this.dailyQuotaGuard = new SpotDailyQuotaGuard(ctx?.storage?.sql);
    this.accountDailyQuotaGuard = options.accountDailyQuotaGuard ?? new AccountDailyQuotaGuard(env?.DB);
    this.accountFramesRemainingInQuotaReservation = 0;
    this.accountActiveQuotaReservedUntilMs = 0;
    this.framesRemainingInQuotaReservation = 0;
    this.activeQuotaReservedUntilMs = 0;
    this.restartBlocked = false;
    this.lifecycleGeneration = 0;
    this.startPromise = null;
    this.socket = null;
    this.running = false;
    this.reconnectDelayMs = MIN_RECONNECT_MS;
    this.pendingEvents = 0;
    this.eventQueue = Promise.resolve();
    this.messageWindowStartMs = 0;
    this.messageWindowCount = 0;
    this.depthStates = new Map();
    this.lastPublishedTopOfBook = new Map();
    this.connectedAtMs = null;
    this.upstreamSessionId = null;
    this.symbols = [];
    this.identities = new Map();
    this.metrics = {
      connections: 0, reconnects: 0, receivedFrames: 0, acceptedEvents: 0,
      rejectedEvents: 0, upstreamErrors: 0, downstreamIngestErrors: 0,
      lastEventAtMs: null, lastError: null,
      lastQuotaStopReason: null, quotaStopControlOffConfirmed: null, lastControlError: null,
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
        dailyQuota: this.dailyQuotaGuard.status(),
        metrics: {
          ...this.metrics,
          lastEventAgeMs: Number.isSafeInteger(this.metrics.lastEventAtMs)
            ? Math.max(0, Date.now() - this.metrics.lastEventAtMs)
            : null,
        },
        depthIntegrity: Object.fromEntries([...this.depthStates].map(([symbol, state]) => [symbol, {
          status: state.status,
          lastUpdateId: state.book?.updateId ?? null,
          sequenceGaps: state.sequenceGaps,
          invalidBookStates: state.invalidBookStates ?? 0,
          duplicateOrReplayFrames: state.duplicateOrReplayFrames,
          outOfOrderFrames: state.outOfOrderFrames,
        }])),
      });
    }
    if (url.pathname === "/internal/start" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
      if (!body || Object.keys(body).sort().join(",") !== "symbols" ||
          !Array.isArray(body.symbols) || body.symbols.length < 1 ||
          body.symbols.length > MAX_SYMBOLS ||
          body.symbols.some(symbol => typeof symbol !== "string" || !isValidSpotSymbol(symbol)) ||
          new Set(body.symbols).size !== body.symbols.length) {
        return json({ error: "invalid_spot_symbol_set" }, 400);
      }
      const started = await this.start(body.symbols);
      return started.ok ? json({ status: "running", symbols: this.symbols }) : json({ error: started.error }, started.status);
    }
    if (url.pathname === "/internal/stop" && request.method === "POST") {
      const confirmed = await this.stop();
      return json(
        { status: confirmed ? "stopped" : "stop_unconfirmed", confirmed },
        confirmed ? 200 : 503,
      );
    }
    return json({ error: "not_found" }, 404);
  }

  async start(symbols) {
    // Serialize every activation path, including direct owner-control requests.
    // The subscriber hub has its own lock, but internal control routes bypass it.
    if (this.startPromise) {
      const pendingStart = this.startPromise;
      const pendingResult = await pendingStart;
      if (!pendingResult.ok) return pendingResult;
      if (this.running && this.socket?.readyState === 1 &&
          JSON.stringify(this.symbols) === JSON.stringify(symbols)) {
        return { ok: true, reused: true };
      }
      return { ok: false, status: 409, error: "spot_upstream_start_identity_conflict" };
    }
    const startPromise = this.startInternal(symbols);
    this.startPromise = startPromise;
    try {
      return await startPromise;
    } finally {
      if (this.startPromise === startPromise) this.startPromise = null;
    }
  }

  async startInternal(symbols) {
    // Capture the caller's generation before any internal replacement cleanup.
    const startGeneration = this.lifecycleGeneration;
    if (this.running && this.socket?.readyState === 1 &&
        JSON.stringify(this.symbols) === JSON.stringify(symbols)) return { ok: true };
    if (this.running || (this.socket && this.socket.readyState !== 3)) {
      const stopped = await this.stop({ invalidateStart: false });
      if (!stopped) {
        return { ok: false, status: 503, error: "spot_upstream_previous_instance_stop_unconfirmed" };
      }
    }
    if (this.lifecycleGeneration !== startGeneration) {
      return { ok: false, status: 409, error: "spot_upstream_start_cancelled_by_stop" };
    }
    if (this.socket?.readyState === 3) this.socket = null;
    if (this.env.BINANCE_SPOT_SOURCE_APPROVED !== "true" ||
        this.env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED !== "true" ||
        this.env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED !== "true") {
      return { ok: false, status: 409, error: "spot_source_terms_or_zero_cost_billing_not_verified" };
    }
    if (!this.env.DB) {
      return { ok: false, status: 503, error: "spot_upstream_bindings_unavailable" };
    }
    let control;
    try {
      control = await this.env.DB.prepare("SELECT enabled FROM spot_market_data_control WHERE id=1").first();
    } catch {
      return { ok: false, status: 503, error: "spot_control_unavailable" };
    }
    if (control?.enabled !== 1) return { ok: false, status: 409, error: "spot_market_data_disabled" };

    const parsedAllowlist = parseBinanceSpotAllowlist(this.env.BINANCE_SPOT_ALLOWED_SYMBOLS);
    if (!parsedAllowlist.valid) {
      return { ok: false, status: 409, error: "spot_symbol_allowlist_invalid" };
    }
    // ALL_TRADING_SPOT is a catalogue mode, not an empty explicit allowlist.
    // The active D1 provider mapping lookup below remains the authorization
    // boundary for each requested symbol; MAX_SYMBOLS still limits WSS to one.
    if (!parsedAllowlist.allTradingSpot) {
      const allowlist = new Set(parsedAllowlist.symbols);
      if (symbols.some(symbol => !allowlist.has(symbol))) {
        return { ok: false, status: 403, error: "spot_symbol_not_allowlisted" };
      }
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

    if (typeof this.ingestEnvelope !== "function") {
      return { ok: false, status: 503, error: "spot_upstream_bindings_unavailable" };
    }
    if (!this.dailyQuotaGuard.available || !this.accountDailyQuotaGuard.available) {
      return { ok: false, status: 503, error: "spot_daily_quota_guard_unavailable" };
    }
    if (!(await this.accountDailyQuotaGuard.reserveFrames(SPOT_DAILY_QUOTA_POLICY.framesPerReservation))) {
      return { ok: false, status: 429, error: "account_daily_request_budget_exhausted" };
    }
    const accountActiveQuota = await this.accountDailyQuotaGuard.reserveActiveWindow(Date.now());
    if (!accountActiveQuota.ok) {
      return { ok: false, status: 429, error: accountActiveQuota.reason };
    }
    if (!this.dailyQuotaGuard.reserveFrames(SPOT_DAILY_QUOTA_POLICY.framesPerReservation)) {
      return { ok: false, status: 429, error: "spot_daily_request_budget_exhausted" };
    }
    const activeQuota = this.dailyQuotaGuard.reserveActiveWindow(Date.now());
    if (!activeQuota.ok) {
      return { ok: false, status: 429, error: activeQuota.reason };
    }
    this.accountFramesRemainingInQuotaReservation = SPOT_DAILY_QUOTA_POLICY.framesPerReservation;
    this.accountActiveQuotaReservedUntilMs = accountActiveQuota.untilMs;
    this.framesRemainingInQuotaReservation = SPOT_DAILY_QUOTA_POLICY.framesPerReservation;
    this.activeQuotaReservedUntilMs = activeQuota.untilMs;

    try {
      await this.ctx.storage.delete("binanceSpotManualRestartRequired");
    } catch {
      return { ok: false, status: 503, error: "spot_restart_latch_unavailable" };
    }
    if (this.lifecycleGeneration !== startGeneration) {
      await this.stop();
      return { ok: false, status: 409, error: "spot_upstream_start_cancelled_by_stop" };
    }

    this.restartBlocked = false;
    this.symbols = [...symbols];
    this.identities = identities;
    this.depthStates = new Map();
    this.pendingEvents = 0;
    this.eventQueue = Promise.resolve();
    this.messageWindowStartMs = Date.now();
    this.messageWindowCount = 0;
    this.running = true;
    this.reconnectDelayMs = MIN_RECONNECT_MS;
    let connected = false;
    try {
      connected = await this.connect();
    } catch {
      const cleanupConfirmed = await this.stop();
      return {
        ok: false,
        status: 503,
        error: cleanupConfirmed
          ? "spot_upstream_connect_setup_failed"
          : "spot_upstream_connect_setup_and_cleanup_failed",
      };
    }
    if (this.lifecycleGeneration !== startGeneration) {
      await this.stop();
      return { ok: false, status: 409, error: "spot_upstream_start_cancelled_by_stop" };
    }
    if (!connected) {
      // A failed provider handshake must be an explicit stop, not a dormant
      // configuration that the alarm can silently retry after the next wake.
      const cleanupConfirmed = await this.stop();
      return {
        ok: false,
        status: cleanupConfirmed ? 502 : 503,
        error: cleanupConfirmed
          ? "binance_spot_websocket_handshake_failed"
          : "binance_spot_websocket_handshake_and_cleanup_unconfirmed",
      };
    }
    try {
      await this.ctx.storage.put("binanceSpotUpstreamConfig", { enabled: true, symbols: [...symbols] });
    } catch {
      const cleanupConfirmed = await this.stop();
      return {
        ok: false,
        status: 503,
        error: cleanupConfirmed
          ? "spot_upstream_persistence_failed"
          : "spot_upstream_persistence_and_cleanup_failed",
      };
    }
    if (this.lifecycleGeneration !== startGeneration) {
      await this.stop();
      return { ok: false, status: 409, error: "spot_upstream_start_cancelled_by_stop" };
    }
    return { ok: true };
  }

  async connect() {
    if (!this.running) return false;
    // A stop may happen while the provider's HTTP Upgrade request is pending.
    // Fence that late 101 response before it can become the active upstream.
    const connectGeneration = this.lifecycleGeneration;
    if (this.socket) {
      if (this.socket.readyState === 1) return true;
      if (this.socket.readyState !== 3) {
        this.noteError("upstream_previous_socket_not_closed");
        return false;
      }
      this.socket = null;
    }
    const streams = buildBinanceSpotStreams(this.symbols);
    const streamUrl = new URL("https://data-stream.binance.vision/stream");
    streamUrl.searchParams.set("streams", streams.join("/"));
    const url = streamUrl.toString();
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
    if (!this.running || this.lifecycleGeneration !== connectGeneration) {
      try {
        socket.accept();
        await closeWebSocketAndConfirm(socket, 1000, "stale_upgrade_after_stop");
      } catch {
        try { socket.close(1000, "stale_upgrade_after_stop"); } catch {}
      }
      return false;
    }
    this.depthStates = new Map(this.symbols.map(symbol => [
      symbol, { status: "syncing", buffer: [], book: null, snapshot: null, snapshotRetryAfterMs: 0, syncPromise: null, sequenceGaps: 0, invalidBookStates: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 },
    ]));
    this.lastPublishedTopOfBook.clear();
    socket.accept();
    this.socket = socket;
    this.connectedAtMs = Date.now();
    this.upstreamSessionId = crypto.randomUUID();
    this.metrics.connections += 1;
    this.metrics.reconnects = Math.max(0, this.metrics.connections - 1);
    this.reconnectDelayMs = MIN_RECONNECT_MS;
    socket.addEventListener("message", event => {
      this.acceptIncomingMessage(event.data, socket);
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
    const rotationDeadlineMs = Date.now() + ROTATE_AFTER_MS;
    await this.ctx.storage.setAlarm(Math.min(rotationDeadlineMs, this.activeQuotaReservedUntilMs || rotationDeadlineMs));
    return true;
  }

  acceptIncomingMessage(data, socket = this.socket) {
    if (!this.running || !socket || socket !== this.socket) return false;
    const now = Date.now();
    if (now - this.messageWindowStartMs >= 60_000) {
      this.messageWindowStartMs = now;
      this.messageWindowCount = 0;
    }
    this.messageWindowCount += 1;
    if (this.framesRemainingInQuotaReservation <= 0) {
      if (!this.dailyQuotaGuard.reserveFrames(SPOT_DAILY_QUOTA_POLICY.framesPerReservation)) {
        this.metrics.upstreamErrors += 1;
        this.noteError("spot_daily_request_budget_exhausted");
        this.ctx.waitUntil(this.stopForQuotaBudget("spot_daily_request_budget_exhausted"));
        try { socket?.close(1013, "spot_daily_request_budget_exhausted"); } catch {}
        return false;
      }
      this.framesRemainingInQuotaReservation = SPOT_DAILY_QUOTA_POLICY.framesPerReservation;
    }
    this.framesRemainingInQuotaReservation -= 1;
    if (this.messageWindowCount > MAX_FRAMES_PER_MINUTE_PER_INSTRUMENT) {
      this.metrics.upstreamErrors += 1;
      this.noteError("upstream_per_instrument_frame_safety_cap");
      this.ctx.waitUntil(this.stopForQuotaBudget("upstream_per_instrument_frame_safety_cap"));
      try { socket?.close(1013, "per_instrument_frame_safety_cap"); } catch {}
      return false;
    }
    return this.enqueueMessage(data, socket);
  }

  enqueueMessage(data, socket = this.socket) {
    if (this.pendingEvents >= MAX_PENDING_EVENTS) {
      this.metrics.upstreamErrors += 1;
      this.noteError("upstream_ingest_backpressure_limit");
      try { socket?.close(1013, "ingest_backpressure"); } catch {}
      return false;
    }
    this.pendingEvents += 1;
    const task = this.eventQueue.then(() => this.handleMessage(data, socket)).catch(error => {
      this.metrics.rejectedEvents += 1;
      this.noteError("frame_processing_failed:" + (error instanceof Error ? error.message : "unknown"));
    }).finally(() => { this.pendingEvents = Math.max(0, this.pendingEvents - 1); });
    this.eventQueue = task.catch(() => {});
    this.ctx.waitUntil(task);
    return true;
  }

  async handleMessage(data, sourceSocket = this.socket) {
    const isCurrentSocket = () => !sourceSocket || (this.running && sourceSocket === this.socket);
    if (!isCurrentSocket()) return;
    const quotaCheckAtMs = Date.now();
    if (!Number.isSafeInteger(this.accountActiveQuotaReservedUntilMs) ||
        quotaCheckAtMs >= this.accountActiveQuotaReservedUntilMs) {
      await this.stopForQuotaBudget("account_daily_active_duration_budget_exhausted");
      throw new Error("account_daily_active_duration_budget_exhausted");
    }
    if (!Number.isSafeInteger(this.activeQuotaReservedUntilMs) ||
        quotaCheckAtMs >= this.activeQuotaReservedUntilMs) {
      await this.stopForQuotaBudget("spot_daily_active_duration_budget_exhausted");
      throw new Error("spot_daily_active_duration_budget_exhausted");
    }
    if (!isCurrentSocket()) return;
    if (this.accountFramesRemainingInQuotaReservation <= 0) {
      const reserved = await this.accountDailyQuotaGuard.reserveFrames(SPOT_DAILY_QUOTA_POLICY.framesPerReservation);
      if (!isCurrentSocket()) return;
      if (!reserved) {
        await this.stopForQuotaBudget("account_daily_request_budget_exhausted");
        throw new Error("account_daily_request_budget_exhausted");
      }
      this.accountFramesRemainingInQuotaReservation = SPOT_DAILY_QUOTA_POLICY.framesPerReservation;
    }
    if (!isCurrentSocket()) return;
    this.accountFramesRemainingInQuotaReservation -= 1;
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
    if (payload?.e === "depthUpdate") {
      await this.handleDepthFrame(frame, symbol, sourceSocket);
      this.metrics.receivedFrames += 1;
      this.metrics.acceptedEvents += 1;
      this.metrics.lastEventAtMs = Date.now();
      return;
    }
    const allowlist = new Set(this.symbols);
    const envelope = createBinanceSpotIngestEnvelope(frame, {
      allowedSymbols: allowlist,
      identity: this.identities.get(symbol),
      maxBytes: MAX_FRAME_BYTES,
    });
    if (!isCurrentSocket()) return;
    const response = await this.ingestEnvelope(envelope);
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

  async handleDepthFrame(frame, symbol, sourceSocket = this.socket) {
    const isCurrentSocket = () => !sourceSocket || (this.running && sourceSocket === this.socket);
    if (!isCurrentSocket()) return;
    const event = parseBinanceSpotMessage(frame, {
      allowedSymbols: new Set(this.symbols), maxBytes: MAX_FRAME_BYTES,
    });
    if (event.type !== "depth_update" || event.symbol !== symbol) {
      throw new TypeError("Invalid Binance Spot depth update");
    }
    let state = this.depthStates.get(symbol);
    if (!state) {
      state = { status: "syncing", buffer: [], book: null, snapshot: null, snapshotRetryAfterMs: 0, syncPromise: null, sequenceGaps: 0, invalidBookStates: 0, duplicateOrReplayFrames: 0, outOfOrderFrames: 0 };
      this.depthStates.set(symbol, state);
    }
    if (state.status !== "ready") {
      const previousBuffered = state.buffer.at(-1);
      if (previousBuffered && event.finalUpdateId < previousBuffered.finalUpdateId) {
        state.outOfOrderFrames += 1;
        return;
      }
      if (previousBuffered && event.finalUpdateId === previousBuffered.finalUpdateId) {
        state.duplicateOrReplayFrames += 1;
        return;
      }
      if (state.buffer.length >= 2_000) {
        state.buffer.length = 0;
        state.status = "syncing";
        try { this.socket?.close(1013, "depth_sync_buffer_overflow"); } catch {}
        throw new Error("spot_depth_sync_buffer_overflow");
      }
      state.buffer.push(event);
      if (!state.syncPromise) {
        state.syncPromise = this.synchronizeDepth(symbol, state, sourceSocket).catch(error => {
          if (sourceSocket && (!this.running || sourceSocket !== this.socket)) return;
          state.status = "syncing";
          this.noteError("depth_sync_failed:" + (error instanceof Error ? error.message : "unknown"));
          try { (sourceSocket ?? this.socket)?.close(1013, "depth_sync_failed"); } catch {}
        }).finally(() => { state.syncPromise = null; });
        this.ctx.waitUntil(state.syncPromise);
      }
      return;
    }
    if (event.finalUpdateId <= state.book.updateId) {
      if (event.finalUpdateId < state.book.updateId) state.outOfOrderFrames += 1;
      else state.duplicateOrReplayFrames += 1;
      // A stale/duplicate frame is already represented by the synchronized book.
      // Do not republish an unchanged snapshot as if new market data had arrived.
      return;
    }
    if (!isCurrentSocket()) return;
    const next = applyBinanceSpotDepthUpdate(state.book, event);
    if (next.status !== "ready") {
      if (next.reason === "sequence_gap") state.sequenceGaps += 1;
      else state.invalidBookStates = (state.invalidBookStates ?? 0) + 1;
      state.status = "syncing";
      state.book = null;
      this.lastPublishedTopOfBook.delete(symbol);
      state.buffer = [event];
      if (!state.syncPromise) {
        state.syncPromise = this.synchronizeDepth(symbol, state, sourceSocket).catch(error => {
          if (sourceSocket && (!this.running || sourceSocket !== this.socket)) return;
          state.status = "syncing";
          this.noteError("depth_resync_failed:" + (error instanceof Error ? error.message : "unknown"));
          try { (sourceSocket ?? this.socket)?.close(1013, "depth_resync_failed"); } catch {}
        }).finally(() => { state.syncPromise = null; });
        this.ctx.waitUntil(state.syncPromise);
      }
      return;
    }
    state.book = next;
    await this.publishDepthSnapshot(symbol, next, event.eventTimeMs, state, sourceSocket);
  }

  async synchronizeDepth(symbol, state, sourceSocket = this.socket) {
    const isCurrentSocket = () => !sourceSocket || (this.running && sourceSocket === this.socket);
    if (!isCurrentSocket()) return;
    // Keep one REST snapshot while waiting for the first depth event that bridges it.
    // Re-fetching on every short buffer window chases the live stream and can prevent
    // synchronization indefinitely even when the feed itself has no sequence gap.
    if (state.snapshotRetryAfterMs > Date.now()) return;
    if (!state.snapshot) {
      // The REST snapshot is a real upstream request in addition to streamed
      // frames. Reserve it against both the account-wide D1 budget and this
      // Durable Object's local fuse before making the request.
      const accountRequestReserved = await this.accountDailyQuotaGuard.reserveRequestUnits(1);
      if (!isCurrentSocket()) return;
      if (!accountRequestReserved) {
        await this.stopForQuotaBudget("account_daily_depth_snapshot_request_budget_exhausted");
        throw new Error("account_daily_depth_snapshot_request_budget_exhausted");
      }
      if (!isCurrentSocket()) return;
      if (!this.dailyQuotaGuard.reserveRequestUnits(1)) {
        await this.stopForQuotaBudget("spot_daily_depth_snapshot_request_budget_exhausted");
        throw new Error("spot_daily_depth_snapshot_request_budget_exhausted");
      }
      const response = await fetch(
        "https://data-api.binance.vision/api/v3/depth?symbol=" + encodeURIComponent(symbol) + "&limit=1000",
        { method: "GET", redirect: "error", headers: { accept: "application/json" } },
      );
      if (!isCurrentSocket()) return;
      if (!response.ok) throw new Error("binance_depth_snapshot_http_" + response.status);
      const text = await readBoundedResponseText(response, 1_000_000);
      if (!isCurrentSocket()) return;
      state.snapshot = JSON.parse(text);
    }

    if (!isCurrentSocket()) return;
    const buffered = [...state.buffer];
    const book = createBinanceSpotDepthBook(state.snapshot, buffered, { symbol });
    if (book.status === "syncing") {
      // Snapshot is valid but no buffered event bridges it yet. Retain it and wait
      // for the next ordered depth frame instead of fetching another snapshot.
      state.status = "syncing";
      return;
    }
    if (book.status !== "ready") {
      if (book.status === "resync_required") state.sequenceGaps += 1;
      // The buffered sequence cannot bridge this snapshot. Throttle a fresh
      // snapshot so a burst of depth frames cannot turn into a REST request storm.
      state.snapshot = null;
      state.snapshotRetryAfterMs = Date.now() + 500;
      state.status = "syncing";
      return;
    }

    state.buffer = state.buffer.filter(event => event.finalUpdateId > book.updateId);
    state.status = "publishing";
    state.book = book;
    await this.publishDepthSnapshot(symbol, book, buffered.at(-1)?.eventTimeMs ?? Date.now(), state, sourceSocket);
    if (!isCurrentSocket()) return;
    let current = book;
    let resync = false;
    while (state.buffer.length > 0) {
      const queued = state.buffer.splice(0);
      for (let index = 0; index < queued.length; index += 1) {
        if (!isCurrentSocket()) return;
        const next = applyBinanceSpotDepthUpdate(current, queued[index]);
        if (next.status !== "ready") {
          if (next.reason === "sequence_gap") state.sequenceGaps += 1;
          else state.invalidBookStates = (state.invalidBookStates ?? 0) + 1;
          state.buffer.unshift(...queued.slice(index));
          resync = true;
          break;
        }
        current = next;
        await this.publishDepthSnapshot(symbol, current, queued[index].eventTimeMs, state, sourceSocket);
        if (!isCurrentSocket()) return;
      }
      if (resync) break;
    }
    if (resync) {
      state.status = "syncing";
      state.book = null;
      this.lastPublishedTopOfBook.delete(symbol);
      state.snapshot = null;
      state.snapshotRetryAfterMs = Date.now() + 500;
      return;
    }
    state.book = current;
    state.status = "ready";
    state.snapshot = null;
    state.snapshotRetryAfterMs = 0;
  }

  async publishDepthSnapshot(symbol, book, eventTimeMs, state, sourceSocket = this.socket) {
    if (sourceSocket && (!this.running || sourceSocket !== this.socket)) return;
    const identity = this.identities.get(symbol);
    if (!identity || book.status !== "ready") throw new Error("spot_depth_identity_or_book_missing");
    const receivedAtMs = Date.now();
    const event = bindSpotMarketEventToInstrument({
      type: "depth_update",
      provider: "binance_spot",
      symbol,
      firstUpdateId: book.updateId,
      finalUpdateId: book.updateId,
      eventTimeMs: Number.isSafeInteger(eventTimeMs) ? eventTimeMs : receivedAtMs,
      receivedAtMs,
      feedIntegrity: {
        upstreamSessionId: this.upstreamSessionId,
        sequenceGaps: state.sequenceGaps,
        duplicateOrReplayFrames: state.duplicateOrReplayFrames,
        outOfOrderFrames: state.outOfOrderFrames,
      },
      bids: book.bids.slice(0, 50),
      asks: book.asks.slice(0, 50),
      snapshot: true,
    }, identity, { allowedSymbols: new Set(this.symbols) });
    const response = await this.ingestEnvelope({ identity, event });
    if (sourceSocket && (!this.running || sourceSocket !== this.socket)) return;
    if (!response.ok) {
      this.metrics.downstreamIngestErrors += 1;
      throw new Error("spot_depth_snapshot_ingest_rejected:" + response.status);
    }
    const result = await response.json();
    if (result?.accepted !== true) throw new Error("spot_depth_snapshot_not_accepted");

    const top = getBinanceSpotBestBidAsk(book);
    if (!top) {
      this.lastPublishedTopOfBook.delete(symbol);
      return;
    }
    const signature = JSON.stringify([
      top.bidPrice, top.bidQuantity, top.askPrice, top.askQuantity,
    ]);
    if (this.lastPublishedTopOfBook.get(symbol) === signature) return;

    const topEvent = bindSpotMarketEventToInstrument({
      type: "book_ticker",
      provider: "binance_spot",
      symbol,
      updateId: top.updateId,
      eventTimeMs: Number.isSafeInteger(eventTimeMs) ? eventTimeMs : receivedAtMs,
      receivedAtMs,
      bidPrice: top.bidPrice,
      bidQuantity: top.bidQuantity,
      askPrice: top.askPrice,
      askQuantity: top.askQuantity,
      spread: top.spread,
      source: "depth_book_derived",
      derivedFrom: "synchronized_depth_book",
      stream: "depth_book_derived",
    }, identity, { allowedSymbols: new Set(this.symbols) });
    if (sourceSocket && (!this.running || sourceSocket !== this.socket)) return;
    const topResponse = await this.ingestEnvelope({ identity, event: topEvent });
    if (sourceSocket && (!this.running || sourceSocket !== this.socket)) return;
    if (!topResponse.ok) {
      this.metrics.downstreamIngestErrors += 1;
      throw new Error("spot_derived_top_of_book_ingest_rejected:" + topResponse.status);
    }
    const topResult = await topResponse.json();
    if (topResult?.accepted !== true) throw new Error("spot_derived_top_of_book_not_accepted");
    this.lastPublishedTopOfBook.set(symbol, signature);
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
    if (!this.running) {
      // A quota/safety stop can leave a socket whose close was not confirmed.
      // Retry cleanup before honoring the restart latch; never reconnect here.
      if (this.socket || this.symbols.length > 0) {
        const cleanupConfirmed = await this.stop();
        if (!cleanupConfirmed) return;
      }
      if (this.restartBlocked) return;
      let restartLatch;
      try { restartLatch = await this.ctx.storage.get("binanceSpotManualRestartRequired"); }
      catch {
        this.noteError("spot_restart_latch_read_failed");
        return;
      }
      if (restartLatch?.required === true) return;
      let config = null;
      try { config = await this.ctx.storage.get("binanceSpotUpstreamConfig"); } catch {
        this.noteError("spot_upstream_config_read_failed");
        return;
      }
      if (config?.enabled === true && Array.isArray(config.symbols) && config.symbols.length > 0) {
        const restarted = await this.start(config.symbols);
        if (!restarted.ok && this.running) await this.scheduleReconnect();
      }
      return;
    }
    const nowMs = Date.now();
    const rotationDeadlineMs = Number.isFinite(this.connectedAtMs) ? this.connectedAtMs + ROTATE_AFTER_MS : nowMs;
    if (nowMs >= this.accountActiveQuotaReservedUntilMs) {
      const nextAccountQuota = await this.accountDailyQuotaGuard.reserveActiveWindow(nowMs);
      if (!nextAccountQuota.ok) {
        await this.stopForQuotaBudget(nextAccountQuota.reason || "account_daily_active_duration_budget_exhausted");
        return;
      }
      this.accountActiveQuotaReservedUntilMs = nextAccountQuota.untilMs;
    }
    if (nowMs >= this.activeQuotaReservedUntilMs) {
      const nextQuotaWindow = this.dailyQuotaGuard.reserveActiveWindow(nowMs);
      if (!nextQuotaWindow.ok) {
        await this.stopForQuotaBudget(nextQuotaWindow.reason || "spot_daily_active_duration_budget_exhausted");
        return;
      }
      this.activeQuotaReservedUntilMs = nextQuotaWindow.untilMs;
    }
    if (this.socket?.readyState === 1 && nowMs < rotationDeadlineMs &&
        nowMs < this.activeQuotaReservedUntilMs) {
      await this.ctx.storage.setAlarm(Math.min(rotationDeadlineMs, this.activeQuotaReservedUntilMs));
      return;
    }

    const previousSocket = this.socket;
    if (previousSocket && previousSocket.readyState !== 3) {
      // Detach the rotating socket so its close callback cannot schedule a
      // competing reconnect while this alarm owns the rotation.
      this.socket = null;
      const closed = await closeWebSocketAndConfirm(
        previousSocket, 1000, "scheduled_provider_rotation",
      );
      if (!closed) {
        if (!this.socket) this.socket = previousSocket;
        this.noteError("scheduled_rotation_close_unconfirmed");
        if (this.running) await this.scheduleReconnect();
        return;
      }
    }
    if (this.socket?.readyState === 3) this.socket = null;
    if (this.socket) {
      this.noteError("scheduled_rotation_previous_socket_not_closed");
      if (this.running) await this.scheduleReconnect();
      return;
    }
    const connected = await this.connect();
    if (!connected && this.running) await this.scheduleReconnect();
  }

  async stopForQuotaBudget(reason) {
    this.restartBlocked = true;
    this.metrics.lastQuotaStopReason = String(reason).slice(0, 120);
    this.metrics.quotaStopControlOffConfirmed = null;
    this.metrics.lastControlError = null;
    try {
      await this.ctx.storage.put("binanceSpotManualRestartRequired", {
        required: true,
        reason: String(reason).slice(0, 120),
        stoppedAtMs: Date.now(),
      });
    } catch {
      this.noteError("spot_quota_stop_latch_write_failed");
      // Persist a disabled restart config as a second fail-closed barrier.
      // If cleanup cannot delete the old config, a later alarm must still see OFF.
      try {
        await this.ctx.storage.put("binanceSpotUpstreamConfig", { enabled: false, symbols: [] });
      } catch {
        this.noteError("spot_quota_stop_latch_and_config_write_failed");
      }
    }

    // Keep the provider control row consistent with the physical stop. The
    // durable restart latch remains a second barrier if this D1 write fails.
    let controlOff = false;
    try {
      if (!this.env.DB) throw new Error("spot_control_binding_unavailable");
      await this.env.DB.prepare(
        "UPDATE spot_market_data_control SET enabled=0,revision=revision+1,updated_at_ms=?,updated_by=? WHERE id=1",
      ).bind(Date.now(), "daily-quota-guard").run();
      const row = await this.env.DB.prepare(
        "SELECT enabled FROM spot_market_data_control WHERE id=1",
      ).first();
      controlOff = row?.enabled === 0;
    } catch {
      this.metrics.lastControlError = "spot_quota_global_off_persist_failed";
    }

    const stopped = await this.stop();
    this.metrics.quotaStopControlOffConfirmed = controlOff;
    if (!controlOff) this.metrics.lastControlError ||= "spot_quota_global_off_unconfirmed";
    if (!stopped) this.noteError("spot_quota_stop_cleanup_unconfirmed");
    return stopped && controlOff;
  }

  async stop({ invalidateStart = true } = {}) {
    // External/user stops invalidate pending starts. Internal replacement cleanup does not.
    if (invalidateStart) this.lifecycleGeneration += 1;
    // A stop is authoritative: stale persisted config must never let an alarm
    // restart the provider after shutdown, even if storage deletion fails.
    // A later explicit start clears this in-memory fence after its own gates.
    this.restartBlocked = true;
    this.running = false;
    let cleanupConfirmed = true;
    let restartLatchPersisted = true;
    let disabledConfigPersisted = false;
    try {
      const existingLatch = await this.ctx.storage.get("binanceSpotManualRestartRequired");
      await this.ctx.storage.put("binanceSpotManualRestartRequired", {
        ...(existingLatch && typeof existingLatch === "object" ? existingLatch : {}),
        required: true,
        reason: existingLatch?.required === true
          ? String(existingLatch.reason || "upstream_stop").slice(0, 120)
          : "upstream_stop",
        stoppedAtMs: Date.now(),
      });
    } catch {
      restartLatchPersisted = false;
      cleanupConfirmed = false;
      // A disabled config is a second durable barrier if the latch write fails.
      try {
        await this.ctx.storage.put("binanceSpotUpstreamConfig", { enabled: false, symbols: [] });
        disabledConfigPersisted = true;
      } catch {
        this.noteError("spot_stop_latch_and_disabled_config_write_failed");
      }
    }
    try { await this.ctx.storage.deleteAlarm(); }
    catch { cleanupConfirmed = false; }
    // Keep the disabled fallback config if the durable latch could not be written.
    if (restartLatchPersisted) {
      try { await this.ctx.storage.delete("binanceSpotUpstreamConfig"); }
      catch { cleanupConfirmed = false; }
    } else if (!disabledConfigPersisted) {
      cleanupConfirmed = false;
    }
    const socket = this.socket;
    const socketClosedConfirmed = await closeWebSocketAndConfirm(socket, 1000, "upstream_stopped");
    if (socketClosedConfirmed && this.socket === socket) this.socket = null;
    if (socketClosedConfirmed) {
      this.symbols = [];
      this.identities.clear();
      this.depthStates.clear();
      this.lastPublishedTopOfBook.clear();
      this.messageWindowCount = 0;
      this.accountFramesRemainingInQuotaReservation = 0;
      this.accountActiveQuotaReservedUntilMs = 0;
      this.framesRemainingInQuotaReservation = 0;
      this.activeQuotaReservedUntilMs = 0;
    } else {
      // Keep the old socket reference and retry cleanup from the DO alarm.
      // The retry path never reconnects while the hub has no downstream clients.
      try { await this.ctx.storage.setAlarm(Date.now() + STOP_RETRY_MS); }
      catch { cleanupConfirmed = false; }
    }
    return cleanupConfirmed && socketClosedConfirmed &&
      this.running === false && this.socket === null && this.symbols.length === 0;
  }
}
