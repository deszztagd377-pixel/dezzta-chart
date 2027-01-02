import test from "node:test";
import assert from "node:assert/strict";
import {
  STRIKE_MARKET_WS_URL,
  createStrikeSubscribeMessages,
  createStrikeDepthSnapshotUrl,
  createStrikeTradesUrl,
  parseStrikeRestTrades,
  parseStrikeDepthSnapshot,
  parseStrikeMarketFrame,
} from "./strike-market-adapter.mjs";

test("Strike uses documented public market WebSocket and REST depth snapshot contracts", () => {
  assert.equal(STRIKE_MARKET_WS_URL, "wss://api.strikefinance.org/ws/price");
  assert.deepEqual(createStrikeSubscribeMessages("BTC-USD"), [
    { method: "subscribe", channel: "depth", symbol: "BTC-USD", id: 1 },
    { method: "subscribe", channel: "trade", symbol: "BTC-USD", id: 2 },
  ]);
  assert.equal(
    createStrikeDepthSnapshotUrl("BTC-USD"),
    "https://api.strikefinance.org/price/v2/depth?symbol=BTC-USD&limit=1000",
  );
});

test("Strike depth snapshot preserves aggregated L2 levels and uint64 snapshot sequence", () => {
  const snapshot = parseStrikeDepthSnapshot({
    lastUpdateId: "18446744073709551610",
    T: 1797076850000,
    bids: [["100.25", "2.5"], ["100", "3"]],
    asks: [["100.5", "1.75"]],
  }, { symbol: "BTC-USD", marketType: "perpetual" });
  assert.equal(snapshot.type, "book_snapshot");
  assert.equal(snapshot.orderGranularity, "aggregated");
  assert.equal(snapshot.sequence, "18446744073709551610");
  assert.deepEqual(snapshot.bids, [
    { price: "100.25", quantity: "2.5" },
    { price: "100", quantity: "3" },
  ]);
});

test("Strike depth updates use pu continuity and preserve zero-quantity deletions", () => {
  const event = parseStrikeMarketFrame({
    e: "depthUpdate", E: 1797076851100, T: 1797076851050, s: "BTC-USD",
    U: "9007199254740994", u: "9007199254740996", pu: "9007199254740993",
    b: [["100", "0"], ["99.5", "2"]], a: null,
  }, { symbol: "BTC-USD", marketType: "perpetual" })[0];
  assert.equal(event.type, "book_delta");
  assert.equal(event.sequence, "9007199254740996");
  assert.equal(event.beginSequence, "9007199254740993");
  assert.equal(event.previousSequence, "9007199254740993");
  assert.equal(event.asks, null);
  assert.equal(event.bids[0].quantity, "0");
  assert.equal(event.granularity, "aggregated_price_level");
});

test("Strike trade prints preserve execution ID, per-symbol sequence, aggressor side and liquidation classification", () => {
  const event = parseStrikeMarketFrame({
    e: "trade", E: 1797076851200, T: 1797076851150, s: "BTC-USD",
    t: "3050186", seq: "150458", p: "58888", q: "0.01328",
    m: false, order_type: "liquidation",
  }, { symbol: "BTC-USD", marketType: "perpetual" })[0];
  assert.equal(event.type, "trade");
  assert.equal(event.tradeId, "3050186");
  assert.equal(event.sequence, "150458");
  assert.equal(event.aggressorSide, "buy");
  assert.equal(event.orderType, "liquidation");
  assert.equal(event.executionClassification, "on_book_liquidation");
});

test("Strike ignores newline-batched subscription acknowledgements", () => {
  assert.deepEqual(
    parseStrikeMarketFrame('{"id":1,"result":null}\n{"id":2,"result":null}', { symbol: "BTC-USD" }),
    [],
  );
});

