import { env } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

afterEach(async () => {
  await reset();
});

describe("retired cTrader Durable Object compatibility", () => {
  it("keeps the legacy shutdown class registered while D1 provider and account controls remain OFF", async () => {
    expect(env.CTRADER_HUB).toBeDefined();
    const control = await env.DB.prepare(
      "SELECT enabled, revision FROM ctrader_market_data_control WHERE id = 1",
    ).first();
    expect(control).toEqual({ enabled: 0, revision: 2 });
    const accountRows = await env.DB.prepare(
      "SELECT subject_id FROM account_market_feed_controls WHERE provider = 'ctrader_open_api' AND enabled = 1",
    ).all();
    expect(accountRows.results).toEqual([]);

    const id = env.CTRADER_HUB.idFromName("runtime-test:ctrader-retired");
    const stub = env.CTRADER_HUB.get(id);
    const health = await stub.fetch("https://ctrader-hub.internal/internal/health");
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toMatchObject({
      provider: "ctrader_open_api",
      connected: false,
      retired: true,
    });

    const start = await stub.fetch("https://ctrader-hub.internal/internal/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "EURUSD" }),
    });
    expect(start.status).toBe(410);
    await expect(start.json()).resolves.toEqual({ error: "provider_retired" });

    const oauth = await stub.fetch("https://ctrader-hub.internal/internal/oauth/adapter-env", {
      method: "POST",
    });
    expect(oauth.status).toBe(410);
    await expect(oauth.json()).resolves.toEqual({ error: "provider_retired" });
  });

  it("preserves the internal shutdown endpoint for legacy Durable Object cleanup only", async () => {
    const id = env.CTRADER_HUB.idFromName("runtime-test:ctrader-legacy-shutdown");
    const stub = env.CTRADER_HUB.get(id);
    const stopped = await stub.fetch("https://ctrader-hub.internal/internal/stop", {
      method: "POST",
    });
    expect(stopped.status).toBe(200);
    await expect(stopped.json()).resolves.toMatchObject({
      stopped: true,
      confirmed: true,
      downstreamCloseFailures: 0,
    });
  });
});
