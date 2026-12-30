import test from "node:test";
import assert from "node:assert/strict";
import {
  CtraderOpenApiLiveAdapter,
  buildCtraderAuthorizationUrl,
  exchangeCtraderAuthorizationCode,
  refreshCtraderAccessToken,
  CTRADER_OPEN_API_TYPES as T,
} from "./ctrader-openapi-live.mjs";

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
    const request = JSON.parse(raw);
    this.sent.push(request);
    const responses = new Map([
      [T.APPLICATION_AUTH_REQ, [T.APPLICATION_AUTH_RES, {}]],
      [T.GET_ACCOUNT_LIST_REQ, [T.GET_ACCOUNT_LIST_RES, {
        permissionScope: "SCOPE_VIEW",
        ctidTraderAccount: [{ ctidTraderAccountId: "98765" }],
      }]],
      [T.ACCOUNT_AUTH_REQ, [T.ACCOUNT_AUTH_RES, { ctidTraderAccountId: "98765" }]],
      [T.SYMBOLS_LIST_REQ, [T.SYMBOLS_LIST_RES, {
        symbol: [{ symbolId: "17", symbolName: "EURUSD", digits: 5 }],
      }]],
      [T.SUBSCRIBE_SPOTS_REQ, [T.SUBSCRIBE_SPOTS_RES, { ctidTraderAccountId: "98765" }]],
      [T.SUBSCRIBE_DEPTH_REQ, [T.SUBSCRIBE_DEPTH_RES, { ctidTraderAccountId: "98765" }]],
      [T.UNSUBSCRIBE_SPOTS_REQ, [T.UNSUBSCRIBE_SPOTS_RES, { ctidTraderAccountId: "98765" }]],
      [T.UNSUBSCRIBE_DEPTH_REQ, [T.UNSUBSCRIBE_DEPTH_RES, { ctidTraderAccountId: "98765" }]],
    ]);
    const response = responses.get(request.payloadType);
    if (response) {
      queueMicrotask(() => this.emit("message", {
        data: JSON.stringify({
          clientMsgId: request.clientMsgId,
          payloadType: response[0],
          payload: response[1],
        }),
      }));
    }
  }
  close(code = 1000, reason = "") {
    this.readyState = 3;
    queueMicrotask(() => this.emit("close", { code, reason }));
  }
}

class AmbiguousSymbolWebSocket extends FakeWebSocket {
  send(raw) {
    const request = JSON.parse(raw);
    if (request.payloadType !== T.SYMBOLS_LIST_REQ) return super.send(raw);
    this.sent.push(request);
    queueMicrotask(() => this.emit("message", {
      data: JSON.stringify({
        clientMsgId: request.clientMsgId,
        payloadType: T.SYMBOLS_LIST_RES,
        payload: {
          symbol: [
            { symbolId: "17", symbolName: "EURUSD", digits: 5 },
            { symbolId: "18", symbolName: "EUR/USD", digits: 5 },
          ],
        },
      }),
    }));
  }
}

class LeadingZeroSymbolWebSocket extends FakeWebSocket {
  send(raw) {
    const request = JSON.parse(raw);
    if (request.payloadType !== T.SYMBOLS_LIST_REQ) return super.send(raw);
    this.sent.push(request);
    queueMicrotask(() => this.emit("message", {
      data: JSON.stringify({
        clientMsgId: request.clientMsgId,
        payloadType: T.SYMBOLS_LIST_RES,
        payload: {
          symbol: [{ symbolId: "00017", symbolName: "EURUSD", digits: 5 }],
        },
      }),
    }));
  }
}

const env = {
  CTRADER_CLIENT_ID: "test-client",
  CTRADER_CLIENT_SECRET: "test-secret",
  CTRADER_ACCESS_TOKEN: "view-only-token",
  CTRADER_ACCOUNT_ID: "98765",
  CTRADER_SYMBOL: "EURUSD",
};

test("connects to live cTrader JSON WebSocket using only view-only account permission", async () => {
  FakeWebSocket.instances = [];
  const events = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, onEvent: event => events.push(event),
  });
  const health = await adapter.start();
  assert.equal(health.status, "live");
  assert.equal(health.readOnly, true);
  assert.equal(health.connected, true);
  assert.equal(health.marketDataReady, false, "subscription ACK is not proof that provider market-data events arrived");
  assert.equal(health.marketDataReadiness, "waiting_for_provider_events");
  assert.equal(health.spotQuoteReceived, false);
  assert.equal(health.depthDeltaReceived, false);
  assert.equal(health.symbolId, "17");
  assert.equal(FakeWebSocket.instances[0].url, "wss://live.ctraderapi.com:5036/");
  assert.deepEqual(FakeWebSocket.instances[0].sent.map(x => x.payloadType), [
    T.APPLICATION_AUTH_REQ,
    T.GET_ACCOUNT_LIST_REQ,
    T.ACCOUNT_AUTH_REQ,
    T.SYMBOLS_LIST_REQ,
    T.SUBSCRIBE_SPOTS_REQ,
    T.SUBSCRIBE_DEPTH_REQ,
  ]);
  const requestIds = FakeWebSocket.instances[0].sent.map(message => message.clientMsgId);
  assert.equal(requestIds.every(id => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)), true);
  assert.equal(new Set(requestIds).size, requestIds.length, "every provider request needs a unique cryptographic correlation ID");
  assert.equal(typeof adapter.newOrder, "undefined");
});

test("fails closed when broker symbols collide after punctuation normalization", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: AmbiguousSymbolWebSocket });
  await assert.rejects(() => adapter.start(), /ctrader_symbol_ambiguous:EURUSD/);
  const socket = FakeWebSocket.instances.at(-1);
  assert.equal(socket.readyState, 3, "ambiguous mapping must close the authenticated provider socket");
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.health().status, "error");
  assert.equal(socket.sent.some(message => message.payloadType === T.SUBSCRIBE_SPOTS_REQ), false);
  assert.equal(socket.sent.some(message => message.payloadType === T.SUBSCRIBE_DEPTH_REQ), false);
});

