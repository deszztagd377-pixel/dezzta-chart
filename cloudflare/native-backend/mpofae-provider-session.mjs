import {
  LIGHTER_MARKET_WS_URL,
  createLighterSubscribeMessages,
  createLighterPingMessage,
  parseLighterMarketFrame,
} from "./lighter-market-adapter.mjs";
import {
  STRIKE_MARKET_WS_URL,
  createStrikeSubscribeMessages,
  createStrikeDepthSnapshotUrl,
  parseStrikeDepthSnapshot,
  parseStrikeMarketFrame,
} from "./strike-market-adapter.mjs";
import {
  ALCOR_TELOS_BOOK_WS_URL,
  createAlcorSubscribeMessage,
  createAlcorSnapshotUrl,
  parseAlcorMboSnapshot,
  parseAlcorMboFrame,
} from "./alcor-mbo-adapter.mjs";
import {
  HIBACHI_V1_MARKET_WS_URL,
  createHibachiV1SubscribeRequest,
  parseHibachiV1MarketFrame,
  applyHibachiV1BookEvent,
} from "./hibachi-market-adapter.mjs";
import { ProviderSequenceGuard } from "./provider-sequence-guard.mjs";

const MAX_PROVIDERS = 4;
const STALE_AFTER_MS = 90_000;
const RECONNECT_AFTER_STALE_MS = 180_000;
const CLOSE_TIMEOUT_MS = 2_500;
const ALLOWED_PROVIDERS = new Set(["lighter", "strike_finance", "alcor_exchange", "hibachi"]);

function validateProviderConfig(config) {
  if (!config || !ALLOWED_PROVIDERS.has(config.provider)) throw new TypeError("Unsupported MPOFAE provider");
  if (typeof config.symbol !== "string" || !/^[A-Za-z0-9._/-]{1,64}$/.test(config.symbol)) {
    throw new TypeError("Invalid MPOFAE provider symbol");
  }
  if (typeof config.marketType !== "string" || !config.marketType || config.marketType.length > 48) {
    throw new TypeError("Invalid MPOFAE market type");
  }
  if (typeof config.venue !== "string" || !config.venue || config.venue.length > 96) {
    throw new TypeError("Invalid MPOFAE venue identity");
  }
  if (config.provider === "lighter" || config.provider === "alcor_exchange") {
    if (!/^(0|[1-9][0-9]*)$/.test(String(config.marketId))) throw new TypeError("Provider market id is required");
  }
  const expectedMode = config.provider === "lighter" || config.provider === "strike_finance" ? "begin_sequence" :
    config.provider === "hibachi" ? "none" : "consecutive";
  if (config.sequenceMode !== expectedMode) throw new TypeError("Provider sequence mode does not match its contract");
  return Object.freeze({ ...config, marketId: config.marketId == null ? null : String(config.marketId) });
}

function parseProviderEvents(state, input) {
  const config = state.config;
  if (config.provider === "lighter") {
    return parseLighterMarketFrame(input, {
      marketId: config.marketId, symbol: config.symbol, marketType: config.marketType,
    });
  }
  if (config.provider === "strike_finance") {
    return parseStrikeMarketFrame(input, { symbol: config.symbol, marketType: config.marketType });
  }
  if (config.provider === "alcor_exchange") {
    return parseAlcorMboFrame(input, { marketId: config.marketId, symbol: config.symbol });
  }
  return parseHibachiV1MarketFrame(input, { symbol: config.symbol, marketType: config.marketType });
}

function providerSnapshot(state, input) {
  const config = state.config;
  if (config.provider === "strike_finance") {
    return parseStrikeDepthSnapshot(input, { symbol: config.symbol, marketType: config.marketType });
  }
  if (config.provider === "alcor_exchange") {
    return parseAlcorMboSnapshot(input, { marketId: config.marketId, symbol: config.symbol });
  }
  throw new TypeError("Provider does not use a REST snapshot");
}

function snapshotUrl(state) {
  if (state.config.provider === "strike_finance") return createStrikeDepthSnapshotUrl(state.config.symbol);
  if (state.config.provider === "alcor_exchange") return createAlcorSnapshotUrl(state.config.marketId);
  return null;
}

