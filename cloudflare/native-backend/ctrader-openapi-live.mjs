import { parseCtraderMarketDataMessage } from "./ctrader-openapi-adapter.mjs";

const TYPE = Object.freeze({
  APPLICATION_AUTH_REQ: 2100,
  APPLICATION_AUTH_RES: 2101,
  ACCOUNT_AUTH_REQ: 2102,
  ACCOUNT_AUTH_RES: 2103,
  SYMBOLS_LIST_REQ: 2114,
  SYMBOLS_LIST_RES: 2115,
  SUBSCRIBE_SPOTS_REQ: 2127,
  SUBSCRIBE_SPOTS_RES: 2128,
  UNSUBSCRIBE_SPOTS_REQ: 2129,
  UNSUBSCRIBE_SPOTS_RES: 2130,
  SPOT_EVENT: 2131,
  GET_ACCOUNT_LIST_REQ: 2149,
  GET_ACCOUNT_LIST_RES: 2150,
  DEPTH_EVENT: 2155,
  SUBSCRIBE_DEPTH_REQ: 2156,
  SUBSCRIBE_DEPTH_RES: 2157,
  UNSUBSCRIBE_DEPTH_REQ: 2158,
  UNSUBSCRIBE_DEPTH_RES: 2159,
  ACCOUNT_DISCONNECT_EVENT: 2164,
  PROTO_ERROR_RES: 50,
  HEARTBEAT_EVENT: 51,
});

const MAX_PENDING = 16;
const MAX_DEPTH_QUOTES = 20_000;
const DEFAULT_ENDPOINT = "wss://live.ctraderapi.com:5036";
const MAX_FRAME_BYTES = 256 * 1024;
const DEFAULT_MARKET_DATA_FRESHNESS_MS = 30_000;