test("canonicalizes broker symbol IDs before building the event lookup and subscriptions", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: LeadingZeroSymbolWebSocket });
  const health = await adapter.start();
  assert.equal(health.symbolId, "17");
  const socket = FakeWebSocket.instances.at(-1);
  const spotSubscription = socket.sent.find(message => message.payloadType === T.SUBSCRIBE_SPOTS_REQ);
  const depthSubscription = socket.sent.find(message => message.payloadType === T.SUBSCRIBE_DEPTH_REQ);
  assert.deepEqual(spotSubscription.payload.symbolId, ["17"]);
  assert.deepEqual(depthSubscription.payload.symbolId, ["17"]);
  assert.equal(adapter.symbols.has("17"), true);
  assert.equal(adapter.symbols.has("00017"), false);
  await adapter.stop();
});

test("normalizes real-format spot and depth events without fabricating provider sequence IDs", async () => {
  const events = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, onEvent: event => events.push(event),
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  socket.emit("message", { data: JSON.stringify({
    payloadType: T.SPOT_EVENT,
    payload: {
      ctidTraderAccountId: "98765", symbolId: "17",
      bid: "108765", ask: "108779", timestamp: "1760000000000",
    },
  }) });
  socket.emit("message", { data: JSON.stringify({
    payloadType: T.DEPTH_EVENT,
    payload: {
      ctidTraderAccountId: "98765", symbolId: "17",
      newQuotes: [
        { id: "1001", bid: "108765", size: "250" },
        { id: "1002", ask: "108779", size: "125" },
      ],
      deletedQuotes: [],
    },
  }) });
  assert.equal(events.length, 2);
  assert.equal(events[0].type, "spot_quote");
  assert.equal(events[0].bid, "1.08765");
  assert.equal(events[1].type, "depth_delta");
  assert.equal(events[1].depth.snapshotComplete, false);
  assert.equal(events[1].depth.sequenceAvailable, false);
  assert.equal(events[1].depth.integrity, "provider_sequence_unavailable");
  assert.equal(events[1].depth.bids.length, 1);
  assert.equal(events[1].depth.asks.length, 1);
  const liveHealth = adapter.health();
  assert.equal(liveHealth.marketDataReady, true);
  assert.equal(liveHealth.marketDataReadiness, "spot_and_depth_observed");
  assert.equal(liveHealth.receivedSpotEvents, 1);
  assert.equal(liveHealth.receivedDepthEvents, 1);
  assert.equal(liveHealth.depthSnapshotComplete, false, "cTrader depth deltas do not prove a complete book snapshot");
  await adapter.stop();
  assert.equal(adapter.health().marketDataReady, false);
  assert.equal(adapter.health().marketDataReadiness, "not_connected");
});

test("cTrader rejects a crossed local depth book before publishing it", async () => {
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket });
  await adapter.start();
  const receivedAtMs = Date.now();

  assert.equal(adapter.applyDepthDelta({
    type: "depth_delta",
    receivedAtMs,
    newQuotes: [
      { id: "bid-1", side: "bid", price: "1.1001", size: "2" },
      { id: "ask-1", side: "ask", price: "1.1002", size: "3" },
    ],
    deletedQuotes: [],
  }), true);
  assert.equal(adapter.depthSnapshot().bids[0][0], "1.1001");
  assert.equal(adapter.depthSnapshot().asks[0][0], "1.1002");

  assert.equal(adapter.applyDepthDelta({
    type: "depth_delta",
    receivedAtMs: receivedAtMs + 1,
    newQuotes: [{ id: "ask-2", side: "ask", price: "1.1000", size: "1" }],
    deletedQuotes: [],
  }), false);
  assert.equal(adapter.health().depthIntegrity, "resync_required");
  assert.equal(adapter.health().lastError, "ctrader_depth_crossed_book");
  assert.equal(adapter.depthQuotes.size, 0, "invalid crossed depth must not remain visible");
  await adapter.stop();
});

test("cTrader deleting the last depth quote does not leave an empty book marked usable", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  socket.emit("message", { data: JSON.stringify({
    payloadType: T.SPOT_EVENT,
    payload: { ctidTraderAccountId: "98765", symbolId: "17", bid: "108765" },
  }) });
  socket.emit("message", { data: JSON.stringify({
    payloadType: T.DEPTH_EVENT,
    payload: {
      ctidTraderAccountId: "98765", symbolId: "17",
      newQuotes: [{ id: "200", bid: "108765", size: "100" }],
      deletedQuotes: [],
    },
  }) });
  socket.emit("message", { data: JSON.stringify({
    payloadType: T.DEPTH_EVENT,
    payload: {
      ctidTraderAccountId: "98765", symbolId: "17",
      newQuotes: [],
      deletedQuotes: ["200"],
    },
  }) });
  const health = adapter.health();
  assert.equal(health.receivedDepthEvents, 2, "raw provider frame count remains observable");
  assert.equal(health.depthQuoteCount, 0);
  assert.equal(health.depthDeltaReceived, false);
  assert.equal(health.depthBookUsable, false);
  assert.equal(health.marketDataReady, false);
  assert.equal(health.marketDataReadiness, "waiting_for_depth_delta");
  await adapter.stop();
});

test("cTrader readiness reports spot-only and depth-only coverage and resets per session", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket });
  await adapter.start();
  const firstSocket = FakeWebSocket.instances.at(-1);
  firstSocket.emit("message", { data: JSON.stringify({
    payloadType: T.SPOT_EVENT,
    payload: { ctidTraderAccountId: "98765", symbolId: "17", bid: "108765" },
  }) });
  assert.equal(adapter.health().marketDataReadiness, "waiting_for_depth_delta");
  assert.equal(adapter.health().marketDataReady, false);
  await adapter.stop();

  await adapter.start();
  const secondSocket = FakeWebSocket.instances.at(-1);
  assert.equal(adapter.health().receivedSpotEvents, 0);
  assert.equal(adapter.health().receivedDepthEvents, 0);
  secondSocket.emit("message", { data: JSON.stringify({
    payloadType: T.DEPTH_EVENT,
    payload: {
      ctidTraderAccountId: "98765", symbolId: "17",
      newQuotes: [{ id: "201", bid: "108765", size: "100" }],
      deletedQuotes: [],
    },
  }) });
  assert.equal(adapter.health().marketDataReadiness, "waiting_for_spot_quote");
  assert.equal(adapter.health().marketDataReady, false);
  await adapter.stop();
});

