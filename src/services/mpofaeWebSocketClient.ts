import type { MpoFaeProvider } from "./mpofaeWebSocketTicket";

export type MpoFaeStreamState = "connecting" | "connected" | "live" | "closed" | "error";
export interface MpoFaeProviderStatus {
  type: "provider_status";
  schemaVersion: 1;
  canonicalInstrumentId: string;
  provider: MpoFaeProvider;
  venue: string;
  exchange?: string | null;
  broker?: string | null;
  marketType: string;
  status: "connecting" | "live" | "stale" | "reconnecting" | "error" | "stopped";
  reason: string | null;
  timestampMs: number;
  sequenceAvailable: boolean;
}
export interface MpoFaeMarketDataMessage {
  type: "market_data";
  schemaVersion: 1;
  canonicalInstrumentId: string;
  provider: MpoFaeProvider;
  venue: string;
  exchange?: string | null;
  broker?: string | null;
  providerTimestampMs: string | number | null;
  receivedAtMs: number;
  sequenceIntegrity: string;
  event: Record<string, unknown>;
}
export interface MpoFaeFeedStatus {
  type: "feed_status";
  schemaVersion: 1;
  canonicalInstrumentId: string;
  providers: MpoFaeProvider[];
  scope: "one_selected_instrument";
  venueBooksRemainSeparate: true;
  timestampMs: number;
}
export interface MpoFaeBookReset {
  type: "book_reset";
  schemaVersion: 1;
  canonicalInstrumentId: string;
  provider: MpoFaeProvider;
  venue: string;
  exchange?: string | null;
  broker?: string | null;
  reason: string;
  timestampMs: number;
}
export type MpoFaeServerMessage = MpoFaeProviderStatus | MpoFaeMarketDataMessage | MpoFaeFeedStatus | MpoFaeBookReset |
  { type: "pong"; timestampMs: number };

export interface MpoFaeWebSocketOptions {
  baseUrl: string;
  ticket: string;
  onMessage: (message: MpoFaeServerMessage) => void;
  onStatus?: (status: MpoFaeStreamState) => void;
  onError?: (error: Error) => void;
  onClose?: (code: number, reason: string) => void;
  webSocketFactory?: (url: string, protocols: string[]) => WebSocket;
  timeoutMs?: number;
  maxMessageBytes?: number;
}
export interface MpoFaeWebSocketConnection {
  close(reason?: string): void;
  closeAndWait(timeoutMs?: number): Promise<boolean>;
  readonly state: MpoFaeStreamState;
}

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDERS = new Set(["lighter", "strike_finance", "alcor_exchange", "hibachi"]);
const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_MESSAGE_BYTES = 2 * 1024 * 1024;

function buildUrl(baseUrl: string): string {
  let base: URL;
  try { base = new URL(baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && base.protocol !== "https:") throw new Error("Production MPOFAE streams require WSS.");
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  base.pathname = "/ws/mpofae-market-data";
  base.search = "";
  base.hash = "";
  return base.toString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function isProvider(value: unknown): value is MpoFaeProvider {
  return typeof value === "string" && PROVIDERS.has(value);
}
function isTimestamp(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}
function isOptionalSourceIdentity(value: unknown): boolean {
  return value === undefined || value === null ||
    (typeof value === "string" && value.trim().length > 0 && value.length <= 96);
}

export function parseMpoFaeServerMessage(raw: unknown, maxMessageBytes = DEFAULT_MAX_MESSAGE_BYTES): MpoFaeServerMessage {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).byteLength > maxMessageBytes) {
    throw new Error("MPOFAE WebSocket message is not bounded UTF-8 text.");
  }
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("MPOFAE WebSocket message is not valid JSON."); }
  if (!isRecord(value) || typeof value.type !== "string") throw new Error("MPOFAE WebSocket message has no event type.");

  if (value.type === "pong") {
    if (!isTimestamp(value.timestampMs)) throw new Error("MPOFAE pong timestamp is invalid.");
    return value as MpoFaeServerMessage;
  }
  if (value.type === "feed_status") {
    if (value.schemaVersion !== 1 || typeof value.canonicalInstrumentId !== "string" ||
        !CANONICAL_UUID.test(value.canonicalInstrumentId) || !Array.isArray(value.providers) ||
        value.providers.length < 1 || value.providers.some(provider => !isProvider(provider)) ||
        value.scope !== "one_selected_instrument" || value.venueBooksRemainSeparate !== true ||
        !isTimestamp(value.timestampMs)) throw new Error("MPOFAE feed status failed validation.");
    return value as unknown as MpoFaeFeedStatus;
  }
  if (value.type === "provider_status") {
    if (value.schemaVersion !== 1 || typeof value.canonicalInstrumentId !== "string" ||
        !CANONICAL_UUID.test(value.canonicalInstrumentId) || !isProvider(value.provider) ||
        typeof value.venue !== "string" || value.venue.length < 1 || value.venue.length > 96 ||
        !isOptionalSourceIdentity(value.exchange) || !isOptionalSourceIdentity(value.broker) ||
        typeof value.marketType !== "string" ||
        !["connecting", "live", "stale", "reconnecting", "error", "stopped"].includes(String(value.status)) ||
        !(value.reason === null || typeof value.reason === "string") ||
        !isTimestamp(value.timestampMs) || typeof value.sequenceAvailable !== "boolean") {
      throw new Error("MPOFAE provider status failed validation.");
    }
    return value as unknown as MpoFaeProviderStatus;
  }
  if (value.type === "book_reset") {
    if (value.schemaVersion !== 1 || typeof value.canonicalInstrumentId !== "string" ||
        !CANONICAL_UUID.test(value.canonicalInstrumentId) || !isProvider(value.provider) ||
        typeof value.venue !== "string" || !isOptionalSourceIdentity(value.exchange) ||
        !isOptionalSourceIdentity(value.broker) || typeof value.reason !== "string" || !isTimestamp(value.timestampMs)) {
      throw new Error("MPOFAE book reset failed validation.");
    }
    return value as unknown as MpoFaeBookReset;
  }
  if (value.type === "market_data") {
    if (value.schemaVersion !== 1 || typeof value.canonicalInstrumentId !== "string" ||
        !CANONICAL_UUID.test(value.canonicalInstrumentId) || !isProvider(value.provider) ||
        typeof value.venue !== "string" || value.venue.length < 1 || value.venue.length > 96 ||
        !isOptionalSourceIdentity(value.exchange) || !isOptionalSourceIdentity(value.broker) ||
        !(value.providerTimestampMs === null || typeof value.providerTimestampMs === "string" || isTimestamp(value.providerTimestampMs)) ||
        !isTimestamp(value.receivedAtMs) || typeof value.sequenceIntegrity !== "string" ||
        !isRecord(value.event) || value.event.provider !== value.provider || value.event.venue !== value.venue ||
        (value.event.exchange ?? null) !== (value.exchange ?? null) ||
        (value.event.broker ?? null) !== (value.broker ?? null) ||
        typeof value.event.type !== "string") {
      throw new Error("MPOFAE market-data event failed validation.");
    }
    return value as unknown as MpoFaeMarketDataMessage;
  }
  throw new Error("Unsupported MPOFAE WebSocket message type.");
}