function requiredText(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new Error("missing_" + name);
  return value.trim();
}
function parseFrame(data) {
  let text;
  if (typeof data === "string") {
    if (new TextEncoder().encode(data).byteLength > MAX_FRAME_BYTES) {
      throw new TypeError("ctrader_websocket_frame_too_large");
    }
    text = data;
  } else if (data instanceof ArrayBuffer) {
    if (data.byteLength > MAX_FRAME_BYTES) throw new TypeError("ctrader_websocket_frame_too_large");
    text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } else if (ArrayBuffer.isView(data)) {
    if (data.byteLength > MAX_FRAME_BYTES) throw new TypeError("ctrader_websocket_frame_too_large");
    text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } else {
    throw new TypeError("unsupported_ctrader_websocket_frame");
  }
  return JSON.parse(text);
}
function normalizeSymbol(value) {
  return String(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
}
function normalizeSymbolId(value) {
  const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== "string" || text.length > 20 || !/^[0-9]+$/.test(text)) {
    throw new Error("ctrader_symbol_id_invalid");
  }
  const parsed = BigInt(text);
  if (parsed <= 0n || parsed > 18_446_744_073_709_551_615n) {
    throw new Error("ctrader_symbol_id_invalid");
  }
  return parsed.toString();
}
function makeMessageId() {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  if (typeof globalThis.crypto?.getRandomValues !== "function") {
    throw new Error("ctrader_secure_request_id_unavailable");
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function decimalCompare(left, right) {
  const [lw, lf = ""] = left.split(".");
  const [rw, rf = ""] = right.split(".");
  const scale = Math.max(lf.length, rf.length);
  const a = BigInt(lw + lf.padEnd(scale, "0"));
  const b = BigInt(rw + rf.padEnd(scale, "0"));
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Read-only cTrader Open API live market-data transport.
 * Requires an OAuth access token granted with the "accounts" (view-only) scope.
 * This client deliberately exposes no order, position-modification, or trading methods.
 */
export class CtraderOpenApiLiveAdapter {
  constructor({
    env,
    WebSocketImpl = globalThis.WebSocket,
    fetchImpl = globalThis.fetch,
    onEvent = () => {},
    onStatus = () => {},
    now = () => Date.now(),
    monotonicNow = () => globalThis.performance?.now?.() ?? Date.now(),
    timeoutMs = 12_000,
    heartbeatIntervalMs = 10_000,
    closeConfirmTimeoutMs = 1_500,
    marketDataFreshnessMs = DEFAULT_MARKET_DATA_FRESHNESS_MS,
  } = {}) {
    this.env = env ?? {};
    this.WebSocketImpl = WebSocketImpl;
    this.fetchImpl = fetchImpl;
    this.onEvent = onEvent;
    this.onStatus = onStatus;
    this.now = now;
    this.monotonicNow = monotonicNow;
    this.timeoutMs = timeoutMs;
    this.heartbeatIntervalMs = heartbeatIntervalMs;
    this.closeConfirmTimeoutMs = closeConfirmTimeoutMs;
    if (!Number.isSafeInteger(marketDataFreshnessMs) || marketDataFreshnessMs < 1 || marketDataFreshnessMs > 300_000) {
      throw new Error("ctrader_market_data_freshness_window_invalid");
    }
    this.marketDataFreshnessMs = marketDataFreshnessMs;
    this.heartbeatTimer = null;
    this.socket = null;
    this.pending = new Map();
    this.symbols = new Map();
    this.activeSymbol = null;
    this.activeSymbolId = null;
    this.accountId = null;
    this.status = "stopped";
    this.lastEventAtMs = null;
    this.lastSpotEventAtMs = null;
    this.lastError = null;
    this.receivedEvents = 0;
    this.receivedSpotEvents = 0;
    this.receivedDepthEvents = 0;
    this.depthQuotes = new Map();
    this.depthRevision = 0;
    this.lastDepthEventAtMs = null;
    this.lastDepthEventMonotonicMs = null;
    this.depthResyncRequired = false;
    this.lastDepthChanges = { added: [], updated: [], deleted: [] };
    this.depthQuoteDeleteCount = 0;
    this.depthObservedLifetimeTotalMs = 0;
    this.depthObservedLifetimeMaxMs = 0;
    this._closed = false;
    this._stopRequested = false;
  }

  config(symbolName) {
    const clientId = requiredText(this.env.CTRADER_CLIENT_ID, "ctrader_client_id");
    const clientSecret = requiredText(this.env.CTRADER_CLIENT_SECRET, "ctrader_client_secret");
    const accessToken = requiredText(this.env.CTRADER_ACCESS_TOKEN, "ctrader_access_token");
    const accountId = requiredText(this.env.CTRADER_ACCOUNT_ID, "ctrader_account_id");
    const symbol = requiredText(symbolName ?? this.env.CTRADER_SYMBOL, "ctrader_symbol");
    let accountIdValid = false;
    if (/^[0-9]{1,19}$/.test(accountId)) {
      try {
        const numericAccountId = BigInt(accountId);
        accountIdValid = numericAccountId > 0n && numericAccountId <= 9223372036854775807n;
      } catch {
        accountIdValid = false;
      }
    }
    if (!accountIdValid) throw new Error("invalid_ctrader_account_id");
    if (typeof this.WebSocketImpl !== "function") throw new Error("websocket_client_unavailable");
    const endpoint = this.env.CTRADER_ENDPOINT || DEFAULT_ENDPOINT;
    const url = new URL(endpoint);
    const officialJsonHosts = new Set(["live.ctraderapi.com", "demo.ctraderapi.com"]);
    if (url.protocol !== "wss:" || !officialJsonHosts.has(url.hostname.toLowerCase()) ||
        url.port !== "5036" || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash) {
      throw new Error("invalid_ctrader_websocket_endpoint");
    }
    return { clientId, clientSecret, accessToken, accountId, symbol, endpoint: url.toString() };
  }

  notifyStatus(status, detail = null) {
    try { this.onStatus({ status, detail, atMs: this.now() }); }
    catch { /* Observer failures must not interrupt provider lifecycle. */ }
  }

  setStatus(status, detail = null) {
    this.status = status;
    this.notifyStatus(status, detail);
  }

  async start(symbolName) {
    if (this.status === "connecting" || this.status === "live") {
      throw new Error("ctrader_adapter_already_active");
    }
    if (this.status === "disconnecting") {
      throw new Error("ctrader_previous_socket_close_pending");
    }
    if (this.status === "stop_unconfirmed") {
      throw new Error("ctrader_previous_socket_close_unconfirmed");
    }
    const config = this.config(symbolName);
    this._closed = false;
    this._stopRequested = false;
    this.accountId = config.accountId;
    this.activeSymbol = config.symbol;
    this.lastError = null;
    // Health counters and receive timestamps describe this authenticated socket
    // session only; carrying them across reconnects would expose stale evidence.
    this.receivedEvents = 0;
    this.lastEventAtMs = null;
    this.lastSpotEventAtMs = null;
    this.receivedSpotEvents = 0;
    this.receivedDepthEvents = 0;
    this.depthQuotes.clear();
    this.depthRevision = 0;
    this.lastDepthEventAtMs = null;
    this.lastDepthEventMonotonicMs = null;
    this.depthResyncRequired = false;
    this.lastDepthChanges = { added: [], updated: [], deleted: [] };
    this.depthQuoteDeleteCount = 0;
    this.depthObservedLifetimeTotalMs = 0;
    this.depthObservedLifetimeMaxMs = 0;
    this.setStatus("connecting");

    try {
      await this.open(config.endpoint);
      await this.request(TYPE.APPLICATION_AUTH_REQ, TYPE.APPLICATION_AUTH_RES, {
        clientId: config.clientId,
        clientSecret: config.clientSecret,
      });

      const granted = await this.request(TYPE.GET_ACCOUNT_LIST_REQ, TYPE.GET_ACCOUNT_LIST_RES, {
        accessToken: config.accessToken,
      });
      const scope = granted.permissionScope;
      if (!(scope === "SCOPE_VIEW" || scope === 0 || scope === "0")) {
        throw new Error("ctrader_access_scope_must_be_view_only");
      }
      const accounts = granted.ctidTraderAccount ?? granted.ctidTraderAccounts ?? [];
      if (!Array.isArray(accounts) ||
          !accounts.some(item => String(item.ctidTraderAccountId) === config.accountId)) {
        throw new Error("ctrader_account_not_granted_to_access_token");
      }

      await this.request(TYPE.ACCOUNT_AUTH_REQ, TYPE.ACCOUNT_AUTH_RES, {
        ctidTraderAccountId: config.accountId,
        accessToken: config.accessToken,
      });

      const symbolsResponse = await this.request(TYPE.SYMBOLS_LIST_REQ, TYPE.SYMBOLS_LIST_RES, {
        ctidTraderAccountId: config.accountId,
        includeArchivedSymbols: false,
      });
      const available = Array.isArray(symbolsResponse.symbol) ? symbolsResponse.symbol : [];
      const wanted = normalizeSymbol(config.symbol);
      const matches = available.filter(item =>
        normalizeSymbol(item.symbolName ?? item.name ?? "") === wanted
      );
      if (matches.length > 1) {
        throw new Error("ctrader_symbol_ambiguous:" + config.symbol);
      }
      const selected = matches[0];
      if (!selected || selected.symbolId === undefined ||
          !Number.isInteger(selected.digits) || selected.digits < 0 || selected.digits > 12) {
        throw new Error("ctrader_symbol_not_available:" + config.symbol);
      }
      this.activeSymbolId = normalizeSymbolId(selected.symbolId);
      this.symbols = new Map([[this.activeSymbolId, {
        symbolName: selected.symbolName ?? selected.name ?? config.symbol,
        digits: selected.digits,
      }]]);

      await this.request(TYPE.SUBSCRIBE_SPOTS_REQ, TYPE.SUBSCRIBE_SPOTS_RES, {
        ctidTraderAccountId: config.accountId,
        symbolId: [this.activeSymbolId],
        subscribeToSpotTimestamp: true,
      });
      await this.request(TYPE.SUBSCRIBE_DEPTH_REQ, TYPE.SUBSCRIBE_DEPTH_RES, {
        ctidTraderAccountId: config.accountId,
        symbolId: [this.activeSymbolId],
      });

      this.setStatus("live", { symbol: config.symbol, symbolId: this.activeSymbolId, readOnly: true });
      return this.health();
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : "ctrader_start_failed";
      const closeConfirmed = await this.closeSocket(1011, "ctrader_start_failed");
      if (this._stopRequested) {
        this.setStatus(closeConfirmed ? "stopped" : "stop_unconfirmed", {
          stopRequested: true,
          transportCloseConfirmed: closeConfirmed,
        });
      } else {
        this.setStatus(closeConfirmed ? "error" : "stop_unconfirmed", this.lastError);
      }
      throw error;
    }
  }

  open(endpoint) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const socket = new this.WebSocketImpl(endpoint);
      this.socket = socket;
      const timer = setTimeout(() => finish(new Error("ctrader_websocket_open_timeout")), this.timeoutMs);
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolve();
      };
      socket.addEventListener("open", () => {
        // An open event can arrive after the bounded open timeout and close
        // request. Never revive heartbeat or accept a socket that has already
        // been fenced as stale by the lifecycle controller.
        if (this._closed || this.socket !== socket) {
          try { socket.close(1000, "stale_ctrader_open"); } catch {}
          return;
        }
        this.startHeartbeat();
        finish();
      });
      socket.addEventListener("message", event => {
        // Ignore frames from a replaced transport. During OFF, matching
        // unsubscribe ACKs must still pass through handleFrame; market events
        // are fenced there after pending request responses are settled.
        if (this.socket !== socket) return;
        this.handleFrame(event.data);
      });
      socket.addEventListener("error", () => {
        const error = new Error("ctrader_websocket_transport_error");
        this.failPending(error);
        if (!settled) {
          finish(error);
          this.lastError = error.message;
          return;
        }
        if (this._closed) return;
        this.lastError = error.message;
        this.setStatus("error", error.message);
        // A post-open transport error must not leave an apparently active
        // upstream socket behind. Confirm its closure before allowing a
        // replacement pair or reporting the connection as disconnected.
        void this.closeSocket(1011, "transport_error").then(confirmed => {
          this.setStatus(confirmed ? "disconnected" : "stop_unconfirmed",
            confirmed ? error.message : "ctrader_transport_error_close_unconfirmed");
        });
      });
      socket.addEventListener("close", event => {
        const error = new Error("ctrader_websocket_closed:" + (event.code ?? 1006));
        const wasClosing = this._closed;
        this.stopHeartbeat();
        this.failPending(error);
        if (!settled) finish(error);
        if (this.socket === socket) this.socket = null;
        this.activeSymbol = null;
        this.activeSymbolId = null;
        this.symbols.clear();
        this.depthQuotes.clear();
        this.lastDepthChanges = { added: [], updated: [], deleted: [] };
        this._closed = true;
        if (!wasClosing) {
          this.lastError = error.message;
          this.setStatus("disconnected", error.message);
        } else if (this.status === "stop_unconfirmed") {
          // A close event can arrive after the bounded confirmation timeout.
          // Recover the terminal state from the transport's actual close event
          // so a late-but-real close does not leave OFF permanently unconfirmed.
          if (this._stopRequested && this.lastError === "ctrader_websocket_close_unconfirmed") {
            this.lastError = null;
          }
          this.setStatus(this._stopRequested ? "stopped" : "disconnected", this.lastError);
        }
      });
    });
  }

  request(payloadType, expectedType, payload, requestTimeoutMs = this.timeoutMs) {
    if (!this.socket || this.socket.readyState !== 1) {
      return Promise.reject(new Error("ctrader_websocket_not_open"));
    }
    if (this.pending.size >= MAX_PENDING) {
      return Promise.reject(new Error("ctrader_pending_request_limit"));
    }
    const clientMsgId = makeMessageId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(clientMsgId);
        reject(new Error("ctrader_request_timeout:" + expectedType));
      }, requestTimeoutMs);
      this.pending.set(clientMsgId, { expectedType, resolve, reject, timer });
      try {
        this.socket.send(JSON.stringify({ clientMsgId, payloadType, payload }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(clientMsgId);
        reject(error);
      }
    });
  }

  handleFrame(data) {
    let message;
    try {
      message = parseFrame(data);
      if (!message || !Number.isInteger(message.payloadType) ||
          !message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
        throw new TypeError("invalid_ctrader_message_envelope");
      }
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : "invalid_ctrader_frame";
      this.notifyStatus("protocol_error", this.lastError);
      this.closeAfterProviderFailure(1002, "invalid_provider_frame", this.lastError,
        "ctrader_protocol_close_unconfirmed");
      return;
    }

    const responsePayload = message.payload;
    if (message.payloadType === TYPE.PROTO_ERROR_RES) {
      const failed = message.clientMsgId ? this.pending.get(message.clientMsgId) : null;
      if (failed) {
        this.pending.delete(message.clientMsgId);
        clearTimeout(failed.timer);
        const code = String(responsePayload.errorCode ?? "unknown");
        const description = typeof responsePayload.description === "string" ? responsePayload.description : "";
        failed.reject(new Error("ctrader_protocol_error:" + code + (description ? ":" + description : "")));
      }
      return;
    }
    let pendingEntry = message.clientMsgId ? this.pending.get(message.clientMsgId) : null;
    if (message.clientMsgId) {
      // A supplied but unknown correlation ID is not interchangeable with a
      // response that omitted the ID. Never let a stale/foreign response of
      // the same payload type settle an unrelated in-flight request.
      if (!pendingEntry) return;
      this.pending.delete(message.clientMsgId);
    } else {
      // Retain compatibility with responses that omit clientMsgId only when
      // exactly one in-flight request expects this payload type. Never guess
      // between concurrent requests with the same response type.
      const matchingEntries = [...this.pending.entries()].filter(
        ([, entry]) => entry.expectedType === message.payloadType,
      );
      if (matchingEntries.length === 1) {
        const [id, entry] = matchingEntries[0];
        pendingEntry = entry;
        this.pending.delete(id);
      }
    }
    if (pendingEntry) {
      clearTimeout(pendingEntry.timer);
      if (responsePayload.errorCode) {
        pendingEntry.reject(new Error("ctrader_api_error:" + String(responsePayload.errorCode)));
      } else if (message.payloadType !== pendingEntry.expectedType) {
        pendingEntry.reject(new Error("ctrader_unexpected_response_type"));
      } else {
        pendingEntry.resolve(responsePayload);
      }
      return;
    }

    // OFF still accepts correlated unsubscribe acknowledgements above, but
    // must never publish a queued provider market event after shutdown starts.
    if (this._closed || this._stopRequested) return;

    if (message.payloadType === TYPE.ACCOUNT_DISCONNECT_EVENT) {
      this.closeAfterProviderFailure(1011, "account_disconnected",
        "ctrader_account_session_disconnected", "ctrader_account_disconnect_close_unconfirmed");
      return;
    }
    if (message.payloadType !== TYPE.SPOT_EVENT && message.payloadType !== TYPE.DEPTH_EVENT) return;
    if (String(responsePayload.ctidTraderAccountId) !== this.accountId ||
        String(responsePayload.symbolId) !== this.activeSymbolId) {
      const identityError = String(responsePayload.ctidTraderAccountId) !== this.accountId
        ? "ctrader_market_data_account_identity_mismatch"
        : "ctrader_market_data_symbol_identity_mismatch";
      this.closeAfterProviderFailure(
        1008, "market_data_identity_mismatch", identityError,
        "ctrader_market_data_identity_close_unconfirmed",
      );
      return;
    }

    try {
      const parsed = parseCtraderMarketDataMessage(JSON.stringify(message), {
        symbols: this.symbols,
        receivedAtMs: this.now(),
        receivedAtMonotonicMs: this.monotonicNow(),
      });
      this.lastEventAtMs = parsed.receivedAtMs;
      this.receivedEvents += 1;
      if (parsed.type === "spot_quote") {
        this.receivedSpotEvents += 1;
        this.lastSpotEventAtMs = parsed.receivedAtMs;
      }
      if (parsed.type === "depth_delta") this.receivedDepthEvents += 1;
      if (parsed.type === "depth_delta" && !this.applyDepthDelta(parsed)) {
        // Unit-level integrity checks may exercise the adapter without a
        // transport. In production, always close the live upstream on resync.
        if (this.socket) {
          this.closeAfterProviderFailure(
            1011, "depth_resync_required", this.lastError || "ctrader_depth_resync_required",
            "ctrader_depth_resync_close_unconfirmed",
          );
        }
        return;
      }
      try {
        // Monotonic time is an internal ordering aid, not a portable event timestamp.
        const publicEvent = { ...parsed };
        delete publicEvent.receivedAtMonotonicMs;
        this.onEvent({
          ...publicEvent,
          depth: parsed.type === "depth_delta" ? this.depthSnapshot() : undefined,
          depthChanges: parsed.type === "depth_delta" ? this.lastDepthChanges : undefined,
          health: this.health(),
        });
      } catch {
        this.lastError = "ctrader_event_consumer_callback_failed";
      }
    } catch (error) {
      const parseError = error instanceof Error ? error.message : "ctrader_market_data_parse_failed";
      this.lastError = message.payloadType === TYPE.DEPTH_EVENT &&
        /duplicate cTrader depth quote ID/i.test(parseError)
        ? "ctrader_depth_duplicate_quote_id" : parseError;
      if (message.payloadType === TYPE.DEPTH_EVENT) {
        this.depthQuotes.clear();
        this.depthResyncRequired = true;
        this.setStatus("resync_required", this.lastError);
      }
      this.closeAfterProviderFailure(
        1002, "invalid_market_data_frame", this.lastError,
        "ctrader_market_data_close_unconfirmed",
      );
    }
  }

  applyDepthDelta(event) {
    // Once the bounded local book is invalidated, ignore later deltas until a
    // fresh adapter session rebuilds it. cTrader does not expose a sequence ID
    // or an authoritative snapshot-complete marker for gap recovery.
    if (this.depthResyncRequired) return false;
    const receivedAtMonotonicMs = event.receivedAtMonotonicMs;
    if (receivedAtMonotonicMs !== undefined &&
        (typeof receivedAtMonotonicMs !== "number" || !Number.isFinite(receivedAtMonotonicMs) || receivedAtMonotonicMs < 0)) {
      this.depthQuotes.clear();
      this.depthResyncRequired = true;
      this.lastError = "ctrader_monotonic_receive_timestamp_invalid";
      this.setStatus("resync_required", this.lastError);
      return false;
    }
    if (this.lastDepthEventAtMs !== null &&
        ((this.lastDepthEventMonotonicMs !== null) !== (receivedAtMonotonicMs !== undefined))) {
      this.depthQuotes.clear();
      this.depthResyncRequired = true;
      this.lastError = "ctrader_monotonic_receive_timestamp_missing";
      this.setStatus("resync_required", this.lastError);
      return false;
    }
    if (this.lastDepthEventMonotonicMs !== null && receivedAtMonotonicMs < this.lastDepthEventMonotonicMs) {
      this.depthQuotes.clear();
      this.depthResyncRequired = true;
      this.lastError = "ctrader_monotonic_receive_time_moved_backwards";
      this.setStatus("resync_required", this.lastError);
      return false;
    }
    const seenNewQuoteIds = new Set();
    for (const quote of event.newQuotes) {
      if (seenNewQuoteIds.has(quote.id)) {
        this.depthQuotes.clear();
        this.depthResyncRequired = true;
        this.lastError = "ctrader_depth_duplicate_quote_id";
        this.setStatus("resync_required", this.lastError);
        return false;
      }
      seenNewQuoteIds.add(quote.id);
    }
    const deleted = [];
    for (const id of event.deletedQuotes) {
      const previous = this.depthQuotes.get(id);
      if (!previous) {
        // With no provider sequence or authoritative snapshot, an unknown
        // delete proves the local view may have missed an earlier add.
        this.depthQuotes.clear();
        this.depthResyncRequired = true;
        this.lastError = "ctrader_depth_delete_for_unknown_quote";
        this.setStatus("resync_required", this.lastError);
        return false;
      }
      const observedAtMs = Number.isSafeInteger(previous.observedAtMs)
        ? previous.observedAtMs : event.receivedAtMs;
      const observedDurationMs = Math.max(0, event.receivedAtMs - observedAtMs);
      deleted.push({
        id, side: previous.side, price: previous.price, size: previous.size,
        observedAtMs, removedAtMs: event.receivedAtMs, observedDurationMs,
      });
      this.depthQuotes.delete(id);
    }
    const added = [];
    const updated = [];
    for (const quote of event.newQuotes) {
      const previous = this.depthQuotes.get(quote.id);
      const next = {
        ...quote,
        observedAtMs: previous && Number.isSafeInteger(previous.observedAtMs)
          ? previous.observedAtMs : event.receivedAtMs,
        lastUpdatedAtMs: event.receivedAtMs,
        updateCount: previous && Number.isSafeInteger(previous.updateCount)
          ? previous.updateCount + 1 : 1,
      };
      this.depthQuotes.set(quote.id, next);
      (previous ? updated : added).push({
        id: quote.id, side: quote.side, price: quote.price, size: quote.size,
        observedAtMs: next.observedAtMs, lastUpdatedAtMs: next.lastUpdatedAtMs,
        updateCount: next.updateCount,
      });
    }
    this.lastDepthChanges = { added, updated, deleted };
    this.depthQuoteDeleteCount += deleted.length;
    for (const item of deleted) {
      this.depthObservedLifetimeTotalMs += item.observedDurationMs;
      this.depthObservedLifetimeMaxMs = Math.max(this.depthObservedLifetimeMaxMs, item.observedDurationMs);
    }
    if (this.depthQuotes.size > MAX_DEPTH_QUOTES) {
      this.depthQuotes.clear();
      this.depthResyncRequired = true;
      this.lastError = "ctrader_depth_quote_limit_exceeded";
      this.setStatus("resync_required", this.lastError);
      return false;
    }
    // Do not publish a locally crossed book as usable market depth. cTrader
    // does not provide a sequence or authoritative snapshot for safe repair,
    // so invalidate the local view and require a fresh authenticated session.
    let bestBid = null;
    let bestAsk = null;
    for (const quote of this.depthQuotes.values()) {
      if (quote.side === "bid" && (!bestBid || decimalCompare(quote.price, bestBid.price) > 0)) {
        bestBid = quote;
      } else if (quote.side === "ask" && (!bestAsk || decimalCompare(quote.price, bestAsk.price) < 0)) {
        bestAsk = quote;
      }
    }
    if (bestBid && bestAsk && decimalCompare(bestBid.price, bestAsk.price) >= 0) {
      this.depthQuotes.clear();
      this.depthResyncRequired = true;
      this.lastError = "ctrader_depth_crossed_book";
      this.setStatus("resync_required", this.lastError);
      return false;
    }
    this.depthRevision += 1;
    this.lastDepthEventAtMs = event.receivedAtMs;
    if (receivedAtMonotonicMs !== undefined) this.lastDepthEventMonotonicMs = receivedAtMonotonicMs;
    return true;
  }

  depthSnapshot() {
    const bids = [];
    const asks = [];
    for (const quote of this.depthQuotes.values()) {
      (quote.side === "bid" ? bids : asks).push([quote.price, quote.size, quote.id]);
    }
    bids.sort((a, b) => decimalCompare(b[0], a[0]));
    asks.sort((a, b) => decimalCompare(a[0], b[0]));
    return {
      revision: this.depthRevision,
      bids,
      asks,
      snapshotComplete: false,
      sequenceAvailable: false,
      integrity: "provider_sequence_unavailable",
      quoteObservations: [...this.depthQuotes.values()].map(quote => ({
        quoteId: quote.id,
        side: quote.side,
        price: quote.price,
        size: quote.size,
        observedAtMs: quote.observedAtMs,
        observedAgeMs: Math.max(0, this.now() - quote.observedAtMs),
        lastUpdatedAtMs: quote.lastUpdatedAtMs,
        updateCount: quote.updateCount,
      })),
      observationWindow: "observed_since_adapter_subscription",
    };
  }

  startHeartbeat() {
    if (this.heartbeatTimer || !(this.heartbeatIntervalMs > 0)) return;
    this.heartbeatTimer = setInterval(() => {
      if (!this._closed && this.socket?.readyState === 1) {
        try {
          this.socket.send(JSON.stringify({ payloadType: TYPE.HEARTBEAT_EVENT, payload: {} }));
        } catch (error) {
          this.closeAfterProviderFailure(1011, "heartbeat_send_failed",
            error instanceof Error ? error.message : "ctrader_heartbeat_send_failed",
            "ctrader_heartbeat_close_unconfirmed");
        }
      }
    }, this.heartbeatIntervalMs);
    this.heartbeatTimer.unref?.();
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  failPending(error) {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(error);
      this.pending.delete(id);
    }
  }

  async stop() {
    this._stopRequested = true;
    const socket = this.socket;
    if (!socket) {
      const alreadyClosed = this.status !== "stop_unconfirmed";
      this.setStatus(alreadyClosed ? "stopped" : "stop_unconfirmed");
      return {
        stopped: alreadyClosed,
        unsubscribeConfirmed: null,
        transportCloseConfirmed: alreadyClosed,
      };
    }
    this._closed = true;
    let unsubscribeConfirmed = true;
    if (socket.readyState === 1 && this.accountId && this.activeSymbolId) {
      const results = await Promise.allSettled([
        this.request(TYPE.UNSUBSCRIBE_SPOTS_REQ, TYPE.UNSUBSCRIBE_SPOTS_RES, {
          ctidTraderAccountId: this.accountId, symbolId: [this.activeSymbolId],
        }, Math.min(this.timeoutMs, this.closeConfirmTimeoutMs)),
        this.request(TYPE.UNSUBSCRIBE_DEPTH_REQ, TYPE.UNSUBSCRIBE_DEPTH_RES, {
          ctidTraderAccountId: this.accountId, symbolId: [this.activeSymbolId],
        }, Math.min(this.timeoutMs, this.closeConfirmTimeoutMs)),
      ]);
      unsubscribeConfirmed = results.every(result => result.status === "fulfilled");
    }
    const transportCloseConfirmed = await this.closeSocket(1000, "user_stop");
    const stopped = transportCloseConfirmed === true;
    if (!stopped) this.lastError = "ctrader_websocket_close_unconfirmed";
    this.setStatus(stopped ? "stopped" : "stop_unconfirmed", {
      unsubscribeConfirmed, transportCloseConfirmed,
    });
    return { stopped, unsubscribeConfirmed, transportCloseConfirmed };
  }

  closeAfterProviderFailure(code, reason, errorMessage, unconfirmedMessage) {
    this.lastError = errorMessage;
    this.setStatus("disconnecting", errorMessage);
    void this.closeSocket(code, reason).then(confirmed => {
      if (!confirmed) this.lastError = unconfirmedMessage;
      this.setStatus(confirmed ? "disconnected" : "stop_unconfirmed", this.lastError);
    }).catch(() => {
      this.lastError = unconfirmedMessage;
      this.setStatus("stop_unconfirmed", this.lastError);
    });
  }

  async closeSocket(code, reason) {
    const socket = this.socket;
    this._closed = true;
    this.stopHeartbeat();
    this.failPending(new Error("ctrader_socket_closed"));
    if (!socket) return true;

    let resolveClosed;
    const closed = new Promise(resolve => { resolveClosed = resolve; });
    try {
      socket.addEventListener("close", () => resolveClosed(true), { once: true });
    } catch {}
    try {
      if (socket.readyState === 0 || socket.readyState === 1) socket.close(code, reason);
    } catch {}
    let closeConfirmed = socket.readyState === 3;
    if (!closeConfirmed && Number.isSafeInteger(this.closeConfirmTimeoutMs) &&
        this.closeConfirmTimeoutMs > 0) {
      let timer;
      const timedOut = new Promise(resolve => {
        timer = setTimeout(() => resolve(false), this.closeConfirmTimeoutMs);
      });
      closeConfirmed = await Promise.race([closed, timedOut]);
      clearTimeout(timer);
      closeConfirmed = closeConfirmed === true || socket.readyState === 3;
    }
    if (closeConfirmed) {
      if (this.socket === socket) this.socket = null;
      this.activeSymbolId = null;
      this.symbols.clear();
      this.depthQuotes.clear();
    }
    return closeConfirmed;
  }

  health() {
    const connected = this.socket?.readyState === 1;
    const nowMs = this.now();
    const spotQuoteReceived = this.receivedSpotEvents > 0;
    // A depth frame with no quote levels is not a usable order book.
    // Keep raw frame counts separate from observed book readiness.
    const depthDeltaReceived = this.receivedDepthEvents > 0 && this.depthQuotes.size > 0;
    const depthBookUsable = depthDeltaReceived && !this.depthResyncRequired;
    const marketDataReady = connected && spotQuoteReceived && depthBookUsable;
    const lastEventAgeMs = this.lastEventAtMs === null
      ? null : Math.max(0, nowMs - this.lastEventAtMs);
    const lastSpotEventAgeMs = this.lastSpotEventAtMs === null
      ? null : Math.max(0, nowMs - this.lastSpotEventAtMs);
    const lastDepthEventAgeMs = this.lastDepthEventAtMs === null
      ? null : Math.max(0, nowMs - this.lastDepthEventAtMs);
    const marketDataFresh = marketDataReady &&
      lastSpotEventAgeMs !== null && lastSpotEventAgeMs <= this.marketDataFreshnessMs &&
      lastDepthEventAgeMs !== null && lastDepthEventAgeMs <= this.marketDataFreshnessMs;
    const marketDataReadiness = this.depthResyncRequired ? "depth_resync_required"
      : !connected ? "not_connected"
        : marketDataReady && marketDataFresh ? "spot_and_depth_observed"
          : marketDataReady ? "provider_data_stale"
            : spotQuoteReceived ? "waiting_for_depth_delta"
              : depthDeltaReceived ? "waiting_for_spot_quote" : "waiting_for_provider_events";
    return {
      provider: "ctrader_open_api",
      status: this.status,
      readOnly: true,
      accountIdConfigured: Boolean(this.accountId),
      symbol: this.activeSymbol,
      symbolId: this.activeSymbolId,
      connected,
      receivedEvents: this.receivedEvents,
      receivedSpotEvents: this.receivedSpotEvents,
      receivedDepthEvents: this.receivedDepthEvents,
      spotQuoteReceived,
      depthDeltaReceived,
      marketDataReady,
      depthBookUsable,
      marketDataFresh,
      marketDataFreshnessThresholdMs: this.marketDataFreshnessMs,
      marketDataReadiness,
      depthSnapshotComplete: false,
      lastEventAtMs: this.lastEventAtMs,
      lastEventAgeMs,
      lastSpotEventAtMs: this.lastSpotEventAtMs,
      lastSpotEventAgeMs,
      lastDepthEventAgeMs,
      depthRevision: this.depthRevision,
      depthQuoteCount: this.depthQuotes.size,
      depthLastEventAtMs: this.lastDepthEventAtMs,
      depthIntegrity: this.depthResyncRequired
        ? "resync_required" : "provider_sequence_unavailable",
      depthSequenceAvailable: false,
      depthQuoteDeleteCount: this.depthQuoteDeleteCount,
      depthObservedLifetimeMeanMs: this.depthQuoteDeleteCount > 0
        ? this.depthObservedLifetimeTotalMs / this.depthQuoteDeleteCount : null,
      depthObservedLifetimeMaxMs: this.depthQuoteDeleteCount > 0
        ? this.depthObservedLifetimeMaxMs : null,
      lastError: this.lastError,
    };
  }
}

