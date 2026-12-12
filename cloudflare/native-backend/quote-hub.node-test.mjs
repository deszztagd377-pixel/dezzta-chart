import test from "node:test";
import assert from "node:assert/strict";
import { BiquoteQuoteHub, parseBiquoteTick, parseSignalRFrames } from "./quote-hub.mjs";

test("single-symbol upstream rejects a second raw symbol instead of sharing it", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  const canonicalId = "11111111-1111-4111-8111-111111111111";
  const identity = {
    provider: "biquote",
    dataset: "INDICATIVE",
    venue: "native",
    canonicalInstrumentId: canonicalId,
  };
  hub.quoteIdentity = identity;
  hub.upstream = { readyState: 1 };
  hub.upstreamKey = JSON.stringify([canonicalId, "native", "EURUSD"]);
  await assert.rejects(
    hub.ensureUpstream("GBPUSD", identity),
    /another quote identity; multiplexing is not enabled/,
  );
});

test("single-symbol upstream rejects a different canonical identity on the same raw symbol", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  const firstId = "11111111-1111-4111-8111-111111111111";
  const secondId = "22222222-2222-4222-8222-222222222222";
  const identity = {
    provider: "biquote",
    dataset: "INDICATIVE",
    venue: "native",
    canonicalInstrumentId: secondId,
  };
  hub.quoteIdentity = identity;
  hub.upstream = { readyState: 1 };
  hub.upstreamKey = JSON.stringify([firstId, "forex", "EURUSD"]);
  await assert.rejects(
    hub.ensureUpstream("EURUSD", identity),
    /another quote identity; multiplexing is not enabled/,
  );
});

test("single-symbol upstream rejects a venue change for the same canonical symbol", async () => {
  const canonicalId = "11111111-1111-4111-8111-111111111111";
  const identity = {
    provider: "biquote",
    dataset: "INDICATIVE",
    venue: "crypto",
    canonicalInstrumentId: canonicalId,
  };
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.quoteIdentity = identity;
  hub.upstream = { readyState: 1 };
  hub.upstreamKey = JSON.stringify([canonicalId, "forex", "EURUSD"]);
  await assert.rejects(
    hub.ensureUpstream("EURUSD", identity),
    /another quote identity; multiplexing is not enabled/,
  );
});

test("single-symbol startup rejects concurrent requests for a different identity", async () => {
  const hub = Object.create(BiquoteQuoteHub.prototype);
  const firstId = "11111111-1111-4111-8111-111111111111";
  const secondId = "22222222-2222-4222-8222-222222222222";
  const identity = {
    provider: "biquote",
    dataset: "INDICATIVE",
    venue: "native",
    canonicalInstrumentId: secondId,
  };
  hub.quoteIdentity = identity;
  hub.starting = Promise.resolve();
  hub.startingKey = JSON.stringify([firstId, "EURUSD"]);
  await assert.rejects(
    hub.ensureUpstream("EURUSD", identity),
    /startup is already bound to another quote identity/,
  );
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

test("tick routing remains pinned to the active upstream identity", async () => {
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
    deserializeAttachment: () => ({ authorized: true, canonicalId: firstId }),
    send: value => sentFirst.push(JSON.parse(value)),
  };
  const secondSocket = {
    deserializeAttachment: () => ({ authorized: true, canonicalId: secondId }),
    send: value => sentSecond.push(JSON.parse(value)),
  };
  const stored = [];
  const hub = Object.create(BiquoteQuoteHub.prototype);
  hub.rawSymbol = "GBPUSD";
  hub.quoteIdentity = {
    provider: "biquote",
    dataset: "INDICATIVE",
    venue: "forex",
    canonicalInstrumentId: secondId,
  };
  hub.upstreamRawSymbol = "EURUSD";
  hub.upstreamQuoteIdentity = firstIdentity;
  hub.ctx = {
    getWebSockets: () => [firstSocket, secondSocket],
    storage: { sql: { exec: (...args) => stored.push(args) } },
  };

  await hub.publishTick({ arguments: [{
    symbol: "EURUSD",
    bid: 1.08,
    ask: 1.0801,
    timestamp: "2026-12-11T12:00:00Z",
  }] });

  assert.equal(stored.length, 1);
  assert.equal(stored[0][1], firstId);
  assert.equal(sentFirst.length, 1);
  assert.equal(sentFirst[0].canonicalInstrumentId, firstId);
  assert.equal(sentSecond.length, 0);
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
