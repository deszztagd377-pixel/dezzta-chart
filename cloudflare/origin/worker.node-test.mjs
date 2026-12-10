import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";

test("health and readiness remain explicitly not-ready until backend bridge acceptance", async () => {
  for (const path of ["/health", "/ready"]) {
    const response = await worker.fetch(new Request(`https://origin.internal${path}`));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      service: "dezzta-chart-wss-origin",
      build: "origin-skeleton-2026-12-10",
      status: "not_ready",
      productionMarketData: false,
      reason: "backend_identity_ticket_entitlement_bridge_not_configured"
    });
  }
});

test("market-data and unknown routes fail closed without fabricating a WebSocket", async () => {
  const paths = ["/ws/market-data", "/v1/auth/websocket-ticket", "/unknown"];
  for (const path of paths) {
    const response = await worker.fetch(new Request(`https://origin.internal${path}`, {
      headers: path === "/ws/market-data" ? { Upgrade: "websocket" } : {}
    }));
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.error, "origin_not_ready");
    assert.equal(body.service, "dezzta-chart-wss-origin");
  }
});
