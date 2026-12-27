import test from "node:test";
import assert from "node:assert/strict";
import { parseCtraderMarketDataMessage } from "./ctrader-openapi-adapter.mjs";

const parse = (message, options = {}) => parseCtraderMarketDataMessage(
  typeof message === "string" || message instanceof Uint8Array ? message : JSON.stringify(message),
  options,
);

const symbols = new Map([
  ["1", { symbolName: "EURUSD", digits: 5 }],
  ["77", { symbolName: "XAUUSD", digits: 2 }],
]);
const account = "12345";

test("parses cTrader spot quote and preserves exact scaled decimal values", () => {
  const result = parse({
    clientMsgId: "fixture-1",
    payloadType: 2131,
    payload: { ctidTraderAccountId: account, symbolId: "1", bid: "108765", ask: "108779", timestamp: "1760000000000" },
  }, { symbols, receivedAtMs: 1760000000100 });
  assert.equal(result.type, "spot_quote");
  assert.equal(result.provider, "ctrader_open_api");
  assert.equal(result.ctidTraderAccountId, account);
  assert.equal(result.symbol, "EURUSD");
  assert.equal(result.bid, "1.08765");
  assert.equal(result.ask, "1.08779");
  assert.equal(result.eventTimeMs, "1760000000000");
  assert.equal(result.receivedAtMs, 1760000000100);
});

test("accepts a one-sided spot event because bid and ask are optional", () => {
  const result = parse({
    payloadType: 2131, payload: { ctidTraderAccountId: account, symbolId: 1, bid: 235050000 },
  }, { symbols });
  assert.equal(result.bid, "2350.5");
  assert.equal(result.ask, null);
});

test("rounds cTrader prices to the broker symbol's declared digits using integer arithmetic", () => {
  const result = parse({
    payloadType: 2131,
    payload: { ctidTraderAccountId: account, symbolId: "77", bid: "203450123", ask: "203460900" },
  }, { symbols });
  assert.equal(result.bid, "2034.5");
  assert.equal(result.ask, "2034.61");
  assert.equal(result.digits, 2);
});

test("parses depth quote deltas and converts size from cents to units", () => {
  const result = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account,
      symbolId: "77",
      newQuotes: [
        { id: "9001", bid: "203450123", size: "1250" },
        { id: "9002", ask: "203460900", size: "300" },
      ],
      deletedQuotes: ["8999"],
    },
  }, { symbols });
  assert.equal(result.type, "depth_delta");
  assert.equal(result.ctidTraderAccountId, account);
  assert.equal(result.symbol, "XAUUSD");
  assert.deepEqual(result.newQuotes, [
    { id: "9001", side: "bid", price: "2034.5", size: "12.5" },
    { id: "9002", side: "ask", price: "2034.61", size: "3" },
  ]);
  assert.deepEqual(result.deletedQuotes, ["8999"]);
  assert.equal(result.sequenceAvailable, false);
});

test("rejects empty cTrader depth deltas instead of counting them as live depth evidence", () => {
  for (const payload of [
    { ctidTraderAccountId: account, symbolId: "77" },
    { ctidTraderAccountId: account, symbolId: "77", newQuotes: [], deletedQuotes: [] },
  ]) {
    assert.throws(() => parse({ payloadType: 2155, payload }, { symbols }),
      /Empty cTrader depth delta contains no quote changes/);
  }
});

test("rejects unsupported payloads, unknown broker symbols and malformed prices", () => {
  assert.throws(() => parse({
    payloadType: 2106, payload: {},
  }, { symbols }), /only read-only market-data events/);
  assert.throws(() => parse({
    payloadType: 2131, payload: { ctidTraderAccountId: account, symbolId: "999", bid: "1" },
  }, { symbols }), /explicit broker symbol map/);
  assert.throws(() => parse({
    payloadType: 2131, payload: { ctidTraderAccountId: account, symbolId: "1", bid: "-1" },
  }, { symbols }), /Invalid spot bid/);
});

