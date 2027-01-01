import test from "node:test";
import assert from "node:assert/strict";
import { BiquoteQuoteHub, parseBiquoteTick, parseSignalRFrames } from "./quote-hub.mjs";
import { QuoteSubscriptionRegistry } from "./quote-subscription-registry.mjs";

test("global hub accepts distinct symbols over one upstream and tracks independent wire subscriptions", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  const registry = new QuoteSubscriptionRegistry();
  const calls = [];
  hub.registry = registry;
  hub.env = { BIQUOTE_SOURCE_APPROVED: "true" };
  hub.serverEnabled = async () => true;
  hub.subscriptionQueue = Promise.resolve();
  hub.subscriptionUncertain = false;
  hub.upstream = { readyState: 1 };
  hub.subscribedSymbols = new Set();
  hub.enqueueSubscriptionOperation = BiquoteQuoteHub.prototype.enqueueSubscriptionOperation;
  hub.invokeSubscription = async (target, symbols) => { calls.push({ target, symbols }); };
  hub.startUpstream = async () => { throw new Error("unexpected reconnect"); };

  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";
  const identity = id => ({ provider: "biquote", dataset: "INDICATIVE", venue: "forex", canonicalInstrumentId: id });
  await hub.ensureUpstream("EURUSD", identity(A), "consumer-a", A);
  await hub.ensureUpstream("GBPUSD", identity(B), "consumer-b", B);
  assert.deepEqual(calls, [
    { target: "Subscribe", symbols: ["EURUSD"] },
    { target: "Subscribe", symbols: ["GBPUSD"] },
  ]);
  assert.equal(registry.rawSymbolCount, 2);
  assert.equal(hub.subscribedSymbols.size, 2);
});

test("global hub shares one wire subscription for same raw symbol across canonical identities", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.registry = new QuoteSubscriptionRegistry();
  hub.env = { BIQUOTE_SOURCE_APPROVED: "true" };
  hub.serverEnabled = async () => true;
  hub.subscriptionQueue = Promise.resolve();
  hub.subscriptionUncertain = false;
  hub.upstream = { readyState: 1 };
  hub.subscribedSymbols = new Set();
  hub.enqueueSubscriptionOperation = BiquoteQuoteHub.prototype.enqueueSubscriptionOperation;
  const calls = [];
  hub.invokeSubscription = async (target, symbols) => { calls.push({ target, symbols }); };
  hub.startUpstream = async () => { throw new Error("unexpected reconnect"); };
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";
  const identity = id => ({ provider: "biquote", dataset: "INDICATIVE", venue: "forex", canonicalInstrumentId: id });
  await hub.ensureUpstream("EURUSD", identity(A), "consumer-a", A);
  await hub.ensureUpstream("EURUSD", identity(B), "consumer-b", B);
  assert.deepEqual(calls, [{ target: "Subscribe", symbols: ["EURUSD"] }]);
  assert.deepEqual(hub.registry.identitiesForRawSymbol("EURUSD").map(x => x.canonicalInstrumentId), [A, B]);
});

test("global hub releases the last consumer with an acknowledged unsubscribe", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  const registry = new QuoteSubscriptionRegistry();
  registry.acquire("consumer-a", "11111111-1111-4111-8111-111111111111", "EURUSD", {
    provider: "biquote", dataset: "INDICATIVE", venue: "forex",
    canonicalInstrumentId: "11111111-1111-4111-8111-111111111111",
  });
  hub.registry = registry;
  hub.subscriptionQueue = Promise.resolve();
  hub.subscribedSymbols = new Set(["EURUSD"]);
  hub.enqueueSubscriptionOperation = BiquoteQuoteHub.prototype.enqueueSubscriptionOperation;
  const calls = [];
  hub.invokeSubscription = async (target, symbols) => { calls.push({ target, symbols }); };
  hub.stopUpstream = async () => {};
  await hub.releaseConsumer("consumer-a");
  assert.deepEqual(calls, [{ target: "Unsubscribe", symbols: ["EURUSD"] }]);
  assert.equal(registry.consumerCount, 0);
});

test("provider subscription reconciliation removes extras and restores missing demanded symbols", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  const calls = [];
  const responses = [
    ["EURUSD", "STALE"],
    ["EURUSD"],
  ];
  hub.invokeHubMethod = async (target, args) => {
    calls.push({ target, args });
    if (target === "GetSubscriptions") return responses.shift();
    return undefined;
  };
  await hub.reconcileProviderSubscriptions(new Set(["EURUSD"]));
  assert.deepEqual(calls, [
    { target: "GetSubscriptions", args: [] },
    { target: "Unsubscribe", args: [["STALE"]] },
    { target: "GetSubscriptions", args: [] },
  ]);
});

