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
  assert.equal(result.symbol, "XAUUSD");
  assert.deepEqual(result.newQuotes, [
    { id: "9001", side: "bid", price: "2034.5", size: "12.5" },
    { id: "9002", side: "ask", price: "2034.61", size: "3" },
  ]);
  assert.deepEqual(result.deletedQuotes, ["8999"]);
  assert.equal(result.sequenceAvailable, false);
});

test("accepts empty depth delta arrays omitted by JSON serialization", () => {
  const result = parse({
    payloadType: 2155,
    payload: { ctidTraderAccountId: account, symbolId: "77" },
  }, { symbols });
  assert.deepEqual(result.newQuotes, []);
  assert.deepEqual(result.deletedQuotes, []);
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
