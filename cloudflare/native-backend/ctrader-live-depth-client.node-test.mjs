import test from "node:test";
import assert from "node:assert/strict";
import {
  CTraderReadOnlyDepthClient,
  createCtraderJsonWebSocketUrl,
  CTRADER_OPEN_API_TYPES as TYPES,
} from "./ctrader-live-depth-client.mjs";

class FakeWebSocket {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.listeners = new Map();
    this.sent = [];
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      this.readyState = 1;
      this.emit("open", {});
    });
  }
  addEventListener(name, callback) {
    const list = this.listeners.get(name) ?? [];
    list.push(callback);
    this.listeners.set(name, list);
  }
  emit(name, event) {
    for (const callback of this.listeners.get(name) ?? []) callback(event);
  }
  send(raw) {
    this.sent.push(JSON.parse(raw));
    const request = JSON.parse(raw);
    const responses = new Map([
      [TYPES.APPLICATION_AUTH_REQ, [TYPES.APPLICATION_AUTH_RES, {}]],
      [TYPES.ACCOUNTS_BY_TOKEN_REQ, [TYPES.ACCOUNTS_BY_TOKEN_RES, {
        permissionScope: 0,
        ctidTraderAccount: [{ ctidTraderAccountId: "12345", accountType: 0 }],
      }]],
      [TYPES.ACCOUNT_AUTH_REQ, [TYPES.ACCOUNT_AUTH_RES, { ctidTraderAccountId: "12345" }]],
      [TYPES.SYMBOLS_LIST_REQ, [TYPES.SYMBOLS_LIST_RES, {
        symbol: [{ symbolId: "77", symbolName: "EUR/USD" }],
      }]],
      [TYPES.SYMBOL_BY_ID_REQ, [TYPES.SYMBOL_BY_ID_RES, {
        symbol: [{ symbolId: "77", symbolName: "EUR/USD", digits: 5, pipPosition: 4 }],
      }]],
      [TYPES.DEPTH_SUBSCRIBE_REQ, [TYPES.DEPTH_SUBSCRIBE_RES, { ctidTraderAccountId: "12345" }]],
    ]);
    const [payloadType, payload] = responses.get(request.payloadType) ?? [];
    if (payloadType) {
      queueMicrotask(() => this.emit("message", {
        data: JSON.stringify({ clientMsgId: request.clientMsgId, payloadType, payload }),
      }));
    }
    if (request.payloadType === TYPES.DEPTH_SUBSCRIBE_REQ) {
      queueMicrotask(() => this.emit("message", {
        data: JSON.stringify({
          payloadType: TYPES.DEPTH_EVENT,
          payload: {
            ctidTraderAccountId: "12345",
            symbolId: "77",
            newQuotes: [{ id: "9001", bid: "108765", size: "100" }],
          },
        }),
      }));
    }
  }
  close() {
    this.readyState = 3;
    this.emit("close", {});
  }
}

const credentials = {
  environment: "demo",
  clientId: "app-id",
  clientSecret: "app-secret",
  accessToken: "read-only-token",
  accountId: "12345",
  symbol: "EURUSD",
  WebSocketImpl: FakeWebSocket,
  requestTimeoutMs: 1000,
  heartbeatIntervalMs: 5000,
  messageId: (() => { let n = 0; return () => `request-${++n}`; })(),
};

test("uses the official cTrader JSON WebSocket port and environment hosts", () => {
  assert.equal(createCtraderJsonWebSocketUrl("demo"), "wss://demo1.p.ctrader.com:5036");
  assert.equal(createCtraderJsonWebSocketUrl("live"), "wss://live1.p.ctrader.com:5036");
  assert.throws(() => createCtraderJsonWebSocketUrl("paper"), /demo or live/);
});

test("connects, authorizes read-only account, discovers symbol and subscribes to real depth channel", async () => {
  FakeWebSocket.instances.length = 0;
  const marketData = [];
  const client = new CTraderReadOnlyDepthClient({
    ...credentials,
    onMarketData: value => marketData.push(value),
  });
  const status = await client.start();
  assert.deepEqual(status, {
    status: "subscribed",
    provider: "ctrader_open_api",
    symbol: "EUR/USD",
    symbolId: "77",
    readOnly: true,
  });
  const sent = FakeWebSocket.instances[0].sent;
  assert.deepEqual(sent.map(message => message.payloadType), [
    TYPES.APPLICATION_AUTH_REQ,
    TYPES.ACCOUNTS_BY_TOKEN_REQ,
    TYPES.ACCOUNT_AUTH_REQ,
    TYPES.SYMBOLS_LIST_REQ,
    TYPES.SYMBOL_BY_ID_REQ,
    TYPES.DEPTH_SUBSCRIBE_REQ,
  ]);
  assert.equal(sent[0].payload.clientSecret, "app-secret");
  assert.equal(sent[1].payload.accessToken, "read-only-token");
  assert.equal(sent[4].payload.symbolId, "77");
  assert.equal(marketData.length, 1);
  assert.equal(marketData[0].book.bids[0].price, "1.08765");
  assert.equal(marketData[0].book.snapshotComplete, false);
  assert.equal(marketData[0].integrity.sequenceGapCheck, "unavailable_from_provider");
  assert.deepEqual(await client.close(), { status: "off", upstreamClosedRequested: true });
});

test("rejects a token whose granted scope is not view-only", async () => {
  class TradeScopeSocket extends FakeWebSocket {
    send(raw) {
      const request = JSON.parse(raw);
      if (request.payloadType === TYPES.ACCOUNTS_BY_TOKEN_REQ) {
        this.sent.push(request);
        queueMicrotask(() => this.emit("message", {
          data: JSON.stringify({
            clientMsgId: request.clientMsgId,
            payloadType: TYPES.ACCOUNTS_BY_TOKEN_RES,
            payload: { permissionScope: 1, ctidTraderAccount: [{ ctidTraderAccountId: "12345", accountType: 0 }] },
          }),
        }));
        return;
      }
      super.send(raw);
    }
  }
  const client = new CTraderReadOnlyDepthClient({ ...credentials, WebSocketImpl: TradeScopeSocket });
  await assert.rejects(client.start(), /not_read_only/);
  assert.equal(client.socket, null);
});

test("rejects missing credentials and invalid account identifiers before opening a socket", () => {
  assert.throws(() => new CTraderReadOnlyDepthClient({ ...credentials, clientSecret: "" }), /client secret/);
  assert.throws(() => new CTraderReadOnlyDepthClient({ ...credentials, accountId: "0" }), /account id/);
});