test("wall-clock regression does not invalidate ordered cTrader depth events", async () => {
  FakeWebSocket.instances = [];
  let receiveTime = 2_000;
  let monotonicTime = 10;
  const events = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket, onEvent: event => events.push(event), now: () => receiveTime, monotonicNow: () => monotonicTime++ });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  const depthFrame = { payloadType: T.DEPTH_EVENT, payload: { ctidTraderAccountId: "98765", symbolId: "17", newQuotes: [{ id: "1001", bid: "108765", size: "250" }], deletedQuotes: [] } };
  socket.emit("message", { data: JSON.stringify(depthFrame) });
  assert.equal(events.length, 1);
  assert.equal("receivedAtMonotonicMs" in events[0], false, "internal monotonic clock must not leak into the public event contract");
  assert.equal(adapter.health().depthLastEventAtMs, 2_000);
  receiveTime = 1_999;
  socket.emit("message", { data: JSON.stringify({ ...depthFrame, payload: { ...depthFrame.payload, newQuotes: [{ id: "1002", ask: "108779", size: "125" }] } }) });
  assert.equal(events.length, 2, "wall-clock correction must not discard the next ordered WebSocket frame");
  assert.equal(adapter.health().connected, true);
  assert.equal(adapter.health().depthQuoteCount, 2);
  assert.equal(adapter.health().depthLastEventAtMs, 1_999);
  assert.equal(adapter.health().depthIntegrity, "provider_sequence_unavailable");
  assert.equal(adapter.health().depthBookUsable, true);
  await adapter.stop();
});

test("invalid monotonic receive order invalidates cTrader depth without claiming provider sequence", async () => {
  FakeWebSocket.instances = [];
  const monotonicValues = [10, 9];
  const events = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket, onEvent: event => events.push(event), monotonicNow: () => monotonicValues.shift() });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  const frame = { payloadType: T.DEPTH_EVENT, payload: { ctidTraderAccountId: "98765", symbolId: "17", newQuotes: [{ id: "2001", bid: "108765", size: "250" }], deletedQuotes: [] } };
  socket.emit("message", { data: JSON.stringify(frame) });
  socket.emit("message", { data: JSON.stringify({ ...frame, payload: { ...frame.payload, newQuotes: [{ id: "2002", ask: "108779", size: "125" }] } }) });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(events.length, 1);
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.health().depthQuoteCount, 0);
  assert.equal(adapter.health().depthIntegrity, "resync_required");
  assert.equal(adapter.health().lastError, "ctrader_monotonic_receive_time_moved_backwards");
  assert.equal(adapter.health().depthBookUsable, false);
  assert.equal(adapter.health().marketDataReady, false);
  assert.equal(adapter.health().marketDataReadiness, "depth_resync_required");
});

test("duplicate quote IDs in one cTrader depth frame invalidate the local book", async () => {
  FakeWebSocket.instances = [];
  const events = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, onEvent: event => events.push(event),
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  socket.emit("message", { data: JSON.stringify({
    payloadType: T.DEPTH_EVENT,
    payload: {
      ctidTraderAccountId: "98765",
      symbolId: "17",
      newQuotes: [
        { id: "3001", bid: "108765", size: "250" },
        { id: "3001", ask: "108779", size: "125" },
      ],
      deletedQuotes: [],
    },
  }) });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(events.length, 0, "ambiguous duplicate quote IDs must not publish a depth snapshot");
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.health().depthQuoteCount, 0);
  assert.equal(adapter.health().depthIntegrity, "resync_required");
  assert.equal(adapter.health().lastError, "ctrader_depth_duplicate_quote_id");
  assert.equal(adapter.health().depthBookUsable, false);
  assert.equal(adapter.health().marketDataReady, false);
});

test("stopping cTrader live feed unsubscribes spot and depth before closing the socket", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  const stopped = await adapter.stop();
  const sentTypes = socket.sent.map(message => message.payloadType);
  assert.deepEqual(sentTypes.slice(-2), [
    T.UNSUBSCRIBE_SPOTS_REQ,
    T.UNSUBSCRIBE_DEPTH_REQ,
  ]);
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.unsubscribeConfirmed, true);
  assert.equal(stopped.transportCloseConfirmed, true);
  assert.equal(socket.readyState, 3);
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.health().status, "stopped");
  assert.equal(adapter.health().depthQuoteCount, 0);
  assert.equal(adapter.heartbeatTimer, null);
});

test("closes the upstream socket after a post-open transport error", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, closeConfirmTimeoutMs: 50,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  socket.emit("error", {});
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(socket.readyState, 3);
  assert.equal(adapter.socket, null);
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.health().status, "disconnected");
  assert.equal(adapter.heartbeatTimer, null);
});

test("cleans heartbeat and active depth state after an unsolicited provider socket close", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, heartbeatIntervalMs: 5, closeConfirmTimeoutMs: 50,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  adapter.applyDepthDelta({
    type: "depth_delta", receivedAtMs: Date.now(),
    newQuotes: [{ id: "701", side: "bid", price: "1.08", size: "2" }],
    deletedQuotes: [],
  });
  assert.equal(adapter.health().depthQuoteCount, 1);
  socket.close(1006, "provider_disconnect");
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(adapter.socket, null);
  assert.equal(adapter.activeSymbolId, null);
  assert.equal(adapter.heartbeatTimer, null);
  assert.equal(adapter.health().depthQuoteCount, 0);
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.health().status, "disconnected");
});

test("fails closed when cTrader deletes a quote absent from the observed local book", async () => {
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket });
  await adapter.start();
  const receivedAtMs = Date.now();
  assert.equal(adapter.applyDepthDelta({
    type: "depth_delta", receivedAtMs, newQuotes: [], deletedQuotes: ["999999"],
  }), false);
  assert.equal(adapter.health().depthIntegrity, "resync_required");
  assert.equal(adapter.health().lastError, "ctrader_depth_delete_for_unknown_quote");
  await adapter.stop();
});

