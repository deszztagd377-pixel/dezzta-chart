import { describe, expect, it, vi } from "vitest";
import { MpoFaeSelectedPairStream } from "./mpofaeSelectedPairStream";

const instrument = { canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000" };
function fakeConnection(closeAndWait = vi.fn().mockResolvedValue(true)) {
  return { close: vi.fn(), closeAndWait, state: "connected" as const };
}

describe("MpoFaeSelectedPairStream", () => {
  it("requests a scoped ticket and opens only the selected instrument feed", async () => {
    const connection = fakeConnection();
    const requestTicket = vi.fn().mockResolvedValue({
      ticket: "a".repeat(64), expiresIn: 90, canonicalInstrumentId: instrument.canonicalInstrumentId,
      providers: ["lighter"], blockedProviders: [],
    });
    const connect = vi.fn().mockReturnValue(connection);
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter"], getIdToken: vi.fn().mockResolvedValue("token"),
      requestTicket, connect, observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    await expect(stream.start(instrument)).resolves.toBe(true);
    expect(requestTicket).toHaveBeenCalledWith("https://api.example.test", "token", instrument.canonicalInstrumentId, ["lighter"]);
    expect(connect).toHaveBeenCalledOnce();
    expect(connect.mock.calls[0][0].ticket).toBe("a".repeat(64));
  });

  it("closes the old selected pair before requesting the next ticket", async () => {
    const first = fakeConnection();
    const second = fakeConnection();
    const connect = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const order: string[] = [];
    first.closeAndWait.mockImplementation(async () => { order.push("close"); return true; });
    const requestTicket = vi.fn(async () => { order.push("ticket"); return {
      ticket: "b".repeat(64), expiresIn: 90, canonicalInstrumentId: instrument.canonicalInstrumentId,
      providers: ["lighter"], blockedProviders: [],
    }; });
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter"], getIdToken: async () => "token", requestTicket, connect,
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    await stream.start(instrument);
    await stream.start(instrument);
    expect(order).toEqual(["ticket", "close", "ticket"]);
  });

  it("blocks switching if previous feed shutdown is not confirmed", async () => {
    const first = fakeConnection(vi.fn().mockResolvedValue(false));
    const connect = vi.fn().mockReturnValue(first);
    const requestTicket = vi.fn().mockResolvedValue({
      ticket: "c".repeat(64), expiresIn: 90, canonicalInstrumentId: instrument.canonicalInstrumentId,
      providers: ["lighter"], blockedProviders: [],
    });
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter"], getIdToken: async () => "token", requestTicket, connect,
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    await stream.start(instrument);
    await expect(stream.start(instrument)).rejects.toThrow(/shutdown was not confirmed/);
    expect(requestTicket).toHaveBeenCalledOnce();
  });

  it("does not connect after OFF supersedes a pending authentication request", async () => {
    let resolveToken!: (value: string) => void;
    const getIdToken = vi.fn(() => new Promise<string>(resolve => { resolveToken = resolve; }));
    const requestTicket = vi.fn();
    const connect = vi.fn();
    const stream = new MpoFaeSelectedPairStream({
      httpApiBaseUrl: "https://api.example.test", marketDataApiBaseUrl: "https://wss.example.test",
      providers: ["lighter"], getIdToken, requestTicket, connect,
      observeBackground: () => () => {}, onMessage: vi.fn(),
    });
    const starting = stream.start(instrument);
    await vi.waitFor(() => expect(getIdToken).toHaveBeenCalledOnce());
    await stream.stop();
    resolveToken("token");
    await expect(starting).resolves.toBe(false);
    expect(requestTicket).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });
});