test("provider subscription reconciliation rejects malformed provider state", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.invokeHubMethod = async () => ({ symbols: ["EURUSD"] });
  await assert.rejects(
    hub.reconcileProviderSubscriptions(new Set(["EURUSD"])),
    /invalid subscription list/,
  );
});

test("existing restored consumer re-subscribes when upstream wire state is empty", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  const A = "11111111-1111-4111-8111-111111111111";
  const identity = { provider: "biquote", dataset: "INDICATIVE", venue: "forex", canonicalInstrumentId: A };
  hub.registry = new QuoteSubscriptionRegistry();
  hub.registry.acquire("consumer-a", A, "EURUSD", identity);
  hub.env = { BIQUOTE_SOURCE_APPROVED: "true" };
  hub.serverEnabled = async () => true;
  hub.subscriptionQueue = Promise.resolve();
  hub.upstream = { readyState: 1 };
  hub.subscribedSymbols = new Set();
  hub.enqueueSubscriptionOperation = BiquoteQuoteHub.prototype.enqueueSubscriptionOperation;
  const calls = [];
  hub.invokeSubscription = async (target, symbols) => { calls.push({ target, symbols }); };
  await hub.ensureUpstream("EURUSD", identity, "consumer-a", A);
  assert.deepEqual(calls, [{ target: "Subscribe", symbols: ["EURUSD"] }]);
  assert.deepEqual([...hub.subscribedSymbols], ["EURUSD"]);
});

test("provider demand restoration rebuilds a sorted unique wire subscription set from socket attachments", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";
  const identity = id => ({ provider: "biquote", dataset: "INDICATIVE", venue: "forex", canonicalInstrumentId: id });
  hub.registry = new QuoteSubscriptionRegistry();
  hub.registry.restore([
    { consumerId: "consumer-a", canonicalId: A, rawSymbol: "GBPUSD", identity: identity(A) },
    { consumerId: "consumer-b", canonicalId: B, rawSymbol: "EURUSD", identity: identity(B) },
    { consumerId: "consumer-c", canonicalId: B, rawSymbol: "EURUSD", identity: identity(B) },
  ]);
  hub.subscribedSymbols = new Set();
  hub.subscriptionUncertain = true;
  const calls = [];
  hub.invokeSubscription = async (target, symbols) => { calls.push({ target, symbols }); };
  const restored = await hub.restoreProviderDemand();
  assert.deepEqual(restored, ["EURUSD", "GBPUSD"]);
  assert.deepEqual(calls, [{ target: "Subscribe", symbols: ["EURUSD", "GBPUSD"] }]);
  assert.deepEqual([...hub.subscribedSymbols].sort(), ["EURUSD", "GBPUSD"]);
  assert.equal(hub.subscriptionUncertain, false);
});

test("concurrent new consumers serialize provider subscription transitions", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.registry = new QuoteSubscriptionRegistry();
  hub.env = { BIQUOTE_SOURCE_APPROVED: "true" };
  hub.serverEnabled = async () => true;
  hub.subscriptionQueue = Promise.resolve();
  hub.upstream = { readyState: 1 };
  hub.subscribedSymbols = new Set();
  hub.enqueueSubscriptionOperation = BiquoteQuoteHub.prototype.enqueueSubscriptionOperation;
  hub.startUpstream = async () => { throw new Error("unexpected reconnect"); };
  let releaseFirst;
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  const active = new Set();
  const maxActive = { value: 0 };
  const calls = [];
  hub.invokeSubscription = async (target, symbols) => {
    calls.push({ target, symbols });
    active.add(symbols[0]);
    maxActive.value = Math.max(maxActive.value, active.size);
    if (symbols[0] === "EURUSD") await firstGate;
    active.delete(symbols[0]);
  };
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";
  const identity = id => ({ provider: "biquote", dataset: "INDICATIVE", venue: "forex", canonicalInstrumentId: id });
  const first = hub.ensureUpstream("EURUSD", identity(A), "consumer-a", A);
  const second = hub.ensureUpstream("GBPUSD", identity(B), "consumer-b", B);
  // The serialized operation runs in the promise queue. Wait for its first
  // invocation rather than relying on a single microtask turn.
  for (let attempt = 0; attempt < 20 && calls.length === 0; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  assert.deepEqual(calls, [{ target: "Subscribe", symbols: ["EURUSD"] }]);
  releaseFirst();
  await Promise.all([first, second]);
  assert.deepEqual(calls, [
    { target: "Subscribe", symbols: ["EURUSD"] },
    { target: "Subscribe", symbols: ["GBPUSD"] },
  ]);
  assert.equal(maxActive.value, 1);
});

