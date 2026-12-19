export type CtraderStreamStatus = "connecting" | "subscribed" | "closed";
export interface CtraderMarketEvent {
  provider: "ctrader_open_api";
  type: string;
  symbol: string;
  sequenceAvailable: false;
  [key: string]: unknown;
}
export interface CtraderWebSocketOptions {
  baseUrl: string;
  symbol: string;
  ticket: string;
  onEvent: (event: CtraderMarketEvent) => void;
  onStatus?: (status: CtraderStreamStatus) => void;
  onError?: (error: Error) => void;
  onClose?: (code: number, reason: string) => void;
  webSocketFactory?: (url: string, protocols: string[]) => WebSocket;
  timeoutMs?: number;
  maxMessageBytes?: number;
}
export interface CtraderWebSocketConnection {
  close(): void;
  closeAndWait(timeoutMs?: number): Promise<boolean>;
  readonly state: CtraderStreamStatus;
}
function buildUrl(baseUrl: string): string {
  let base: URL;
  try { base = new URL(baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && base.protocol !== "https:") throw new Error("Production cTrader streams require WSS.");
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  base.pathname = "/ws/ctrader-market-data";
  base.search = "";
  base.hash = "";
  return base.toString();
}
function parseMessage(raw: unknown, expectedSymbol: string): { subscribed: boolean; event?: CtraderMarketEvent } {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).byteLength > 256 * 1024) {
    throw new Error("cTrader WebSocket message is not a bounded text frame.");
  }
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("cTrader WebSocket sent invalid JSON."); }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("cTrader WebSocket message must be an object.");
  }
  const message = value as Record<string, unknown>;
  if (message.type === "subscribed") {
    if (message.provider !== "ctrader_open_api" || message.dataset !== "SPOT_AND_DEPTH" ||
        message.symbol !== expectedSymbol || message.readOnly !== true) {
      throw new Error("cTrader WebSocket subscription identity mismatch.");
    }
    return { subscribed: true };
  }
  if (message.type !== "market_data" || message.provider !== "ctrader_open_api" ||
      message.symbol !== expectedSymbol || message.marketType !== "broker-cfd" ||
      message.sequenceAvailable !== false || typeof message.event !== "object" ||
      message.event === null || Array.isArray(message.event)) {
    throw new Error("cTrader WebSocket market-data envelope is invalid.");
  }
  const event = message.event as Record<string, unknown>;
  if (event.provider !== "ctrader_open_api" || event.symbol !== expectedSymbol ||
      !["spot_quote", "depth_delta"].includes(String(event.type)) ||
      (event.type === "depth_delta" ? message.dataset !== "DEPTH" : message.dataset !== "SPOT")) {
    throw new Error("cTrader WebSocket event identity or type is invalid.");
  }
  if (event.type === "depth_delta") {
    const depth = event.depth as Record<string, unknown> | null;
    const validLevel = (level: unknown): boolean => Array.isArray(level) &&
      level.length === 3 &&
      typeof level[0] === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(level[0]) &&
      typeof level[1] === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(level[1]) &&
      typeof level[2] === "string" && /^[1-9]\d*$/.test(level[2]);
    if (!depth || typeof depth !== "object" ||
        depth.sequenceAvailable !== false ||
        depth.integrity !== "provider_sequence_unavailable" ||
        depth.snapshotComplete !== false ||
        !Number.isSafeInteger(depth.revision) || Number(depth.revision) < 0 ||
        !Array.isArray(depth.bids) || !Array.isArray(depth.asks) ||
        depth.bids.length > 20_000 || depth.asks.length > 20_000 ||
        !depth.bids.every(validLevel) || !depth.asks.every(validLevel)) {
      throw new Error("cTrader depth must preserve provider sequence limits and a bounded valid depth book.");
    }
  }
  return { subscribed: false, event: event as CtraderMarketEvent };
}
export function connectCtraderWebSocket(options: CtraderWebSocketOptions): CtraderWebSocketConnection {
  if (!/^[A-Z0-9._-]{2,32}$/.test(options.symbol)) throw new Error("cTrader symbol is invalid.");
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxMessageBytes = options.maxMessageBytes ?? 256 * 1024;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 30_000 ||
      !Number.isSafeInteger(maxMessageBytes) || maxMessageBytes < 1_024 || maxMessageBytes > 256 * 1024) {
    throw new Error("cTrader WebSocket limits are outside safe bounds.");
  }
  if (!/^[a-f0-9]{64}$/.test(options.ticket)) throw new Error("A single-use cTrader WebSocket ticket is required.");
  const protocols = ["dezzta.ctrader.v1", `dezzta.ctrader-ticket.${options.ticket}`];
  const socket = (options.webSocketFactory ?? ((url, offered) => new WebSocket(url, offered)))(buildUrl(options.baseUrl), protocols);
  let state: CtraderStreamStatus = "connecting";
  let subscribed = false;
  let closedNotified = false;
  const notifyStatus = (next: CtraderStreamStatus) => { state = next; try { options.onStatus?.(next); } catch {} };
  const notifyClose = (code: number, reason: string) => {
    if (closedNotified) return;
    closedNotified = true;
    try { options.onClose?.(code, reason); } catch {}
  };
  let timeout: ReturnType<typeof setTimeout>;
  const cleanup = () => clearTimeout(timeout);
  const fail = (error: Error) => {
    cleanup();
    try { options.onError?.(error); } catch {}
    if (socket.readyState === 0 || socket.readyState === 1) {
      try { socket.close(1008, "cTrader protocol validation failed"); } catch {}
    }
    if (state !== "closed") notifyStatus("closed");
  };
  timeout = setTimeout(() => fail(new Error("cTrader WebSocket subscription timed out.")), timeoutMs);
  socket.addEventListener("message", message => {
    if (state === "closed") return;
    try {
      if (typeof message.data === "string" && new TextEncoder().encode(message.data).byteLength > maxMessageBytes) {
        throw new Error("cTrader WebSocket frame exceeds the configured byte limit.");
      }
      const parsed = parseMessage(message.data, options.symbol);
      if (parsed.subscribed) {
        subscribed = true;
        cleanup();
        notifyStatus("subscribed");
      } else if (parsed.event) {
        if (!subscribed) throw new Error("cTrader market data arrived before subscription acknowledgement.");
        options.onEvent(parsed.event);
      }
    } catch (error) {
      fail(error instanceof Error ? error : new Error("cTrader WebSocket protocol error."));
    }
  });
  socket.addEventListener("error", () => fail(new Error("cTrader WebSocket transport error.")));
  socket.addEventListener("close", event => {
    cleanup();
    if (state !== "closed") notifyStatus("closed");
    notifyClose(event.code, event.reason);
  });
  const closeAndWait = (closeTimeoutMs = 1_500): Promise<boolean> => {
    if (!Number.isSafeInteger(closeTimeoutMs) || closeTimeoutMs < 1 || closeTimeoutMs > 10_000) return Promise.resolve(false);
    cleanup();
    if (socket.readyState === 3) {
      if (state !== "closed") notifyStatus("closed");
      return Promise.resolve(true);
    }
    return new Promise(resolve => {
      let settled = false;
      const finish = (confirmed: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(closeTimer);
        socket.removeEventListener?.("close", onClose);
        if (state !== "closed") notifyStatus("closed");
        resolve(confirmed);
      };
      const onClose = () => finish(true);
      const closeTimer = setTimeout(() => finish(socket.readyState === 3), closeTimeoutMs);
      socket.addEventListener("close", onClose, { once: true });
      try { if (socket.readyState === 0 || socket.readyState === 1) socket.close(1000, "client_closed"); }
      catch { finish(false); return; }
      if (socket.readyState === 3) finish(true);
    });
  };
  return { close() { void closeAndWait(); }, closeAndWait, get state() { return state; } };
}