test("rejects duplicate quote IDs within cTrader depth delta arrays", () => {
  assert.throws(() => parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account, symbolId: "77",
      newQuotes: [
        { id: "44", bid: "203450000", size: "100" },
        { id: "44", ask: "203460000", size: "200" },
      ],
    },
  }, { symbols }), /Duplicate cTrader depth quote ID in newQuotes/);
  assert.throws(() => parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account, symbolId: "77",
      newQuotes: [{ id: "45", bid: "203450000", size: "100" }],
      deletedQuotes: ["44", "44"],
    },
  }, { symbols }), /Duplicate cTrader depth quote ID in deletedQuotes/);
  assert.throws(() => parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account, symbolId: "77",
      newQuotes: [{ id: "46", bid: "203450000", size: "100" }],
      deletedQuotes: ["46"],
    },
  }, { symbols }), /cannot be both added and deleted in one event/);
});

test("rejects zero-sized cTrader depth quotes so they cannot appear as resting liquidity", () => {
  assert.throws(() => parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account,
      symbolId: "77",
      newQuotes: [{ id: "7001", bid: "203450000", size: "0" }],
    },
  }, { symbols }), /Invalid depth quote size/);
});

test("rejects malformed depth side, duplicate sides and excessive frame size", () => {
  assert.throws(() => parse({
    payloadType: 2155,
    payload: { ctidTraderAccountId: account, symbolId: "77", newQuotes: [{ id: "1", bid: "2", ask: "3", size: "1" }], deletedQuotes: [] },
  }, { symbols }), /exactly one side/);
  assert.throws(() => parse({
    payloadType: 2155,
    payload: { ctidTraderAccountId: account, symbolId: "77", newQuotes: [{ id: "1", size: "1" }], deletedQuotes: [] },
  }, { symbols }), /exactly one side/);
  assert.throws(() => parse(" ".repeat(20), { symbols, maxBytes: 10 }), /exceeds byte limit/);
});

test("requires explicit broker symbol map, account identity and valid receive timestamp", () => {
  assert.throws(() => parse({
    payloadType: 2131, payload: { ctidTraderAccountId: account, symbolId: "1", bid: "100000" },
  }), /explicit broker symbol map/);
  assert.throws(() => parse({
    payloadType: 2131, payload: { symbolId: "1", bid: "100000" },
  }, { symbols }), /Invalid cTrader account id/);
  assert.throws(() => parse({
    payloadType: 2131, payload: { ctidTraderAccountId: "0", symbolId: "1", bid: "100000" },
  }, { symbols }), /Invalid cTrader account id/);
  assert.throws(() => parse({
    payloadType: 2131, payload: { ctidTraderAccountId: account, symbolId: "1", bid: "100000" },
  }, { symbols, receivedAtMs: -1 }), /Invalid receive timestamp/);
});

test("rejects crossed or locked cTrader spot quotes after broker-digit normalization", () => {
  assert.throws(() => parse({
    payloadType: 2131,
    payload: { ctidTraderAccountId: account, symbolId: "1", bid: "108780", ask: "108779" },
  }, { symbols }), /crossed or locked/);
  assert.throws(() => parse({
    payloadType: 2131,
    payload: { ctidTraderAccountId: account, symbolId: "1", bid: "108779", ask: "108779" },
  }, { symbols }), /crossed or locked/);
});


test("applies cTrader depth deltas by quote ID and aggregates price levels without inventing a snapshot", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const first = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account, symbolId: "77",
      newQuotes: [
        { id: "10", bid: "203450000", size: "1250" },
        { id: "11", bid: "203450000", size: "750" },
        { id: "12", ask: "203460000", size: "300" },
      ],
    },
  }, { symbols, receivedAtMs: 100 });
  const book1 = applyCtraderDepthDelta(null, first);
  assert.equal(book1.bookStatus, "delta_accumulating");
  assert.equal(book1.snapshotComplete, false);
  assert.deepEqual(book1.bids, [{ price: "2034.5", size: "20" }]);
  assert.deepEqual(book1.asks, [{ price: "2034.6", size: "3" }]);

  const second = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account, symbolId: "77",
      newQuotes: [{ id: "11", bid: "203440000", size: "500" }],
      deletedQuotes: ["12"],
    },
  }, { symbols, receivedAtMs: 200 });
  const book2 = applyCtraderDepthDelta(book1, second);
  assert.deepEqual(book2.bids, [
    { price: "2034.5", size: "12.5" },
    { price: "2034.4", size: "5" },
  ]);
  assert.deepEqual(book2.asks, []);
  assert.equal(book2.quotes.some(quote => quote.id === "12"), false);
  assert.equal(book2.snapshotComplete, false);
});

