import { afterEach, describe, expect, it, vi } from "vitest";
import { getCtraderOperationalState, getCtraderServerState, isCtraderOffActionDisabled, setCtraderServerEnabled } from "./ctraderServerControl";
afterEach(() => vi.unstubAllGlobals());
const state = {
  schema_version: 1, provider: "ctrader_open_api", enabled: false, revision: 1, updatedAtMs: 100,
  readiness: { credentialsConfigured: true, sourceApproved: true, providerTermsVerified: true,
    zeroCostBillingVerified: true, symbolsConfigured: true, missingConfiguration: [], ready: true },
};
describe("cTrader owner server control", () => {
  it("treats intentional OFF as healthy even while ON prerequisites remain incomplete", () => {
    expect(getCtraderOperationalState({
      enabled: false,
      readiness: { ...state.readiness, credentialsConfigured: false, ready: false,
        missingConfiguration: ["CTRADER_CLIENT_ID"] },
    })).toBe("off_healthy");
  });

  it("does not mark ON as healthy when provider readiness is incomplete", () => {
    expect(getCtraderOperationalState({
      enabled: true,
      readiness: { ...state.readiness, sourceApproved: false, ready: false,
        missingConfiguration: ["CTRADER_SOURCE_APPROVED"] },
    })).toBe("on_unready");
    expect(getCtraderOperationalState({ enabled: true, readiness: state.readiness })).toBe("on_ready");
  });

  it("reports unknown when the server state has not been verified", () => {
    expect(getCtraderOperationalState(null)).toBe("unknown");
  });

  it("keeps manual cTrader OFF available even when persisted desired state is already OFF", () => {
    expect(isCtraderOffActionDisabled(null)).toBe(false);
    expect(isCtraderOffActionDisabled({ enabled: true })).toBe(false);
    expect(isCtraderOffActionDisabled({ enabled: false })).toBe(false);
  });

  it("reads persisted status and validates provider readiness", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(state), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getCtraderServerState("https://market.example.test/api", "firebase-token")).resolves.toEqual(state);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v1/owner/ctrader/server");
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("omit");
  });
  it("sends explicit ON/OFF commands only through owner control", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...state, enabled: true, revision: 2 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(setCtraderServerEnabled("https://market.example.test", "firebase-token", true))
      .resolves.toMatchObject({ enabled: true, revision: 2 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v1/owner/ctrader/server");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ enabled: true });
  });
  it("sends bounded keepalive on explicit OFF during app background or exit", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...state, enabled: false, revision: 3 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await setCtraderServerEnabled("https://market.example.test", "firebase-token", false, { keepalive: true });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.keepalive).toBe(true);
    expect(JSON.parse(String(init.body))).toEqual({ enabled: false });
  });
  it("rejects internally inconsistent readiness instead of enabling", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ...state, readiness: { ...state.readiness, ready: false },
    }), { status: 200 })));
    await expect(getCtraderServerState("https://market.example.test", "token"))
      .rejects.toThrow(/not consistent|tidak konsisten/);
  });
});
