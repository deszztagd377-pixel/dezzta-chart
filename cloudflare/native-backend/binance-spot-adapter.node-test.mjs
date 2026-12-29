import test from "node:test";
import { createBinanceSpotIngestEnvelope } from "./binance-spot-adapter.mjs";
import assert from "node:assert/strict";
import {
  parseBinanceSpotMessage, createBinanceSpotDepthBook, applyBinanceSpotDepthUpdate,
  getBinanceSpotBestBidAsk,
} from "./binance-spot-adapter.mjs";

const allowedSymbols = new Set(["BTCUSDT"]);
const depthEvent = (firstUpdateId, finalUpdateId, bids = [], asks = []) => ({
  type: "depth_update", provider: "binance_spot", symbol: "BTCUSDT",
  firstUpdateId, finalUpdateId, eventTimeMs: 1797076850000, bids, asks,
});

test("trade parser preserves maker flag and derives taker side correctly", () => {
  const parsed = parseBinanceSpotMessage({
    e: "trade", s: "BTCUSDT", t: 9, p: "100.00", q: "0.25", T: 1797076850000, m: true,
  }, { allowedSymbols });
  assert.equal(parsed.buyerIsMaker, true);
  assert.equal(parsed.takerSide, "sell");
  assert.equal(parsed.price, "100.00");
});

test("aggregate trade parser preserves unsigned 64-bit IDs without Number precision loss", () => {
  const parsed = parseBinanceSpotMessage({
    e: "aggTrade", s: "BTCUSDT",
    a: "9007199254740993", f: "9007199254740992", l: "9007199254740993",
    p: "100.00", q: "0.25", T: 1797076850000, m: false,
  }, { allowedSymbols });
  assert.equal(parsed.tradeId, "9007199254740993");
  assert.equal(parsed.firstTradeId, "9007199254740992");
  assert.equal(parsed.lastTradeId, "9007199254740993");
  assert.equal(parsed.takerSide, "buy");
});

test("aggregate trade parser rejects IDs outside the unsigned 64-bit provider range", () => {
  assert.throws(() => parseBinanceSpotMessage({
    e: "aggTrade", s: "BTCUSDT",
    a: "18446744073709551616", f: "18446744073709551616", l: "18446744073709551616",
    p: "100", q: "1", T: 1797076850000, m: false,
  }, { allowedSymbols }), /Invalid trade id/);
});

test("combined stream unwraps kline and retains volume fields", () => {
  const parsed = parseBinanceSpotMessage({
    stream: "btcusdt@kline_1m",
    data: { e: "kline", E: 1797076850000, k: {
      s: "BTCUSDT", i: "1m", t: 1797076800000, T: 1797076859999,
      o: "100", h: "105", l: "99", c: "104", v: "12.5", q: "1300",
      n: 42, V: "7.5", Q: "780", x: false,
    } },
  }, { allowedSymbols });
  assert.equal(parsed.type, "kline");
  assert.equal(parsed.baseVolume, "12.5");
  assert.equal(parsed.takerBuyBaseVolume, "7.5");
  assert.equal(parsed.closed, false);
});

test("kline rejects taker-buy base or quote volume above total volume", () => {
  const base = {
    e: "kline", E: 1797076850000, k: {
      s: "BTCUSDT", i: "1m", t: 1797076800000, T: 1797076859999,
      o: "100", h: "105", l: "99", c: "104", v: "12.5", q: "1300",
      n: 42, V: "7.5", Q: "780", x: false,
    },
  };
  assert.throws(() => parseBinanceSpotMessage({
    ...base, k: { ...base.k, V: "12.5001" },
  }, { allowedSymbols }), /taker-buy volume exceeds total volume/);
  assert.throws(() => parseBinanceSpotMessage({
    ...base, k: { ...base.k, Q: "1300.01" },
  }, { allowedSymbols }), /taker-buy volume exceeds total volume/);
  assert.doesNotThrow(() => parseBinanceSpotMessage(base, { allowedSymbols }));
});

