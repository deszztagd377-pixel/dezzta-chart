// Keep the new Strike adapter test suite reachable from the base branch CI path.
import "./strike-market-adapter.node-test.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  STRIKE_MARKET_WS_URL,
  createStrikeSubscribeMessages,
  parseStrikeMarketFrame,
} from "./strike-market-adapter.mjs";

test("legacy Strike adapter test path validates only the official L2 and trade contract", () => {
  assert.equal(STRIKE_MARKET_WS_URL, "wss://api.strikefinance.org/ws/price");
  assert.deepEqual(createStrikeSubscribeMessages("BTC-USD").map(item => item.channel), ["depth", "trade"]);
  assert.equal(parseStrikeMarketFrame({ result: null, id: 1 }, { symbol: "BTC-USD" }).length, 0);
});
