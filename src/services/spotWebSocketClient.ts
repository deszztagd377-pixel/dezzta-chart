export type SpotStreamStatus = "connecting" | "subscribed" | "closed";
export interface SpotMarketEvent {
  type: "trade" | "kline" | "book_ticker" | "depth_update";
  provider: "binance_spot";
  symbol: string;
  [key: string]: unknown;
}
export interface SpotWebSocketOptions {
  baseUrl: string;
  symbol: string;
  ticket: string;
  onEvent: (event: SpotMarketEvent) => void;
  onSnapshot?: (events: SpotMarketEvent[]) => void;
  onStatus?: (status: SpotStreamStatus) => void;
  onError?: (error: Error) => void;
  onClose?: (code: number, reason: string) => void;
  webSocketFactory?: (url: string, protocols: string[]) => WebSocket;
  timeoutMs?: number;
  maxMessageBytes?: number;
}
export interface SpotWebSocketConnection {
  close(): void;
  closeAndWait(timeoutMs?: number): Promise<boolean>;
  readonly state: SpotStreamStatus;
}

function buildUrl(baseUrl: string): string {
  let base: URL;
  try { base = new URL(baseUrl); } catch { throw new Error("Market-data backend URL is invalid."); }
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) {
    throw new Error("Market-data backend URL must use HTTP(S) without embedded credentials.");
  }
  if (import.meta.env.PROD && base.protocol !== "https:") throw new Error("Production Spot streams require WSS.");
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  base.pathname = "/ws/spot-market-data";
  base.search = "";
  base.hash = "";
  return base.toString();
}

function compareDecimalStrings(left: string, right: string): number {
  const [leftWhole, leftFraction = ""] = left.split(".");
  const [rightWhole, rightFraction = ""] = right.split(".");
  const scale = Math.max(leftFraction.length, rightFraction.length);
  const leftValue = BigInt(leftWhole + leftFraction.padEnd(scale, "0"));
  const rightValue = BigInt(rightWhole + rightFraction.padEnd(scale, "0"));
  return leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0;
}

function isDecimalString(value: unknown): value is string {
  return typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value);
}

function isPositiveDecimalString(value: unknown): value is string {
  return isDecimalString(value) && /[1-9]/.test(value);
}

function parseAggregateTradeId(value: unknown): bigint | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? BigInt(value) : null;
  }
  if (typeof value !== "string" || value.length > 20 || !/^[1-9]\\d*$/.test(value)) return null;
  try {
    const parsed = BigInt(value);
    return parsed <= 18_446_744_073_709_551_615n ? parsed : null;
  } catch {
    return null;
  }
}

function isValidKline(
  event: Record<string, unknown>,
  expectedSymbol: string,
  requireLiveTimestamps: boolean,
): boolean {
  if (event.type !== "kline" || event.provider !== "binance_spot" ||
      event.symbol !== expectedSymbol ||
      !["open", "high", "low", "close"].every(key => isPositiveDecimalString(event[key])) ||
      !["baseVolume", "quoteVolume", "takerBuyBaseVolume", "takerBuyQuoteVolume"]
        .every(key => isDecimalString(event[key])) ||
      !Number.isSafeInteger(event.tradeCount) || Number(event.tradeCount) < 0) {
    return false;
  }
  if (requireLiveTimestamps &&
      (event.interval !== "1m" ||
       !Number.isSafeInteger(event.openTimeMs) || Number(event.openTimeMs) < 0 ||
       !Number.isSafeInteger(event.closeTimeMs) || Number(event.closeTimeMs) < Number(event.openTimeMs) ||
       !Number.isSafeInteger(event.eventTimeMs) || Number(event.eventTimeMs) < Number(event.openTimeMs) ||
       !Number.isSafeInteger(event.receivedAtMs) || Number(event.receivedAtMs) < Number(event.eventTimeMs))) {
    return false;
  }
  if (compareDecimalStrings(event.takerBuyBaseVolume as string, event.baseVolume as string) > 0 ||
      compareDecimalStrings(event.takerBuyQuoteVolume as string, event.quoteVolume as string) > 0) {
    return false;
  }
  const open = event.open as string;
  const high = event.high as string;
  const low = event.low as string;
  const close = event.close as string;
  return compareDecimalStrings(high, low) >= 0 &&
    compareDecimalStrings(high, open) >= 0 &&
    compareDecimalStrings(high, close) >= 0 &&
    compareDecimalStrings(low, open) <= 0 &&
    compareDecimalStrings(low, close) <= 0;
}