export function buildCtraderAuthorizationUrl({ clientId, redirectUri, state }) {
  const url = new URL("https://id.ctrader.com/my/settings/openapi/grantingaccess/");
  url.searchParams.set("client_id", requiredText(clientId, "ctrader_client_id"));
  url.searchParams.set("redirect_uri", requiredText(redirectUri, "ctrader_redirect_uri"));
  url.searchParams.set("scope", "accounts");
  url.searchParams.set("product", "web");
  url.searchParams.set("state", requiredText(state, "ctrader_oauth_state"));
  return url.toString();
}

export async function exchangeCtraderAuthorizationCode({
  clientId, clientSecret, redirectUri, code, fetchImpl = globalThis.fetch,
}) {
  const query = new URLSearchParams({
    grant_type: "authorization_code",
    code: requiredText(code, "ctrader_authorization_code"),
    redirect_uri: requiredText(redirectUri, "ctrader_redirect_uri"),
    client_id: requiredText(clientId, "ctrader_client_id"),
    client_secret: requiredText(clientSecret, "ctrader_client_secret"),
  });
  const response = await fetchImpl("https://openapi.ctrader.com/apps/token?" + query.toString(), {
    method: "GET",
    headers: { accept: "application/json" },
    redirect: "error",
  });
  if (!response.ok) throw new Error("ctrader_token_exchange_http_" + response.status);
  const body = await response.json();
  if (typeof body.accessToken !== "string" || !body.accessToken.trim() ||
      typeof body.refreshToken !== "string" || !body.refreshToken.trim() ||
      !Number.isSafeInteger(body.expiresIn) || body.expiresIn <= 0) {
    throw new Error("ctrader_token_exchange_invalid_response");
  }
  return {
    accessToken: body.accessToken.trim(),
    refreshToken: body.refreshToken.trim(),
    expiresIn: body.expiresIn,
    tokenType: body.tokenType,
  };
}