test("does not report OFF when the upstream WebSocket never confirms closure", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, closeConfirmTimeoutMs: 5,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  socket.close = () => { socket.readyState = 2; };
  const stopped = await adapter.stop();
  assert.equal(stopped.stopped, false);
  assert.equal(stopped.transportCloseConfirmed, false);
  assert.equal(adapter.health().status, "stop_unconfirmed");
  await assert.rejects(() => adapter.start(), /previous_socket_close_unconfirmed/);
});

test("rejects a cTrader token that is not explicitly view-only", async () => {
  class TradingScopeSocket extends FakeWebSocket {
    send(raw) {
      const request = JSON.parse(raw);
      if (request.payloadType === T.GET_ACCOUNT_LIST_REQ) {
        this.sent.push(request);
        queueMicrotask(() => this.emit("message", { data: JSON.stringify({
          clientMsgId: request.clientMsgId,
          payloadType: T.GET_ACCOUNT_LIST_RES,
          payload: { permissionScope: "SCOPE_TRADE", ctidTraderAccount: [{ ctidTraderAccountId: "98765" }] },
        }) }));
        return;
      }
      super.send(raw);
    }
  }
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: TradingScopeSocket });
  await assert.rejects(adapter.start(), /view_only/);
});

test("builds OAuth authorization with accounts-only scope", () => {
  const url = new URL(buildCtraderAuthorizationUrl({
    clientId: "client", redirectUri: "https://example.test/callback", state: "opaque-state",
  }));
  assert.equal(url.searchParams.get("scope"), "accounts");
  assert.equal(url.searchParams.get("product"), "web");
  assert.equal(url.searchParams.get("state"), "opaque-state");
});

test("exchanges an OAuth code without exposing credentials in application output", async () => {
  let requested;
  const tokens = await exchangeCtraderAuthorizationCode({
    clientId: "client", clientSecret: "secret", redirectUri: "https://example.test/callback",
    code: "one-time-code",
    fetchImpl: async (url, init) => {
      requested = { url: String(url), init };
      return new Response(JSON.stringify({
        accessToken: "access", refreshToken: "refresh", expiresIn: 3600, tokenType: "bearer",
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(tokens.accessToken, "access");
  assert.equal(tokens.refreshToken, "refresh");
  assert.equal(new URL(requested.url).searchParams.get("grant_type"), "authorization_code");
  assert.equal(requested.init.redirect, "error");
});


test("refreshes cTrader OAuth tokens and returns the rotated refresh token", async () => {
  let requested;
  const tokens = await refreshCtraderAccessToken({
    clientId: "client",
    clientSecret: "secret",
    refreshToken: "old-refresh",
    fetchImpl: async (url, init) => {
      requested = { url: String(url), init };
      return new Response(JSON.stringify({
        accessToken: "new-access",
        refreshToken: "new-refresh",
        expiresIn: 2628000,
        tokenType: "bearer",
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  const url = new URL(requested.url);
  assert.equal(requested.init.method, "POST");
  assert.equal(requested.init.headers?.["content-type"], "application/json",
    "cTrader OAuth refresh requires the documented JSON content type");
  assert.equal(requested.init.redirect, "error");
  assert.equal(url.searchParams.get("grant_type"), "refresh_token");
  assert.equal(url.searchParams.get("refresh_token"), "old-refresh");
  assert.equal(tokens.accessToken, "new-access");
  assert.equal(tokens.refreshToken, "new-refresh");
  assert.equal(tokens.expiresIn, 2628000);
});

test("cTrader OAuth token exchange rejects whitespace-only credentials and trims token boundaries", async () => {
  await assert.rejects(exchangeCtraderAuthorizationCode({
    clientId: "client", clientSecret: "secret", redirectUri: "https://example.test/callback",
    code: "one-time-code",
    fetchImpl: async () => new Response(JSON.stringify({
      accessToken: "   ", refreshToken: "refresh", expiresIn: 3600,
    }), { status: 200 }),
  }), /ctrader_token_exchange_invalid_response/);
  const tokens = await exchangeCtraderAuthorizationCode({
    clientId: "client", clientSecret: "secret", redirectUri: "https://example.test/callback",
    code: "one-time-code",
    fetchImpl: async () => new Response(JSON.stringify({
      accessToken: " access ", refreshToken: " refresh ", expiresIn: 3600,
    }), { status: 200 }),
  });
  assert.deepEqual([tokens.accessToken, tokens.refreshToken], ["access", "refresh"]);
});

test("cTrader OAuth refresh rejects whitespace-only rotated tokens", async () => {
  await assert.rejects(refreshCtraderAccessToken({
    clientId: "client", clientSecret: "secret", refreshToken: "old-refresh",
    fetchImpl: async () => new Response(JSON.stringify({
      accessToken: "new-access", refreshToken: "   ", expiresIn: 3600, tokenType: "bearer",
    }), { status: 200 }),
  }), /ctrader_token_refresh_invalid_response/);
});

test("cTrader OAuth refresh rejects expiry values that cannot form a safe absolute timestamp", async () => {
  await assert.rejects(refreshCtraderAccessToken({
    clientId: "client", clientSecret: "secret", refreshToken: "old-refresh",
    fetchImpl: async () => new Response(JSON.stringify({
      accessToken: "new-access",
      refreshToken: "new-refresh",
      expiresIn: Number.MAX_SAFE_INTEGER,
      tokenType: "bearer",
    }), { status: 200 }),
  }), /ctrader_token_refresh_invalid_response/);
});

test("sends protocol heartbeat on an idle live connection and stops its timer", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, heartbeatIntervalMs: 5,
  });
  await adapter.start();
  await new Promise(resolve => setTimeout(resolve, 25));
  const sent = FakeWebSocket.instances.at(-1).sent;
  assert.ok(sent.some(message => message.payloadType === T.HEARTBEAT_EVENT));
  await adapter.stop();
  assert.equal(adapter.heartbeatTimer, null);
});

test("does not let an unknown response correlation ID settle another pending request", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket, timeoutMs: 1000 });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  const pending = adapter.request(9999, T.SYMBOLS_LIST_RES, {});
  const request = socket.sent.at(-1);

  socket.emit("message", { data: JSON.stringify({
    clientMsgId: "stale-or-foreign-request-id",
    payloadType: T.SYMBOLS_LIST_RES,
    payload: { symbol: [{ symbolId: "999", symbolName: "WRONG", digits: 2 }] },
  }) });
  assert.equal(adapter.pending.size, 1, "unknown correlation IDs must not consume pending requests");

  socket.emit("message", { data: JSON.stringify({
    clientMsgId: request.clientMsgId,
    payloadType: T.SYMBOLS_LIST_RES,
    payload: { symbol: [{ symbolId: "17", symbolName: "EURUSD", digits: 5 }] },
  }) });
  const response = await pending;
  assert.equal(response.symbol[0].symbolId, "17");
  assert.equal(adapter.pending.size, 0);
  await adapter.stop();
});

test("accepts an uncorrelated response only when exactly one request matches its type", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket, timeoutMs: 1000 });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  const pending = adapter.request(9997, T.SYMBOLS_LIST_RES, {});

  socket.emit("message", { data: JSON.stringify({
    payloadType: T.SYMBOLS_LIST_RES,
    payload: { symbol: [{ symbolId: "17", symbolName: "EURUSD", digits: 5 }] },
  }) });

  const response = await pending;
  assert.equal(response.symbol[0].symbolId, "17");
  assert.equal(adapter.pending.size, 0);
  await adapter.stop();
});

test("does not guess between concurrent requests when a response omits its correlation ID", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket, timeoutMs: 1000 });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  const first = adapter.request(9998, T.SYMBOLS_LIST_RES, {});
  const firstRequest = socket.sent.at(-1);
  const second = adapter.request(9998, T.SYMBOLS_LIST_RES, {});
  const secondRequest = socket.sent.at(-1);

  socket.emit("message", { data: JSON.stringify({
    payloadType: T.SYMBOLS_LIST_RES,
    payload: { symbol: [{ symbolId: "999", symbolName: "AMBIGUOUS", digits: 2 }] },
  }) });
  assert.equal(adapter.pending.size, 2, "an uncorrelated response must not consume either ambiguous request");

  socket.emit("message", { data: JSON.stringify({
    clientMsgId: firstRequest.clientMsgId,
    payloadType: T.SYMBOLS_LIST_RES,
    payload: { symbol: [{ symbolId: "17", symbolName: "EURUSD", digits: 5 }] },
  }) });
  socket.emit("message", { data: JSON.stringify({
    clientMsgId: secondRequest.clientMsgId,
    payloadType: T.SYMBOLS_LIST_RES,
    payload: { symbol: [{ symbolId: "18", symbolName: "GBPUSD", digits: 5 }] },
  }) });

  const [firstResponse, secondResponse] = await Promise.all([first, second]);
  assert.equal(firstResponse.symbol[0].symbolId, "17");
  assert.equal(secondResponse.symbol[0].symbolId, "18");
  assert.equal(adapter.pending.size, 0);
  await adapter.stop();
});

