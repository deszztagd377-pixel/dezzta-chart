import { afterEach, describe, expect, it, vi } from "vitest";
import { requestMpoFaeWebSocketTicket } from "./mpofaeWebSocketTicket";

const canonicalInstrumentId = "123e4567-e89b-42d3-a456-426614174000";
const providers = ["lighter", "alcor_exchange"] as const;
const ticket = "a".repeat(64);

afterEach(() => vi.restoreAllMocks());

describe("requestMpoFaeWebSocketTicket", () => {
  it("posts the canonical instrument and provider allowlist with bearer auth", async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
      Response.json({
        ticket, expiresIn: 90, purpose: "mpofae-market-data", canonicalInstrumentId,
        providers, blockedProviders: [{ provider: "hibachi", reason: "rights_verification_required" }],
      }),
    );
    const result = await requestMpoFaeWebSocketTicket(
      "https://api.example.test/base", "firebase-token", canonicalInstrumentId, providers, fetchImpl as typeof fetch,
    );
    expect(result.providers).toEqual(providers);
    expect(result.blockedProviders[0].reason).toBe("rights_verification_required");
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.example.test/v1/auth/mpofae-websocket-ticket");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer firebase-token");
    expect(JSON.parse(String(init?.body))).toEqual({ canonicalInstrumentId, providers });
    expect(init?.credentials).toBe("omit");
    expect(init?.redirect).toBe("error");
  });

  it("rejects unknown, duplicate, empty or oversized provider selections before network access", async () => {
    const fetchImpl = vi.fn();
    await expect(requestMpoFaeWebSocketTicket("https://api.example.test", "token", canonicalInstrumentId, [] as never, fetchImpl as typeof fetch)).rejects.toThrow(/one to four/);
    await expect(requestMpoFaeWebSocketTicket("https://api.example.test", "token", canonicalInstrumentId, ["lighter", "lighter"] as never, fetchImpl as typeof fetch)).rejects.toThrow(/one to four/);
    await expect(requestMpoFaeWebSocketTicket("https://api.example.test", "token", canonicalInstrumentId, ["ctrader"] as never, fetchImpl as typeof fetch)).rejects.toThrow(/one to four/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("surfaces rights and global OFF rejections as non-retryable", async () => {
    const fetchImpl = vi.fn(async () => Response.json({
      error: "no_provider_feed_available",
      blockedProviders: [{ provider: "lighter", reason: "rights_verification_required" }],
    }, { status: 409 }));
    await expect(requestMpoFaeWebSocketTicket(
      "https://api.example.test", "token", canonicalInstrumentId, ["lighter"], fetchImpl as typeof fetch,
    )).rejects.toMatchObject({ code: "no_provider_feed_available", status: 409, retryable: false });
  });

  it("rejects malformed successful payloads", async () => {
    const fetchImpl = vi.fn(async () => Response.json({
      ticket, expiresIn: 90, purpose: "mpofae-market-data", canonicalInstrumentId,
      providers: ["ctrader"], blockedProviders: [],
    }));
    await expect(requestMpoFaeWebSocketTicket(
      "https://api.example.test", "token", canonicalInstrumentId, ["lighter"], fetchImpl as typeof fetch,
    )).rejects.toThrow(/failed validation/);
  });
});