test("book ticker validates bid and ask decimal fields", () => {
  const parsed = parseBinanceSpotMessage({
    e: "bookTicker", s: "BTCUSDT", u: 100, b: "99.9", B: "2.0", a: "100.1", A: "3.0",
  }, { allowedSymbols });
  assert.equal(parsed.bidPrice, "99.9");
  assert.equal(parsed.askQuantity, "3.0");
});

test("rejects symbols outside explicit allow-list and malformed numeric payloads", () => {
  assert.throws(() => parseBinanceSpotMessage({
    e: "trade", s: "ETHUSDT", t: 1, p: "1", q: "1", T: 1797076850000, m: false,
  }, { allowedSymbols }), /Unknown or disallowed/);
  assert.throws(() => parseBinanceSpotMessage({
    e: "trade", s: "BTCUSDT", t: 1, p: "1e2", q: "1", T: 1797076850000, m: false,
  }, { allowedSymbols }), /Invalid trade price/);
});

test("depth bootstrap bridges snapshot id and applies exact decimal levels", () => {
  const book = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [["99", "2"]], asks: [["101", "3"]],
  }, [depthEvent(99, 101, [["99", "0"], ["100", "1.25"]], [["101", "0"], ["102", "4"]])],
  { symbol: "BTCUSDT" });
  assert.equal(book.status, "ready");
  assert.equal(book.updateId, 101);
  assert.deepEqual(book.bids, [["100", "1.25"]]);
  assert.deepEqual(book.asks, [["102", "4"]]);
  assert.equal(book.partialDepth, true);
});


test("rejects zero-quantity REST snapshot levels while preserving zero-quantity delta deletions", () => {
  for (const snapshot of [
    { lastUpdateId: 100, bids: [["99", "0"]], asks: [["101", "3"]] },
    { lastUpdateId: 100, bids: [["99", "2"]], asks: [["101", "0"]] },
  ]) {
    assert.throws(
      () => createBinanceSpotDepthBook(snapshot, [], { symbol: "BTCUSDT" }),
      /snapshot (bids|asks) quantity/,
    );
  }
  const book = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [["99", "2"]], asks: [["101", "3"]],
  }, [depthEvent(100, 101, [["99", "0"]])], { symbol: "BTCUSDT" });
  assert.equal(book.status, "ready");
  assert.deepEqual(book.bids, []);
});

test("depth bootstrap waits when no event bridges snapshot and rejects an initial gap", () => {
  const snapshot = { lastUpdateId: 100, bids: [], asks: [] };
  assert.equal(createBinanceSpotDepthBook(snapshot, [], { symbol: "BTCUSDT" }).status, "syncing");
  assert.equal(createBinanceSpotDepthBook(snapshot, [depthEvent(102, 103)], { symbol: "BTCUSDT" }).reason,
    "initial_sequence_gap");
});

test("depth bootstrap rejects a buffered event from another symbol instead of silently filtering it", () => {
  const wrongSymbol = { ...depthEvent(101, 101), symbol: "ETHUSDT" };
  assert.throws(
    () => createBinanceSpotDepthBook({
      lastUpdateId: 100, bids: [], asks: [],
    }, [wrongSymbol], { symbol: "BTCUSDT" }),
    /does not match the expected Spot symbol/,
  );
});

test("depth bootstrap rejects a crossed initial snapshot after sequence synchronization", () => {
  const result = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [["101", "2"]], asks: [["100", "3"]],
  }, [depthEvent(100, 101)], { symbol: "BTCUSDT" });
  assert.deepEqual(result, {
    status: "resync_required", reason: "crossed_book", updateId: 101,
  });
});

test("depth bootstrap rejects a buffered update that crosses the initial book", () => {
  const result = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [["99", "2"]], asks: [["101", "3"]],
  }, [depthEvent(100, 101, [["99", "0"], ["101", "4"]], [["101", "0"], ["100.5", "3"]])],
  { symbol: "BTCUSDT" });
  assert.deepEqual(result, {
    status: "resync_required", reason: "crossed_book", updateId: 101,
  });
});

