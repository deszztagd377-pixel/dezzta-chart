import { afterEach, describe, expect, it, vi } from "vitest";
import { disableAllMarketFeeds, GLOBAL_FEED_SHUTDOWN_TIMEOUT_MS } from "./marketFeedShutdown";

afterEach(() => vi.unstubAllGlobals());

const allOff = {
  status: "stopped",
  enabled: false,
  confirmed: true,
  providers: [
    { provider: "binanceSpot", confirmed: true },
    { provider: "biquote", confirmed: true },
    { provider: "mpofae", confirmed: true },
    { provider: "ctrader", confirmed: true },
  ],
};

describe("per-account app-exit feed shutdown", () => {
  it("uses one authenticated keepalive request for both account feed shutdowns", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(allOff), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(disableAllMarketFeeds("https://market.example.test/", "firebase-token"))
      .resolves.toEqual({
        spotOffConfirmed: true,
        biquoteOffConfirmed: true,
        mpoFaeOffConfirmed: true,
        legacySessionOffConfirmed: true,
      });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://market.example.test/v1/owner/market-feeds/off");
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(true);
    expect(init.cache).toBe("no-store");
    expect(init.credentials).toBe("omit");
    expect(init.redirect).toBe("error");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer firebase-token");
    expect(JSON.parse(String(init.body))).toEqual({});
  });

  it("preserves individual confirmations when one provider shutdown fails", async () => {
    const partial = {
      status: "partial_failure",
      enabled: false,
      confirmed: false,
      providers: [
        { provider: "binanceSpot", confirmed: true },
        { provider: "biquote", confirmed: true },
        { provider: "mpofae", confirmed: true },
        { provider: "ctrader", confirmed: false },
      ],
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(partial), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({
        spotOffConfirmed: true,
        biquoteOffConfirmed: true,
        mpoFaeOffConfirmed: true,
        legacySessionOffConfirmed: false,
      });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("bounds a stalled per-account shutdown request to the server drain deadline", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    vi.stubGlobal("fetch", fetchMock);

    const pending = disableAllMarketFeeds("https://market.example.test", "firebase-token");
    const rejection = expect(pending).rejects.toThrow("18-second confirmation deadline");
    await vi.advanceTimersByTimeAsync(GLOBAL_FEED_SHUTDOWN_TIMEOUT_MS);
    await rejection;
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it("fails closed when the batch endpoint cannot be reached", async () => {
    const fetchMock = vi.fn(async () => { throw new Error("network unavailable"); });
    vi.stubGlobal("fetch", fetchMock);

    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .rejects.toThrow("network unavailable");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects contradictory HTTP and provider shutdown confirmations", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(allOff), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({
        spotOffConfirmed: false,
        biquoteOffConfirmed: false,
        mpoFaeOffConfirmed: false,
        legacySessionOffConfirmed: false,
      });
  });

  it("fails closed when the batch response omits its aggregate confirmation", async () => {
    const { confirmed: _confirmed, ...invalid } = allOff;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(invalid), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({
        spotOffConfirmed: false,
        biquoteOffConfirmed: false,
        mpoFaeOffConfirmed: false,
        legacySessionOffConfirmed: false,
      });
  });
  it("fails closed when a provider entry is malformed", async () => {
    const malformed = {
      ...allOff,
      providers: [...allOff.providers.slice(0, 3), { provider: "ctrader", confirmed: "true" }],
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(malformed), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({
        spotOffConfirmed: false,
        biquoteOffConfirmed: false,
        mpoFaeOffConfirmed: false,
        legacySessionOffConfirmed: false,
      });
  });


  it("fails closed when a provider is duplicated and another required provider is missing", async () => {
    const duplicated = {
      ...allOff,
      providers: [...allOff.providers.slice(0, 3), { provider: "binanceSpot", confirmed: true }],
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(duplicated), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({
        spotOffConfirmed: false,
        biquoteOffConfirmed: false,
        mpoFaeOffConfirmed: false,
        legacySessionOffConfirmed: false,
      });
  });

  it("fails closed when an unexpected provider is included", async () => {
    const unexpected = {
      ...allOff,
      providers: [...allOff.providers.slice(0, 3), { provider: "unknownProvider", confirmed: true }],
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(unexpected), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(disableAllMarketFeeds("https://market.example.test", "firebase-token"))
      .resolves.toEqual({
        spotOffConfirmed: false,
        biquoteOffConfirmed: false,
        mpoFaeOffConfirmed: false,
        legacySessionOffConfirmed: false,
      });
  });

  it("normalizes the shutdown endpoint path and removes caller-supplied query parameters", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(allOff), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await disableAllMarketFeeds("https://market.example.test/unsafe/path?token=leak#fragment", "firebase-token");
    expect(fetchMock.mock.calls[0][0]).toBe("https://market.example.test/v1/owner/market-feeds/off");
  });

  it("rejects empty identity tokens before making a shutdown request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(disableAllMarketFeeds("https://market.example.test", "  "))
      .rejects.toThrow("Firebase identity token is required");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects backend URLs containing embedded credentials", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(disableAllMarketFeeds("https://user:pass@market.example.test", "firebase-token"))
      .rejects.toThrow("without embedded credentials");
    expect(fetchMock).not.toHaveBeenCalled();
  });

});
