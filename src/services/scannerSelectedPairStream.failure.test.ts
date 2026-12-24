import { describe, expect, it, vi } from "vitest";
import { ScannerSelectedPairStream } from "./scannerSelectedPairStream";

const btc = {
  canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  rawSymbol: "BTCUSDT",
};

describe("ScannerSelectedPairStream setup failure cleanup", () => {
  it("removes the background observer when ticket issuance fails before socket creation", async () => {
    const failure = new Error("ticket endpoint unavailable");
    const removeObserver = vi.fn();
    const connect = vi.fn();
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket: vi.fn().mockRejectedValue(failure),
      connect,
      observeBackground: vi.fn().mockReturnValue(removeObserver),
      onEvent: vi.fn(),
    });

    await expect(stream.start(btc)).rejects.toBe(failure);
    expect(removeObserver).toHaveBeenCalledOnce();
    expect(connect).not.toHaveBeenCalled();
    expect(stream.state).toBe("closed");
  });

  it("does not remove a newer generation observer when an older ticket request fails late", async () => {
    let rejectFirst!: (error: Error) => void;
    const firstTicket = new Promise<string>((_resolve, reject) => { rejectFirst = reject; });
    const removeFirst = vi.fn();
    const removeSecond = vi.fn();
    const connect = vi.fn().mockReturnValue({ close: vi.fn(), closeAndWait: vi.fn().mockResolvedValue(true), state: "subscribed" });
    const observeBackground = vi.fn()
      .mockReturnValueOnce(removeFirst)
      .mockReturnValueOnce(removeSecond);
    const requestTicket = vi.fn()
      .mockReturnValueOnce(firstTicket)
      .mockResolvedValueOnce("b".repeat(64));
    const stream = new ScannerSelectedPairStream({
      httpApiBaseUrl: "https://http.example.test",
      marketDataApiBaseUrl: "https://wss.example.test",
      getIdToken: async () => "owner-token",
      requestTicket,
      connect,
      observeBackground,
      onEvent: vi.fn(),
    });

    const oldStart = stream.start(btc);
    await vi.waitFor(() => expect(requestTicket).toHaveBeenCalledOnce());
    const newStart = stream.start({
      canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
      rawSymbol: "ETHUSDT",
    });
    await expect(newStart).resolves.toBe(true);
    rejectFirst(new Error("stale ticket failure"));
    await expect(oldStart).resolves.toBe(false);
    expect(removeFirst).toHaveBeenCalledOnce();
    expect(removeSecond).not.toHaveBeenCalled();
    expect(stream.state).toBe("subscribed");
  });
});