test("depth update ignores duplicates and detects missing update ranges", () => {
  const book = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [["99", "2"]], asks: [["101", "3"]],
  }, [depthEvent(100, 101)], { symbol: "BTCUSDT" });
  const duplicate = applyBinanceSpotDepthUpdate(book, depthEvent(100, 101, [["99", "8"]]));
  assert.equal(duplicate, book);
  const gap = applyBinanceSpotDepthUpdate(book, depthEvent(103, 104));
  assert.equal(gap.status, "resync_required");
  assert.equal(gap.reason, "sequence_gap");
});

test("direct depth-engine calls reject malformed levels and invalid event timestamps without mutating the book", () => {
  const book = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [["99", "2"]], asks: [["101", "3"]],
  }, [depthEvent(100, 101)], { symbol: "BTCUSDT" });
  const malformed = [
    { ...depthEvent(102, 102, [["NaN", "1"]]), eventTimeMs: 1797076850000 },
    { ...depthEvent(102, 102, [["100", "Infinity"]]), eventTimeMs: 1797076850000 },
    { ...depthEvent(102, 102), eventTimeMs: 0 },
    { ...depthEvent(102, 102, [["100", "1"]]), asks: [["101", "-1"]] },
  ];
  for (const event of malformed) {
    assert.throws(() => applyBinanceSpotDepthUpdate(book, event), /Invalid (depth (bids|asks)|Binance Spot depth event)/);
  }
  assert.deepEqual(book.bids, [["99", "2"]]);
  assert.deepEqual(book.asks, [["101", "3"]]);
  assert.equal(book.updateId, 101);
});

test("sequence-contiguous depth updates that lock or cross the two-sided book require resynchronization", () => {
  const book = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [["99", "2"]], asks: [["101", "3"]],
  }, [depthEvent(100, 101)], { symbol: "BTCUSDT" });
  const crossed = applyBinanceSpotDepthUpdate(book, depthEvent(
    102, 102, [["99", "0"], ["101", "4"]], [["101", "0"], ["100.5", "3"]],
  ));
  assert.deepEqual(crossed, {
    status: "resync_required", reason: "crossed_book", updateId: 101,
  });
  assert.deepEqual(book.bids, [["99", "2"]], "the previously accepted snapshot remains immutable");
  assert.deepEqual(book.asks, [["101", "3"]], "the previously accepted snapshot remains immutable");
});

test("depth updates are numerically sorted without floating-point conversion", () => {
  const book = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [["9.9", "1"], ["10.01", "2"]], asks: [["11", "1"]],
  }, [depthEvent(101, 101)], { symbol: "BTCUSDT" });
  assert.deepEqual(book.bids.map(([price]) => price), ["10.01", "9.9"]);
});

test("depth bootstrap preserves arrival order instead of sorting away a sequence gap", () => {
  const outOfOrder = [
    depthEvent(102, 103, [["98", "1"]]),
    depthEvent(100, 101, [["99", "1"]]),
  ];
  const result = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [], asks: [],
  }, outOfOrder, { symbol: "BTCUSDT" });
  assert.equal(result.status, "resync_required");
  assert.equal(result.reason, "initial_sequence_gap");
});

test("accepts the documented Spot bookTicker payload without an event type", () => {
  const parsed = parseBinanceSpotMessage({
    u: 400900217, s: "BTCUSDT", b: "25.35190000", B: "31.21000000",
    a: "25.36520000", A: "40.66000000",
  }, { allowedSymbols });
  assert.equal(parsed.type, "book_ticker");
  assert.equal(parsed.updateId, 400900217);
  assert.equal(parsed.eventTimeMs, null);
});

test("derives exact best bid, ask and spread from synchronized depth", () => {
  const top = getBinanceSpotBestBidAsk({
    status: "ready", symbol: "BTCUSDT", updateId: 42,
    bids: [["100.000", "2.0"], ["99.9", "3"]],
    asks: [["100.015", "1.0"], ["100.02", "4"]],
    partialDepth: true,
  });
  assert.deepEqual(top, {
    status: "ready", symbol: "BTCUSDT", updateId: 42,
    bidPrice: "100.000", bidQuantity: "2.0",
    askPrice: "100.015", askQuantity: "1.0", spread: "0.015",
  });
});

