import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const workflow = readFileSync(
  new URL("../.github/workflows/deploy-wss-production.yml", import.meta.url),
  "utf8",
);

describe("production WSS deployment workflow safety contract", () => {
  it("runs preflight before publishing any Worker", () => {
    expect(workflow).toMatch(/jobs:\s*\n\s+preflight:/);
    expect(workflow).toMatch(/deploy:[\s\S]*?needs:\s*preflight/);
    expect(workflow.indexOf("preflight:")).toBeLessThan(workflow.indexOf("deploy:"));
  });

  it("rejects simultaneous provider live probes so each can close with Global OFF", () => {
    expect(workflow).toMatch(/PROBE_BINANCE_LIVE.*PROBE_CTRADER_LIVE/s);
    expect(workflow).toMatch(/Run one provider live probe per deployment/);
    expect(workflow).toMatch(/DEFER_GLOBAL_OFF_CLEANUP:\s*"false"/);
  });

  it("keeps both live probes opt-in and disabled by default", () => {
    expect(workflow).toMatch(/probe_binance_live:[\s\S]*?default: false[\s\S]*?type: boolean/);
    expect(workflow).toMatch(/probe_ctrader_live:[\s\S]*?default: false[\s\S]*?type: boolean/);
    expect(workflow).toMatch(/SPOT_SMOKE_EXPECT_ENABLED.*!=\s*"true"/);
    expect(workflow).toMatch(/CTRADER_SMOKE_EXPECT_ENABLED.*!=\s*"true"/);
  });

  it("pins both deployment and verification to the validated Worker source", () => {
    expect((workflow.match(/ref: 16be09130ed2b1833da361f91fecfc6c2948e586/g) || []).length).toBe(2);
  });

  it("always runs authenticated Global OFF cleanup and verifies persisted OFF", () => {
    expect(workflow).toMatch(/name: Enforce persisted Global OFF even if a live probe fails[\s\S]*?if: always\(\)/);
    for (const provider of ["websocket", "ohlcv", "binanceSpot", "ctrader"]) {
      expect(workflow).toContain(provider);
    }
    expect(workflow).toContain("state.websocketServerEnabled, false");
    expect(workflow).toContain("state.ctrader?.enabled, false");
  });

  it("preserves owner-managed provider gate variables when deploying the native Worker", () => {
    expect(workflow).toContain(
      "run: npx --yes wrangler@4 deploy --keep-vars --config cloudflare/native-backend/wrangler.jsonc",
    );
    expect(workflow).not.toContain(
      "run: npx --yes wrangler@4 deploy --config cloudflare/native-backend/wrangler.jsonc",
    );
  });

  it("never activates a provider by itself", () => {
    expect(workflow).not.toContain("/v1/owner/market-feeds/on");
    expect(workflow).not.toMatch(/wrangler@4 deploy --config[^\n]*--var[^\n]*ENABLED=true/);
  });
});