test("Server Master shutdown closes authorized and unauthenticated downstream sockets", async () => {
  const closed = [];
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.ctx = {
    getWebSockets: () => ["authorized", "pending-auth"].map(socket => ({
      readyState: 1,
      addEventListener() {},
      close(code, reason) {
        closed.push({ socket, code, reason });
        this.readyState = 3;
      },
    })),
  };
  const result = await hub.closeAllSockets(1012, "WebSocket server is disabled");
  assert.deepEqual(result, { requested: 2, failed: 0, controlStopFailures: 0 });
  assert.deepEqual(closed, [
    { socket: "authorized", code: 1012, reason: "WebSocket server is disabled" },
    { socket: "pending-auth", code: 1012, reason: "WebSocket server is disabled" },
  ]);
});

test("Server Master shutdown waits for a socket already in CLOSING state", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  let closeRequests = 0;
  const socket = {
    readyState: 2,
    addEventListener(type, listener) {
      if (type === "close") queueMicrotask(() => {
        this.readyState = 3;
        listener();
      });
    },
    close() { closeRequests += 1; },
  };
  hub.ctx = { getWebSockets: () => [socket] };
  const result = await hub.closeAllSockets(1012, "WebSocket server is disabled");
  assert.deepEqual(result, { requested: 1, failed: 0, controlStopFailures: 0 });
  assert.equal(socket.readyState, 3);
  assert.equal(closeRequests, 0);
});

test("Server Master shutdown does not treat a close event without CLOSED state as confirmation", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.ctx = {
    getWebSockets: () => [{
      readyState: 2,
      addEventListener(type, listener) {
        if (type === "close") queueMicrotask(() => listener());
      },
      close() {},
    }],
  };
  const result = await hub.closeAllSockets(1012, "WebSocket server is disabled");
  assert.deepEqual(result, { requested: 1, failed: 1, controlStopFailures: 0 });
});

test("SignalR parser preserves record-separated frames", () => {
  const frames = parseSignalRFrames('{"type":3,"invocationId":"1"}\u001e{"type":7}\u001e');
  assert.deepEqual(frames, [
    { type: 3, invocationId: "1" },
    { type: 7 },
  ]);
});

test("SignalR parser rejects malformed and non-object frames", () => {
  assert.throws(() => parseSignalRFrames("{"), SyntaxError);
  assert.throws(() => parseSignalRFrames('"text"\u001e'), /JSON object/);
  assert.throws(() => parseSignalRFrames(new Uint8Array()), /text/);
});

test("tick routing fans out only to canonical identities demanding the matching raw symbol", async () => {
  const firstId = "11111111-1111-4111-8111-111111111111";
  const secondId = "22222222-2222-4222-8222-222222222222";
  const firstIdentity = {
    provider: "biquote",
    dataset: "INDICATIVE",
    venue: "forex",
    canonicalInstrumentId: firstId,
  };
  const sentFirst = [];
  const sentSecond = [];
  const firstSocket = {
    deserializeAttachment: () => ({ authorized: true, canonicalId: firstId, rawSymbol: "EURUSD" }),
    send: value => sentFirst.push(JSON.parse(value)),
  };
  const secondSocket = {
    deserializeAttachment: () => ({ authorized: true, canonicalId: secondId, rawSymbol: "EURUSD" }),
    send: value => sentSecond.push(JSON.parse(value)),
  };
  const stored = [];
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.registry = new QuoteSubscriptionRegistry();
  hub.registry.acquire("consumer-first", firstId, "EURUSD", firstIdentity);
  hub.registry.acquire("consumer-second", secondId, "EURUSD", {
    provider: "biquote", dataset: "INDICATIVE", venue: "forex", canonicalInstrumentId: secondId,
  });

  hub.ctx = {
    getWebSockets: () => [firstSocket, secondSocket],
    storage: { sql: { exec: (...args) => { stored.push(args); return { rowsWritten: 1 }; } } },
  };

  await hub.publishTick({ arguments: [{
    symbol: "EURUSD",
    bid: 1.08,
    ask: 1.0801,
    timestamp: "2026-12-11T12:00:00Z",
  }] });

  assert.equal(stored.length, 2);
  assert.deepEqual(stored.map(call => call[1]).sort(), [firstId, secondId].sort());
  assert.equal(sentFirst.length, 1);
  assert.equal(sentFirst[0].canonicalInstrumentId, firstId);
  assert.equal(sentSecond.length, 1);
  assert.equal(sentSecond[0].canonicalInstrumentId, secondId);
});