function parseServerMessage(raw: unknown, expectedSymbol: string): { subscribed: boolean; event?: SpotMarketEvent; snapshot?: SpotMarketEvent[] } {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).byteLength > 256 * 1024) {
    throw new Error("Spot WebSocket message is not a bounded text frame.");
  }
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("Spot WebSocket sent invalid JSON."); }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Spot WebSocket message must be an object.");
  const message = value as Record<string, unknown>;
  if (message.type === "subscribed") {
    if (message.provider !== "binance_spot" || message.dataset !== "SPOT" ||
        message.marketType !== "spot" || message.symbol !== expectedSymbol) {
      throw new Error("Spot WebSocket subscription identity mismatch.");
    }
    return { subscribed: true };
  }
  if (message.type === "market_data_snapshot") {
    if (message.provider !== "binance_spot" || message.dataset !== "SPOT" ||
        message.marketType !== "spot" || message.symbol !== expectedSymbol ||
        message.interval !== "1m" || !Array.isArray(message.events) ||
        message.events.length < 1 || message.events.length > 500) {
      throw new Error("Spot historical snapshot envelope is invalid.");
    }
    let previousOpenTime = -1;
    const snapshot = (message.events as unknown[]).map((value): SpotMarketEvent => {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error("Spot historical candle is invalid.");
      }
      const event = value as Record<string, unknown>;
      if (event.type !== "kline" || event.provider !== "binance_spot" ||
          event.symbol !== expectedSymbol || event.interval !== "1m" ||
          !Number.isSafeInteger(event.openTimeMs) ||
          Number(event.openTimeMs) <= previousOpenTime ||
          Number(event.openTimeMs) % 60_000 !== 0 ||
          !Number.isSafeInteger(event.closeTimeMs) ||
          Number(event.closeTimeMs) !== Number(event.openTimeMs) + 59_999) {
        throw new Error("Spot historical candle identity, order, or OHLC values are invalid.");
      }
      const open = event.open as string;
      const high = event.high as string;
      const low = event.low as string;
      const close = event.close as string;
      if ([open, high, low, close].some(price => compareDecimalStrings(price, "0") <= 0)) {
        throw new Error("Spot historical candle contains a non-positive OHLC price.");
      }
      // Zero base volume is valid for a no-trade interval; only prices must be positive.
      if (compareDecimalStrings(high, low) < 0 ||
          compareDecimalStrings(high, open) < 0 ||
          compareDecimalStrings(high, close) < 0 ||
          compareDecimalStrings(low, open) > 0 ||
          compareDecimalStrings(low, close) > 0) {
        throw new Error("Spot historical candle violates OHLC price bounds.");
      }
      if (!isValidKline(event, expectedSymbol, false) ||
          !Number.isSafeInteger(event.eventTimeMs) || Number(event.eventTimeMs) < 0 ||
          !Number.isSafeInteger(event.receivedAtMs) ||
          Number(event.receivedAtMs) < Number(event.eventTimeMs) ||
          typeof event.closed !== "boolean") {
        throw new Error("Spot historical candle volume or receive-time integrity fields are invalid.");
      }
      previousOpenTime = Number(event.openTimeMs);
      return event as SpotMarketEvent;
    });
    return { subscribed: false, snapshot };
  }
  if (message.type !== "market_data" || message.provider !== "binance_spot" ||
      message.dataset !== "SPOT" || message.marketType !== "spot" ||
      message.symbol !== expectedSymbol || typeof message.event !== "object" ||
      message.event === null || Array.isArray(message.event)) {
    throw new Error("Spot WebSocket market-data envelope is invalid.");
  }
  const event = message.event as Record<string, unknown>;
  if (event.provider !== "binance_spot" || event.symbol !== expectedSymbol ||
      !["trade", "kline", "book_ticker", "depth_update"].includes(String(event.type))) {
    throw new Error("Spot WebSocket event identity or type is invalid.");
  }
  if (event.type === "kline" && !isValidKline(event, expectedSymbol, true)) {
    throw new Error("Spot live candle identity, timestamps, OHLC prices, or bounds are invalid.");
  }
  if (event.type === "trade") {
    const tradeId = parseAggregateTradeId(event.tradeId);
    const firstTradeId = parseAggregateTradeId(event.firstTradeId);
    const lastTradeId = parseAggregateTradeId(event.lastTradeId);
    if (event.aggregate !== true || tradeId === null || firstTradeId === null || lastTradeId === null ||
        firstTradeId > lastTradeId || tradeId < firstTradeId || tradeId > lastTradeId ||
        !isPositiveDecimalString(event.price) || !isPositiveDecimalString(event.quantity) ||
        !["buy", "sell"].includes(String(event.takerSide)) ||
        typeof event.buyerIsMaker !== "boolean" ||
        event.takerSide !== (event.buyerIsMaker ? "sell" : "buy") ||
        !Number.isSafeInteger(event.eventTimeMs) || Number(event.eventTimeMs) <= 0 ||
        !Number.isSafeInteger(event.receivedAtMs) || Number(event.receivedAtMs) < Number(event.eventTimeMs) ||
        event.stream !== expectedSymbol.toLowerCase() + "@aggTrade") {
      throw new Error("Spot aggTrade identity, sequence, price, quantity, side, or timestamp is invalid.");
    }
  }
  return { subscribed: false, event: event as SpotMarketEvent };
}

