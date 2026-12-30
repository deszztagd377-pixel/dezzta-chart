import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const DEFAULT_PUBLIC_WSS_BASE_URL = "https://dezzta-chart-public-wss.deszztagd377.workers.dev";
const DEFAULT_HTTP_INGRESS_BASE_URL = "https://dezzta-chart-http-ingress.deszztagd377.workers.dev";
const EXPECTED_D1_MIGRATION_COUNT = 15;
const EXPECTED_D1_LATEST_MIGRATION_ID = 15;
export async function verifyProductionD1Preflight({
  fetchImpl = fetch,
  publicWssBaseUrl = process.env.PUBLIC_WSS_BASE_URL || DEFAULT_PUBLIC_WSS_BASE_URL,
  httpIngressBaseUrl = process.env.HTTP_INGRESS_BASE_URL || DEFAULT_HTTP_INGRESS_BASE_URL,
  allowLegacyMigrationReadback = false,
} = {}) {
  const wssBase = new URL(publicWssBaseUrl);
  const httpBase = new URL(httpIngressBaseUrl);
  assert.equal(wssBase.protocol, "https:", "production WSS preflight must use HTTPS");
  assert.ok(wssBase.hostname.endsWith(".workers.dev"), "production WSS preflight must target workers.dev");
  assert.equal(httpBase.protocol, "https:", "production HTTP preflight must use HTTPS");
  assert.ok(httpBase.hostname.endsWith(".workers.dev"), "production HTTP preflight must target workers.dev");
  const readyResponse = await fetchImpl(new URL("/ready", wssBase), { headers: { accept: "application/json" } });
  assert.equal(readyResponse.status, 200, "production /ready must return HTTP 200 after D1 migration");
  const ready = await readyResponse.json();
  assert.equal(ready.status, "ready", "production Worker schema and bindings must be ready");
  assert.equal(ready.websocketServerEnabled, false, "Global WebSocket must remain OFF during deployment");
  assert.equal(ready.ohlcv?.serverEnabled, false, "OHLCV Global control must remain OFF during deployment");
  const migrationState = ready.d1Migrations;
  if (migrationState === undefined) {
    assert.equal(allowLegacyMigrationReadback, true,
      "legacy /ready response is accepted only for the one-time preflight bootstrap commit");
  } else {
    assert.equal(migrationState.appliedCount, EXPECTED_D1_MIGRATION_COUNT,
      "production D1 must have all 15 ordered migrations recorded");
    assert.equal(migrationState.latestId, EXPECTED_D1_LATEST_MIGRATION_ID,
      "production D1 latest migration ID must be 15");
  }
  const catalogueResponse = await fetchImpl(new URL("/v1/public/spot/instruments", httpBase), { headers: { accept: "application/json" } });
  assert.equal(catalogueResponse.status, 200, "public read-only Binance Spot catalogue must be reachable");
  const catalogue = await catalogueResponse.json();
  assert.equal(catalogue.access, "public-read-only");
  assert.equal(catalogue.catalogueStatus, "fresh", "public catalogue must be fresh");
  assert.ok(Number.isSafeInteger(catalogue.lastSuccessAtMs));
  assert.ok(Array.isArray(catalogue.instruments) && catalogue.instruments.length > 0, "public catalogue must contain at least one instrument");
  assert.ok(catalogue.instruments.some(item => item.rawSymbol === "BTCUSDT"), "public catalogue must include BTCUSDT");
  const symbols = catalogue.instruments.map(item => item.rawSymbol);
  assert.equal(new Set(symbols).size, symbols.length, "public catalogue must contain no duplicate symbols");
  return {
    migrationState: migrationState ?? { legacyReadbackAccepted: true },
    instrumentCount: symbols.length,
    globalWebSocketOff: ready.websocketServerEnabled === false,
    globalOhlcvOff: ready.ohlcv.serverEnabled === false,
  };
}
const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (invokedPath === import.meta.url) {
  const result = await verifyProductionD1Preflight({
    allowLegacyMigrationReadback: process.env.ALLOW_LEGACY_D1_MIGRATION_READBACK === "true",
  });
  console.log(JSON.stringify({ status: "PASS", ...result }));
}