function subscribeMessages(config) {
  if (config.provider === "lighter") return createLighterSubscribeMessages(config.marketId);
  if (config.provider === "strike_finance") return createStrikeSubscribeMessages(config.symbol);
  if (config.provider === "alcor_exchange") return [createAlcorSubscribeMessage(config.marketId)];
  return [createHibachiV1SubscribeRequest(config.symbol)];
}

function isOpen(socket) {
  return socket && socket.readyState === 1;
}

export class MpoFaeProviderSession {
  constructor({
    downstreamSocket,
    controlSocket,
    canonicalInstrumentId,
    providers,
    fetchImpl = fetch,
    WebSocketImpl = WebSocket,
    now = Date.now,
    setTimeoutImpl = setTimeout,
    clearTimeoutImpl = clearTimeout,
    setIntervalImpl = setInterval,
    clearIntervalImpl = clearInterval,
  }) {
    if (!downstreamSocket || !controlSocket) throw new TypeError("MPOFAE downstream and control sockets are required");
    if (typeof canonicalInstrumentId !== "string" || !canonicalInstrumentId) throw new TypeError("Canonical instrument id is required");
    if (!Array.isArray(providers) || providers.length < 1 || providers.length > MAX_PROVIDERS) {
      throw new TypeError("MPOFAE provider list must contain 1 to 4 providers");
    }
    const normalized = providers.map(validateProviderConfig);
    if (new Set(normalized.map(item => item.provider)).size !== normalized.length) {
      throw new TypeError("Duplicate MPOFAE providers are not allowed");
    }
    this.downstreamSocket = downstreamSocket;
    this.controlSocket = controlSocket;
    this.canonicalInstrumentId = canonicalInstrumentId;
    this.providers = normalized;
    this.fetchImpl = fetchImpl;
    this.WebSocketImpl = WebSocketImpl;
    this.now = now;
    this.setTimeout = setTimeoutImpl;
    this.clearTimeout = clearTimeoutImpl;
    this.setInterval = setIntervalImpl;
    this.clearInterval = clearIntervalImpl;
    this.states = new Map();
    this.snapshotQueue = Promise.resolve();
    this.stopped = false;
    this.staleTimer = null;
  }

  send(payload) {
    if (!isOpen(this.downstreamSocket)) return false;
    try {
      this.downstreamSocket.send(JSON.stringify(payload));
      return true;
    } catch {
      void this.stop("downstream_send_failed", { closeDownstream: true, closeControl: true });
      return false;
    }
  }

  sendStatus(state, status, reason = null) {
    state.status = status;
    this.send({
      type: "provider_status",
      schemaVersion: 1,
      canonicalInstrumentId: this.canonicalInstrumentId,
      provider: state.config.provider,
      venue: state.config.venue,
      marketType: state.config.marketType,
      status,
      reason,
      timestampMs: this.now(),
      sequenceAvailable: state.config.sequenceMode !== "none",
    });
  }

  sendEvent(state, event, sequenceIntegrity) {
    const normalizedEvent = Object.freeze({ ...event, venue: state.config.venue });
    return this.send({
      type: "market_data",
      schemaVersion: 1,
      canonicalInstrumentId: this.canonicalInstrumentId,
      provider: state.config.provider,
      venue: state.config.venue,
      providerTimestampMs: event.eventTimeMs ?? null,
      receivedAtMs: this.now(),
      sequenceIntegrity,
      event: normalizedEvent,
    });
  }

  applyStrikeTradeEvent(state, event) {
    const stableIdentity = event.tradeId != null && event.tradeId !== ""
      ? "trade:" + String(event.tradeId)
      : event.sequence != null && event.sequence !== ""
        ? "sequence:" + String(event.sequence)
        : null;
    if (stableIdentity !== null && state.seenTradeIds.has(stableIdentity)) return false;

    const sequence = BigInt(event.sequence);
    let integrity = "trade_sequence_seeded";
    if (state.lastTradeSequence !== null) {
      const last = BigInt(state.lastTradeSequence);
      if (sequence === last + 1n) {
        integrity = state.tradeSequenceGap ? "trade_sequence_gap_unresolved" : "trade_sequence_validated";
      } else if (sequence > last + 1n) {
        state.tradeSequenceGap ||= {
          expected: (last + 1n).toString(),
          received: sequence.toString(),
          reason: "trade_sequence_gap",
        };
        integrity = "trade_sequence_gap_detected";
        this.sendStatus(state, "stale", "strike_trade_sequence_gap_requires_rest_backfill");
      } else {
        state.tradeSequenceGap ||= {
          expected: (last + 1n).toString(),
          received: sequence.toString(),
          reason: "trade_sequence_out_of_order",
        };
        integrity = "trade_sequence_out_of_order";
        this.sendStatus(state, "stale", "strike_trade_sequence_out_of_order");
      }
    }
    if (state.lastTradeSequence === null || sequence > BigInt(state.lastTradeSequence)) {
      state.lastTradeSequence = sequence.toString();
    }
    // A sequence gap is sticky until a REST backfill/reconciliation is implemented.
    // Do not silently restore a "live" trade-integrity state after reconnect.
    if (state.tradeSequenceGap && integrity === "trade_sequence_validated") {
      integrity = "trade_sequence_gap_unresolved";
    }
    return this.sendTradeEvent(state, event, integrity);
  }

