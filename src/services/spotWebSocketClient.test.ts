import { describe, expect, it, vi } from "vitest";
import { connectSpotWebSocket } from "./spotWebSocketClient";

class FakeSocket {
  readyState = 0;
  url: string;
  protocols: string[];
  listeners = new Map<string, Array<(event: any) => void>>();
  constructor(url: string, protocols: string[] = []) { this.url = url; this.protocols = protocols; }
  addEventListener(type: string, listener: (event: any) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() { this.readyState = 3; this.emit("close", { code: 1000, reason: "closed" }); }
  send() {}
  emit(type: string, event: any) { for (const listener of this.listeners.get(type) ?? []) listener(event); }
}

describe("Spot downstream WebSocket client", () => {
  it("uses WSS, a one-use ticket, and validates the subscription before events", () => {
    let socket!: FakeSocket;
    const onEvent = vi.fn();
    const onStatus = vi.fn();
    const connection = connectSpotWebSocket({
      baseUrl: "https://market.example.test",
      symbol: "BTCUSDT",
      ticket: "a".repeat(64),
      onEvent,
      onStatus,
      webSocketFactory: (url, protocols) => { socket = new FakeSocket(url, protocols); return socket as unknown as WebSocket; },
    });
    const url = new URL(socket.url);
    expect(url.protocol).toBe("wss:");
    expect(url.pathname).toBe("/ws/spot-market-data");
    expect(url.search).toBe("");
    expect(socket.protocols).toEqual(["dezzta.spot.v1", `dezzta.spot-ticket.${"a".repeat(64)}`]);
    socket.readyState = 1;
    socket.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "binance_spot", dataset: "SPOT", marketType: "spot", symbol: "BTCUSDT",
    }) });
    expect(connection.state).toBe("subscribed");
    socket.emit("message", { data: JSON.stringify({
      type: "market_data", provider: "binance_spot", dataset: "SPOT", marketType: "spot",
      symbol: "BTCUSDT", event: { type: "trade", provider: "binance_spot", symbol: "BTCUSDT", price: "100" },
    }) });
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onStatus).toHaveBeenCalledWith("subscribed");
    connection.close();
    expect(connection.state).toBe("closed");
  });

  it("closes when market data arrives before the subscription acknowledgement", () => {
    let socket!: FakeSocket;
    const onError = vi.fn();
    const connection = connectSpotWebSocket({
      baseUrl: "https://market.example.test", symbol: "BTCUSDT", ticket: "b".repeat(64),
      onEvent: vi.fn(), onError,
      webSocketFactory: (url, protocols) => { socket = new FakeSocket(url, protocols); return socket as unknown as WebSocket; },
    });
    socket.readyState = 1;
    socket.emit("message", { data: JSON.stringify({
      type: "market_data", provider: "binance_spot", dataset: "SPOT", marketType: "spot",
      symbol: "BTCUSDT", event: { type: "trade", provider: "binance_spot", symbol: "BTCUSDT" },
    }) });
    expect(onError).toHaveBeenCalledOnce();
    expect(connection.state).toBe("closed");
  });
});