test("rejects a pending request immediately on ProtoErrorRes", async () => {
  class ProtocolErrorSocket extends FakeWebSocket {
    send(raw) {
      const request = JSON.parse(raw);
      if (request.payloadType === T.APPLICATION_AUTH_REQ) {
        this.sent.push(request);
        queueMicrotask(() => this.emit("message", { data: JSON.stringify({
          clientMsgId: request.clientMsgId,
          payloadType: T.PROTO_ERROR_RES,
          payload: { errorCode: "INVALID_REQUEST", description: "invalid app credentials" },
        }) }));
        return;
      }
      super.send(raw);
    }
  }
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: ProtocolErrorSocket, timeoutMs: 1000,
  });
  await assert.rejects(adapter.start(), /ctrader_protocol_error:INVALID_REQUEST/);
  assert.equal(adapter.pending.size, 0);
});

test("does not publish an invalid depth book after the local quote cap is exceeded", () => {
  const events = [];
  const statuses = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket,
    onEvent: event => events.push(event),
    onStatus: status => statuses.push(status),
  });
  adapter.accountId = "98765";
  adapter.activeSymbolId = "17";
  adapter.symbols = new Map([["17", { symbolName: "EURUSD", digits: 5 }]]);
  for (let index = 1; index <= 20_000; index += 1) {
    adapter.depthQuotes.set(String(index), { id: String(index), side: "bid", price: "1.0", size: "1" });
  }
  adapter.handleFrame(JSON.stringify({
    payloadType: T.DEPTH_EVENT,
    payload: {
      ctidTraderAccountId: "98765", symbolId: "17",
      newQuotes: [{ id: "20001", bid: "108765", size: "250" }],
      deletedQuotes: [],
    },
  }));
  assert.equal(adapter.status, "resync_required");
  assert.equal(adapter.depthQuotes.size, 0);
  assert.equal(events.length, 0);
  assert.equal(statuses.at(-1).status, "resync_required");

  adapter.handleFrame(JSON.stringify({
    payloadType: T.DEPTH_EVENT,
    payload: {
      ctidTraderAccountId: "98765", symbolId: "17",
      newQuotes: [{ id: "20002", ask: "108779", size: "125" }],
      deletedQuotes: [],
    },
  }));
  assert.equal(events.length, 0, "later deltas must not rebuild an untrusted partial book");
});

test("rejects array payloads as malformed cTrader protocol envelopes", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, closeConfirmTimeoutMs: 50,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  socket.emit("message", { data: JSON.stringify({ payloadType: 9999, payload: [] }) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(adapter.health().connected, false);
  assert.match(adapter.health().lastError, /invalid_ctrader_message_envelope/);
});

test("rejects oversized and invalid UTF-8 cTrader frames before JSON parsing", async () => {
  const statuses = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, onStatus: status => statuses.push(status),
  });
  adapter.handleFrame(" ".repeat(256 * 1024 + 1));
  assert.ok(statuses.some(status =>
    status.status === "protocol_error" && /frame_too_large/.test(status.detail)
  ));
  await new Promise(resolve => setImmediate(resolve));
  adapter.handleFrame(new Uint8Array([0xff, 0xfe]));
  assert.ok(statuses.some(status =>
    status.status === "protocol_error" && /encoded data|utf-8/i.test(status.detail)
  ));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(adapter.health().status, "disconnected");
  assert.equal(adapter.health().connected, false);
});

