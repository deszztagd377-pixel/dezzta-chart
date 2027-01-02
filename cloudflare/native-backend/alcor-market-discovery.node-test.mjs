import test from "node:test";
import assert from "node:assert/strict";
import { selectAlcorDiagnosticMarket, selectAlcorDiagnosticMarketAcrossChains } from "./alcor-market-discovery.mjs";

test("Alcor diagnostic selects the most active market and derives its symbol from the catalogue", () => {
  const selected = selectAlcorDiagnosticMarket([
    { id: "2", paused: 0, base: { symbol: "BNB", paused: 0 }, quote: { symbol: "USDC", paused: 0 }, day: { trades: 6, quote_volume: "40122461" } },
    { id: "4", paused: 0, base: { symbol: "ETH", paused: 0 }, quote: { symbol: "USDC", paused: 0 }, day: { trades: 9, quote_volume: "129606991" } },
    { id: "1", paused: 0, base: { symbol: "USDC", paused: 0 }, quote: { symbol: "USDT", paused: 0 }, day: { trades: 6, quote_volume: "30168034" } },
  ]);
  assert.deepEqual(selected, {
    chain: "telos",
    marketId: "4",
    symbol: "ETH-USDC",
    dayTrades: "9",
    dayQuoteVolumeRaw: "129606991",
  });
});

test("Alcor market selection excludes paused, malformed and inactive markets", () => {
  const selected = selectAlcorDiagnosticMarket([
    { id: "9", paused: 1, base: { symbol: "SOL", paused: 0 }, quote: { symbol: "USDC", paused: 0 }, day: { trades: 100, quote_volume: "999999999" } },
    { id: "8", paused: 0, base: { symbol: "POL", paused: 0 }, quote: { symbol: "USDC", paused: 0 }, day: { trades: 0, quote_volume: "0" } },
    { id: "7", paused: 0, base: { symbol: "SUI", paused: 1 }, quote: { symbol: "USDC", paused: 0 }, day: { trades: 99, quote_volume: "999999999" } },
    { id: "6", paused: 0, base: { symbol: "NEAR", paused: 0 }, quote: { symbol: "USDC", paused: 0 }, day: { trades: "2", quote_volume: "100" } },
  ]);
  assert.equal(selected.marketId, "6");
  assert.equal(selected.symbol, "NEAR-USDC");
});

test("Alcor diagnostic compares active markets across Telos, WAX and XPR without mixing venue identities", () => {
  const selected = selectAlcorDiagnosticMarketAcrossChains([
    { chain: "telos", markets: [
      { id: "4", paused: 0, base: { symbol: "ETH", paused: 0 }, quote: { symbol: "USDC", paused: 0 }, day: { trades: 9, quote_volume: "78457943" } },
    ] },
    { chain: "wax", markets: [
      { id: "7", paused: 0, base: { symbol: "POL", paused: 0 }, quote: { symbol: "USDT", paused: 0 }, day: { trades: 916, quote_volume: "15523170" } },
    ] },
    { chain: "xpr", markets: [
      { id: "8", paused: 0, base: { symbol: "ETH", paused: 0 }, quote: { symbol: "USDC", paused: 0 }, day: { trades: 230, quote_volume: "882732081" } },
    ] },
  ]);
  assert.equal(selected.chain, "wax");
  assert.equal(selected.marketId, "7");
  assert.equal(selected.symbol, "POL-USDT");
  assert.equal(selected.dayTrades, "916");
});

test("Alcor market selection fails closed when the catalogue has no valid active market", () => {
  assert.throws(() => selectAlcorDiagnosticMarket([
    { id: "1", paused: 0, base: { symbol: "BTC", paused: 0 }, quote: { symbol: "USDT", paused: 0 }, day: { trades: "0", quote_volume: "0" } },
    { id: "2", paused: 1, base: { symbol: "ETH", paused: 0 }, quote: { symbol: "USDC", paused: 0 }, day: { trades: "10", quote_volume: "1000" } },
  ]), /no active market/);
  assert.throws(() => selectAlcorDiagnosticMarket({}), /must be an array/);
});