test("pure cTrader depth parser leaves local monotonic time unset unless the live adapter supplies it", () => {
  const parsed = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account,
      symbolId: "77",
      newQuotes: [{ id: "20", bid: "203450000", size: "100" }],
    },
  }, { symbols, receivedAtMs: 200 });
  assert.equal(Object.hasOwn(parsed, "receivedAtMonotonicMs"), false);
  assert.equal(parsed.sequenceAvailable, false);
});

test("rejects an explicitly invalid monotonic receive timestamp", () => {
  const message = {
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account,
      symbolId: "77",
      newQuotes: [{ id: "19", bid: "203450000", size: "100" }],
    },
  };
  assert.throws(() => parse(message, { symbols, receivedAtMs: 200, receivedAtMonotonicMs: Number.NaN }),
    /Invalid monotonic receive timestamp/);
});

test("accepts wall-clock receive-time regression when monotonic arrival time advances", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const first = parse({ payloadType: 2155, payload: { ctidTraderAccountId: account, symbolId: "77", newQuotes: [{ id: "21", bid: "203450000", size: "100" }] } }, { symbols, receivedAtMs: 200, receivedAtMonotonicMs: 10 });
  const book = applyCtraderDepthDelta(null, first);
  const next = parse({ payloadType: 2155, payload: { ctidTraderAccountId: account, symbolId: "77", newQuotes: [{ id: "22", ask: "203460000", size: "100" }] } }, { symbols, receivedAtMs: 199, receivedAtMonotonicMs: 11 });
  const updated = applyCtraderDepthDelta(book, next);
  assert.equal(updated.receivedAtMs, 199);
  assert.equal(updated.receivedAtMonotonicMs, 11);
  assert.equal(updated.quotes.length, 2);
  assert.throws(() => applyCtraderDepthDelta(book, { ...next, receivedAtMs: Number.NaN }), /Invalid cTrader depth receive timestamp/);
});

test("rejects cTrader depth deltas when monotonic receive time moves backwards", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const first = parse({ payloadType: 2155, payload: { ctidTraderAccountId: account, symbolId: "77", newQuotes: [{ id: "31", bid: "203450000", size: "100" }] } }, { symbols, receivedAtMs: 200, receivedAtMonotonicMs: 10 });
  const book = applyCtraderDepthDelta(null, first);
  const next = parse({ payloadType: 2155, payload: { ctidTraderAccountId: account, symbolId: "77", newQuotes: [{ id: "32", ask: "203460000", size: "100" }] } }, { symbols, receivedAtMs: 201, receivedAtMonotonicMs: 9 });
  assert.throws(() => applyCtraderDepthDelta(book, next), /monotonic receive time moved backwards/);
  assert.throws(() => applyCtraderDepthDelta(null, { ...first, receivedAtMonotonicMs: Number.NaN }), /Invalid cTrader monotonic receive timestamp/);
});

test("does not mix cTrader depth deltas from different account or symbol identities", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const first = parse({
    payloadType: 2155,
    payload: { ctidTraderAccountId: account, symbolId: "77", newQuotes: [{ id: "1", bid: "203450000", size: "100" }] },
  }, { symbols });
  const book = applyCtraderDepthDelta(null, first);
  const otherAccount = parse({
    payloadType: 2155,
    payload: { ctidTraderAccountId: "67890", symbolId: "77", newQuotes: [{ id: "2", bid: "203450000", size: "100" }] },
  }, { symbols });
  assert.throws(() => applyCtraderDepthDelta(book, otherAccount), /identity changed/);
});