test("observer callback exceptions cannot interrupt live cTrader lifecycle or transport", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env,
    WebSocketImpl: FakeWebSocket,
    onStatus: () => { throw new Error("observer failure"); },
    onEvent: () => { throw new Error("consumer failure"); },
  });
  const started = await adapter.start();
  assert.equal(started.status, "live");
  const socket = FakeWebSocket.instances.at(-1);
  socket.emit("message", { data: JSON.stringify({
    payloadType: T.SPOT_EVENT,
    payload: { ctidTraderAccountId: "98765", symbolId: "17", bid: "108765", ask: "108779" },
  }) });
  assert.equal(adapter.health().connected, true);
  assert.equal(adapter.health().lastError, "ctrader_event_consumer_callback_failed");
  const stopped = await adapter.stop();
  assert.equal(stopped.stopped, true);
});

test("cTrader OFF bounds unsubscribe acknowledgement wait before closing the upstream socket", async () => {
  class NoUnsubscribeAckSocket extends FakeWebSocket {
    send(raw) {
      const request = JSON.parse(raw);
      if (request.payloadType === T.UNSUBSCRIBE_SPOTS_REQ ||
          request.payloadType === T.UNSUBSCRIBE_DEPTH_REQ) {
        this.sent.push(request);
        return;
      }
      super.send(raw);
    }
  }
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: NoUnsubscribeAckSocket, timeoutMs: 2_000, closeConfirmTimeoutMs: 30,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  const startedAt = Date.now();
  const stopped = await adapter.stop();
  const elapsed = Date.now() - startedAt;
  assert.equal(stopped.transportCloseConfirmed, true);
  assert.equal(stopped.unsubscribeConfirmed, false);
  assert.equal(stopped.stopped, true);
  assert.equal(socket.readyState, 3);
  assert.ok(elapsed < 500, "OFF must not wait for the full provider request timeout");
});

test("cTrader health separates previously observed market data from fresh spot and depth events", () => {
  let now = 20_000;
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, now: () => now, marketDataFreshnessMs: 1_000,
  });
  adapter.socket = { readyState: 1 };
  adapter.receivedSpotEvents = 1;
  adapter.receivedDepthEvents = 1;
  // Model an actually populated local book; a raw frame counter alone is not readiness.
  adapter.depthQuotes.set("200", { id: "200", bid: "108765", size: "100" });
  adapter.lastEventAtMs = 19_900;
  adapter.lastSpotEventAtMs = 19_900;
  adapter.lastDepthEventAtMs = 19_800;

  const fresh = adapter.health();
  assert.equal(fresh.marketDataReady, true);
  assert.equal(fresh.marketDataFresh, true);
  assert.equal(fresh.marketDataReadiness, "spot_and_depth_observed");
  assert.equal(fresh.lastSpotEventAgeMs, 100);
  assert.equal(fresh.lastDepthEventAgeMs, 200);

  now = 21_001;
  const stale = adapter.health();
  assert.equal(stale.marketDataReady, true, "historical provider events remain distinguishable from current freshness");
  assert.equal(stale.marketDataFresh, false);
  assert.equal(stale.marketDataReadiness, "provider_data_stale");
  assert.equal(stale.lastSpotEventAgeMs, 1_101);
  assert.equal(stale.lastDepthEventAgeMs, 1_201);
});

test("cTrader market-data freshness window rejects invalid configuration", () => {
  assert.throws(() => new CtraderOpenApiLiveAdapter({ env, marketDataFreshnessMs: 0 }), /freshness_window_invalid/);
  assert.throws(() => new CtraderOpenApiLiveAdapter({ env, marketDataFreshnessMs: 300_001 }), /freshness_window_invalid/);
});

test("cTrader health reports receive-time age without inventing sequence data", async () => {
  let now = 10_000;
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket, now: () => now });
  assert.equal(adapter.health().lastEventAgeMs, null);
  adapter.lastEventAtMs = 9_250;
  now = 10_000;
  const health = adapter.health();
  assert.equal(health.lastEventAgeMs, 750);
  assert.equal(health.lastEventAtMs, 9_250);
  assert.equal(health.depthSequenceAvailable, false);
});


test("cTrader account disconnect waits for transport close confirmation before reporting disconnected", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, closeConfirmTimeoutMs: 100,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  socket.close = () => {
    socket.readyState = 2;
    setTimeout(() => {
      socket.readyState = 3;
      socket.emit("close", { code: 1011, reason: "account_disconnected" });
    }, 20);
  };
  socket.emit("message", { data: JSON.stringify({
    payloadType: T.ACCOUNT_DISCONNECT_EVENT,
    payload: { ctidTraderAccountId: "98765" },
  }) });
  assert.equal(adapter.health().status, "disconnecting");
  await assert.rejects(() => adapter.start(), /previous_socket_close_pending/);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(adapter.health().status, "disconnected");
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.socket, null);
});

test("cTrader account disconnect remains stop_unconfirmed when transport close is not acknowledged", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, closeConfirmTimeoutMs: 5,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  socket.close = () => { socket.readyState = 2; };
  socket.emit("message", { data: JSON.stringify({
    payloadType: T.ACCOUNT_DISCONNECT_EVENT,
    payload: { ctidTraderAccountId: "98765" },
  }) });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(adapter.health().status, "stop_unconfirmed");
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.socket, socket);
  await assert.rejects(() => adapter.start(), /previous_socket_close_unconfirmed/);
});


test("cTrader heartbeat send failure confirms transport closure before reporting disconnected", async () => {
  class HeartbeatSendFailureSocket extends FakeWebSocket {
    send(raw) {
      const message = JSON.parse(raw);
      if (message.payloadType === T.HEARTBEAT_EVENT) {
        throw new Error("heartbeat transport write failed");
      }
      super.send(raw);
    }
  }
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: HeartbeatSendFailureSocket, heartbeatIntervalMs: 5,
    closeConfirmTimeoutMs: 50,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(socket.readyState, 3);
  assert.equal(adapter.health().status, "disconnected");
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.socket, null);
  assert.match(adapter.health().lastError, /heartbeat transport write failed/);
});

test("malformed cTrader provider frames close the upstream and fail pending requests closed", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, closeConfirmTimeoutMs: 50,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  const pending = adapter.request(9998, T.SYMBOLS_LIST_RES, {});
  socket.emit("message", { data: "{invalid-json" });
  await assert.rejects(pending, /ctrader_socket_closed/);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.health().status, "disconnected");
  assert.equal(adapter.socket, null);
});