  sendTradeEvent(state, event, integrity) {
    // Only deduplicate when the provider supplies a stable trade identity or
    // event sequence. A timestamp/price/size fingerprint can collapse two
    // legitimate trades when the provider has millisecond timestamps only.
    const stableIdentity = event.tradeId != null && event.tradeId !== ""
      ? "trade:" + String(event.tradeId)
      : event.sequence != null && event.sequence !== ""
        ? "sequence:" + String(event.sequence)
        : null;
    if (stableIdentity === null) {
      return this.sendEvent(state, event, "trade_deduplication_unavailable");
    }
    if (state.seenTradeIds.has(stableIdentity)) return false;
    state.seenTradeIds.add(stableIdentity);
    if (state.seenTradeIds.size > 4096) state.seenTradeIds.delete(state.seenTradeIds.values().next().value);
    return this.sendEvent(state, event, integrity);
  }

  enqueueSnapshot(operation) {
    const next = this.snapshotQueue.then(operation, operation);
    this.snapshotQueue = next.catch(() => undefined);
    return next;
  }

  start() {
    this.downstreamSocket.addEventListener("message", event => this.handleDownstreamMessage(event.data));
    this.downstreamSocket.addEventListener("close", () => {
      void this.stop("client_disconnect", { closeDownstream: false, closeControl: true });
    });
    this.downstreamSocket.addEventListener("error", () => {
      void this.stop("downstream_error", { closeDownstream: false, closeControl: true });
    });
    this.controlSocket.addEventListener("message", event => {
      void this.handleControlMessage(event.data);
    });
    this.controlSocket.addEventListener("close", () => {
      if (!this.stopped) void this.stop("control_channel_closed", { closeDownstream: true, closeControl: false });
    });
    this.controlSocket.addEventListener("error", () => {
      if (!this.stopped) void this.stop("control_channel_error", { closeDownstream: true, closeControl: false });
    });
    for (const config of this.providers) this.connectProvider(config);
    this.staleTimer = this.setInterval(() => this.checkStaleFeeds(), 10_000);
    this.send({
      type: "feed_status",
      schemaVersion: 1,
      canonicalInstrumentId: this.canonicalInstrumentId,
      providers: this.providers.map(provider => provider.provider),
      scope: "one_selected_instrument",
      venueBooksRemainSeparate: true,
      timestampMs: this.now(),
    });
    return this;
  }

  handleDownstreamMessage(raw) {
    if (this.stopped) return;
    let message;
    try { message = JSON.parse(String(raw)); } catch {
      this.downstreamSocket.close(1008, "Invalid client command");
      void this.stop("invalid_client_command", { closeDownstream: false, closeControl: true });
      return;
    }
    if (message?.type === "ping") {
      this.send({ type: "pong", timestampMs: this.now() });
      return;
    }
    if (message?.type === "off") {
      void this.stop("manual_off", { closeDownstream: true, closeControl: true });
      return;
    }
    this.downstreamSocket.close(1008, "Unsupported client command");
    void this.stop("unsupported_client_command", { closeDownstream: false, closeControl: true });
  }

  async handleControlMessage(raw) {
    if (this.stopped) return;
    let message;
    try { message = JSON.parse(String(raw)); } catch {
      void this.stop("invalid_control_message", { closeDownstream: true, closeControl: true });
      return;
    }
    if (message?.type !== "stop" || typeof message.requestId !== "string") return;
    const result = await this.stop(message.reason || "control_plane_stop", {
      closeDownstream: true,
      closeControl: false,
    });
    try {
      this.controlSocket.send(JSON.stringify({
        type: "stopped",
        requestId: message.requestId,
        confirmed: result.confirmed === true,
      }));
    } catch {}
  }

