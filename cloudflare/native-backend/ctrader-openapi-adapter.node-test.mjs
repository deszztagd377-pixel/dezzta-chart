import test from "node:test";
import assert from "node:assert/strict";
import { parseCtraderMarketDataMessage } from "./ctrader-openapi-adapter.mjs";

const parse = (message, options = {}) => parseCtraderMarketDataMessage(JSON.stringify(message), options);

const symbols = new Map([
  ["1", { symbolName: "EURUSD", digits: 5 }],
  ["77", { symbolName: "XAUUSD", digits: 2 }],
]);

test("parses cTrader spot quote and preserves exact scaled decimal values", () => {
  const result = parseCtraderMarketDataMessage(JSON.stringify({
    clientMsgId: "fixture-1",
    payloadType: 2131,
    payload: { symbolId: "1", bid: "108765", ask: "108779", timestamp: "1760000000000" },
  }), { symbols, receivedAtMs: 1760000000100 });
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
    payloadType: 2131, payload: { symbolId: 1, bid: 235050000 },
  }, { symbols });
  assert.equal(result.bid, "2350.5");
  assert.equal(result.ask, null);
});

test("parses depth quote deltas and converts size from cents to units", () => {
  const result = parseCtraderMarketDataMessage({
    payloadType: 2155,
    payload: {
      symbolId: "77",
      newQuotes: [
        { id: "9001", bid: "203450000", size: "1250" },
        { id: "9002", ask: "203460000", size: "300" },
      ],
      deletedQuotes: ["8999"],
    },
  }, { symbols });
  assert.equal(result.type, "depth_delta");
  assert.equal(result.symbol, "XAUUSD");
  assert.deepEqual(result.newQuotes, [
    { id: "9001", side: "bid", price: "2034.5", size: "12.5" },
    { id: "9002", side: "ask", price: "2034.6", size: "3" },
  ]);
  assert.deepEqual(result.deletedQuotes, ["8999"]);
  assert.equal(result.sequenceAvailable, false);
});

test("rejects unsupported payloads, unknown broker symbols and malformed prices", () => {
  assert.throws(() => parseCtraderMarketDataMessage({
    payloadType: 2106, payload: {},
  }, { symbols }), /only read-only market-data events/);
  assert.throws(() => parseCtraderMarketDataMessage({
    payloadType: 2131, payload: { symbolId: "999", bid: "1" },
  }, { symbols }), /explicit broker symbol map/);
  assert.throws(() => parseCtraderMarketDataMessage({
    payloadType: 2131, payload: { symbolId: "1", bid: "-1" },
  }, { symbols }), /Invalid spot bid/);
});

test("rejects malformed depth side, duplicate sides and excessive frame size", () => {
  assert.throws(() => parseCtraderMarketDataMessage({
    payloadType: 2155,
    payload: { symbolId: "77", newQuotes: [{ id: "1", bid: "2", ask: "3", size: "1" }], deletedQuotes: [] },
  }, { symbols }), /exactly one side/);
  assert.throws(() => parseCtraderMarketDataMessage({
    payloadType: 2155,
    payload: { symbolId: "77", newQuotes: [{ id: "1", size: "1" }], deletedQuotes: [] },
  }, { symbols }), /exactly one side/);
  assert.throws(() => parseCtraderMarketDataMessage(" ".repeat(20), { symbols, maxBytes: 10 }), /exceeds byte limit/);
});

test("requires explicit broker symbol map and valid receive timestamp", () => {
  assert.throws(() => parseCtraderMarketDataMessage({
    payloadType: 2131, payload: { symbolId: "1", bid: "100000" },
  }), /explicit broker symbol map/);
  assert.throws(() => parseCtraderMarketDataMessage({
    payloadType: 2131, payload: { symbolId: "1", bid: "100000" },
  }, { symbols, receivedAtMs: -1 }), /Invalid receive timestamp/);
});