test("does not derive top-of-book from unsynchronized, empty or crossed books", () => {
  assert.equal(getBinanceSpotBestBidAsk({
    status: "syncing", symbol: "BTCUSDT", updateId: 42,
    bids: [["100", "1"]], asks: [["101", "1"]],
  }), null);
  assert.equal(getBinanceSpotBestBidAsk({
    status: "ready", symbol: "BTCUSDT", updateId: 42,
    bids: [], asks: [["101", "1"]],
  }), null);
  assert.equal(getBinanceSpotBestBidAsk({
    status: "ready", symbol: "BTCUSDT", updateId: 42,
    bids: [["101", "1"]], asks: [["100", "1"]],
  }), null);
});

test("rejects unsorted bid or ask levels before deriving top-of-book", () => {
  assert.throws(() => getBinanceSpotBestBidAsk({
    status: "ready", symbol: "BTCUSDT", updateId: 42,
    bids: [["99", "1"], ["100", "2"]],
    asks: [["101", "1"], ["102", "2"]],
  }), /bids are not sorted best-first/);
  assert.throws(() => getBinanceSpotBestBidAsk({
    status: "ready", symbol: "BTCUSDT", updateId: 42,
    bids: [["100", "1"], ["99", "2"]],
    asks: [["102", "1"], ["101", "2"]],
  }), /asks are not sorted best-first/);
});

test("live depth book remains capped at 5,000 levels per side as new prices arrive", () => {
  const snapshotBids = Array.from({ length: 5_000 }, (_, index) => [
    String(10_000 - index), "1",
  ]);
  const snapshotAsks = Array.from({ length: 5_000 }, (_, index) => [
    String(20_000 + index), "1",
  ]);
  const incomingBids = Array.from({ length: 5_000 }, (_, index) => [
    String(index + 1), "2",
  ]);
  const incomingAsks = Array.from({ length: 5_000 }, (_, index) => [
    String(25_000 + index), "2",
  ]);
  const book = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: snapshotBids, asks: snapshotAsks,
  }, [depthEvent(101, 101, incomingBids, incomingAsks)], { symbol: "BTCUSDT" });
  assert.equal(book.status, "ready");
  assert.equal(book.bids.length, 5_000);
  assert.equal(book.asks.length, 5_000);
  assert.equal(book.bids[0][0], "10000");
  assert.equal(book.bids.at(-1)[0], "5001");
  assert.equal(book.asks[0][0], "20000");
  assert.equal(book.asks.at(-1)[0], "24999");
  assert.equal(getBinanceSpotBestBidAsk(book).bidPrice, "10000");
  assert.equal(getBinanceSpotBestBidAsk(book).askPrice, "20000");
});

test("rejects non-boolean trade maker and kline closed flags", () => {
  assert.throws(() => parseBinanceSpotMessage({
    e: "trade", s: "BTCUSDT", t: 1, p: "100", q: "1", T: 1797076850000, m: "true",
  }, { allowedSymbols }), /maker flag/);
  assert.throws(() => parseBinanceSpotMessage({
    e: "kline", E: 1797076850000, k: {
      s: "BTCUSDT", i: "1m", t: 1797076800000, T: 1797076859999,
      o: "100", h: "101", l: "99", c: "100", v: "1", q: "100",
      n: 1, V: "0.5", Q: "50", x: "false",
    },
  }, { allowedSymbols }), /closed flag/);
});

