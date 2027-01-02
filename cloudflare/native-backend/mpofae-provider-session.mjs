import {
  LIGHTER_MARKET_WS_URL,
  createLighterSubscribeMessages,
  createLighterPingMessage,
  parseLighterMarketFrame,
} from "./lighter-market-adapter.mjs";
import {
  STRIKE_L3_WS_URL,
  createStrikeL3SubscribeMessage,
  createStrikeL3SnapshotUrl,
  isStrikeL3SubscriptionAck,
  parseStrikeL3Snapshot,
  parseStrikeL3Frame,
} from "./strike-l3-adapter.mjs";
import {
  STRIKE_MARKET_WS_URL,
  createStrikeSubscribeMessages,
  createStrikeTradesUrl,
  parseStrikeRestTrades,
  parseStrikeMarketFrame,
} from "./strike-market-adapter.mjs";
import {
  alcorBookWebSocketUrl,
  alcorChainFromVenue,
  createAlcorSubscribeMessage,
  createAlcorSnapshotUrl,
  isAlcorSubscriptionAck,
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
  for (const field of ["exchange", "broker"]) {
    const value = config[field];
    if (value !== undefined && value !== null &&
        (typeof value !== "string" || !value.trim() || value.length > 96)) {
      throw new TypeError("Invalid MPOFAE " + field + " identity");
    }
  }
  if (config.provider === "lighter" || config.provider === "alcor_exchange") {
    if (!/^(0|[1-9][0-9]*)$/.test(String(config.marketId))) throw new TypeError("Provider market id is required");
  }
  const expectedMode = config.provider === "lighter" ? "begin_sequence" :
    config.provider === "hibachi" ? "none" : "consecutive";
  if (config.sequenceMode !== expectedMode) throw new TypeError("Provider sequence mode does not match its contract");
  const normalized = {
    ...config,
    marketId: config.marketId == null ? null : String(config.marketId),
    exchange: config.exchange ?? null,
    broker: config.broker ?? null,
  };
  if (config.provider === "alcor_exchange") normalized.chain = alcorChainFromVenue(config.venue);
  return Object.freeze(normalized);
}

function parseProviderEvents(state, input) {
  const config = state.config;
  if (config.provider === "lighter") {
    return parseLighterMarketFrame(input, {
      marketId: config.marketId, symbol: config.symbol, marketType: config.marketType,
    });
  }
  if (config.provider === "strike_finance") {
    return parseStrikeL3Frame(input, { symbol: config.symbol, marketType: config.marketType });
  }
  if (config.provider === "alcor_exchange") {
    return parseAlcorMboFrame(input, { marketId: config.marketId, symbol: config.symbol, chain: config.chain });
  }
  return parseHibachiV1MarketFrame(input, { symbol: config.symbol, marketType: config.marketType });
}

function providerSnapshot(state, input) {
  const config = state.config;
  if (config.provider === "strike_finance") {
    return parseStrikeL3Snapshot(input, { symbol: config.symbol, marketType: config.marketType });
  }
  if (config.provider === "alcor_exchange") {
    return parseAlcorMboSnapshot(input, { marketId: config.marketId, symbol: config.symbol, chain: config.chain });
  }
  throw new TypeError("Provider does not use a REST snapshot");
}

function snapshotUrl(state) {
  if (state.config.provider === "strike_finance") return createStrikeL3SnapshotUrl(state.config.symbol);
  if (state.config.provider === "alcor_exchange") return createAlcorSnapshotUrl(state.config.marketId, state.config.chain);
  return null;
}

