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

function historyCandle(openTimeMs: number, overrides: Record<string, unknown> = {}) {
  const eventTimeMs = openTimeMs + 1_000;
  return {
    type: "kline", provider: "binance_spot", symbol: "BTCUSDT", interval: "1m",
    openTimeMs, closeTimeMs: openTimeMs + 59_999,
    eventTimeMs, receivedAtMs: eventTimeMs + 10,
    open: "100", high: "102", low: "99", close: "101",
    baseVolume: "12.5", quoteVolume: "1262.5", tradeCount: 123,
    takerBuyBaseVolume: "5", takerBuyQuoteVolume: "505", closed: true,
    ...overrides,
  };
}

describe("Spot downstream WebSocket client", () => {

  it("rejects late market frames immediately after close is requested, before transport close", async () => {
    let socket!: FakeSocket;
    const onEvent = vi.fn();
    const onStatus = vi.fn();
    const connection = connectSpotWebSocket({
      baseUrl: "https://market.example.test",
      symbol: "BTCUSDT",
      ticket: "d".repeat(64),
      onEvent,
      onStatus,
      webSocketFactory: (url, protocols) => {
        socket = new FakeSocket(url, protocols);
        socket.close = () => { socket.readyState = 2; };
        return socket as unknown as WebSocket;
      },
    });
    socket.readyState = 1;
    socket.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "binance_spot", dataset: "SPOT", marketType: "spot", symbol: "BTCUSDT",
    }) });
    expect(connection.state).toBe("subscribed");

    const closed = connection.closeAndWait(1_000);
    expect(connection.state).toBe("closed");
    socket.emit("message", { data: JSON.stringify({
      type: "market_data", provider: "binance_spot", dataset: "SPOT", marketType: "spot",
      symbol: "BTCUSDT", event: { type: "trade", provider: "binance_spot", symbol: "BTCUSDT", tradeId: "9007199254740993", firstTradeId: "9007199254740992", lastTradeId: "9007199254740993", aggregate: true, price: "100", quantity: "0.25", eventTimeMs: 1_700_000_040_000, buyerIsMaker: false, takerSide: "buy", stream: "btcusdt@aggTrade", receivedAtMs: 1_700_000_040_010 },
    }) });
    expect(onEvent).not.toHaveBeenCalled();
    socket.readyState = 3;
    socket.emit("close", { code: 1000, reason: "closed" });
    await expect(closed).resolves.toBe(true);
    expect(onStatus).toHaveBeenLastCalledWith("closed");
  });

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
      symbol: "BTCUSDT", event: { type: "trade", provider: "binance_spot", symbol: "BTCUSDT", tradeId: "9007199254740993", firstTradeId: "9007199254740992", lastTradeId: "9007199254740993", aggregate: true, price: "100", quantity: "0.25", eventTimeMs: 1_700_000_040_000, buyerIsMaker: false, takerSide: "buy", stream: "btcusdt@aggTrade", receivedAtMs: 1_700_000_040_010 },
    }) });
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent.mock.calls[0][0].tradeId).toBe("9007199254740993");
    expect(onEvent.mock.calls[0][0].firstTradeId).toBe("9007199254740992");
    expect(onEvent.mock.calls[0][0].lastTradeId).toBe("9007199254740993");
    expect(onStatus).toHaveBeenCalledWith("subscribed");
    connection.close();
    expect(connection.state).toBe("closed");
  });

  it("delivers a bounded, chronological real Spot kline snapshot after subscription acknowledgement", () => {
    let socket!: FakeSocket;
    const onSnapshot = vi.fn();
    const onEvent = vi.fn();
    const onError = vi.fn();
    connectSpotWebSocket({
      baseUrl: "https://market.example.test",
      symbol: "BTCUSDT",
      ticket: "c".repeat(64),
      onEvent,
      onSnapshot,
      onError,
      webSocketFactory: (url, protocols) => { socket = new FakeSocket(url, protocols); return socket as unknown as WebSocket; },
    });
    socket.readyState = 1;
    socket.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "binance_spot", dataset: "SPOT", marketType: "spot", symbol: "BTCUSDT",
    }) });
    const events = [0, 1].map(index => historyCandle(1_700_000_040_000 + index * 60_000));
    socket.emit("message", { data: JSON.stringify({
      type: "market_data_snapshot", provider: "binance_spot", dataset: "SPOT",
      marketType: "spot", symbol: "BTCUSDT", interval: "1m", events,
    }) });
    expect(onSnapshot).toHaveBeenCalledOnce();
    expect(onSnapshot).toHaveBeenCalledWith(events);
    expect(onEvent).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("rejects zero or negative OHLC prices but accepts zero-volume candles", () => {
    let socket!: FakeSocket;
    const onSnapshot = vi.fn();
    const onError = vi.fn();
    connectSpotWebSocket({
      baseUrl: "https://market.example.test", symbol: "BTCUSDT", ticket: "8".repeat(64),
      onEvent: vi.fn(), onSnapshot, onError,
      webSocketFactory: (url, protocols) => { socket = new FakeSocket(url, protocols); return socket as unknown as WebSocket; },
    });
    socket.readyState = 1;
    socket.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "binance_spot", dataset: "SPOT", marketType: "spot", symbol: "BTCUSDT",
    }) });
    socket.emit("message", { data: JSON.stringify({
      type: "market_data_snapshot", provider: "binance_spot", dataset: "SPOT",
      marketType: "spot", symbol: "BTCUSDT", interval: "1m",
      events: [historyCandle(1_700_000_040_000, {
        open: "0", high: "0", low: "0", close: "0",
        baseVolume: "0", quoteVolume: "0", takerBuyBaseVolume: "0", takerBuyQuoteVolume: "0",
      })],
    }) });
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0][0].message).toContain("non-positive OHLC price");

    let validSocket!: FakeSocket;
    const validError = vi.fn();
    const validSnapshot = vi.fn();
    connectSpotWebSocket({
      baseUrl: "https://market.example.test", symbol: "BTCUSDT", ticket: "7".repeat(64),
      onEvent: vi.fn(), onSnapshot: validSnapshot, onError: validError,
      webSocketFactory: (url, protocols) => { validSocket = new FakeSocket(url, protocols); return validSocket as unknown as WebSocket; },
    });
    validSocket.readyState = 1;
    validSocket.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "binance_spot", dataset: "SPOT", marketType: "spot", symbol: "BTCUSDT",
    }) });
    validSocket.emit("message", { data: JSON.stringify({
      type: "market_data_snapshot", provider: "binance_spot", dataset: "SPOT",
      marketType: "spot", symbol: "BTCUSDT", interval: "1m",
      events: [historyCandle(1_700_000_040_000, {
        baseVolume: "0", quoteVolume: "0", takerBuyBaseVolume: "0", takerBuyQuoteVolume: "0",
      })],
    }) });
    expect(validSnapshot).toHaveBeenCalledOnce();
    expect(validError).not.toHaveBeenCalled();
  });

  it("rejects history candles with incomplete volume or invalid receive-time integrity", () => {
    const invalidCases = [
      { quoteVolume: undefined },
      { tradeCount: undefined },
      { takerBuyBaseVolume: "12.5001" },
      { takerBuyQuoteVolume: "1262.5001" },
      { closeTimeMs: 1_700_000_099_998 },
      { receivedAtMs: 1_700_000_040_999 },
      { eventTimeMs: 1_700_000_041_001, receivedAtMs: 1_700_000_041_000 },
      { interval: "5m" },
    ];
    for (const overrides of invalidCases) {
      let socket!: FakeSocket;
      const onError = vi.fn();
      const onSnapshot = vi.fn();
      connectSpotWebSocket({
        baseUrl: "https://market.example.test", symbol: "BTCUSDT", ticket: "5".repeat(64),
        onEvent: vi.fn(), onSnapshot, onError,
        webSocketFactory: (url, protocols) => { socket = new FakeSocket(url, protocols); return socket as unknown as WebSocket; },
      });
      socket.readyState = 1;
      socket.emit("message", { data: JSON.stringify({
        type: "subscribed", provider: "binance_spot", dataset: "SPOT", marketType: "spot", symbol: "BTCUSDT",
      }) });
      socket.emit("message", { data: JSON.stringify({
        type: "market_data_snapshot", provider: "binance_spot", dataset: "SPOT",
        marketType: "spot", symbol: "BTCUSDT", interval: "1m",
        events: [historyCandle(1_700_000_040_000, overrides)],
      }) });
      expect(onError).toHaveBeenCalledOnce();
      expect(onSnapshot).not.toHaveBeenCalled();
    }
  });

  it("rejects one-minute history candles whose open time is not minute-aligned", () => {
    let socket!: FakeSocket;
    const onError = vi.fn();
    connectSpotWebSocket({
      baseUrl: "https://market.example.test", symbol: "BTCUSDT", ticket: "6".repeat(64),
      onEvent: vi.fn(), onError,
      webSocketFactory: (url, protocols) => { socket = new FakeSocket(url, protocols); return socket as unknown as WebSocket; },
    });
    socket.readyState = 1;
    socket.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "binance_spot", dataset: "SPOT", marketType: "spot", symbol: "BTCUSDT",
    }) });
    socket.emit("message", { data: JSON.stringify({
      type: "market_data_snapshot", provider: "binance_spot", dataset: "SPOT",
      marketType: "spot", symbol: "BTCUSDT", interval: "1m",
      events: [historyCandle(1_700_000_040_001)],
    }) });
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0][0].message).toContain("identity, order, or OHLC values are invalid");
  });

  it("rejects an out-of-order Spot history snapshot", () => {
    let socket!: FakeSocket;
    const onError = vi.fn();
    connectSpotWebSocket({
      baseUrl: "https://market.example.test", symbol: "BTCUSDT", ticket: "d".repeat(64),
      onEvent: vi.fn(), onError,
      webSocketFactory: (url, protocols) => { socket = new FakeSocket(url, protocols); return socket as unknown as WebSocket; },
    });
    socket.readyState = 1;
    socket.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "binance_spot", dataset: "SPOT", marketType: "spot", symbol: "BTCUSDT",
    }) });
    const event = (openTimeMs: number) => historyCandle(openTimeMs);
    socket.emit("message", { data: JSON.stringify({
      type: "market_data_snapshot", provider: "binance_spot", dataset: "SPOT",
      marketType: "spot", symbol: "BTCUSDT", interval: "1m",
      events: [event(1_700_000_100_000), event(1_700_000_040_000)],
    }) });
    expect(onError).toHaveBeenCalledOnce();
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

  it("waits for the WebSocket close event before confirming a pair switch", async () => {
    let socket!: FakeSocket;
    const connection = connectSpotWebSocket({
      baseUrl: "https://market.example.test",
      symbol: "BTCUSDT",
      ticket: "e".repeat(64),
      onEvent: vi.fn(),
      webSocketFactory: (url, protocols) => {
        socket = new FakeSocket(url, protocols);
        socket.readyState = 1;
        return socket as unknown as WebSocket;
      },
    });
    await expect(connection.closeAndWait(100)).resolves.toBe(true);
    expect(socket.readyState).toBe(3);
    expect(connection.state).toBe("closed");
  });

  it("fails closed when the old WebSocket does not confirm shutdown", async () => {
    let socket!: FakeSocket;
    const connection = connectSpotWebSocket({
      baseUrl: "https://market.example.test",
      symbol: "BTCUSDT",
      ticket: "f".repeat(64),
      onEvent: vi.fn(),
      webSocketFactory: (url, protocols) => {
        socket = new FakeSocket(url, protocols);
        socket.readyState = 1;
        socket.close = () => { socket.readyState = 2; };
        return socket as unknown as WebSocket;
      },
    });
    await expect(connection.closeAndWait(5)).resolves.toBe(false);
    expect(socket.readyState).toBe(2);
    expect(connection.state).toBe("closed");
  });


  it("rejects real-feed candle snapshots whose OHLC values violate high/low bounds", () => {
    let socket!: FakeSocket;
    const onError = vi.fn();
    connectSpotWebSocket({
      baseUrl: "https://market.example.test", symbol: "BTCUSDT", ticket: "9".repeat(64),
      onEvent: vi.fn(), onError,
      webSocketFactory: (url, protocols) => { socket = new FakeSocket(url, protocols); return socket as unknown as WebSocket; },
    });
    socket.readyState = 1;
    socket.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "binance_spot", dataset: "SPOT", marketType: "spot", symbol: "BTCUSDT",
    }) });
    socket.emit("message", { data: JSON.stringify({
      type: "market_data_snapshot", provider: "binance_spot", dataset: "SPOT",
      marketType: "spot", symbol: "BTCUSDT", interval: "1m",
      events: [historyCandle(1_700_000_040_000, { open: "105" })],
    }) });
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0][0].message).toContain("OHLC price bounds");
  });

  it("rejects invalid live kline prices, bounds, timestamps and interval", () => {
    const emitLiveKline = (event: Record<string, unknown>) => {
      let socket!: FakeSocket;
      const onEvent = vi.fn();
      const onError = vi.fn();
      const connection = connectSpotWebSocket({
        baseUrl: "https://market.example.test", symbol: "BTCUSDT", ticket: "9".repeat(64),
        onEvent, onError,
        webSocketFactory: (url, protocols) => {
          socket = new FakeSocket(url, protocols);
          socket.readyState = 1;
          return socket as unknown as WebSocket;
        },
      });
      socket.emit("message", { data: JSON.stringify({
        type: "subscribed", provider: "binance_spot", dataset: "SPOT",
        marketType: "spot", symbol: "BTCUSDT",
      }) });
      socket.emit("message", { data: JSON.stringify({
        type: "market_data", provider: "binance_spot", dataset: "SPOT",
        marketType: "spot", symbol: "BTCUSDT", event,
      }) });
      return { connection, onEvent, onError };
    };
    const valid = {
      type: "kline", provider: "binance_spot", symbol: "BTCUSDT", interval: "1m",
      openTimeMs: 1_700_000_040_000, closeTimeMs: 1_700_000_099_999,
      eventTimeMs: 1_700_000_041_000, receivedAtMs: 1_700_000_041_010,
      open: "100", high: "102", low: "99", close: "101",
      baseVolume: "12.5", quoteVolume: "1262.5", tradeCount: 123,
      takerBuyBaseVolume: "5", takerBuyQuoteVolume: "505",
    };
    const accepted = emitLiveKline(valid);
    expect(accepted.onEvent).toHaveBeenCalledOnce();
    expect(accepted.onError).not.toHaveBeenCalled();

    for (const invalid of [
      { ...valid, open: "0" },
      { ...valid, high: "98" },
      { ...valid, low: "103" },
      { ...valid, eventTimeMs: 1_700_000_039_999 },
      { ...valid, receivedAtMs: -1 },
      { ...valid, receivedAtMs: valid.eventTimeMs - 1 },
      { ...valid, interval: "5m" },
      { ...valid, baseVolume: "-1" },
    ]) {
      const rejected = emitLiveKline(invalid);
      expect(rejected.onError).toHaveBeenCalledOnce();
      expect(rejected.onEvent).not.toHaveBeenCalled();
      expect(rejected.connection.state).toBe("closed");
    }


    for (const invalid of [
      { ...valid, tradeCount: undefined },
      { ...valid, tradeCount: -1 },
      { ...valid, tradeCount: Number.MAX_SAFE_INTEGER + 1 },
      { ...valid, closeTimeMs: valid.openTimeMs - 1 },
      { ...valid, quoteVolume: "1e3" },
      { ...valid, takerBuyBaseVolume: "12.5001" },
      { ...valid, takerBuyQuoteVolume: "1262.5001" },
    ]) {
      const rejected = emitLiveKline(invalid);
      expect(rejected.onError).toHaveBeenCalledOnce();
      expect(rejected.onEvent).not.toHaveBeenCalled();
    }
  });

});