  connectProvider(config) {
    if (this.stopped) return;
    let state = this.states.get(config.provider);
    if (!state) {
      state = {
        config,
        socket: null,
        guard: config.sequenceMode === "none" ? null : new ProviderSequenceGuard({ mode: config.sequenceMode }),
        snapshotReady: false,
        buffered: [],
        hibachiBook: null,
        lastMessageAtMs: this.now(),
        retryAttempt: 0,
        reconnectTimer: null,
        connectTimer: null,
        pingTimer: null,
        staleReported: false,
        seenTradeIds: new Set(),
        lastTradeSequence: null,
        tradeSequenceGap: null,
        status: "connecting",
      };
      this.states.set(config.provider, state);
    } else {
      state.snapshotReady = false;
      state.buffered = [];
      state.hibachiBook = null;
      state.guard?.reset();
      state.lastMessageAtMs = this.now();
      state.staleReported = false;
    }

    this.sendStatus(state, "connecting");
    let socket;
    try {
      const url = config.provider === "lighter" ? LIGHTER_MARKET_WS_URL :
        config.provider === "strike_finance" ? STRIKE_MARKET_WS_URL :
        config.provider === "alcor_exchange" ? ALCOR_TELOS_BOOK_WS_URL :
        HIBACHI_V1_MARKET_WS_URL;
      socket = new this.WebSocketImpl(url);
      state.socket = socket;
      state.connectTimer = this.setTimeout(() => {
        state.connectTimer = null;
        if (!this.stopped && state.socket === socket && socket.readyState === 0) {
          this.scheduleReconnect(state, "provider_connect_timeout");
          try { socket.close(1011, "Provider connection timed out"); } catch {}
        }
      }, 15_000);
    } catch (error) {
      this.scheduleReconnect(state, error instanceof Error ? error.message : "websocket_constructor_failed");
      return;
    }

    socket.addEventListener("open", () => {
      if (this.stopped || state.socket !== socket) return;
      if (state.connectTimer) this.clearTimeout(state.connectTimer);
      state.connectTimer = null;
      state.lastMessageAtMs = this.now();
      try {
        const subscriptions = subscribeMessages(config);
      if (config.provider === "strike_finance") {
        socket.send(subscriptions.map(message => JSON.stringify(message)).join("\n"));
      } else {
        for (const message of subscriptions) socket.send(JSON.stringify(message));
      }
      } catch {
        this.scheduleReconnect(state, "subscription_send_failed");
        try { socket.close(1011, "Subscription send failed"); } catch {}
        return;
      }
      if (config.provider === "lighter") {
        state.pingTimer = this.setInterval(() => {
          if (!this.stopped && isOpen(socket)) {
            try { socket.send(JSON.stringify(createLighterPingMessage())); } catch {}
          }
        }, 20_000);
      }
      if (config.provider === "strike_finance" || config.provider === "alcor_exchange") {
        void this.enqueueSnapshot(() => this.fetchAndApplySnapshot(state, socket));
      }
    });

    socket.addEventListener("message", event => {
      if (this.stopped || state.socket !== socket) return;
      state.lastMessageAtMs = this.now();
      state.staleReported = false;
      try {
        const events = parseProviderEvents(state, event.data);
        for (const item of events) {
          if (config.provider === "strike_finance" || config.provider === "alcor_exchange") {
            if (!state.snapshotReady) {
              state.buffered.push(item);
              if (state.buffered.length > 20_000) throw new Error("provider_snapshot_buffer_limit_exceeded");
              continue;
            }
            this.applySequencedEvent(state, item);
            continue;
          }
          if (config.provider === "lighter") {
            this.applyLighterEvent(state, item);
            continue;
          }
          this.applyHibachiEvent(state, item);
        }
      } catch (error) {
        this.sendStatus(state, "error", error instanceof Error ? error.message : "provider_frame_invalid");
        this.scheduleReconnect(state, "provider_frame_invalid");
        try { socket.close(1011, "Invalid provider frame"); } catch {}
      }
    });

    socket.addEventListener("error", () => {
      if (this.stopped || state.socket !== socket) return;
      if (state.connectTimer) this.clearTimeout(state.connectTimer);
      state.connectTimer = null;
      this.scheduleReconnect(state, "provider_websocket_error");
      try { socket.close(1011, "Provider WebSocket error"); } catch {}
    });

    socket.addEventListener("close", event => {
      if (state.connectTimer) this.clearTimeout(state.connectTimer);
      state.connectTimer = null;
      if (state.pingTimer) this.clearInterval(state.pingTimer);
      state.pingTimer = null;
      if (this.stopped || state.socket !== socket) return;
      this.scheduleReconnect(state, event?.reason || "provider_websocket_closed");
    });
  }