/**
 * Refresh cTrader OAuth credentials. Persist both returned tokens securely:
 * the old refresh token is invalidated after successful rotation.
 */
export async function refreshCtraderAccessToken({
  clientId, clientSecret, refreshToken, fetchImpl = globalThis.fetch,
}) {
  const query = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: requiredText(refreshToken, "ctrader_refresh_token"),
    client_id: requiredText(clientId, "ctrader_client_id"),
    client_secret: requiredText(clientSecret, "ctrader_client_secret"),
  });
  const response = await fetchImpl("https://openapi.ctrader.com/apps/token?" + query.toString(), {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    redirect: "error",
  });
  if (!response.ok) throw new Error("ctrader_token_refresh_http_" + response.status);
  const body = await response.json();
  // Keep the persisted absolute expiry representable as a safe integer. An
  // extreme provider value must not silently turn into an imprecise timestamp
  // and cause the same rotated refresh token to be consumed repeatedly.
  const maxExpiresIn = Math.floor((Number.MAX_SAFE_INTEGER - Date.now()) / 1000);
  if (typeof body.accessToken !== "string" || !body.accessToken.trim() ||
      typeof body.refreshToken !== "string" || !body.refreshToken.trim() ||
      !Number.isSafeInteger(body.expiresIn) || body.expiresIn <= 0 ||
      body.expiresIn > maxExpiresIn ||
      (body.tokenType !== undefined && body.tokenType !== "bearer")) {
    throw new Error("ctrader_token_refresh_invalid_response");
  }
  return {
    accessToken: body.accessToken.trim(),
    refreshToken: body.refreshToken.trim(),
    expiresIn: body.expiresIn,
    tokenType: body.tokenType || "bearer",
  };
}

export const CTRADER_OPEN_API_TYPES = TYPE;