test("cTrader live adapter rejects account IDs outside the positive signed 64-bit provider range", () => {
  const missing = new CtraderOpenApiLiveAdapter({
    env: { ...env, CTRADER_ACCOUNT_ID: "" },
    WebSocketImpl: FakeWebSocket,
  });
  assert.throws(() => missing.config("EURUSD"), /missing_ctrader_account_id/);
  for (const accountId of ["0", "-1", "1.5", "abc", "9223372036854775808", "9999999999999999999"]) {
    const adapter = new CtraderOpenApiLiveAdapter({
      env: { ...env, CTRADER_ACCOUNT_ID: accountId },
      WebSocketImpl: FakeWebSocket,
    });
    assert.throws(() => adapter.config("EURUSD"), /invalid_ctrader_account_id/);
  }
  const maximum = new CtraderOpenApiLiveAdapter({
    env: { ...env, CTRADER_ACCOUNT_ID: "9223372036854775807" },
    WebSocketImpl: FakeWebSocket,
  });
  assert.equal(maximum.config("EURUSD").accountId, "9223372036854775807");
});


test("cTrader live adapter accepts only official JSON WebSocket endpoints", () => {
  const invalidPathEndpoint = "wss://demo.ctraderapi.com" + ":" + "5036" + "/private";
  for (const endpoint of [
    "wss://attacker.example:5036/",
    "wss://live.ctraderapi.com:5035/",
    invalidPathEndpoint,
    "wss://invalid-userinfo@live.ctraderapi.com:5036/",
    "https://live.ctraderapi.com:5036/",
  ]) {
    const adapter = new CtraderOpenApiLiveAdapter({
      env: { ...env, CTRADER_ENDPOINT: endpoint },
      WebSocketImpl: FakeWebSocket,
    });
    assert.throws(() => adapter.config("EURUSD"), /invalid_ctrader_websocket_endpoint/);
  }
  const demo = new CtraderOpenApiLiveAdapter({
    env: { ...env, CTRADER_ENDPOINT: "wss://demo.ctraderapi.com:5036/" },
    WebSocketImpl: FakeWebSocket,
  });
  assert.equal(demo.config("EURUSD").endpoint, "wss://demo.ctraderapi.com:5036/");
});



test("malformed cTrader market-data payload closes the live provider stream fail-closed", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, closeConfirmTimeoutMs: 50,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);
  socket.emit("message", { data: JSON.stringify({
    payloadType: T.SPOT_EVENT,
    payload: { ctidTraderAccountId: "98765", symbolId: "17" },
  }) });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(socket.readyState, 3);
  assert.equal(adapter.socket, null);
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.health().status, "disconnected");
  assert.match(adapter.health().lastError, /neither bid nor ask/);
});


test("cTrader closes the stream when a market event belongs to another account or symbol", async () => {
  for (const payload of [
    { ctidTraderAccountId: "98766", symbolId: "17", bid: "108765" },
    { ctidTraderAccountId: "98765", symbolId: "18", bid: "108765" },
  ]) {
    FakeWebSocket.instances = [];
    const adapter = new CtraderOpenApiLiveAdapter({
      env, WebSocketImpl: FakeWebSocket, closeConfirmTimeoutMs: 50,
    });
    await adapter.start();
    const socket = FakeWebSocket.instances.at(-1);
    socket.emit("message", { data: JSON.stringify({
      payloadType: T.SPOT_EVENT,
      payload,
    }) });
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(socket.readyState, 3);
    assert.equal(adapter.socket, null);
    assert.equal(adapter.health().connected, false);
    assert.equal(adapter.health().status, "disconnected");
    assert.match(adapter.health().lastError, /identity_mismatch/);
  }
});


test("manual OFF during cTrader application authentication remains OFF after start cleanup", async () => {
  class DelayedApplicationAuthSocket extends FakeWebSocket {
    send(raw) {
      const request = JSON.parse(raw);
      if (request.payloadType === T.APPLICATION_AUTH_REQ) {
        this.sent.push(request);
        return;
      }
      super.send(raw);
    }
  }
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: DelayedApplicationAuthSocket, closeConfirmTimeoutMs: 50,
  });
  const starting = adapter.start();
  await new Promise(resolve => setTimeout(resolve, 0));
  const socket = FakeWebSocket.instances.at(-1);
  assert.ok(socket.sent.some(message => message.payloadType === T.APPLICATION_AUTH_REQ));
  const stopped = await adapter.stop();
  assert.equal(stopped.stopped, true);
  await assert.rejects(starting, /ctrader_socket_closed/);
  assert.equal(socket.readyState, 3);
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.health().status, "stopped");
});


test("tracks observed cTrader quote residence and updates without inventing pre-subscription age", () => {
  let now = 1_000;
  const events = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, onEvent: event => events.push(event), now: () => now,
  });
  adapter.accountId = "98765";
  adapter.activeSymbolId = "17";
  adapter.symbols = new Map([["17", { symbolName: "EURUSD", digits: 5 }]]);

  const sendDepth = (newQuotes, deletedQuotes = []) => adapter.handleFrame(JSON.stringify({
    payloadType: T.DEPTH_EVENT,
    payload: { ctidTraderAccountId: "98765", symbolId: "17", newQuotes, deletedQuotes },
  }));

  sendDepth([{ id: "1001", bid: "108765", size: "250" }]);
  assert.equal(events[0].depth.quoteObservations[0].observedAtMs, 1_000);
  assert.equal(events[0].depth.quoteObservations[0].observedAgeMs, 0);
  assert.equal(events[0].depth.quoteObservations[0].updateCount, 1);
  assert.equal(events[0].depth.observationWindow, "observed_since_adapter_subscription");

  now = 3_500;
  sendDepth([{ id: "1001", bid: "108765", size: "300" }]);
  const updated = events[1].depth.quoteObservations[0];
  assert.equal(updated.observedAtMs, 1_000, "same provider quote ID retains its observed start time");
  assert.equal(updated.observedAgeMs, 2_500);
  assert.equal(updated.updateCount, 2);
  assert.equal(events[1].depthChanges.updated.length, 1);

  now = 6_000;
  sendDepth([], ["1001"]);
  assert.equal(events[2].depthChanges.deleted[0].observedDurationMs, 5_000);
  assert.equal(adapter.health().depthQuoteDeleteCount, 1);
  assert.equal(adapter.health().depthObservedLifetimeMeanMs, 5_000);
  assert.equal(adapter.health().depthObservedLifetimeMaxMs, 5_000);
  assert.equal(adapter.depthQuotes.size, 0);

  now = 7_000;
  sendDepth([{ id: "1001", bid: "108765", size: "125" }]);
  assert.equal(events[3].depth.quoteObservations[0].observedAtMs, 7_000,
    "a reappearing quote starts a new observed window");
});


