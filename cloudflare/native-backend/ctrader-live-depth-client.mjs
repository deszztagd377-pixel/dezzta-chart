import {
  parseCtraderMarketDataMessage,
  applyCtraderDepthDelta,
} from "./ctrader-openapi-adapter.mjs";

const TYPES = Object.freeze({
  APPLICATION_AUTH_REQ: 2100,
  APPLICATION_AUTH_RES: 2101,
  ACCOUNT_AUTH_REQ: 2102,
  ACCOUNT_AUTH_RES: 2103,
  SYMBOLS_LIST_REQ: 2114,
  SYMBOLS_LIST_RES: 2115,
  SYMBOL_BY_ID_REQ: 2116,
  SYMBOL_BY_ID_RES: 2117,
  DEPTH_EVENT: 2155,
  DEPTH_SUBSCRIBE_REQ: 2156,
  DEPTH_SUBSCRIBE_RES: 2157,
  ACCOUNTS_BY_TOKEN_REQ: 2149,
  ACCOUNTS_BY_TOKEN_RES: 2150,
  HEARTBEAT_EVENT: 51,
  ERROR_RES: 50,
  OA_ERROR_RES: 2142,
});
const JSON_PORT = 5036;
const MAX_MESSAGE_BYTES = 256 * 1024;

function requiredString(value, label, max = 512) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(`Invalid ${label}`);
  }
  return value.trim();
}
function normalizeSymbol(value) {
  return String(value).replace(/[\\s/_-]/g, "").toUpperCase();
}
function responsePayload(message, expectedType) {
  if (message.payloadType === TYPES.ERROR_RES || message.payloadType === TYPES.OA_ERROR_RES) {
    throw new Error(`ctrader_api_error:${message.payload?.errorCode || "unknown"}`);
  }
  if (message.payloadType !== expectedType || !message.payload ||
      typeof message.payload !== "object" || Array.isArray(message.payload)) {
    throw new Error("ctrader_unexpected_response");
  }
  return message.payload;
}
export function createCtraderJsonWebSocketUrl(environment = "demo") {
  if (environment !== "demo" && environment !== "live") {
    throw new TypeError("cTrader environment must be demo or live");
  }
  const host = environment === "live" ? "live1.p.ctrader.com" : "demo1.p.ctrader.com";
  return `wss://${host}:${JSON_PORT}`;
}

/**
 * Read-only cTrader Open API transport.
 * The client intentionally exposes no order, position mutation, or trade methods.
 * The access token must be issued with SCOPE_VIEW ("accounts" permission).
 * JSON uses the official cTrader port 5036 and message envelope.
 */
export class CTraderReadOnlyDepthClient {
  constructor({
    environment = "demo",
    clientId,
    clientSecret,
    accessToken,
    accountId,
    symbol,
    WebSocketImpl = globalThis.WebSocket,
    onMarketData = () => {},
    requestTimeoutMs = 12_000,
    heartbeatIntervalMs = 10_000,
    now = () => Date.now(),
    messageId = () => crypto.randomUUID(),
  } = {}) {
    this.url = createCtraderJsonWebSocketUrl(environment);
    this.clientId = requiredString(clientId, "cTrader client id", 256);
    this.clientSecret = requiredString(clientSecret, "cTrader client secret", 512);
    this.accessToken = requiredString(accessToken, "cTrader read-only access token", 4096);
    this.accountId = requiredString(String(accountId ?? ""), "cTrader account id", 32);
    if (!/^[1-9][0-9]*$/.test(this.accountId)) throw new TypeError("Invalid cTrader account id");
    this.symbolName = requiredString(symbol, "cTrader symbol", 64);
    if (typeof WebSocketImpl !== "function") throw new TypeError("WebSocket implementation unavailable");
    if (typeof onMarketData !== "function") throw new TypeError("onMarketData must be a function");
    if (!Number.isSafeInteger(requestTimeoutMs) || requestTimeoutMs < 1000 || requestTimeoutMs > 60_000) {
      throw new TypeError("Invalid cTrader request timeout");
    }
    if (!Number.isSafeInteger(heartbeatIntervalMs) || heartbeatIntervalMs < 5000 || heartbeatIntervalMs > 30_000) {
      throw new TypeError("Invalid cTrader heartbeat interval");
    }
    this.WebSocketImpl = WebSocketImpl;
    this.onMarketData = onMarketData;
    this.requestTimeoutMs = requestTimeoutMs;
    this.heartbeatIntervalMs = heartbeatIntervalMs;
    this.now = now;
    this.messageId = messageId;
    this.socket = null;
    this.pending = new Map();
    this.heartbeat = null;
    this.closed = true;
    this.symbols = new Map();
    this.symbolId = null;
    this.depthBook = null;
    this.lastReceiveAtMs = null;
  }

