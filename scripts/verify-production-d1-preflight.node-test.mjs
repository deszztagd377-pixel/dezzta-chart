import test from "node:test";
import assert from "node:assert/strict";
import { verifyProductionD1Preflight } from "./verify-production-d1-preflight.mjs";
const ready = {
  status: "ready", websocketServerEnabled: false, ohlcv: { serverEnabled: false },
  spot: { ingestEnabled: true }, ctrader: { enabled: true },
  d1Migrations: { appliedCount: 15, latestId: 15 },
};
const catalogue = {
  access: "public-read-only", catalogueStatus: "fresh", lastSuccessAtMs: 1798610458917,
  instruments: [{ rawSymbol: "BTCUSDT" }, { rawSymbol: "ETHUSDT" }],
};
function fakeFetch({ readiness = ready, symbols = catalogue, readyStatus = 200, catalogueStatus = 200 } = {}) {
  return async input => {
    const url = new URL(String(input));
    if (url.pathname === "/ready") return new Response(JSON.stringify(readiness), { status: readyStatus });
    if (url.pathname === "/v1/public/spot/instruments") return new Response(JSON.stringify(symbols), { status: catalogueStatus });
    throw new Error("unexpected_preflight_url:" + url.pathname);
  };
}
test("production D1 preflight accepts exact migration ledger, fresh catalogue and server-wide OFF", async () => {
  const result = await verifyProductionD1Preflight({ fetchImpl: fakeFetch() });
  assert.equal(result.migrationState.appliedCount, 15);
  assert.equal(result.instrumentCount, 2);
  assert.equal(result.globalWebSocketOff, true);
  assert.equal(result.globalOhlcvOff, true);
});
test("production D1 preflight rejects missing or stale migration ledger", async () => {
  await assert.rejects(() => verifyProductionD1Preflight({
    fetchImpl: fakeFetch({ readiness: { ...ready, d1Migrations: { appliedCount: 12, latestId: 12 } } }),
  }), /all 15 ordered migrations/);
  await assert.rejects(() => verifyProductionD1Preflight({
    fetchImpl: fakeFetch({ readiness: { ...ready, d1Migrations: undefined } }),
  }), /one-time preflight bootstrap commit/);
});
test("production D1 preflight permits legacy readiness only for explicit bootstrap", async () => {
  const result = await verifyProductionD1Preflight({
    fetchImpl: fakeFetch({ readiness: { ...ready, d1Migrations: undefined } }),
    allowLegacyMigrationReadback: true,
  });
  assert.equal(result.migrationState.legacyReadbackAccepted, true);
});
test("production D1 preflight rejects Global ON", async () => {
  await assert.rejects(() => verifyProductionD1Preflight({
    fetchImpl: fakeFetch({ readiness: { ...ready, websocketServerEnabled: true } }),
  }), /Global WebSocket must remain OFF/);
});
test("production D1 preflight rejects stale, empty, missing-BTC or duplicate catalogue", async () => {
  await assert.rejects(() => verifyProductionD1Preflight({
    fetchImpl: fakeFetch({ symbols: { ...catalogue, catalogueStatus: "failed" } }),
  }), /public catalogue must be fresh/);
  await assert.rejects(() => verifyProductionD1Preflight({
    fetchImpl: fakeFetch({ symbols: { ...catalogue, instruments: [] } }),
  }), /at least one instrument/);
  await assert.rejects(() => verifyProductionD1Preflight({
    fetchImpl: fakeFetch({ symbols: { ...catalogue, instruments: [{ rawSymbol: "ETHUSDT" }] } }),
  }), /include BTCUSDT/);
  await assert.rejects(() => verifyProductionD1Preflight({
    fetchImpl: fakeFetch({ symbols: { ...catalogue, instruments: [{ rawSymbol: "BTCUSDT" }, { rawSymbol: "BTCUSDT" }] } }),
  }), /no duplicate symbols/);
});