function subscribeMessages(config) {
  if (config.provider === "lighter") return createLighterSubscribeMessages(config.marketId);
  if (config.provider === "strike_finance") return [createStrikeL3SubscribeMessage(config.symbol)];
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
    this.closeDownstreamOnStop = false;
    this.closeControlOnStop = false;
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
      exchange: state.config.exchange,
      broker: state.config.broker,
      marketType: state.config.marketType,
      status,
      reason,
      timestampMs: this.now(),
      sequenceAvailable: state.config.sequenceMode !== "none",
    });
  }

  sendEvent(state, event, sequenceIntegrity) {
    const normalizedEvent = Object.freeze({
      ...event,
      venue: state.config.venue,
      exchange: state.config.exchange,
      broker: state.config.broker,
    });
    return this.send({
      type: "market_data",
      schemaVersion: 1,
      canonicalInstrumentId: this.canonicalInstrumentId,
      provider: state.config.provider,
      venue: state.config.venue,
      exchange: state.config.exchange,
      broker: state.config.broker,
      providerTimestampMs: event.eventTimeMs ?? null,
      receivedAtMs: this.now(),
      sequenceIntegrity,
      event: normalizedEvent,
    });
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
      if (!this.stopped) void this.stop("client_disconnect", { closeDownstream: false, closeControl: true });
    });
    this.downstreamSocket.addEventListener("error", () => {
      if (!this.stopped) void this.stop("downstream_error", { closeDownstream: false, closeControl: true });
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
        snapshotLoading: false,
        buffered: [],
        hibachiBook: null,
        lastMessageAtMs: this.now(),
        retryAttempt: 0,
        reconnectTimer: null,
        connectTimer: null,
        pingTimer: null,
        staleReported: false,
        seenTradeIds: new Set(),
        marketSocket: null,
        marketConnectTimer: null,
        marketReconnectTimer: null,
        marketRetryAttempt: 0,
        marketStarted: false,
        marketLastTradeSequence: null,
        marketTradeBuffer: [],
        marketBackfillInProgress: false,
        marketBackfillController: null,
        marketTradeGap: false,
        status: "connecting",
      };
      this.states.set(config.provider, state);
    } else {
      state.snapshotReady = false;
      state.snapshotLoading = false;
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
        config.provider === "strike_finance" ? STRIKE_L3_WS_URL :
        config.provider === "alcor_exchange" ? alcorBookWebSocketUrl(config.chain) :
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
        for (const message of subscribeMessages(config)) socket.send(JSON.stringify(message));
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
    });

    socket.addEventListener("message", event => {
      if (this.stopped || state.socket !== socket) return;
      state.lastMessageAtMs = this.now();
      state.staleReported = false;
      try {
        if (config.provider === "alcor_exchange" && isAlcorSubscriptionAck(event.data, config.marketId)) {
          if (!state.snapshotReady && !state.snapshotLoading) {
            state.snapshotLoading = true;
            void this.enqueueSnapshot(() => this.fetchAndApplySnapshot(state, socket));
          }
          return;
        }
        if (config.provider === "strike_finance" && isStrikeL3SubscriptionAck(event.data)) {
          if (!state.snapshotReady && !state.snapshotLoading) {
            state.snapshotLoading = true;
            void this.enqueueSnapshot(() => this.fetchAndApplySnapshot(state, socket));
          }
          return;
        }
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
    if (config.provider === "strike_finance" && !state.marketStarted) {
      state.marketStarted = true;
      this.connectStrikeTradeFeed(state);
    }
  }

  connectStrikeTradeFeed(state) {
    if (this.stopped || state.config.provider !== "strike_finance") return;
    let socket;
    try {
      socket = new this.WebSocketImpl(STRIKE_MARKET_WS_URL);
      state.marketSocket = socket;
      state.marketConnectTimer = this.setTimeout(() => {
        state.marketConnectTimer = null;
        if (!this.stopped && state.marketSocket === socket && socket.readyState === 0) {
          this.scheduleStrikeTradeReconnect(state, "strike_trade_connect_timeout");
          try { socket.close(1011, "Strike trade connection timed out"); } catch {}
        }
      }, 15_000);
    } catch {
      this.scheduleStrikeTradeReconnect(state, "strike_trade_websocket_constructor_failed");
      return;
    }

    socket.addEventListener("open", () => {
      if (this.stopped || state.marketSocket !== socket) return;
      if (state.marketConnectTimer) this.clearTimeout(state.marketConnectTimer);
      state.marketConnectTimer = null;
      try {
        state.marketRetryAttempt = 0;
        // L3 remains the individual-order book. This socket supplies executed
        // trades for footprint/CVD without mixing a second book snapshot into it.
        const tradeSubscription = createStrikeSubscribeMessages(state.config.symbol)[1];
        socket.send(JSON.stringify(tradeSubscription));
      } catch {
        this.scheduleStrikeTradeReconnect(state, "strike_trade_subscription_send_failed");
        try { socket.close(1011, "Strike trade subscription failed"); } catch {}
      }
    });

    socket.addEventListener("message", event => {
      if (this.stopped || state.marketSocket !== socket) return;
      try {
        const events = parseStrikeMarketFrame(event.data, {
          symbol: state.config.symbol,
          marketType: state.config.marketType,
        });
        for (const item of events) {
          if (item.type !== "trade" || state.marketTradeGap) continue;
          if (state.marketBackfillInProgress) {
            state.marketTradeBuffer.push(item);
            if (state.marketTradeBuffer.length > 4096) {
              state.marketTradeGap = true;
              state.marketTradeBuffer = [];
              this.sendStatus(state, "error", "strike_trade_sequence_gap_buffer_limit");
              try { socket.close(1011, "Strike trade sequence buffer exceeded"); } catch {}
            }
            continue;
          }
          this.acceptStrikeTrade(state, socket, item);
        }
      } catch (error) {
        this.scheduleStrikeTradeReconnect(state,
          error instanceof Error ? error.message : "strike_trade_frame_invalid");
        try { socket.close(1011, "Invalid Strike trade frame"); } catch {}
      }
    });

    socket.addEventListener("error", () => {
      if (this.stopped || state.marketSocket !== socket) return;
      if (state.marketConnectTimer) this.clearTimeout(state.marketConnectTimer);
      state.marketConnectTimer = null;
      this.scheduleStrikeTradeReconnect(state, "strike_trade_websocket_error");
      try { socket.close(1011, "Strike trade WebSocket error"); } catch {}
    });

    socket.addEventListener("close", event => {
      if (state.marketConnectTimer) this.clearTimeout(state.marketConnectTimer);
      state.marketConnectTimer = null;
      if (this.stopped || state.marketSocket !== socket) return;
      this.scheduleStrikeTradeReconnect(state, event?.reason || "strike_trade_websocket_closed");
    });
  }

  acceptStrikeTrade(state, socket, event) {
    const sequence = String(event.sequence);
    const next = BigInt(sequence);
    if (state.marketLastTradeSequence === null) {
      state.marketLastTradeSequence = sequence;
      this.sendTradeEvent(state, event, "trade_sequence_baseline");
      return;
    }
    const last = BigInt(state.marketLastTradeSequence);
    if (next <= last) return;
    if (next === last + 1n) {
      state.marketLastTradeSequence = sequence;
      this.sendTradeEvent(state, event, "trade_sequence_validated");
      return;
    }
    state.marketTradeBuffer.push(event);
    void this.backfillStrikeTrades(state, socket);
  }

  async backfillStrikeTrades(state, socket) {
    if (this.stopped || state.marketTradeGap || state.marketBackfillInProgress) return;
    state.marketBackfillInProgress = true;
    const controller = new AbortController();
    state.marketBackfillController = controller;
    const timeout = this.setTimeout(() => controller.abort(), 8_000);
    let recovered = 0;
    try {
      while (state.marketTradeBuffer.length > 0) {
        if (this.stopped || state.marketTradeGap || state.marketSocket !== socket || controller.signal.aborted) return;
        const fromSeq = (BigInt(state.marketLastTradeSequence) + 1n).toString();
        const url = createStrikeTradesUrl(state.config.symbol, fromSeq, 1000);
        const response = await this.fetchImpl(url, {
          method: "GET",
          headers: { Accept: "application/json", "User-Agent": "DEZZTA-CHART-read-only-market-data/1.0" },
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("strike_trade_backfill_http_" + response.status);
        if (this.stopped || state.marketSocket !== socket || controller.signal.aborted) return;
        const payload = await response.text();
        if (this.stopped || state.marketSocket !== socket || controller.signal.aborted) return;
        const rows = parseStrikeRestTrades(payload, {
          symbol: state.config.symbol,
          marketType: state.config.marketType,
        }).slice().sort((left, right) =>
          BigInt(left.sequence) < BigInt(right.sequence) ? -1 :
            BigInt(left.sequence) > BigInt(right.sequence) ? 1 : 0);
        let progressed = false;
        for (const row of rows) {
          if (this.stopped || state.marketSocket !== socket || controller.signal.aborted) return;
          const sequence = BigInt(row.sequence);
          const last = BigInt(state.marketLastTradeSequence);
          if (sequence <= last) continue;
          if (sequence !== last + 1n) throw new Error("strike_trade_backfill_sequence_gap");
          state.marketLastTradeSequence = row.sequence;
          this.sendTradeEvent(state, row, "trade_backfill_sequence_validated");
          recovered += 1;
          progressed = true;
          if (recovered > 1000) throw new Error("strike_trade_backfill_limit_exceeded");
        }

        const pending = state.marketTradeBuffer.splice(0).sort((left, right) =>
          BigInt(left.sequence) < BigInt(right.sequence) ? -1 :
            BigInt(left.sequence) > BigInt(right.sequence) ? 1 : 0);
        for (let index = 0; index < pending.length; index += 1) {
          const event = pending[index];
          const sequence = BigInt(event.sequence);
          const last = BigInt(state.marketLastTradeSequence);
          if (sequence <= last) continue;
          if (sequence !== last + 1n) {
            state.marketTradeBuffer.push(...pending.slice(index));
            break;
          }
          state.marketLastTradeSequence = String(event.sequence);
          this.sendTradeEvent(state, event, "trade_sequence_validated");
          recovered += 1;
          progressed = true;
          if (recovered > 1000) throw new Error("strike_trade_backfill_limit_exceeded");
        }
        if (state.marketTradeBuffer.length === 0) break;
        if (!progressed) throw new Error("strike_trade_backfill_unresolved_gap");
      }
      state.marketRetryAttempt = 0;
    } catch {
      if (!this.stopped) {
        state.marketTradeGap = true;
        state.marketTradeBuffer = [];
        this.sendStatus(state, "error", "strike_trade_sequence_gap_unrecovered");
        if (state.marketSocket === socket && socket.readyState !== 3) {
          try { socket.close(1011, "Strike trade sequence gap could not be repaired"); } catch {}
        }
      }
    } finally {
      this.clearTimeout(timeout);
      state.marketBackfillController = null;
      state.marketBackfillInProgress = false;
    }
  }

  scheduleStrikeTradeReconnect(state, reason) {
    if (this.stopped || state.marketTradeGap || state.marketReconnectTimer) return;
    if (state.marketConnectTimer) this.clearTimeout(state.marketConnectTimer);
    state.marketConnectTimer = null;
    const delay = Math.min(30_000, 1_000 * (2 ** Math.min(state.marketRetryAttempt, 5)));
    state.marketRetryAttempt += 1;
    state.marketReconnectTimer = this.setTimeout(() => {
      state.marketReconnectTimer = null;
      if (!this.stopped) this.connectStrikeTradeFeed(state);
    }, delay);
  }

  async fetchAndApplySnapshot(state, socket) {
    if (this.stopped || state.socket !== socket) return;
    const controller = new AbortController();
    const timeout = this.setTimeout(() => controller.abort(), 8_000);
    try {
      const url = snapshotUrl(state);
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers: state.config.provider === "strike_finance"
          ? { Accept: "application/json", "User-Agent": "DEZZTA-CHART-read-only-market-data/1.0" }
          : { Accept: "application/json" },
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
      this.sendStatus(state, "live");
    } catch (error) {
      this.sendStatus(state, "error", error instanceof Error ? error.message : "provider_snapshot_failed");
      this.scheduleReconnect(state, "provider_snapshot_failed");
      try { socket.close(1011, "Snapshot resynchronization failed"); } catch {}
    } finally {
      this.clearTimeout(timeout);
      state.snapshotLoading = false;
    }
  }

  applySequencedEvent(state, event) {
    if (event.type === "book_reset") {
      this.sendEvent(state, event, "resync_required");
      this.resnapshotOrReconnect(state, "provider_requested_resync");
      return;
    }
    const result = state.guard.acceptUpdate(event.sequence);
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
      exchange: state.config.exchange,
      broker: state.config.broker,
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
    const firstStop = !this.stopped;
    this.stopped = true;
    this.closeDownstreamOnStop = this.closeDownstreamOnStop || closeDownstream;
    this.closeControlOnStop = this.closeControlOnStop || closeControl;
    if (firstStop) {
      if (this.staleTimer) this.clearInterval(this.staleTimer);
      this.staleTimer = null;
    }

    const requiredSockets = new Set();
    for (const state of this.states.values()) {
      if (firstStop) {
        if (state.reconnectTimer) this.clearTimeout(state.reconnectTimer);
        if (state.connectTimer) this.clearTimeout(state.connectTimer);
        if (state.pingTimer) this.clearInterval(state.pingTimer);
        if (state.marketReconnectTimer) this.clearTimeout(state.marketReconnectTimer);
        if (state.marketConnectTimer) this.clearTimeout(state.marketConnectTimer);
        if (state.marketBackfillController) state.marketBackfillController.abort();
        state.reconnectTimer = null;
        state.connectTimer = null;
        state.pingTimer = null;
        state.marketReconnectTimer = null;
        state.marketConnectTimer = null;
      }
      if (state.socket) requiredSockets.add(state.socket);
      if (state.marketSocket) requiredSockets.add(state.marketSocket);
      state.status = "stopped";
    }
    if (this.closeDownstreamOnStop) requiredSockets.add(this.downstreamSocket);
    if (this.closeControlOnStop) requiredSockets.add(this.controlSocket);

    const sockets = [...requiredSockets];
    const results = await Promise.all(sockets.map(socket =>
      this.closeAndConfirm(socket, socket === this.downstreamSocket
        ? [1012, reason.slice(0, 120)]
        : socket === this.controlSocket ? [1000, "MPOFAE session ended"] : [1000, "MPOFAE feed stopped"]),
    ));
    const confirmed = results.every(Boolean) && sockets.every(socket => socket.readyState === 3);
    return { confirmed, reason };
  }

  closeAndConfirm(socket, [code, reason] = [1000, "MPOFAE feed stopped"]) {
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
      try { socket.close(code, reason); } catch { finish(socket.readyState === 3); }
    });
  }
}