test("older BIQUOTE ticks are neither persisted nor fanned out", async () => {
  const canonicalId = "11111111-1111-4111-8111-111111111111";
  const identity = {
    provider: "biquote",
    dataset: "INDICATIVE",
    venue: "forex",
    canonicalInstrumentId: canonicalId,
  };
  const sent = [];
  const socket = {
    deserializeAttachment: () => ({ authorized: true, canonicalId, rawSymbol: "EURUSD" }),
    send: value => sent.push(JSON.parse(value)),
  };
  const calls = [];
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.registry = new QuoteSubscriptionRegistry();
  hub.registry.acquire("consumer", canonicalId, "EURUSD", identity);
  hub.ctx = {
    getWebSockets: () => [socket],
    storage: { sql: { exec: (...args) => {
      calls.push(args);
      return { rowsWritten: 0 };
    } } },
  };

  await hub.publishTick({ arguments: [{
    symbol: "EURUSD", bid: 1.08, ask: 1.0801, timestamp: "2026-12-11T12:00:00Z",
  }] });

  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /WHERE excluded\.provider_timestamp_seconds >= latest_quotes\.provider_timestamp_seconds/);
  assert.equal(sent.length, 0);
});

test("BIQUOTE ticks with equal second-resolution timestamps remain eligible", async () => {
  const canonicalId = "11111111-1111-4111-8111-111111111111";
  const identity = {
    provider: "biquote",
    dataset: "INDICATIVE",
    venue: "forex",
    canonicalInstrumentId: canonicalId,
  };
  const sent = [];
  const socket = {
    deserializeAttachment: () => ({ authorized: true, canonicalId, rawSymbol: "EURUSD" }),
    send: value => sent.push(JSON.parse(value)),
  };
  const calls = [];
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.registry = new QuoteSubscriptionRegistry();
  hub.registry.acquire("consumer", canonicalId, "EURUSD", identity);
  hub.ctx = {
    getWebSockets: () => [socket],
    storage: { sql: { exec: (...args) => {
      calls.push(args);
      return { rowsWritten: 1 };
    } } },
  };

  await hub.publishTick({ arguments: [{
    symbol: "EURUSD", bid: 1.08, ask: 1.0801, timestamp: "2026-12-11T12:00:00Z",
  }] });

  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /WHERE excluded\.provider_timestamp_seconds >= latest_quotes\.provider_timestamp_seconds/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].providerTimestampSeconds, Date.parse("2026-12-11T12:00:00Z") / 1000);
});

test("BIQUOTE tick parser validates real bid ask and UTC provider timestamp", () => {
  assert.deepEqual(parseBiquoteTick({
    symbol: "EURUSD",
    bid: 1.08,
    ask: 1.0801,
    timestamp: "2026-12-11T12:00:00Z",
  }), {
    symbol: "EURUSD",
    bid: "1.08",
    ask: "1.0801",
    mid: "1.08005",
    providerTimestampSeconds: Date.parse("2026-12-11T12:00:00Z") / 1000,
  });
});

test("BIQUOTE tick parser rejects crossed, zero, non-finite, and non-UTC data", () => {
  const valid = {
    symbol: "EURUSD",
    bid: 1.08,
    ask: 1.0801,
    timestamp: "2026-12-11T12:00:00Z",
  };
  assert.throws(() => parseBiquoteTick({ ...valid, bid: 1.081 }), /failed validation/);
  assert.throws(() => parseBiquoteTick({ ...valid, bid: 0 }), /failed validation/);
  assert.throws(() => parseBiquoteTick({ ...valid, ask: Infinity }), /failed validation/);
  assert.throws(() => parseBiquoteTick({ ...valid, timestamp: "2026-12-11T12:00:00+07:00" }), /failed validation/);
  assert.throws(() => parseBiquoteTick({ ...valid, timestamp: "not-a-time" }), /failed validation/);
});


