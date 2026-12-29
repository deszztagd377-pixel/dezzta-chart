import test from "node:test";
import assert from "node:assert/strict";
import { syncBinanceSpotCatalog } from "../cloudflare/native-backend/worker.mjs";

test("Binance catalogue sync cancels an oversized exchangeInfo stream at the 4 MiB boundary", async () => {
  let pulls = 0;
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      pulls += 1;
      if (pulls === 1) controller.enqueue(new Uint8Array(3_000_000));
      else if (pulls === 2) controller.enqueue(new Uint8Array(1_194_305));
      else controller.close();
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const db = {
    prepare() { return { bind() { return this; }, async run() { return { success: true }; } }; },
    async batch() { throw new Error("oversized exchangeInfo must not write the catalogue"); },
  };
  const response = await syncBinanceSpotCatalog(
    new Request("https://native-backend.internal/v1/owner/spot/catalog/sync", { method: "POST" }),
    {
      DB: db,
      WEBSOCKET_OWNER_UID: "owner",
      BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
    },
    async () => new Response(body, { status: 200 }),
    1_798_200_000_000,
    { subject: "owner" },
  );

  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "binance_exchange_info_exceeds_size_limit" });
  assert.equal(cancelled, true, "the upstream response body must be cancelled immediately after crossing the cap");
  assert.equal(pulls, 2, "the reader must not consume the remainder of an oversized response");
});


test("Binance catalogue sync rejects an oversized declared Content-Length before reading the body", async () => {
  let pulls = 0;
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      pulls += 1;
      controller.enqueue(new TextEncoder().encode(JSON.stringify({
        serverTime: 1,
        symbols: [{
          symbol: "BTCUSDT",
          baseAsset: "BTC",
          quoteAsset: "USDT",
          status: "TRADING",
          isSpotTradingAllowed: true,
        }],
      })));
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const db = {
    prepare() { return { bind() { return this; }, async run() { return { success: true }; } }; },
    async batch() { throw new Error("oversized declared body must not write the catalogue"); },
  };
  const response = await syncBinanceSpotCatalog(
    new Request("https://native-backend.internal/v1/owner/spot/catalog/sync", { method: "POST" }),
    {
      DB: db,
      WEBSOCKET_OWNER_UID: "owner",
      BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
    },
    async () => new Response(body, {
      status: 200,
      headers: { "content-length": "4194305" },
    }),
    1_798_200_000_000,
    { subject: "owner" },
  );

  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "binance_exchange_info_exceeds_size_limit" });
  assert.equal(cancelled, true, "oversized declared response must be cancelled before body consumption");
  assert.equal(pulls, 0, "declared oversized response must not read any body chunks");
});


test("Binance catalogue fallback endpoints request only active Spot symbols and omit unused permission-set payloads", async () => {
  const requested = [];
  const response = await syncBinanceSpotCatalog(
    new Request("https://native-backend.internal/v1/owner/spot/catalog/sync", { method: "POST" }),
    {
      DB: {
        prepare() { return { bind() { return this; }, async run() { return { success: true, meta: { changes: 1 } }; } }; },
        async batch() { return []; },
      },
      WEBSOCKET_OWNER_UID: "owner",
      BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT",
    },
    async input => {
      requested.push(String(input));
      return new Response(JSON.stringify({ code: -1000 }), { status: 503 });
    },
    1_798_200_000_000,
    { subject: "owner" },
  );

  assert.equal(response.status, 503);
  assert.equal(requested.length, 7, "all documented public REST fallbacks must be attempted");
  for (const endpoint of requested) {
    const url = new URL(endpoint);
    assert.equal(url.pathname, "/api/v3/exchangeInfo");
    assert.equal(url.searchParams.get("permissions"), "SPOT");
    assert.equal(url.searchParams.get("symbolStatus"), "TRADING");
    assert.equal(url.searchParams.get("showPermissionSets"), "false");
  }
});


test("Binance catalogue network failures persist bounded endpoint diagnostics to D1", async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) { writes.push({ sql, values }); return this; },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
    },
    async batch() { return []; },
  };
  const requested = [];
  const response = await syncBinanceSpotCatalog(
    new Request("https://native-backend.internal/v1/owner/spot/catalog/sync", { method: "POST" }),
    { DB: db, WEBSOCKET_OWNER_UID: "owner", BINANCE_SPOT_ALLOWED_SYMBOLS: "ALL_TRADING_SPOT" },
    async input => {
      requested.push(String(input));
      throw new TypeError("network unavailable");
    },
    1_798_200_000_000,
    { subject: "owner" },
  );

  assert.equal(response.status, 503);
  assert.equal(requested.length, 7);
  assert.equal(writes.length, 1, "one bounded D1 diagnostic update should be recorded");
  assert.match(writes[0].sql, /last_error_detail/);
  assert.equal(writes[0].values[1], "binance_exchange_info_unavailable");
  const detail = JSON.parse(writes[0].values[2]);
  assert.equal(detail.endpointFailures.length, 7);
  assert.ok(detail.endpointFailures.every(item => item.outcome === "network_error"));
  assert.ok(writes[0].values[2].length <= 2048);
  assert.doesNotMatch(writes[0].values[2], /owner|token|secret/i);
});