test("Strike ignores subscription acknowledgements and rejects malformed or mismatched events", () => {
  assert.deepEqual(parseStrikeMarketFrame({ result: null, id: 1 }, { symbol: "BTC-USD" }), []);
  assert.throws(() => parseStrikeMarketFrame({
    e: "depthUpdate", E: 1797076851100, T: 1797076851050, s: "ETH-USD",
    U: "10", u: "10", pu: "9", b: [], a: [],
  }, { symbol: "BTC-USD" }), /symbol does not match/);
  assert.throws(() => parseStrikeMarketFrame({
    e: "depthUpdate", E: 1797076851100, T: 1797076851050, s: "BTC-USD",
    U: "11", u: "10", pu: "9", b: [], a: [],
  }, { symbol: "BTC-USD" }), /sequence range/);
  assert.throws(() => parseStrikeMarketFrame({
    e: "trade", E: 1797076851200, T: 1797076851150, s: "BTC-USD",
    t: "1", seq: "1", p: "100", q: "1", m: "false", order_type: "fill",
  }, { symbol: "BTC-USD" }), /maker-side flag/);
});

test("Strike raw REST and WebSocket JSON preserve uint64 numeric tokens above Number.MAX_SAFE_INTEGER", () => {
  const snapshot = parseStrikeDepthSnapshot(
    '{"lastUpdateId":9007199254740993,"T":1797076850000,"bids":[],"asks":[]}',
    { symbol: "BTC-USD", marketType: "perpetual" },
  );
  assert.equal(snapshot.sequence, "9007199254740993");

  const event = parseStrikeMarketFrame(
    '{"e":"depthUpdate","E":1797076851100,"T":1797076851050,"s":"BTC-USD","U":9007199254740994,"u":9007199254740996,"pu":9007199254740993,"b":[],"a":[]}',
    { symbol: "BTC-USD", marketType: "perpetual" },
  )[0];
  assert.equal(event.firstSequence, "9007199254740994");
  assert.equal(event.sequence, "9007199254740996");
  assert.equal(event.previousSequence, "9007199254740993");

  const trade = parseStrikeMarketFrame(
    '{"e":"trade","E":1797076851200,"T":1797076851150,"s":"BTC-USD","t":9007199254740993,"seq":9007199254740995,"p":"100","q":"1","m":false,"order_type":"fill"}',
    { symbol: "BTC-USD", marketType: "perpetual" },
  )[0];
  assert.equal(trade.tradeId, "9007199254740993");
  assert.equal(trade.sequence, "9007199254740995");
});

test("Strike raw REST trade JSON preserves uint64 IDs and sequences above Number.MAX_SAFE_INTEGER", () => {
  const trades = parseStrikeRestTrades(
    '[{"id":9007199254740993,"seq":9007199254740995,"price":"100.25","qty":"0.5","quoteQty":"50.125","time":1797076851200,"isBuyerMaker":false,"order_type":"fill"}]',
    { symbol: "BTC-USD", marketType: "perpetual" },
  );
  assert.equal(trades[0].tradeId, "9007199254740993");
  assert.equal(trades[0].sequence, "9007199254740995");
  assert.throws(() => parseStrikeRestTrades([{
    id: 9007199254740993, seq: "9007199254740995", price: "100.25", qty: "0.5",
    time: 1797076851200, isBuyerMaker: false, order_type: "fill",
  }], { symbol: "BTC-USD" }), /Invalid Strike REST trade id/);
});

test("Strike REST trade backfill uses fromSeq and normalizes documented response fields", () => {
  const url = new URL(createStrikeTradesUrl("BTC-USD", "9007199254740994", 1000));
  assert.equal(url.pathname, "/price/v2/trades");
  assert.equal(url.searchParams.get("symbol"), "BTC-USD");
  assert.equal(url.searchParams.get("fromSeq"), "9007199254740994");
  assert.equal(url.searchParams.get("limit"), "1000");

  const trades = parseStrikeRestTrades([
    { id: "9007199254740998", seq: "9007199254740995", price: "100.25", qty: "0.5", quoteQty: "50.125", time: 1797076851200, isBuyerMaker: false, order_type: "fill" },
    { id: "9007199254740997", seq: "9007199254740994", price: "100", qty: "0.25", quoteQty: "25", time: 1797076851100, isBuyerMaker: true, order_type: "liquidation" },
  ], { symbol: "BTC-USD", marketType: "perpetual" });
  assert.deepEqual(trades.map(item => item.sequence), ["9007199254740995", "9007199254740994"]);
  assert.equal(trades[0].tradeId, "9007199254740998");
  assert.equal(trades[0].takerSide, "buy");
  assert.equal(trades[1].takerSide, "sell");
  assert.equal(trades[1].executionClassification, "on_book_liquidation");
});
