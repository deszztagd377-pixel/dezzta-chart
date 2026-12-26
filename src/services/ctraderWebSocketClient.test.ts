import { describe, expect, it, vi } from "vitest";
import { connectCtraderWebSocket } from "./ctraderWebSocketClient";
class FakeSocket {
  readyState = 1;
  listeners = new Map<string, Set<(event: any) => void>>();
  protocols: string[] = [];
  url = "";
  constructor(url: string, protocols: string[]) { this.url = url; this.protocols = protocols; }
  addEventListener(type: string, listener: (event: any) => void) {
    const set = this.listeners.get(type) ?? new Set(); set.add(listener); this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: (event: any) => void) { this.listeners.get(type)?.delete(listener); }
  emit(type: string, event: any = {}) { for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event); }
  close() { this.readyState = 3; this.emit("close", { code: 1000, reason: "client_closed" }); }
}
describe("cTrader live WebSocket client", () => {
  it("uses WSS, one-time ticket subprotocol and validates real spot/depth envelopes", () => {
    let socket: FakeSocket | undefined;
    const events: unknown[] = [];
    const onStatus = vi.fn();
    const connection = connectCtraderWebSocket({
      baseUrl: "https://market.example.test/api", symbol: "EURUSD", ticket: "b".repeat(64),
      onEvent: event => events.push(event), onStatus,
      webSocketFactory: (url, protocols) => (socket = new FakeSocket(url, protocols)) as unknown as WebSocket,
    });
    expect(socket?.url).toBe("wss://market.example.test/ws/ctrader-market-data");
    expect(socket?.protocols).toEqual(["dezzta.ctrader.v1", `dezzta.ctrader-ticket.${"b".repeat(64)}`]);
    socket?.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "ctrader_open_api", dataset: "SPOT_AND_DEPTH",
      symbol: "EURUSD", readOnly: true,
    }) });
    socket?.emit("message", { data: JSON.stringify({
      type: "market_data", provider: "ctrader_open_api", marketType: "broker-cfd", dataset: "DEPTH",
      symbol: "EURUSD", sequenceAvailable: false,
      event: { provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
        receivedAtMs: 1_700_000_000_100, sequenceAvailable: false,
        newQuotes: [{ id: "9001", side: "bid", price: "1.08765", size: "2" }],
        deletedQuotes: [],
        depth: { revision: 1, bids: [["1.08765", "2", "9001"]], asks: [],
          quoteObservations: [{ quoteId: "9001", side: "bid", price: "1.08765", size: "2",
            observedAtMs: 1_700_000_000_100, observedAgeMs: 0, lastUpdatedAtMs: 1_700_000_000_100, updateCount: 1 }],
          snapshotComplete: false, sequenceAvailable: false, integrity: "provider_sequence_unavailable" } },
    }) });
    expect(connection.state).toBe("subscribed");
    expect(events).toHaveLength(1);
    expect((events[0] as any).type).toBe("depth_delta");
    expect(onStatus).toHaveBeenCalledWith("subscribed");
  });
  it("rejects depth observations whose reported time-in-book age is inconsistent", () => {
    let socket: FakeSocket | undefined;
    const onError = vi.fn();
    const connection = connectCtraderWebSocket({
      baseUrl: "https://market.example.test", symbol: "EURUSD", ticket: "a".repeat(64),
      onEvent: vi.fn(), onError,
      webSocketFactory: (url, protocols) => (socket = new FakeSocket(url, protocols)) as unknown as WebSocket,
    });
    socket?.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "ctrader_open_api", dataset: "SPOT_AND_DEPTH",
      symbol: "EURUSD", readOnly: true,
    }) });
    const receivedAtMs = 1_700_000_000_200;
    const event = {
      provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
      receivedAtMs, sequenceAvailable: false,
      newQuotes: [{ id: "9001", side: "bid", price: "1.08765", size: "2" }],
      deletedQuotes: [],
      depth: { revision: 1, bids: [["1.08765", "2", "9001"]], asks: [],
        quoteObservations: [{ quoteId: "9001", side: "bid", price: "1.08765", size: "2",
          observedAtMs: 1_700_000_000_100, observedAgeMs: 99, lastUpdatedAtMs: receivedAtMs, updateCount: 1 }],
        snapshotComplete: false, sequenceAvailable: false, integrity: "provider_sequence_unavailable" },
    };
    socket?.emit("message", { data: JSON.stringify({
      type: "market_data", provider: "ctrader_open_api", marketType: "broker-cfd",
      dataset: "DEPTH", symbol: "EURUSD", sequenceAvailable: false, event,
    }) });
    expect(onError).toHaveBeenCalledOnce();
    expect(connection.state).toBe("closed");
  });

  it("enforces the caller-configured cTrader WebSocket frame byte limit", () => {
    let socket: FakeSocket | undefined;
    const onError = vi.fn();
    connectCtraderWebSocket({
      baseUrl: "https://market.example.test", symbol: "EURUSD", ticket: "c".repeat(64),
      maxMessageBytes: 1_024, onEvent: vi.fn(), onError,
      webSocketFactory: (url, protocols) => (socket = new FakeSocket(url, protocols)) as unknown as WebSocket,
    });
    socket?.emit("message", { data: JSON.stringify({ type: "subscribed",
      provider: "ctrader_open_api", dataset: "SPOT_AND_DEPTH", symbol: "EURUSD",
      readOnly: true, padding: "x".repeat(1_100) }) });
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0][0].message).toContain("configured byte limit");
  });

  it("accepts the adapter's real spot_quote event type", () => {
    let socket: FakeSocket | undefined;
    const events: unknown[] = [];
    connectCtraderWebSocket({
      baseUrl: "https://market.example.test", symbol: "EURUSD", ticket: "d".repeat(64),
      onEvent: event => events.push(event),
      webSocketFactory: (url, protocols) => (socket = new FakeSocket(url, protocols)) as unknown as WebSocket,
    });
    socket?.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "ctrader_open_api", dataset: "SPOT_AND_DEPTH",
      symbol: "EURUSD", readOnly: true,
    }) });
    const quote = { provider: "ctrader_open_api", type: "spot_quote", symbol: "EURUSD",
      bid: "1.08765", ask: "1.08779", sequenceAvailable: false };
    socket?.emit("message", { data: JSON.stringify({
      type: "market_data", provider: "ctrader_open_api", marketType: "broker-cfd", dataset: "SPOT",
      symbol: "EURUSD", sequenceAvailable: false, event: quote,
    }) });
    expect(events).toEqual([quote]);
  });
  it("rejects cTrader depth messages that fabricate sequence availability", () => {
    let socket: FakeSocket | undefined;
    const onError = vi.fn();
    connectCtraderWebSocket({
      baseUrl: "https://market.example.test", symbol: "EURUSD", ticket: "c".repeat(64),
      onEvent: vi.fn(), onError,
      webSocketFactory: (url, protocols) => (socket = new FakeSocket(url, protocols)) as unknown as WebSocket,
    });
    socket?.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "ctrader_open_api", dataset: "SPOT_AND_DEPTH",
      symbol: "EURUSD", readOnly: true,
    }) });
    socket?.emit("message", { data: JSON.stringify({
      type: "market_data", provider: "ctrader_open_api", marketType: "broker-cfd",
      symbol: "EURUSD", sequenceAvailable: false,
      event: { provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
        depth: { bids: [], asks: [], sequenceAvailable: true } },
    }) });
    expect(onError).toHaveBeenCalled();
  });

  it("rejects cTrader depth messages without the provider sequence-integrity declaration", () => {
    let socket: FakeSocket | undefined;
    const onError = vi.fn();
    connectCtraderWebSocket({
      baseUrl: "https://market.example.test", symbol: "EURUSD", ticket: "e".repeat(64),
      onEvent: vi.fn(), onError,
      webSocketFactory: (url, protocols) => (socket = new FakeSocket(url, protocols)) as unknown as WebSocket,
    });
    socket?.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "ctrader_open_api", dataset: "SPOT_AND_DEPTH",
      symbol: "EURUSD", readOnly: true,
    }) });
    socket?.emit("message", { data: JSON.stringify({
      type: "market_data", provider: "ctrader_open_api", marketType: "broker-cfd",
      symbol: "EURUSD", sequenceAvailable: false,
      event: { provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
        depth: { revision: 1, bids: [], asks: [], snapshotComplete: false, sequenceAvailable: false } },
    }) });
    expect(onError).toHaveBeenCalled();
  });


  it("rejects a cTrader event whose provider dataset does not match its event type", () => {
    let socket: FakeSocket | undefined;
    const onError = vi.fn();
    connectCtraderWebSocket({
      baseUrl: "https://market.example.test", symbol: "EURUSD", ticket: "f".repeat(64),
      onEvent: vi.fn(), onError,
      webSocketFactory: (url, protocols) => (socket = new FakeSocket(url, protocols)) as unknown as WebSocket,
    });
    socket?.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "ctrader_open_api", dataset: "SPOT_AND_DEPTH",
      symbol: "EURUSD", readOnly: true,
    }) });
    socket?.emit("message", { data: JSON.stringify({
      type: "market_data", provider: "ctrader_open_api", marketType: "broker-cfd", dataset: "SPOT",
      symbol: "EURUSD", sequenceAvailable: false,
      event: { provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
        depth: { bids: [], asks: [], sequenceAvailable: false, integrity: "provider_sequence_unavailable" } },
    }) });
    expect(onError).toHaveBeenCalled();
  });


  it("rejects cTrader depth books with malformed quote rows", () => {
    let socket: FakeSocket | undefined;
    const onError = vi.fn();
    connectCtraderWebSocket({
      baseUrl: "https://market.example.test", symbol: "EURUSD", ticket: "a".repeat(64),
      onEvent: vi.fn(), onError,
      webSocketFactory: (url, protocols) => (socket = new FakeSocket(url, protocols)) as unknown as WebSocket,
    });
    socket?.emit("message", { data: JSON.stringify({
      type: "subscribed", provider: "ctrader_open_api", dataset: "SPOT_AND_DEPTH",
      symbol: "EURUSD", readOnly: true,
    }) });
    socket?.emit("message", { data: JSON.stringify({
      type: "market_data", provider: "ctrader_open_api", marketType: "broker-cfd", dataset: "DEPTH",
      symbol: "EURUSD", sequenceAvailable: false,
      event: { provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
        depth: { revision: 1, bids: [["1.08765", "2"]], asks: [],
          snapshotComplete: false, sequenceAvailable: false, integrity: "provider_sequence_unavailable" } },
    }) });
    expect(onError).toHaveBeenCalledOnce();
  });


  it("rejects cTrader depth quote observations that duplicate or disagree with book levels", () => {
    const makeClient = () => {
      let socket: FakeSocket | undefined;
      const onError = vi.fn();
      const connection = connectCtraderWebSocket({
        baseUrl: "https://market.example.test", symbol: "EURUSD", ticket: "7".repeat(64),
        onEvent: vi.fn(), onError,
        webSocketFactory: (url, protocols) => (socket = new FakeSocket(url, protocols)) as unknown as WebSocket,
      });
      socket?.emit("message", { data: JSON.stringify({
        type: "subscribed", provider: "ctrader_open_api", dataset: "SPOT_AND_DEPTH",
        symbol: "EURUSD", readOnly: true,
      }) });
      return { socket, onError, connection };
    };
    const baseEvent = {
      provider: "ctrader_open_api", type: "depth_delta", symbol: "EURUSD",
      receivedAtMs: 1_700_000_000_100, sequenceAvailable: false,
      newQuotes: [{ id: "9001", side: "bid", price: "1.08765", size: "2" }],
      deletedQuotes: [],
      depth: {
        revision: 1, bids: [["1.08765", "2", "9001"]], asks: [],
        quoteObservations: [{ quoteId: "9001", side: "bid", price: "1.08765", size: "2",
          observedAtMs: 1_700_000_000_100, observedAgeMs: 0, lastUpdatedAtMs: 1_700_000_000_100, updateCount: 1 }],
        snapshotComplete: false, sequenceAvailable: false, integrity: "provider_sequence_unavailable",
      },
    };
    for (const event of [
      { ...baseEvent, depth: { ...baseEvent.depth, bids: [["1.08765", "2", "9001"], ["1.08765", "2", "9001"]] } },
      { ...baseEvent, depth: { ...baseEvent.depth, quoteObservations: [] } },
      { ...baseEvent, deletedQuotes: ["9001"] },
      { ...baseEvent, newQuotes: [baseEvent.newQuotes[0], baseEvent.newQuotes[0]] },
    ]) {
      const client = makeClient();
      client.socket?.emit("message", { data: JSON.stringify({
        type: "market_data", provider: "ctrader_open_api", marketType: "broker-cfd",
        dataset: "DEPTH", symbol: "EURUSD", sequenceAvailable: false, event,
      }) });
      expect(client.onError).toHaveBeenCalledOnce();
      expect(client.connection.state).toBe("closed");
    }
  });

});