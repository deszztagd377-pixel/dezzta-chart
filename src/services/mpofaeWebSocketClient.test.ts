import { afterEach, describe, expect, it, vi } from "vitest";
import { connectMpoFaeWebSocket, parseMpoFaeServerMessage } from "./mpofaeWebSocketClient";

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 0;
  protocol = "dezzta.mpofae.v1";
  sent: string[] = [];
  listeners = new Map<string, Array<(event: any) => void>>();
  constructor(public url: string, public protocols: string[]) {}
  addEventListener(type: string, listener: (event: any) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  dispatch(type: string, event: any = {}) { for (const listener of this.listeners.get(type) ?? []) listener(event); }
  open() { this.readyState = 1; this.dispatch("open"); }
  message(data: string) { this.dispatch("message", { data }); }
  close(code = 1000, reason = "") { this.readyState = 3; this.dispatch("close", { code, reason }); }
}

const canonicalInstrumentId = "123e4567-e89b-42d3-a456-426614174000";

afterEach(() => vi.useRealTimers());

describe("MPOFAE WebSocket client", () => {
  it("sends the one-time ticket in the negotiated subprotocol, never in the URL", () => {
    const sockets: FakeSocket[] = [];
    const connection = connectMpoFaeWebSocket({
      baseUrl: "https://wss.example.test/prefix",
      ticket: "a".repeat(64),
      webSocketFactory: (url, protocols) => { const socket = new FakeSocket(url, protocols); sockets.push(socket); return socket as unknown as WebSocket; },
      onMessage: vi.fn(),
    });
    expect(sockets[0].url).toBe("wss://wss.example.test/ws/mpofae-market-data");
    expect(sockets[0].protocols).toEqual(["dezzta.mpofae.v1", "dezzta.mpofae-ticket." + "a".repeat(64)]);
    expect(sockets[0].url).not.toContain("ticket");
    expect(connection.state).toBe("connecting");
  });

  it("validates provider identity and preserves venue identity in market events", () => {
    const message = {
      type: "market_data", schemaVersion: 1, canonicalInstrumentId,
      provider: "alcor_exchange", venue: "alcor:telos",
      exchange: "alcor_exchange", broker: "broker-a",
      providerTimestampMs: 1797076850000,
      receivedAtMs: 1797076850001, sequenceIntegrity: "sequence_validated",
      event: { type: "mbo_order_event", provider: "alcor_exchange", venue: "alcor:telos",
        exchange: "alcor_exchange", broker: "broker-a", sequence: "81" },
    };
    expect(parseMpoFaeServerMessage(JSON.stringify(message))).toMatchObject({
      provider: "alcor_exchange", venue: "alcor:telos", exchange: "alcor_exchange", broker: "broker-a",
    });
    expect(() => parseMpoFaeServerMessage(JSON.stringify({ ...message, event: { ...message.event, venue: "other" } }))).toThrow(/failed validation/);
    expect(() => parseMpoFaeServerMessage(JSON.stringify({
      ...message, event: { ...message.event, broker: "broker-b" },
    }))).toThrow(/failed validation/);
  });

  it("reports live only after a provider status event and confirms close", async () => {
    let socket!: FakeSocket;
    const statuses: string[] = [];
    const onMessage = vi.fn();
    const connection = connectMpoFaeWebSocket({
      baseUrl: "https://wss.example.test",
      ticket: "b".repeat(64),
      webSocketFactory: (url, protocols) => { socket = new FakeSocket(url, protocols); return socket as unknown as WebSocket; },
      onMessage,
      onStatus: status => statuses.push(status),
    });
    socket.open();
    socket.message(JSON.stringify({
      type: "provider_status", schemaVersion: 1, canonicalInstrumentId,
      provider: "lighter", venue: "lighter:mainnet:perpetual",
      exchange: "lighter", broker: null, marketType: "perpetual",
      status: "live", reason: null, timestampMs: 1797076850000, sequenceAvailable: true,
    }));
    expect(connection.state).toBe("live");
    expect(onMessage).toHaveBeenCalledOnce();
    await expect(connection.closeAndWait()).resolves.toBe(true);
    expect(statuses).toContain("connected");
    expect(statuses).toContain("live");
    expect(connection.state).toBe("closed");
  });

  it("rejects malformed messages and closes the transport", () => {
    let socket!: FakeSocket;
    const onError = vi.fn();
    const connection = connectMpoFaeWebSocket({
      baseUrl: "https://wss.example.test", ticket: "c".repeat(64),
      webSocketFactory: (url, protocols) => { socket = new FakeSocket(url, protocols); return socket as unknown as WebSocket; },
      onMessage: vi.fn(), onError,
    });
    socket.open();
    socket.message("{not-json");
    expect(connection.state).toBe("error");
    expect(onError).toHaveBeenCalledOnce();
    expect(socket.readyState).toBe(FakeSocket.CLOSED);
  });
});