export function connectMpoFaeWebSocket(options: MpoFaeWebSocketOptions): MpoFaeWebSocketConnection {
  if (typeof options.ticket !== "string" || !/^[a-f0-9]{64}$/.test(options.ticket)) {
    throw new Error("A valid one-time MPOFAE WebSocket ticket is required.");
  }
  const url = buildUrl(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxMessageBytes = options.maxMessageBytes ?? DEFAULT_MAX_MESSAGE_BYTES;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 60_000 ||
      !Number.isSafeInteger(maxMessageBytes) || maxMessageBytes < 1024 || maxMessageBytes > 8 * 1024 * 1024) {
    throw new Error("MPOFAE WebSocket safety limits are invalid.");
  }
  const factory = options.webSocketFactory ?? ((target, protocols) => new WebSocket(target, protocols));
  const socket = factory(url, ["dezzta.mpofae.v1", "dezzta.mpofae-ticket." + options.ticket]);
  let state: MpoFaeStreamState = "connecting";
  let settledClose = false;
  let timeout: ReturnType<typeof setTimeout> | null = null;
  const setState = (next: MpoFaeStreamState) => { state = next; options.onStatus?.(next); };
  const clearHandshakeTimeout = () => { if (timeout !== null) clearTimeout(timeout); timeout = null; };

  timeout = setTimeout(() => {
    if (socket.readyState !== 1) {
      options.onError?.(new Error("MPOFAE WebSocket handshake timed out."));
      try { socket.close(1008, "MPOFAE handshake timeout"); } catch {}
    }
  }, timeoutMs);

  socket.addEventListener("open", () => {
    clearHandshakeTimeout();
    if (socket.protocol !== "dezzta.mpofae.v1") {
      setState("error");
      options.onError?.(new Error("MPOFAE server negotiated an unexpected WebSocket subprotocol."));
      try { socket.close(1002, "Unexpected MPOFAE subprotocol"); } catch {}
      return;
    }
    setState("connected");
  });
  socket.addEventListener("message", event => {
    try {
      const message = parseMpoFaeServerMessage(event.data, maxMessageBytes);
      if (message.type === "provider_status" && message.status === "live") setState("live");
      options.onMessage(message);
    } catch (error) {
      setState("error");
      options.onError?.(error instanceof Error ? error : new Error("Invalid MPOFAE WebSocket message."));
      try { socket.close(1008, "Invalid MPOFAE server message"); } catch {}
    }
  });
  socket.addEventListener("error", () => {
    if (state === "closed") return;
    setState("error");
    options.onError?.(new Error("MPOFAE WebSocket transport error."));
  });
  socket.addEventListener("close", event => {
    clearHandshakeTimeout();
    settledClose = true;
    if (state !== "error") setState("closed");
    options.onClose?.(event.code, event.reason || "");
  });

  return {
    close(reason = "MPOFAE stream stopped") {
      clearHandshakeTimeout();
      if (socket.readyState === 3 || socket.readyState === 2) return;
      try { socket.close(1000, reason.slice(0, 120)); } catch {}
    },
    closeAndWait(waitMs = 2_500) {
      if (socket.readyState === 3 || settledClose) return Promise.resolve(true);
      return new Promise(resolve => {
        let settled = false;
        const finish = (confirmed: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(wait);
          resolve(confirmed);
        };
        const wait = setTimeout(() => finish(socket.readyState === 3 || settledClose), waitMs);
        socket.addEventListener("close", () => finish(true), { once: true });
        this.close();
      });
    },
    get state() { return state; },
  };
}
