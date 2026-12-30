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
  it("registers the v4 SQLite class with provider availability open but no account opted in", async () => {
    expect(env.CTRADER_HUB).toBeDefined();
    const control = await env.DB.prepare(
      "SELECT enabled, revision FROM ctrader_market_data_control WHERE id = 1",
    ).first();
    expect(control).toEqual({ enabled: 1, revision: 1 });
    const accountRows = await env.DB.prepare(
      "SELECT subject_id FROM account_market_feed_controls WHERE provider = 'ctrader_open_api'",
    ).all();
    expect(accountRows.results).toEqual([]);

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
    await expect(start.json()).resolves.toMatchObject({ error: "ctrader_live_start_failed" });

    const finalHealth = await stub.fetch("https://ctrader-hub.internal/internal/health");
    await expect(finalHealth.json()).resolves.toMatchObject({
      status: "stopped",
      connected: false,
    });
  });

  it("keeps the explicit OFF restart latch across a subsequent start request", async () => {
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

    // A later start request against the same Durable Object must remain fenced
    // by the persisted latch even while D1 says ON. This does not simulate eviction.
    const start = await firstStub.fetch("https://ctrader-hub.internal/internal/start", {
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