  async fetchAndApplySnapshot(state, socket) {
    if (this.stopped || state.socket !== socket) return;
    const controller = new AbortController();
    const timeout = this.setTimeout(() => controller.abort(), 8_000);
    try {
      const url = snapshotUrl(state);
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("provider_snapshot_http_" + response.status);
      const snapshotPayload = state.config.provider === "strike_finance"
        ? await response.text()
        : await response.json();
      const snapshot = providerSnapshot(state, snapshotPayload);
      state.guard.seedSnapshot(snapshot.sequence);
      state.snapshotReady = true;
      state.retryAttempt = 0;
      this.sendEvent(state, snapshot, "snapshot_seeded");
      const buffered = state.buffered.splice(0);
      for (const event of buffered) {
        if (this.stopped || state.socket !== socket) return;
        this.applySequencedEvent(state, event);
      }
      this.sendStatus(state, state.tradeSequenceGap ? "stale" : "live", state.tradeSequenceGap ? "strike_trade_sequence_gap_requires_rest_backfill" : null);
    } catch (error) {
      this.sendStatus(state, "error", error instanceof Error ? error.message : "provider_snapshot_failed");
      this.scheduleReconnect(state, "provider_snapshot_failed");
      try { socket.close(1011, "Snapshot resynchronization failed"); } catch {}
    } finally {
      this.clearTimeout(timeout);
    }
  }

  applySequencedEvent(state, event) {
    if (event.type === "book_reset") {
      this.sendEvent(state, event, "resync_required");
      this.resnapshotOrReconnect(state, "provider_requested_resync");
      return;
    }
    if (event.type === "trade" && state.config.provider === "strike_finance") {
      this.applyStrikeTradeEvent(state, event);
      return;
    }
    const result = state.guard.acceptUpdate(event.sequence, {
      beginSequence: state.config.provider === "strike_finance" ? event.previousSequence : null,
    });
    if (result.status === "applied") {
      this.sendEvent(state, event, "sequence_validated");
      return;
    }
    if (result.status === "duplicate_or_old") return;
    this.send({
      type: "book_reset",
      schemaVersion: 1,
      canonicalInstrumentId: this.canonicalInstrumentId,
      provider: state.config.provider,
      venue: state.config.venue,
      reason: result.reason,
      timestampMs: this.now(),
    });
    this.resnapshotOrReconnect(state, result.reason);
  }

  applyLighterEvent(state, event) {
    if (event.type === "book_snapshot") {
      state.guard.seedSnapshot(event.sequence);
      state.snapshotReady = true;
      state.retryAttempt = 0;
      this.sendEvent(state, event, "snapshot_seeded");
      this.sendStatus(state, "live");
      const buffered = state.buffered.splice(0);
      for (const queued of buffered) this.applyLighterEvent(state, queued);
      return;
    }
    if (event.type === "book_delta") {
      if (!state.snapshotReady) {
        state.buffered.push(event);
        if (state.buffered.length > 20_000) this.resnapshotOrReconnect(state, "snapshot_buffer_limit_exceeded");
        return;
      }
      const result = state.guard.acceptUpdate(event.sequence, { beginSequence: event.beginSequence });
      if (result.status === "applied") {
        this.sendEvent(state, event, "sequence_validated");
      } else if (result.status === "resync_required") {
        this.send({
          type: "book_reset",
          schemaVersion: 1,
          canonicalInstrumentId: this.canonicalInstrumentId,
          provider: state.config.provider,
          venue: state.config.venue,
          reason: result.reason,
          timestampMs: this.now(),
        });
        this.resnapshotOrReconnect(state, result.reason);
      }
      return;
    }
    if (event.type === "trade") this.sendTradeEvent(state, event, "trade_id_deduplicated");
  }

