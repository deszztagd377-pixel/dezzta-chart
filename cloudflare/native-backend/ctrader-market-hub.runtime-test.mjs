import { env } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

afterEach(async () => {
  await reset();
});

describe("native cTrader Durable Object runtime", () => {
  it("registers the v4 SQLite class and keeps the provider control OFF", async () => {
    expect(env.CTRADER_HUB).toBeDefined();
    const control = await env.DB.prepare(
      "SELECT enabled, revision FROM ctrader_market_data_control WHERE id = 1",
    ).first();
    expect(control).toEqual({ enabled: 0, revision: 0 });

    const id = env.CTRADER_HUB.idFromName("runtime-test:ctrader-off");
    const stub = env.CTRADER_HUB.get(id);
    const health = await stub.fetch("https://ctrader-hub.internal/internal/health");
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toMatchObject({
      provider: "ctrader_open_api",
      status: "stopped",
      connected: false,
      readOnly: true,
      sequenceAvailable: false,
    });

    const start = await stub.fetch("https://ctrader-hub.internal/internal/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "EURUSD" }),
    });
    expect(start.status).toBe(503);
    await expect(start.json()).resolves.toEqual({ error: "ctrader_market_data_disabled" });

    const finalHealth = await stub.fetch("https://ctrader-hub.internal/internal/health");
    await expect(finalHealth.json()).resolves.toMatchObject({
      status: "stopped",
      connected: false,
    });
  });
});


  it("persists the explicit OFF restart latch across Durable Object rehydration", async () => {
    const id = env.CTRADER_HUB.idFromName("runtime-test:ctrader-off-latch-rehydration");
    const firstStub = env.CTRADER_HUB.get(id);

    // Keep the D1 provider control enabled so this assertion isolates the
    // persisted Durable Object OFF latch rather than the global control gate.
    await env.DB.prepare(
      "UPDATE ctrader_market_data_control SET enabled = 1 WHERE id = 1",
    ).run();

    const stopped = await firstStub.fetch("https://ctrader-hub.internal/internal/stop", {
      method: "POST",
    });
    expect(stopped.status).toBe(200);
    await expect(stopped.json()).resolves.toMatchObject({
      stopped: true,
      confirmed: true,
      upstreamCloseConfirmed: true,
      downstreamCloseFailures: 0,
    });

    // Reacquire the named Durable Object stub after the stop operation. Its
    // persisted storage must keep the provider fenced even while D1 says ON.
    const rehydratedStub = env.CTRADER_HUB.get(id);
    const start = await rehydratedStub.fetch("https://ctrader-hub.internal/internal/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "EURUSD" }),
    });
    expect(start.status).toBe(503);
    await expect(start.json()).resolves.toMatchObject({
      error: "ctrader_live_start_failed",
      health: { status: "stopped", connected: false },
    });
  });
});
