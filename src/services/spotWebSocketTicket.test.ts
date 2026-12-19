import { afterEach, describe, expect, it, vi } from "vitest";
import { requestSpotWebSocketTicket } from "./spotWebSocketTicket";

afterEach(() => vi.unstubAllGlobals());

describe("Spot WebSocket ticket client", () => {
  it("requests a short-lived ticket over authenticated HTTPS", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ticket: "c".repeat(64), expiresIn: 90, purpose: "binance-spot-market-data", symbol: "BTCUSDT",
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const ticket = await requestSpotWebSocketTicket(
      "https://market.example.test/api", "firebase-id-token", "BTCUSDT",
      "123e4567-e89b-42d3-a456-426614174000",
    );
    expect(ticket).toBe("c".repeat(64));
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v1/auth/spot-websocket-ticket");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer firebase-id-token");
  });

  it("rejects an invalid canonical instrument before network access", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestSpotWebSocketTicket("https://market.example.test", "token", "BTCUSDT", "bad"))
      .rejects.toThrow("validated Spot symbol");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preserves non-transient HTTP status so authorization failures are not retried", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "origin_not_allowed" }), { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    let caught: (Error & { status?: number; retryable?: boolean }) | undefined;
    try {
      await requestSpotWebSocketTicket("https://market.example.test", "token", "BTCUSDT", "123e4567-e89b-42d3-a456-426614174000");
    } catch (error) { caught = error as Error & { status?: number; retryable?: boolean }; }
    expect(caught?.status).toBe(403);
    expect(caught?.retryable).toBe(false);
  });

  it("marks transient HTTP failures retryable", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "temporarily_unavailable" }), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    let caught: (Error & { status?: number; retryable?: boolean }) | undefined;
    try {
      await requestSpotWebSocketTicket("https://market.example.test", "token", "BTCUSDT", "123e4567-e89b-42d3-a456-426614174000");
    } catch (error) { caught = error as Error & { status?: number; retryable?: boolean }; }
    expect(caught?.status).toBe(503);
    expect(caught?.retryable).toBe(true);
  });

  it("does not retry when the global Spot server is intentionally OFF", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: "spot_market_data_disabled",
    }), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    let caught: (Error & { status?: number; retryable?: boolean }) | undefined;
    try {
      await requestSpotWebSocketTicket("https://market.example.test", "token", "BTCUSDT", "123e4567-e89b-42d3-a456-426614174000");
    } catch (error) { caught = error as Error & { status?: number; retryable?: boolean }; }
    expect(caught?.status).toBe(503);
    expect(caught?.retryable).toBe(false);
    expect(caught?.message).toMatch(/server is OFF/i);
  });

  it("does not retry a disabled source or unverified zero-cost gate", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: "spot_source_terms_or_zero_cost_billing_not_verified",
    }), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    let caught: (Error & { status?: number; retryable?: boolean }) | undefined;
    try {
      await requestSpotWebSocketTicket("https://market.example.test", "token", "BTCUSDT", "123e4567-e89b-42d3-a456-426614174000");
    } catch (error) { caught = error as Error & { status?: number; retryable?: boolean }; }
    expect(caught?.status).toBe(503);
    expect(caught?.retryable).toBe(false);
  });
});