test("bounds retained cTrader depth quote state", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const previous = {
    provider: "ctrader_open_api",
    ctidTraderAccountId: account,
    symbolId: "77",
    symbol: "XAUUSD",
    quotes: Array.from({ length: 20_000 }, (_, index) => ({
      id: String(index + 1), side: "bid", price: "2034.5", size: "1",
    })),
    bids: [],
    asks: [],
  };
  const event = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account,
      symbolId: "77",
      newQuotes: [{ id: "20001", bid: "203450000", size: "100" }],
    },
  }, { symbols });
  assert.throws(() => applyCtraderDepthDelta(previous, event), /retained quote limit/);
});


test("rejects duplicate or malformed quote state when applying normalized cTrader depth deltas", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const event = {
    type: "depth_delta", provider: "ctrader_open_api", ctidTraderAccountId: account,
    symbolId: "77", symbol: "XAUUSD", receivedAtMs: 10,
    newQuotes: [{ id: "2", side: "bid", price: "2034.5", size: "1" }],
    deletedQuotes: [],
  };
  assert.throws(() => applyCtraderDepthDelta({
    provider: "ctrader_open_api", ctidTraderAccountId: account, symbolId: "77",
    symbol: "XAUUSD", receivedAtMs: 1,
    quotes: [
      { id: "1", side: "bid", price: "2034.5", size: "1" },
      { id: "1", side: "ask", price: "2034.6", size: "1" },
    ],
  }, event), /Invalid or duplicate quote in previous/);
  assert.throws(() => applyCtraderDepthDelta(null, {
    ...event,
    newQuotes: [event.newQuotes[0], event.newQuotes[0]],
  }), /Invalid or duplicate normalized/);
  assert.throws(() => applyCtraderDepthDelta({
    provider: "ctrader_open_api", ctidTraderAccountId: account, symbolId: "77",
    symbol: "XAUUSD", receivedAtMs: 1,
    quotes: [{ id: "1", side: "bid", price: "2034.5", size: "1" }],
  }, {
    ...event, deletedQuotes: ["1", "1"],
  }), /Invalid or duplicate cTrader deleted quote ID/);
});


test("rejects zero-size quotes at the depth-book application boundary", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const base = {
    type: "depth_delta", provider: "ctrader_open_api", ctidTraderAccountId: account,
    symbolId: "77", symbol: "XAUUSD", receivedAtMs: 1, deletedQuotes: [],
  };
  assert.throws(() => applyCtraderDepthDelta(null, {
    ...base, newQuotes: [{ id: "92", side: "bid", price: "2034.5", size: "0" }],
  }), /Invalid or duplicate normalized cTrader depth quote/);
  assert.throws(() => applyCtraderDepthDelta({
    provider: "ctrader_open_api", ctidTraderAccountId: account, symbolId: "77",
    symbol: "XAUUSD", receivedAtMs: 0,
    quotes: [{ id: "93", side: "bid", price: "2034.5", size: "0" }],
  }, { ...base, newQuotes: [] }), /Invalid or duplicate quote in previous/);
});

test("accepts canonical decimal strings in retained cTrader depth quote state", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const book = applyCtraderDepthDelta(null, {
    type: "depth_delta", provider: "ctrader_open_api", ctidTraderAccountId: account,
    symbolId: "77", symbol: "XAUUSD", receivedAtMs: 1,
    newQuotes: [{ id: "90", side: "bid", price: "2034.5", size: "0.5" }],
    deletedQuotes: [],
  });
  assert.deepEqual(book.bids, [{ price: "2034.5", size: "0.5" }]);
  assert.throws(() => applyCtraderDepthDelta(null, {
    type: "depth_delta", provider: "ctrader_open_api", ctidTraderAccountId: account,
    symbolId: "77", symbol: "XAUUSD", receivedAtMs: 1,
    newQuotes: [{ id: "91", side: "bid", price: "2e3", size: "1" }],
    deletedQuotes: [],
  }), /Invalid or duplicate normalized cTrader depth quote/);
});


