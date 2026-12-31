import { describe, expect, it, vi } from "vitest";
import { MpoFaeSelectedPairStream } from "./mpofaeSelectedPairStream";

const instrument = { canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000" };
function fakeConnection(closeAndWait = vi.fn().mockResolvedValue(true)) {
  return { close: vi.fn(), closeAndWait, state: "connected" as const };
}
const successfulTicket = () => ({
  ticket: "a".repeat(64), expiresIn: 90 as const, canonicalInstrumentId: instrument.canonicalInstrumentId,
  providers: ["lighter" as const], blockedProviders: [],
});

describe("MpoFaeSelectedPairStream", () => {
  it("persists provider ON before requesting a scoped selected-instrument ticket", async () => {
    const connection = fakeConnection();
    const setProviderEnabled = vi.fn().mockResolvedValue(undefined);
    const requestTicket = vi.fn().mockResolvedValue(successfulTicket());
    const connect = vi.fn().mockReturnValue(connection);
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter"], getIdToken: vi.fn().mockResolvedValue("token"),
      setProviderEnabled, requestTicket, connect, disableProviders: vi.fn().mockResolvedValue(undefined),
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    await expect(stream.start(instrument)).resolves.toBe(true);
    expect(setProviderEnabled).toHaveBeenCalledWith("https://api.example.test", "token", "lighter", true);
    expect(requestTicket).toHaveBeenCalledWith("https://api.example.test", "token", instrument.canonicalInstrumentId, ["lighter"]);
    expect(connect).toHaveBeenCalledOnce();
  });

  it("continues with eligible providers while recording provider rights rejections", async () => {
    const setProviderEnabled = vi.fn(async (_base: string, _token: string, provider: string) => {
      if (provider === "strike_finance") throw Object.assign(new Error("rights blocked"), { status: 409 });
    });
    const requestTicket = vi.fn().mockResolvedValue(successfulTicket());
    const connect = vi.fn().mockReturnValue(fakeConnection());
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter", "strike_finance"], getIdToken: async () => "token",
      setProviderEnabled, requestTicket, connect, disableProviders: vi.fn().mockResolvedValue(undefined),
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    await expect(stream.start(instrument)).resolves.toBe(true);
    expect(requestTicket).toHaveBeenCalledWith("https://api.example.test", "token", instrument.canonicalInstrumentId, ["lighter"]);
  });

  it("fails closed when no provider passes the rights/global/account gates", async () => {
    const setProviderEnabled = vi.fn(async () => { throw Object.assign(new Error("rights blocked"), { status: 409 }); });
    const requestTicket = vi.fn();
    const connect = vi.fn();
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter", "alcor_exchange"], getIdToken: async () => "token",
      setProviderEnabled, requestTicket, connect, disableProviders: vi.fn().mockResolvedValue(undefined),
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    await expect(stream.start(instrument)).rejects.toThrow(/No MPOFAE provider passed/);
    expect(requestTicket).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it("closes the old selected pair before requesting the next ticket", async () => {
    const first = fakeConnection();
    const second = fakeConnection();
    const connect = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const order: string[] = [];
    first.closeAndWait.mockImplementation(async () => { order.push("close"); return true; });
    const requestTicket = vi.fn(async () => { order.push("ticket"); return successfulTicket(); });
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter"], getIdToken: async () => "token", requestTicket, connect,
      setProviderEnabled: vi.fn().mockResolvedValue(undefined), disableProviders: vi.fn().mockResolvedValue(undefined),
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    await stream.start(instrument);
    await stream.start(instrument);
    expect(order).toEqual(["ticket", "close", "ticket"]);
  });

  it("blocks switching if previous feed shutdown is not confirmed", async () => {
    const first = fakeConnection(vi.fn().mockResolvedValue(false));
    const connect = vi.fn().mockReturnValue(first);
    const requestTicket = vi.fn().mockResolvedValue(successfulTicket());
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter"], getIdToken: async () => "token", requestTicket, connect,
      setProviderEnabled: vi.fn().mockResolvedValue(undefined), disableProviders: vi.fn().mockResolvedValue(undefined),
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    await stream.start(instrument);
    await expect(stream.start(instrument)).rejects.toThrow(/shutdown was not confirmed/);
    expect(requestTicket).toHaveBeenCalledOnce();
  });

  it("persists account-wide OFF and waits for the client socket to close", async () => {
    const connection = fakeConnection();
    const disableProviders = vi.fn().mockResolvedValue(undefined);
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter"], getIdToken: async () => "token",
      requestTicket: vi.fn().mockResolvedValue(successfulTicket()), connect: vi.fn().mockReturnValue(connection),
      setProviderEnabled: vi.fn().mockResolvedValue(undefined), disableProviders,
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    await stream.start(instrument);
    await stream.stop();
    expect(disableProviders).toHaveBeenCalledWith("https://api.example.test", "token");
    expect(connection.closeAndWait).toHaveBeenCalled();
    expect(stream.state).toBe("closed");
  });

  it("waits for a pending account OFF before a new explicit ON", async () => {
    let releaseOff!: () => void;
    const disableProviders = vi.fn(() => new Promise<void>(resolve => { releaseOff = resolve; }));
    const requestTicket = vi.fn().mockResolvedValue(successfulTicket());
    const connect = vi.fn().mockReturnValue(fakeConnection());
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter"], getIdToken: async () => "token",
      requestTicket, connect, setProviderEnabled: vi.fn().mockResolvedValue(undefined), disableProviders,
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    await stream.start(instrument);
    const stopping = stream.stop();
    await vi.waitFor(() => expect(disableProviders).toHaveBeenCalledOnce());
    const starting = stream.start(instrument);
    await Promise.resolve();
    expect(requestTicket).toHaveBeenCalledOnce();
    releaseOff();
    await stopping;
    await expect(starting).resolves.toBe(true);
    expect(requestTicket).toHaveBeenCalledTimes(2);
  });

  it("does not connect after OFF supersedes a pending authentication request", async () => {
    let resolveToken!: (value: string) => void;
    const getIdToken = vi.fn(() => new Promise<string>(resolve => { resolveToken = resolve; }));
    const requestTicket = vi.fn();
    const connect = vi.fn();
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter"], getIdToken, requestTicket, connect,
      setProviderEnabled: vi.fn().mockResolvedValue(undefined), disableProviders: vi.fn().mockResolvedValue(undefined),
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    const starting = stream.start(instrument);
    await vi.waitFor(() => expect(getIdToken).toHaveBeenCalledOnce());
    const stopping = stream.stop();
    resolveToken("token");
    await expect(starting).resolves.toBe(false);
    await stopping;
    expect(requestTicket).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });
});