test("ticket remains unconsumed when no active provider mapping exists", async () => {
  const calls = [];
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.env = { DB: { prepare(sql) {
    calls.push({ sql, args: null });
    return { bind(...args) { calls[calls.length - 1].args = args; return this; },
      async all() { return { results: [] }; } };
  } } };

  const result = await hub.consumeTicket("a".repeat(64),
    "11111111-1111-4111-8111-111111111111", "forex", "native");

  assert.equal(result, null);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /^\s*SELECT DISTINCT p\.raw_symbol/);
});

test("ticket remains unconsumed when the active provider symbol is malformed", async () => {
  const calls = [];
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.env = { DB: { prepare(sql) {
    const call = { sql, args: null };
    calls.push(call);
    return { bind(...args) { call.args = args; return this; },
      async all() { return { results: [{ rawSymbol: "EUR/USD" }] }; } };
  } } };

  const result = await hub.consumeTicket("b".repeat(64),
    "11111111-1111-4111-8111-111111111111", "forex", "native");

  assert.equal(result, null);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /^\s*SELECT DISTINCT p\.raw_symbol/);
});

test("ticket remains unconsumed when overlapping active mappings are ambiguous", async () => {
  const calls = [];
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.env = { DB: { prepare(sql) {
    const call = { sql, args: null };
    calls.push(call);
    return {
      bind(...args) { call.args = args; return this; },
      async all() {
        return { results: [
          { rawSymbol: "EURUSD" },
          { rawSymbol: "EURUSD.PRO" },
        ] };
      },
      async first() { return null; },
    };
  } } };

  const result = await hub.consumeTicket("c".repeat(64),
    "11111111-1111-4111-8111-111111111111", "forex", "native");

  assert.equal(result, null);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /SELECT DISTINCT p\.raw_symbol/);
  assert.match(calls[0].sql, /LIMIT 2/);
});

test("ticket consumption is conditional on the exact active provider mapping", async () => {
  const calls = [];
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.env = { DB: { prepare(sql) {
    const call = { sql, args: null };
    calls.push(call);
    return { bind(...args) { call.args = args; return this; },
      async all() {
        if (sql.includes("SELECT DISTINCT p.raw_symbol")) return { results: [{ rawSymbol: "EURUSD.PRO" }] };
        return { results: [] };
      },
      async first() {
        if (sql.includes("UPDATE websocket_tickets")) return {
          subject_id: "subject-1",
          canonical_id: "11111111-1111-4111-8111-111111111111",
        };
        return null;
      } };
  } } };

  const result = await hub.consumeTicket("a".repeat(64),
    "11111111-1111-4111-8111-111111111111", "forex", "native");

  assert.deepEqual(result, {
    subjectId: "subject-1",
    canonicalId: "11111111-1111-4111-8111-111111111111",
    rawSymbol: "EURUSD.PRO",
  });
  assert.equal(calls.length, 2);
  assert.match(calls[1].sql, /p\.raw_symbol = \?/);
  assert.equal(calls[1].args[6], "EURUSD.PRO");
});

test("auth renewal rejects a changed active provider symbol and closes the stale socket", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.env = { BIQUOTE_SOURCE_APPROVED: "true" };
  hub.serverEnabled = async () => true;
  hub.consumeTicket = async () => ({
    subjectId: "subject-1",
    canonicalId: "11111111-1111-4111-8111-111111111111",
    rawSymbol: "EURUSD.PRO",
  });
  const closed = [];
  const serialized = [];
  const sent = [];
  const attachment = {
    authorized: true,
    canonicalId: "11111111-1111-4111-8111-111111111111",
    subjectId: "subject-1",
    rawSymbol: "EURUSD",
    quoteIdentity: { provider: "biquote", dataset: "INDICATIVE", venue: "forex",
      canonicalInstrumentId: "11111111-1111-4111-8111-111111111111" },
    origin: "native",
  };
  const socket = {
    deserializeAttachment: () => attachment,
    close: (code, reason) => closed.push({ code, reason }),
    serializeAttachment: value => serialized.push(value),
    send: value => sent.push(value),
  };

  await hub.webSocketMessage(socket, JSON.stringify({
    type: "auth.renew",
    ticket: "renewal-ticket",
  }));

  assert.deepEqual(closed, [{
    code: 4401,
    reason: "Quote mapping changed; reconnect required",
  }]);
  assert.equal(serialized.length, 0);
  assert.equal(sent.length, 0);
});