export function connectSpotWebSocket(options: SpotWebSocketOptions): SpotWebSocketConnection {
  if (!/^[A-Z0-9]{5,24}$/.test(options.symbol)) throw new Error("Spot symbol is invalid.");
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxMessageBytes = options.maxMessageBytes ?? 256 * 1024;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30_000 ||
      !Number.isSafeInteger(maxMessageBytes) || maxMessageBytes < 1024 || maxMessageBytes > 256 * 1024) {
    throw new Error("Spot WebSocket limits are outside safe bounds.");
  }
  if (!/^[a-f0-9]{64}$/.test(options.ticket)) throw new Error("A single-use Spot WebSocket ticket is required.");
  const protocols = ["dezzta.spot.v1", `dezzta.spot-ticket.${options.ticket}`];
  const socket = (options.webSocketFactory ?? ((url, offered) => new WebSocket(url, offered)))(buildUrl(options.baseUrl), protocols);
  let state: SpotStreamStatus = "connecting";
  let subscribed = false;
  let closedNotified = false;
  const notifyStatus = (next: SpotStreamStatus) => { state = next; try { options.onStatus?.(next); } catch {} };
  const notifyClose = (code: number, reason: string) => {
    if (closedNotified) return;
    closedNotified = true;
    try { options.onClose?.(code, reason); } catch {}
  };
  const timer = setTimeout(() => fail(new Error("Spot WebSocket subscription timed out.")), timeoutMs);
  const cleanup = () => clearTimeout(timer);
  const fail = (error: Error) => {
    cleanup();
    try { options.onError?.(error); } catch {}
    if (socket.readyState === 0 || socket.readyState === 1) {
      try { socket.close(1008, "Spot protocol validation failed"); } catch {}
    }
    if (state !== "closed") notifyStatus("closed");
    if (socket.readyState === 3) notifyClose(1008, "Spot stream closed");
  };
  socket.addEventListener("open", () => {
    if (state === "closed") return;
  });
  socket.addEventListener("message", (message) => {
    if (state === "closed") return;
    try {
      const raw = message.data;
      if (typeof raw === "string" && new TextEncoder().encode(raw).byteLength > maxMessageBytes) {
        throw new Error("Spot WebSocket frame exceeds the configured byte limit.");
      }
      const parsed = parseServerMessage(raw, options.symbol);
      if (parsed.subscribed) {
        subscribed = true;
        cleanup();
        notifyStatus("subscribed");
      } else if (parsed.snapshot) {
        if (!subscribed) throw new Error("Spot historical snapshot arrived before subscription acknowledgement.");
        options.onSnapshot?.(parsed.snapshot);
      } else if (parsed.event) {
        if (!subscribed) throw new Error("Spot market data arrived before subscription acknowledgement.");
        options.onEvent(parsed.event);
      }
    } catch (error) {
      fail(error instanceof Error ? error : new Error("Spot WebSocket protocol error."));
    }
  });
  socket.addEventListener("error", () => fail(new Error("Spot WebSocket transport error.")));
  socket.addEventListener("close", (event) => {
    cleanup();
    if (state !== "closed") notifyStatus("closed");
    notifyClose(event.code, event.reason);
  });
  const closeAndWait = (closeTimeoutMs = 1_500): Promise<boolean> => {
    if (!Number.isSafeInteger(closeTimeoutMs) || closeTimeoutMs < 1 || closeTimeoutMs > 10_000) {
      return Promise.resolve(false);
    }
    cleanup();
    // Fence incoming frames immediately when OFF/close is requested. Waiting
    // for the transport close event leaves a window in which late frames can
    // still mutate the selected-pair UI after the user has stopped the feed.
    if (state !== "closed") notifyStatus("closed");
    if (socket.readyState === 3) {
      notifyClose(1000, "Spot stream already closed");
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = (confirmed: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.removeEventListener?.("close", onClose);
        if (state !== "closed") notifyStatus("closed");
        resolve(confirmed);
      };
      const onClose = () => finish(true);
      const timer = setTimeout(() => finish(socket.readyState === 3), closeTimeoutMs);
      socket.addEventListener("close", onClose, { once: true });
      try {
        if (socket.readyState === 0 || socket.readyState === 1) {
          socket.close(1000, "client_closed");
        }
      } catch {
        finish(false);
        return;
      }
      if (socket.readyState === 3) finish(true);
    });
  };
  return {
    close() { void closeAndWait(); },
    closeAndWait,
    get state() { return state; },
  };
}