test("resets observed quote residence statistics when a new cTrader session starts", async () => {
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket });
  adapter.depthQuoteDeleteCount = 4;
  adapter.depthObservedLifetimeTotalMs = 12_000;
  adapter.depthObservedLifetimeMaxMs = 8_000;
  adapter.lastDepthChanges = { added: [{ id: "old" }], updated: [], deleted: [] };
  await adapter.start();
  assert.equal(adapter.health().depthQuoteDeleteCount, 0);
  assert.equal(adapter.health().depthObservedLifetimeMeanMs, null);
  assert.equal(adapter.health().depthObservedLifetimeMaxMs, null);
  assert.deepEqual(adapter.depthSnapshot().quoteObservations, []);
  assert.deepEqual(adapter.lastDepthChanges, { added: [], updated: [], deleted: [] });
  await adapter.stop();
});


test("manual OFF recovers when transport close is confirmed after the bounded timeout", async () => {
  class DelayedCloseSocket extends FakeWebSocket {
    close(code = 1000, reason = "") {
      this.readyState = 2;
      setTimeout(() => {
        this.readyState = 3;
        this.emit("close", { code, reason });
      }, 25);
    }
  }
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: DelayedCloseSocket, closeConfirmTimeoutMs: 5,
  });
  await adapter.start();
  const socket = FakeWebSocket.instances.at(-1);

  const firstStop = await adapter.stop();
  assert.equal(firstStop.stopped, false);
  assert.equal(firstStop.transportCloseConfirmed, false);
  assert.equal(adapter.health().status, "stop_unconfirmed");

  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(socket.readyState, 3);
  assert.equal(adapter.socket, null);
  assert.equal(adapter.health().status, "stopped");
  assert.equal(adapter.health().connected, false);
  assert.equal(adapter.health().lastError, null);

  const retry = await adapter.stop();
  assert.equal(retry.stopped, true);
  assert.equal(retry.transportCloseConfirmed, true);
});

test("late transport open after timeout stays fenced and cannot restart heartbeat", async () => {
  class LateOpenSocket {
    static instances = [];
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.listeners = new Map();
      this.closeCalls = 0;
      LateOpenSocket.instances.push(this);
    }
    addEventListener(name, callback) {
      const listeners = this.listeners.get(name) ?? [];
      listeners.push(callback);
      this.listeners.set(name, listeners);
    }
    emit(name, event) {
      for (const callback of this.listeners.get(name) ?? []) callback(event);
    }
    send() {}
    close() {
      this.closeCalls += 1;
      // Deliberately withhold the close event to simulate a transport whose
      // open/close callbacks arrive out of order.
    }
  }

  LateOpenSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env,
    WebSocketImpl: LateOpenSocket,
    timeoutMs: 5,
    closeConfirmTimeoutMs: 5,
  });
  await assert.rejects(() => adapter.start(), /ctrader_websocket_open_timeout/);
  const socket = LateOpenSocket.instances.at(-1);
  assert.equal(adapter.health().status, "stop_unconfirmed");
  assert.equal(adapter.heartbeatTimer, null);

  socket.readyState = 1;
  socket.emit("open", {});
  assert.equal(adapter.heartbeatTimer, null, "late open must not arm an upstream heartbeat");
  assert.equal(socket.closeCalls, 2, "late stale socket must receive another close request");
  assert.equal(adapter.health().status, "stop_unconfirmed");
});

test("resets receive counters and timestamps when a new authenticated session starts", async () => {
  FakeWebSocket.instances = [];
  const adapter = new CtraderOpenApiLiveAdapter({ env, WebSocketImpl: FakeWebSocket });
  await adapter.start();
  const firstSocket = FakeWebSocket.instances.at(-1);
  firstSocket.emit("message", { data: JSON.stringify({
    payloadType: T.SPOT_EVENT,
    payload: {
      ctidTraderAccountId: "98765", symbolId: "17",
      bid: "108765", ask: "108779", timestamp: "1760000000000",
    },
  }) });
  assert.equal(adapter.health().receivedEvents, 1);
  assert.equal(adapter.health().receivedSpotEvents, 1);
  assert.notEqual(adapter.health().lastEventAtMs, null);

  await adapter.stop();
  await adapter.start();
  const health = adapter.health();
  assert.equal(health.receivedEvents, 0);
  assert.equal(health.receivedSpotEvents, 0);
  assert.equal(health.receivedDepthEvents, 0);
  assert.equal(health.lastEventAtMs, null);
  assert.equal(health.lastEventAgeMs, null);
  await adapter.stop();
});

test("drops delayed provider frames from a previous socket after a new session starts", async () => {
  FakeWebSocket.instances = [];
  const events = [];
  const adapter = new CtraderOpenApiLiveAdapter({
    env, WebSocketImpl: FakeWebSocket, onEvent: event => events.push(event),
  });

  await adapter.start();
  const previousSocket = FakeWebSocket.instances.at(-1);
  await adapter.stop();
  await adapter.start();
  const currentSocket = FakeWebSocket.instances.at(-1);
  assert.notEqual(currentSocket, previousSocket);

  previousSocket.emit("message", { data: JSON.stringify({
    payloadType: T.SPOT_EVENT,
    payload: {
      ctidTraderAccountId: "98765", symbolId: "17",
      bid: "108765", ask: "108779", timestamp: "1760000000000",
    },
  }) });

  assert.equal(events.length, 0, "a stale transport must not publish into the replacement session");
  assert.equal(adapter.health().receivedSpotEvents, 0);
  assert.equal(adapter.health().receivedEvents, 0);
  await adapter.stop();
});