test("Server Master shutdown confirms D1 and Durable Object lease deletion", async () => {
  let storedLease = { hubKey: "biquote:indicative:global", leaseToken: "lease-token-1" };
  let databaseLease = true;
  const calls = [];
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.hubKey = "biquote:indicative:global";
  hub.leaseToken = "lease-token-1";
  hub.ctx = {
    storage: {
      async get(key) { assert.equal(key, "activeHubLease"); return storedLease; },
      async delete(key) { assert.equal(key, "activeHubLease"); storedLease = undefined; },
    },
  };
  hub.env = { DB: { prepare(sql) {
    calls.push(sql);
    return {
      bind(...values) { this.values = values; return this; },
      async run() { if (sql.startsWith("DELETE")) databaseLease = false; return {}; },
      async first() { return databaseLease ? { lease_token: "lease-token-1" } : null; },
    };
  } } };

  const result = await hub.clearActiveHub();
  assert.deepEqual(result, { confirmed: true, leasePresent: true });
  assert.equal(databaseLease, false);
  assert.equal(storedLease, undefined);
  assert.equal(hub.leaseToken, null);
  assert.equal(hub.hubKey, null);
  assert.equal(calls.length, 2);
});

test("Server Master shutdown reports lease cleanup failure instead of swallowing it", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.hubKey = "biquote:indicative:global";
  hub.leaseToken = "lease-token-2";
  hub.ctx = {
    storage: { async get() { return { hubKey: "biquote:indicative:global", leaseToken: "lease-token-2" }; } },
  };
  hub.env = { DB: { prepare() {
    return { bind() { return this; }, async run() { throw new Error("D1 unavailable"); } };
  } } };

  const result = await hub.clearActiveHub();
  assert.deepEqual(result, { confirmed: false, reason: "lease_cleanup_failed" });
  assert.equal(hub.leaseToken, "lease-token-2");
});

test("Server Master shutdown fails closed when in-memory and persisted lease tokens disagree", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.hubKey = "biquote:indicative:global";
  hub.leaseToken = "memory-token";
  hub.ctx = {
    storage: { async get() { return { hubKey: "biquote:indicative:global", leaseToken: "persisted-token" }; } },
  };
  hub.env = { DB: { prepare() { throw new Error("must not delete an ambiguous lease"); } } };

  const result = await hub.clearActiveHub();
  assert.deepEqual(result, { confirmed: false, reason: "lease_token_mismatch" });
});

test("MPOFAE control plane caps active Strike L3 sessions below the documented provider limit", async () => {
  const sockets = Array.from({ length: 8 }, (_, index) => ({
    readyState: 1,
    deserializeAttachment: () => ({
      role: "mpofae-control",
      subjectId: "strike-user-" + index,
      providers: ["lighter", "strike_finance"],
    }),
  }));
  sockets.push({
    readyState: 3,
    deserializeAttachment: () => ({
      role: "mpofae-control",
      subjectId: "closed-strike-user",
      providers: ["strike_finance"],
    }),
  });
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.ctx = { getWebSockets: () => sockets };
  const response = hub.openMpoFaeControlSession(new Request("https://quote-hub.internal/internal/mpofae-control", {
    method: "GET",
    headers: {
      Upgrade: "websocket",
      "X-Session-Subject": "new-strike-user",
      "X-Session-Id": "123e4567-e89b-42d3-a456-426614174000",
      "X-Session-Providers": JSON.stringify(["strike_finance"]),
    },
  }));
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), {
    error: "provider_connection_capacity_reached",
    provider: "strike_finance",
    limit: 8,
  });
});


test("MPOFAE control plane caps total concurrent users at twenty and ignores closed sockets", async () => {
  const sockets = Array.from({ length: 20 }, (_, index) => ({
    readyState: 1,
    deserializeAttachment: () => ({
      role: "mpofae-control",
      subjectId: "active-user-" + index,
      providers: ["lighter"],
    }),
  }));
  sockets.push({
    readyState: 3,
    deserializeAttachment: () => ({
      role: "mpofae-control",
      subjectId: "closed-user",
      providers: ["lighter"],
    }),
  });
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.ctx = { getWebSockets: () => sockets };
  const response = hub.openMpoFaeControlSession(new Request("https://quote-hub.internal/internal/mpofae-control", {
    method: "GET",
    headers: {
      Upgrade: "websocket",
      "X-Session-Subject": "new-user",
      "X-Session-Id": "123e4567-e89b-42d3-a456-426614174000",
      "X-Session-Providers": JSON.stringify(["lighter"]),
    },
  }));
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), {
    error: "mpofae_concurrent_user_capacity_reached",
    limit: 20,
  });
});