  async start() {
    if (!this.closed || this.socket) throw new Error("ctrader_client_already_started");
    this.closed = false;
    const socket = new this.WebSocketImpl(this.url);
    this.socket = socket;
    socket.addEventListener("message", event => this.#onMessage(event.data));
    socket.addEventListener("close", () => this.#failAll(new Error("ctrader_socket_closed")));
    socket.addEventListener("error", () => this.#failAll(new Error("ctrader_socket_error")));
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("ctrader_socket_open_timeout")), this.requestTimeoutMs);
        socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
        socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("ctrader_socket_open_failed")); }, { once: true });
      });

      await this.#request(TYPES.APPLICATION_AUTH_REQ, {
        clientId: this.clientId,
        clientSecret: this.clientSecret,
      }, TYPES.APPLICATION_AUTH_RES);

      const accountList = await this.#request(TYPES.ACCOUNTS_BY_TOKEN_REQ, {
        accessToken: this.accessToken,
      }, TYPES.ACCOUNTS_BY_TOKEN_RES);
      if (accountList.permissionScope !== 0 && accountList.permissionScope !== "SCOPE_VIEW") {
        throw new Error("ctrader_token_is_not_read_only");
      }
      const accounts = Array.isArray(accountList.ctidTraderAccount) ? accountList.ctidTraderAccount : [];
      const grantedAccount = accounts.find(account =>
        String(account.ctidTraderAccountId) === this.accountId
      );
      if (!grantedAccount) throw new Error("ctrader_account_not_granted_to_token");
      // Fail closed unless the account type is a standard non-betting account.
      // This transport is read-only and must never be used for betting products.
      if (![0, 1].includes(Number(grantedAccount.accountType))) {
        throw new Error("ctrader_account_type_not_supported_or_unverified");
      }

      await this.#request(TYPES.ACCOUNT_AUTH_REQ, {
        ctidTraderAccountId: this.accountId,
        accessToken: this.accessToken,
      }, TYPES.ACCOUNT_AUTH_RES);

      const symbolResponse = await this.#request(TYPES.SYMBOLS_LIST_REQ, {
        ctidTraderAccountId: this.accountId,
        includeArchivedSymbols: false,
      }, TYPES.SYMBOLS_LIST_RES);
      const available = Array.isArray(symbolResponse.symbol) ? symbolResponse.symbol : [];
      const selected = available.find(item =>
        normalizeSymbol(item.symbolName ?? item.name) === normalizeSymbol(this.symbolName)
      );
      if (!selected || !/^[1-9][0-9]*$/.test(String(selected.symbolId))) {
        throw new Error("ctrader_symbol_not_found");
      }
      this.symbolId = String(selected.symbolId);
      const fullSymbolResponse = await this.#request(TYPES.SYMBOL_BY_ID_REQ, {
        ctidTraderAccountId: this.accountId,
        symbolId: [this.symbolId],
      }, TYPES.SYMBOL_BY_ID_RES);
      const fullSymbol = Array.isArray(fullSymbolResponse.symbol)
        ? fullSymbolResponse.symbol.find(item => String(item.symbolId) === this.symbolId)
        : null;
      const selectedName = String(fullSymbol?.symbolName ?? selected.symbolName ?? selected.name ?? "");
      const digits = Number(fullSymbol?.digits);
      if (!selectedName || !Number.isInteger(digits) || digits < 0 || digits > 12) {
        throw new Error("ctrader_symbol_precision_unavailable");
      }
      this.symbols.set(this.symbolId, { symbolName: selectedName, digits });

      await this.#request(TYPES.DEPTH_SUBSCRIBE_REQ, {
        ctidTraderAccountId: this.accountId,
        symbolId: this.symbolId,
      }, TYPES.DEPTH_SUBSCRIBE_RES);

      this.heartbeat = setInterval(() => {
        if (!this.closed && this.socket?.readyState === 1) {
          try { this.#send(TYPES.HEARTBEAT_EVENT, {}); }
          catch { this.#failAll(new Error("ctrader_heartbeat_send_failed")); }
        }
      }, this.heartbeatIntervalMs);
      return Object.freeze({ status: "subscribed", provider: "ctrader_open_api", symbol: selectedName, symbolId: this.symbolId, readOnly: true });
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  #send(payloadType, payload, clientMsgId = undefined) {
    if (this.closed || !this.socket || this.socket.readyState !== 1) {
      throw new Error("ctrader_socket_not_open");
    }
    const envelope = {
      ...(clientMsgId ? { clientMsgId } : {}),
      payloadType,
      payload,
    };
    const serialized = JSON.stringify(envelope);
    if (new TextEncoder().encode(serialized).byteLength > MAX_MESSAGE_BYTES) {
      throw new Error("ctrader_outbound_message_too_large");
    }
    this.socket.send(serialized);
  }

  #request(payloadType, payload, expectedType) {
    const id = this.messageId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("ctrader_request_timeout"));
      }, this.requestTimeoutMs);
      this.pending.set(id, {
        expectedType,
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); },
      });
      try { this.#send(payloadType, payload, id); }
      catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  #onMessage(data) {
    if (this.closed) return;
    let text;
    if (typeof data === "string") text = data;
    else if (data instanceof ArrayBuffer) text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    else if (ArrayBuffer.isView(data)) text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    else return this.#failAll(new Error("ctrader_invalid_frame_type"));
    if (new TextEncoder().encode(text).byteLength > MAX_MESSAGE_BYTES) {
      return this.#failAll(new Error("ctrader_inbound_message_too_large"));
    }
    let message;
    try { message = JSON.parse(text); }
    catch { return this.#failAll(new Error("ctrader_invalid_json_frame")); }
    if (!message || typeof message !== "object" || !Number.isSafeInteger(message.payloadType) ||
        !message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
      return this.#failAll(new Error("ctrader_invalid_message_envelope"));
    }
    this.lastReceiveAtMs = this.now();
    if (message.clientMsgId && this.pending.has(message.clientMsgId)) {
      const pending = this.pending.get(message.clientMsgId);
      this.pending.delete(message.clientMsgId);
      try { pending.resolve(responsePayload(message, pending.expectedType)); }
      catch (error) { pending.reject(error); }
      return;
    }
    if (message.payloadType === TYPES.DEPTH_EVENT) {
      try {
        const event = parseCtraderMarketDataMessage(text, {
          symbols: this.symbols,
          receivedAtMs: this.lastReceiveAtMs,
        });
        this.depthBook = applyCtraderDepthDelta(this.depthBook, event);
        this.onMarketData(Object.freeze({
          type: "depth",
          event,
          book: this.depthBook,
          integrity: Object.freeze({
            sequenceAvailable: false,
            sequenceGapCheck: "unavailable_from_provider",
            arrivalTimeMs: this.lastReceiveAtMs,
          }),
        }));
      } catch (error) {
        this.#failAll(error);
      }
    }
  }

  #failAll(error) {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  async close() {
    this.closed = true;
    if (this.heartbeat !== null) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.#failAll(new Error("ctrader_client_closed"));
    const socket = this.socket;
    this.socket = null;
    this.depthBook = null;
    this.symbols.clear();
    this.symbolId = null;
    if (socket && socket.readyState < 2) {
      try { socket.close(1000, "client_stopped"); }
      catch { /* closure is best-effort; caller still sees local OFF state */ }
    }
    return Object.freeze({ status: "off", upstreamClosedRequested: true });
  }
}

export { TYPES as CTRADER_OPEN_API_TYPES };
