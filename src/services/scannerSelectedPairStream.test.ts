import { describe, expect, it, vi } from "vitest";
import { ScannerSelectedPairStream } from "./scannerSelectedPairStream";
import type { SpotWebSocketConnection } from "./spotWebSocketClient";

const btc = {
  canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  rawSymbol: "BTCUSDT",
};
const eth = {
  canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
  rawSymbol: "ETHUSDT",
};

function fakeConnection(closeAndWait = vi.fn().mockResolvedValue(true)): SpotWebSocketConnection {
  return { close: vi.fn(), closeAndWait, state: "subscribed" };
}

describe("ScannerSelectedPairStream", () => {
  it("subscribes only to the explicitly selected pair", async () => {
    const connection = fakeConnection();
    const connect = vi.fn().mockReturnValue(connection);
    const requestTicket = vi.fn().mockResolvedValue("a".repeat(64));
    const observeBackground = vi.fn().mockReturnValue(vi.fn());
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: vi.fn().mockResolvedValue("owner-token"),
      requestTicket,
      connect,
      observeBackground,
      onEvent: vi.fn(),
    });

    await expect(stream.start(btc)).resolves.toBe(true);
    expect(requestTicket).toHaveBeenCalledWith(
      "https://http.example.test", "owner-token", "BTCUSDT", btc.canonicalInstrumentId,
    );
    expect(connect).toHaveBeenCalledOnce();
    expect(connect.mock.calls[0][0].symbol).toBe("BTCUSDT");
    expect(stream.state).toBe("subscribed");
  });

  it("confirms the previous pair is closed before requesting the next ticket", async () => {
    const first = fakeConnection();
    const second = fakeConnection();
    const connect = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const order: string[] = [];
    const requestTicket = vi.fn(async (_url: string, _token: string, symbol: string) => {
      order.push("ticket:" + symbol);
      return "b".repeat(64);
    });
    first.closeAndWait.mockImplementation(async () => {
      order.push("close:BTCUSDT");
      return true;
    });
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket,
      connect,
      observeBackground: () => () => {},
      onEvent: vi.fn(),
    });

    await stream.start(btc);
    await stream.start(eth);
    expect(order).toEqual(["ticket:BTCUSDT", "close:BTCUSDT", "ticket:ETHUSDT"]);
    expect(connect.mock.calls.map(call => call[0].symbol)).toEqual(["BTCUSDT", "ETHUSDT"]);
  });

  it("blocks pair switching when the previous socket close is unconfirmed", async () => {
    const first = fakeConnection(vi.fn().mockResolvedValue(false));
    const connect = vi.fn().mockReturnValue(first);
    const requestTicket = vi.fn().mockResolvedValue("c".repeat(64));
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket,
      connect,
      observeBackground: () => () => {},
      onEvent: vi.fn(),
    });

    await stream.start(btc);
    await expect(stream.start(eth)).rejects.toThrow(/shutdown was not confirmed/i);
    expect(requestTicket).toHaveBeenCalledOnce();
    expect(connect).toHaveBeenCalledOnce();
  });

  it("does not request a pair ticket when OFF is requested while authentication is pending", async () => {
    let releaseToken!: (token: string) => void;
    const getIdToken = vi.fn(() => new Promise<string>(resolve => { releaseToken = resolve; }));
    const requestTicket = vi.fn().mockResolvedValue("f".repeat(64));
    const connect = vi.fn();
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken,
      requestTicket,
      connect,
      observeBackground: () => () => {},
      onEvent: vi.fn(),
    });

    const starting = stream.start(btc);
    await Promise.resolve();
    await stream.stop();
    releaseToken("owner-token");
    await expect(starting).resolves.toBe(false);
    expect(requestTicket).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it("does not open a socket when OFF is requested while the ticket is pending", async () => {
    let releaseTicket!: (ticket: string) => void;
    const requestTicket = vi.fn(() => new Promise<string>(resolve => { releaseTicket = resolve; }));
    const connect = vi.fn();
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket,
      connect,
      observeBackground: () => () => {},
      onEvent: vi.fn(),
    });

    const starting = stream.start(btc);
    await vi.waitFor(() => expect(requestTicket).toHaveBeenCalledOnce());
    await stream.stop();
    releaseTicket("d".repeat(64));
    await expect(starting).resolves.toBe(false);
    expect(connect).not.toHaveBeenCalled();
  });

  it("does not silently re-enable after stop or background cleanup", async () => {
    const connection = fakeConnection();
    const connect = vi.fn().mockReturnValue(connection);
    const observeBackground = vi.fn().mockReturnValue(vi.fn());
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket: async () => "e".repeat(64),
      connect,
      observeBackground,
      onEvent: vi.fn(),
    });

    await stream.start(btc);
    await stream.stop();
    expect(stream.state).toBe("closed");
    expect(connect).toHaveBeenCalledOnce();
  });

  it("retains the old connection after an unconfirmed close so shutdown can be retried", async () => {
    const closeAndWait = vi.fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const first = fakeConnection(closeAndWait);
    const connect = vi.fn().mockReturnValue(first);
    const requestTicket = vi.fn()
      .mockResolvedValueOnce("a".repeat(64))
      .mockResolvedValueOnce("b".repeat(64));
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket,
      connect,
      observeBackground: () => () => {},
      onEvent: vi.fn(),
    });

    await stream.start(btc);
    await expect(stream.start(eth)).rejects.toThrow(/shutdown was not confirmed/i);
    expect(stream.state).toBe("subscribed");
    expect(requestTicket).toHaveBeenCalledOnce();

    await expect(stream.stop()).resolves.toBeUndefined();
    expect(closeAndWait).toHaveBeenCalledTimes(2);
    expect(stream.state).toBe("closed");
    expect(connect).toHaveBeenCalledOnce();
  });

  it("keeps background shutdown armed until a failed pair handoff is retried successfully", async () => {
    const closeAndWait = vi.fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const connection = fakeConnection(closeAndWait);
    const removeObserver = vi.fn();
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket: async () => "c".repeat(64),
      connect: vi.fn().mockReturnValue(connection),
      observeBackground: () => removeObserver,
      onEvent: vi.fn(),
    });

    await stream.start(btc);
    await expect(stream.start(eth)).rejects.toThrow(/shutdown was not confirmed/i);
    expect(removeObserver).not.toHaveBeenCalled();

    await stream.stop();
    expect(removeObserver).toHaveBeenCalledOnce();
    expect(stream.state).toBe("closed");
  });

  it("serializes concurrent pair switches behind one confirmed socket close", async () => {
    let confirmClose!: (confirmed: boolean) => void;
    const closeAndWait = vi.fn(() => new Promise<boolean>(resolve => {
      confirmClose = resolve;
    }));
    const first = fakeConnection(closeAndWait);
    const next = fakeConnection();
    const connect = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(next);
    const requestTicket = vi.fn(async (_url: string, _token: string, symbol: string) =>
      symbol === "BTCUSDT" ? "a".repeat(64) : "b".repeat(64));
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket,
      connect,
      observeBackground: () => () => {},
      onEvent: vi.fn(),
    });

    await stream.start(btc);
    const switchingToEth = stream.start(eth);
    const switchingToSol = stream.start({
      canonicalInstrumentId: "323e4567-e89b-42d3-a456-426614174000",
      rawSymbol: "SOLUSDT",
    });
    await Promise.resolve();
    expect(closeAndWait).toHaveBeenCalledOnce();
    expect(requestTicket).toHaveBeenCalledOnce();

    confirmClose(true);
    await expect(switchingToEth).resolves.toBe(false);
    await expect(switchingToSol).resolves.toBe(true);
    expect(requestTicket.mock.calls.map(call => call[2])).toEqual(["BTCUSDT", "SOLUSDT"]);
    expect(connect.mock.calls.map(call => call[0].symbol)).toEqual(["BTCUSDT", "SOLUSDT"]);
  });

  it("cancels authentication in flight when the app backgrounds before a socket exists", async () => {
    let releaseToken!: (token: string) => void;
    let background!: () => void;
    const getIdToken = vi.fn(() => new Promise<string>(resolve => { releaseToken = resolve; }));
    const requestTicket = vi.fn();
    const connect = vi.fn();
    const removeObserver = vi.fn();
    const observeBackground = vi.fn((callback: () => void) => {
      background = callback;
      return removeObserver;
    });
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken,
      requestTicket,
      connect,
      observeBackground,
      onEvent: vi.fn(),
    });

    const starting = stream.start(btc);
    await vi.waitFor(() => expect(observeBackground).toHaveBeenCalledOnce());
    expect(getIdToken).toHaveBeenCalledOnce();
    background();
    await vi.waitFor(() => expect(removeObserver).toHaveBeenCalledOnce());
    releaseToken("owner-token");

    await expect(starting).resolves.toBe(false);
    expect(requestTicket).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it("cancels a pending ticket request when the app backgrounds before socket creation", async () => {
    let releaseTicket!: (ticket: string) => void;
    let background!: () => void;
    const requestTicket = vi.fn(() => new Promise<string>(resolve => { releaseTicket = resolve; }));
    const connect = vi.fn();
    const removeObserver = vi.fn();
    const observeBackground = vi.fn((callback: () => void) => {
      background = callback;
      return removeObserver;
    });
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket,
      connect,
      observeBackground,
      onEvent: vi.fn(),
    });

    const starting = stream.start(btc);
    await vi.waitFor(() => expect(requestTicket).toHaveBeenCalledOnce());
    background();
    await vi.waitFor(() => expect(removeObserver).toHaveBeenCalledOnce());
    releaseTicket("g".repeat(64));

    await expect(starting).resolves.toBe(false);
    expect(connect).not.toHaveBeenCalled();
  });

  it("rejects invalid pair identities before any network request", async () => {
    const requestTicket = vi.fn();
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket,
      connect: vi.fn(),
      observeBackground: () => () => {},
      onEvent: vi.fn(),
    });
    await expect(stream.start({ ...btc, rawSymbol: "bad symbol" })).rejects.toThrow(/validated instrument identity/i);
    expect(requestTicket).not.toHaveBeenCalled();
  });
});