test("parsed Binance Spot frames become canonical private-ingest envelopes", () => {
  const identity = {
    provider: "binance_spot", dataset: "SPOT", marketType: "spot",
    symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT",
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  };
  const envelope = createBinanceSpotIngestEnvelope({
    e: "trade", s: "BTCUSDT", t: 17, p: "100.25", q: "0.5",
    T: 1797076850000, m: false,
  }, { allowedSymbols, identity });
  assert.equal(envelope.identity.marketType, "spot");
  assert.equal(envelope.event.canonicalInstrumentId, identity.canonicalInstrumentId);
  assert.equal(envelope.event.takerSide, "buy");
  assert.equal(envelope.event.dataset, "SPOT");
  assert.throws(() => createBinanceSpotIngestEnvelope({
    e: "trade", s: "ETHUSDT", t: 18, p: "100", q: "1", T: 1797076850000, m: false,
  }, { allowedSymbols, identity }), /disallowed/);
});

test("Binance Spot adapter normalizes aggregate trade frames for lower-volume flow", () => {
  const frame = { stream: "btcusdt@aggTrade", data: {
    e: "aggTrade", E: 1_800_000_000_000, s: "BTCUSDT", a: 77,
    p: "100.25", q: "2.5", f: 100, l: 104, T: 1_800_000_000_001, m: true,
  } };
  const event = parseBinanceSpotMessage(frame, { allowedSymbols: new Set(["BTCUSDT"]) });
  assert.equal(event.type, "trade");
  assert.equal(event.tradeId, "77");
  assert.equal(event.firstTradeId, "100");
  assert.equal(event.lastTradeId, "104");
  assert.equal(event.aggregate, true);
  assert.equal(event.takerSide, "sell");
  assert.equal(event.quantity, "2.5");
});

test("depth bootstrap skips stale buffered events and applies the first bridging update", () => {
  const book = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [["99", "2"]], asks: [["101", "3"]],
  }, [
    depthEvent(98, 100, [["99", "9"]], []),
    depthEvent(101, 102, [["100", "1.5"]], [["102", "2.5"]]),
  ], { symbol: "BTCUSDT" });
  assert.equal(book.status, "ready");
  assert.equal(book.updateId, 102);
  assert.deepEqual(book.bids, [["100", "1.5"], ["99", "2"]]);
  assert.deepEqual(book.asks, [["101", "3"], ["102", "2.5"]]);
});

test("depth update accepts an overlapping range that covers the next required update ID", () => {
  const book = createBinanceSpotDepthBook({
    lastUpdateId: 100, bids: [["99", "2"]], asks: [["101", "3"]],
  }, [depthEvent(99, 101)], { symbol: "BTCUSDT" });
  const overlapping = applyBinanceSpotDepthUpdate(
    book,
    depthEvent(100, 102, [["99", "0"], ["100", "1.75"]], [["101", "0"], ["102", "2.75"]]),
  );
  assert.equal(overlapping.status, "ready");
  assert.equal(overlapping.updateId, 102);
  assert.deepEqual(overlapping.bids, [["100", "1.75"]]);
  assert.deepEqual(overlapping.asks, [["102", "2.75"]]);
});


test("one-minute Binance kline timestamps must align to the UTC minute boundary", () => {
  const base = {
    e: "kline", E: 1_797_076_850_000, k: {
      s: "BTCUSDT", i: "1m", t: 1_797_076_800_000, T: 1_797_076_859_999,
      o: "100", h: "105", l: "99", c: "104", v: "12.5", q: "1300",
      n: 42, V: "7.5", Q: "780", x: false,
    },
  };
  assert.equal(parseBinanceSpotMessage(base, { allowedSymbols }).openTimeMs, 1_797_076_800_000);
  for (const k of [
    { ...base.k, t: base.k.t + 1 },
    { ...base.k, T: base.k.T - 1 },
  ]) {
    assert.throws(
      () => parseBinanceSpotMessage({ ...base, k }, { allowedSymbols }),
      /Invalid one-minute kline time range/,
    );
  }
});


test("Binance Spot parser accepts Unicode exchange symbols from the explicit catalogue", () => {
  const symbol = "币安人生USDT";
  const parsed = parseBinanceSpotMessage({
    e: "trade", s: symbol, t: 9, p: "100.00", q: "0.25",
    T: 1_797_076_850_000, m: false,
  }, { allowedSymbols: new Set([symbol]) });
  assert.equal(parsed.symbol, symbol);
  assert.equal(parsed.takerSide, "buy");
});