  applyHibachiEvent(state, event) {
    if (event.type === "book_snapshot") {
      state.hibachiBook = applyHibachiV1BookEvent(null, event);
      state.snapshotReady = true;
      state.retryAttempt = 0;
      this.sendEvent(state, event, "provider_sequence_unavailable");
      this.sendStatus(state, "live");
      const buffered = state.buffered.splice(0);
      for (const queued of buffered) this.applyHibachiEvent(state, queued);
      return;
    }
    if (event.type === "book_delta") {
      if (!state.snapshotReady || !state.hibachiBook) {
        state.buffered.push(event);
        if (state.buffered.length > 20_000) this.resnapshotOrReconnect(state, "hibachi_snapshot_buffer_limit_exceeded");
        return;
      }
      state.hibachiBook = applyHibachiV1BookEvent(state.hibachiBook, event);
      this.sendEvent(state, event, "provider_sequence_unavailable");
      return;
    }
    if (event.type === "trade") this.sendTradeEvent(state, event, "provider_trade_id_deduplicated");
  }

  resnapshotOrReconnect(state, reason) {
    if (this.stopped || state.reconnectTimer) return;
    this.sendStatus(state, "stale", reason);
    if (state.socket && state.socket.readyState !== 3) {
      try { state.socket.close(1012, "Book resynchronization required"); } catch {}
    }
    this.scheduleReconnect(state, reason);
  }

  scheduleReconnect(state, reason) {
    if (this.stopped || state.reconnectTimer) return;
    if (state.connectTimer) this.clearTimeout(state.connectTimer);
    state.connectTimer = null;
    if (state.pingTimer) this.clearInterval(state.pingTimer);
    state.pingTimer = null;
    const delay = Math.min(30_000, 1_000 * (2 ** Math.min(state.retryAttempt, 5)));
    state.retryAttempt += 1;
    this.sendStatus(state, "reconnecting", reason);
    state.reconnectTimer = this.setTimeout(() => {
      state.reconnectTimer = null;
      if (this.stopped) return;
      this.connectProvider(state.config);
    }, delay);
  }

  checkStaleFeeds() {
    if (this.stopped) return;
    const now = this.now();
    for (const state of this.states.values()) {
      const age = now - state.lastMessageAtMs;
      if (age >= STALE_AFTER_MS && !state.staleReported) {
        state.staleReported = true;
        this.sendStatus(state, "stale", "no_provider_message_within_stale_window");
      }
      if (age >= RECONNECT_AFTER_STALE_MS && !state.reconnectTimer) {
        this.resnapshotOrReconnect(state, "provider_feed_stale");
      }
    }
  }

  async stop(reason, { closeDownstream = true, closeControl = true } = {}) {
    if (this.stopped) return { confirmed: true, reason };
    this.stopped = true;
    if (this.staleTimer) this.clearInterval(this.staleTimer);
    this.staleTimer = null;
    const pending = [];
    for (const state of this.states.values()) {
      if (state.reconnectTimer) this.clearTimeout(state.reconnectTimer);
      if (state.connectTimer) this.clearTimeout(state.connectTimer);
      if (state.pingTimer) this.clearInterval(state.pingTimer);
      state.reconnectTimer = null;
      state.connectTimer = null;
      state.pingTimer = null;
      if (state.socket && state.socket.readyState !== 3) {
        pending.push(this.closeAndConfirm(state.socket));
      }
      state.status = "stopped";
    }
    const results = await Promise.all(pending);
    const confirmed = results.every(Boolean);
    if (closeDownstream && this.downstreamSocket.readyState !== 3) {
      try { this.downstreamSocket.close(1012, reason.slice(0, 120)); } catch {}
    }
    if (closeControl && this.controlSocket.readyState !== 3) {
      try { this.controlSocket.close(1000, "MPOFAE session ended"); } catch {}
    }
    return { confirmed, reason };
  }

  closeAndConfirm(socket) {
    if (!socket || socket.readyState === 3) return Promise.resolve(true);
    return new Promise(resolve => {
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        this.clearTimeout(timer);
        resolve(value);
      };
      const timer = this.setTimeout(() => finish(socket.readyState === 3), CLOSE_TIMEOUT_MS);
      socket.addEventListener("close", () => finish(true), { once: true });
      try { socket.close(1000, "MPOFAE feed stopped"); } catch { finish(socket.readyState === 3); }
    });
  }
}
