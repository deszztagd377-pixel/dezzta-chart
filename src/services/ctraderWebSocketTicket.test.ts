import { afterEach, describe, expect, it, vi } from "vitest";
import { requestCtraderWebSocketTicket } from "./ctraderWebSocketTicket";
afterEach(() => vi.unstubAllGlobals());
describe("cTrader live WebSocket ticket", () => {
  it("requests an owner-only one-time ticket without query credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ticket: "a".repeat(64), expiresIn: 90, provider: "ctrader_open_api", symbol: "EURUSD",
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestCtraderWebSocketTicket("https://market.example.test/api", "firebase-token", "EURUSD"))
      .resolves.toBe("a".repeat(64));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v1/auth/ctrader-websocket-ticket");
    expect(new URL(url).search).toBe("");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect(init.cache).toBe("no-store");
    expect(JSON.parse(String(init.body))).toEqual({ symbol: "EURUSD" });
  });
  it("rejects malformed ticket response and missing owner token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ticket: "fake", expiresIn: 90, provider: "ctrader_open_api", symbol: "EURUSD",
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestCtraderWebSocketTicket("https://market.example.test", "token", "EURUSD"))
      .rejects.toThrow(/response failed validation/);
    await expect(requestCtraderWebSocketTicket("https://market.example.test", " ", "EURUSD"))
      .rejects.toThrow(/identity token/);
  });
});
