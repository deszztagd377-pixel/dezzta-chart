import { env } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

afterEach(async () => {
  await reset();
});

describe("native Binance Spot Durable Object runtime", () => {
  it("keeps Binance account opt-in OFF and refuses upstream activation before approval", async () => {
    expect(env.BINANCE_SPOT_SOURCE_APPROVED).toBe("false");
    expect(env.BINANCE_SPOT_PROVIDER_TERMS_VERIFIED).toBe("false");
    expect(env.BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED).toBe("false");

    const control = await env.DB.prepare(
      "SELECT enabled, revision, updated_by FROM spot_market_data_control WHERE id = 1",
    ).first();
    expect(control).toEqual({
      enabled: 1,
      revision: 2,
      updated_by: "account_scoped_feed_rollout",
    });
    const accountRows = await env.DB.prepare(
      "SELECT subject_id FROM account_market_feed_controls WHERE provider = 'binance_spot'",
    ).all();
    expect(accountRows.results).toEqual([]);

    const id = env.SPOT_HUB.idFromName("runtime-test:spot-upstream-default-off");
    const stub = env.SPOT_HUB.get(id);

    const initialHealth = await stub.fetch("https://spot-hub.internal/internal/upstream/health");
    expect(initialHealth.status).toBe(200);
    await expect(initialHealth.json()).resolves.toMatchObject({
      status: "stopped",
      connected: false,
      symbols: [],
    });

    const start = await stub.fetch("https://spot-hub.internal/internal/upstream/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbols: ["BTCUSDT"] }),
    });
    expect(start.status).toBe(409);
    await expect(start.json()).resolves.toEqual({
      error: "spot_source_terms_or_zero_cost_billing_not_verified",
    });

    const finalHealth = await stub.fetch("https://spot-hub.internal/internal/upstream/health");
    expect(finalHealth.status).toBe(200);
    await expect(finalHealth.json()).resolves.toMatchObject({
      status: "stopped",
      connected: false,
      symbols: [],
    });
  });
});