test("cTrader market parser enforces the positive signed 64-bit account ID boundary", () => {
  const base = {
    payloadType: 2131,
    payload: { ctidTraderAccountId: "9223372036854775807", symbolId: "1", bid: "108765", ask: "108779" },
  };
  assert.equal(parse(base, { symbols }).ctidTraderAccountId, "9223372036854775807");
  for (const accountId of ["0", "-1", "9223372036854775808", "18446744073709551615"]) {
    assert.throws(
      () => parse({ ...base, payload: { ...base.payload, ctidTraderAccountId: accountId } }, { symbols }),
      /Invalid cTrader account id/,
    );
  }
});


test("cTrader depth application rejects a quote ID added and deleted in the same event", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  assert.throws(() => applyCtraderDepthDelta(null, {
    type: "depth_delta",
    provider: "ctrader_open_api",
    ctidTraderAccountId: account,
    symbolId: "77",
    symbol: "XAUUSD",
    receivedAtMs: 1,
    newQuotes: [{ id: "94", side: "bid", price: "2034.5", size: "1" }],
    deletedQuotes: ["94"],
  }), /cannot be both added and deleted in one event/);
});


test("rejects a cTrader quote ID changing bid/ask side without a delete event", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const first = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account, symbolId: "77",
      newQuotes: [{ id: "501", bid: "203450000", size: "100" }],
    },
  }, { symbols, receivedAtMs: 100 });
  const previous = applyCtraderDepthDelta(null, first);
  const sideFlip = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account, symbolId: "77",
      newQuotes: [{ id: "501", ask: "203460000", size: "100" }],
    },
  }, { symbols, receivedAtMs: 200 });

  assert.throws(
    () => applyCtraderDepthDelta(previous, sideFlip),
    /quote side changed without a preceding delete/,
  );
  assert.deepEqual(previous.bids, [{ price: "2034.5", size: "1" }]);
  assert.deepEqual(previous.asks, []);
});


test("cTrader depth reducer rejects deletes for quote IDs absent from the observed book", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const first = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account,
      symbolId: "77",
      newQuotes: [{ id: "9001", bid: "203450000", size: "100" }],
      deletedQuotes: [],
    },
  }, { symbols, receivedAtMs: 100 });
  const previous = applyCtraderDepthDelta(null, first);
  const unknownDelete = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account,
      symbolId: "77",
      newQuotes: [],
      deletedQuotes: ["9999"],
    },
  }, { symbols, receivedAtMs: 200 });
  assert.throws(
    () => applyCtraderDepthDelta(previous, unknownDelete),
    /delete references an unknown quote ID/,
  );
  assert.deepEqual(previous.quotes.map(quote => quote.id), ["9001"]);
});

test("cTrader depth reducer removes a known quote and preserves the remaining side", async () => {
  const { applyCtraderDepthDelta } = await import("./ctrader-openapi-adapter.mjs");
  const first = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account,
      symbolId: "77",
      newQuotes: [
        { id: "9101", bid: "203450000", size: "100" },
        { id: "9102", ask: "203460000", size: "200" },
      ],
      deletedQuotes: [],
    },
  }, { symbols, receivedAtMs: 100 });
  const previous = applyCtraderDepthDelta(null, first);
  const removeBid = parse({
    payloadType: 2155,
    payload: {
      ctidTraderAccountId: account,
      symbolId: "77",
      newQuotes: [],
      deletedQuotes: ["9101"],
    },
  }, { symbols, receivedAtMs: 200 });
  const next = applyCtraderDepthDelta(previous, removeBid);
  assert.deepEqual(next.bids, []);
  assert.deepEqual(next.asks, [{ price: "2034.6", size: "2" }]);
  assert.deepEqual(previous.bids, [{ price: "2034.5", size: "1" }]);
});
