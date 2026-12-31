/** Authenticated BIQUOTE indicative quote REST + WebSocket client. */
export interface BiquoteQuoteIdentity {
  provider: 'biquote';
  dataset: 'INDICATIVE';
  venue: string;
  canonicalInstrumentId: string;
}

export interface BiquoteInstrument {
  canonicalInstrumentId: string;
  symbol: string;
  name: string | null;
  venue: string;
  baseCurrency: string | null;
  quoteCurrency: string | null;
}

export interface BiquoteQuoteEvent {
  type: 'market_data.quote.tick';
  version: 1;
  provider: 'biquote';
  dataset: 'INDICATIVE';
  venue: string;
  canonicalInstrumentId: string;
  quoteType: 'indicative';
  bid: string;
  ask: string;
  mid: string;
  providerTimestampSeconds: number;
  receivedAtNs: string;
  deliveryMode: 'snapshot' | 'live';
}

export type BiquoteQuoteStatus = 'connecting' | 'connected' | 'snapshot' | 'live' | 'closed' | 'error';

export interface BiquoteQuoteStream {
  close(): void;
}

interface RequestOptions {
  baseUrl: string;
  idToken: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECIMAL = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
const NS = /^[1-9][0-9]{0,19}$/;
const QUOTE_EVENT_FIELDS = new Set([
  'type',
  'version',
  'provider',
  'dataset',
  'venue',
  'canonicalInstrumentId',
  'quoteType',
  'bid',
  'ask',
  'mid',
  'providerTimestampSeconds',
  'receivedAtNs',
  'deliveryMode',
]);

function apiUrl(baseUrl: string, path: string): URL {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error('Market-data backend URL is invalid.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Market-data backend URL must use HTTP(S) without embedded credentials.');
  }
  if (import.meta.env.PROD && url.protocol !== 'https:') {
    throw new Error('Production quote requests must use HTTPS/WSS.');
  }
  url.pathname = path;
  url.search = '';
  url.hash = '';
  return url;
}

function assertIdentity(value: BiquoteQuoteIdentity): void {
  if (
    !value || value.provider !== 'biquote' || value.dataset !== 'INDICATIVE' ||
    typeof value.venue !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(value.venue) ||
    typeof value.canonicalInstrumentId !== 'string' || !UUID.test(value.canonicalInstrumentId)
  ) {
    throw new Error('Canonical BIQUOTE quote identity is invalid.');
  }
}

export async function fetchBiquoteInstruments(options: RequestOptions): Promise<BiquoteInstrument[]> {
  if (!options.idToken.trim()) throw new Error('Firebase identity token is required.');
  const response = await (options.fetchImpl ?? fetch)(apiUrl(options.baseUrl, '/v1/biquote/instruments').toString(), {
    method: 'GET',
    headers: { Authorization: `Bearer ${options.idToken}`, Accept: 'application/json' },
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: options.signal,
  });
  if (!response.ok) throw new Error(response.status === 401
    ? 'Firebase authentication is required for BIQUOTE instruments.'
    : 'BIQUOTE instrument catalog is unavailable.');
  const payload: unknown = await response.json();
  if (
    typeof payload !== 'object' || payload === null || Array.isArray(payload) ||
    (payload as Record<string, unknown>).provider !== 'biquote' ||
    (payload as Record<string, unknown>).dataset !== 'INDICATIVE' ||
    (payload as Record<string, unknown>).quoteType !== 'indicative' ||
    !Array.isArray((payload as Record<string, unknown>).instruments)
  ) throw new Error('BIQUOTE instrument catalog response is invalid.');

  const seen = new Set<string>();
  return (payload as { instruments: unknown[] }).instruments.map((item, index) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw new Error(`BIQUOTE instrument ${index} is invalid.`);
    }
    const value = item as Record<string, unknown>;
    if (
      typeof value.canonicalInstrumentId !== 'string' || !UUID.test(value.canonicalInstrumentId) ||
      typeof value.symbol !== 'string' || !/^[A-Z0-9._-]{1,32}$/.test(value.symbol) ||
      typeof value.venue !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(value.venue) ||
      (value.name !== null && typeof value.name !== 'string') ||
      (value.baseCurrency !== null && typeof value.baseCurrency !== 'string') ||
      (value.quoteCurrency !== null && typeof value.quoteCurrency !== 'string') ||
      seen.has(value.canonicalInstrumentId)
    ) throw new Error(`BIQUOTE instrument ${index} failed validation.`);
    seen.add(value.canonicalInstrumentId);
    return {
      canonicalInstrumentId: value.canonicalInstrumentId,
      symbol: value.symbol,
      name: value.name as string | null,
      venue: value.venue,
      baseCurrency: value.baseCurrency as string | null,
      quoteCurrency: value.quoteCurrency as string | null,
    };
  });
}

export async function setBiquoteAccountFeedEnabled(
  options: RequestOptions,
  enabled: boolean,
): Promise<void> {
  if (!options.idToken.trim()) throw new Error("Firebase identity token is required.");
  const response = await (options.fetchImpl ?? fetch)(apiUrl(options.baseUrl, "/v1/owner/market-feeds/control").toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.idToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ provider: "biquote", enabled }),
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: options.signal,
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = typeof payload === "object" && payload !== null && !Array.isArray(payload)
      ? (payload as Record<string, unknown>).error
      : undefined;
    throw new Error(typeof code === "string" ? code : "BIQUOTE account feed control failed.");
  }
  if (enabled) {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload) ||
        (payload as Record<string, unknown>).provider !== "biquote" ||
        (payload as Record<string, unknown>).enabled !== true) {
      throw new Error("BIQUOTE account feed ON was not confirmed.");
    }
  } else if (
    typeof payload !== "object" || payload === null || Array.isArray(payload) ||
    (payload as Record<string, unknown>).enabled !== false ||
    (payload as Record<string, unknown>).shutdownConfirmed !== true
  ) {
    throw new Error("BIQUOTE account feed OFF was not confirmed.");
  }
}

export async function requestBiquoteQuoteTicket(
  options: RequestOptions,
  identity: BiquoteQuoteIdentity,
): Promise<string> {
  assertIdentity(identity);
  if (!options.idToken.trim()) throw new Error('Firebase identity token is required.');
  const response = await (options.fetchImpl ?? fetch)(apiUrl(options.baseUrl, '/v1/auth/websocket-ticket').toString(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${options.idToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ purpose: 'biquote-quote', quote: identity }),
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: options.signal,
  });
  if (!response.ok) throw new Error(response.status === 401
    ? 'Firebase authentication expired while requesting a quote ticket.'
    : 'BIQUOTE quote ticket is unavailable.');
  const payload: unknown = await response.json();
  if (
    typeof payload !== 'object' || payload === null || Array.isArray(payload) ||
    typeof (payload as Record<string, unknown>).ticket !== 'string' ||
    ((payload as Record<string, unknown>).ticket as string).length < 40 ||
    ((payload as Record<string, unknown>).ticket as string).length > 128 ||
    (payload as Record<string, unknown>).purpose !== 'biquote-quote' ||
    (payload as Record<string, unknown>).expiresIn !== 90 ||
    typeof (payload as Record<string, unknown>).quoteIdentity !== 'object' ||
    (payload as Record<string, unknown>).quoteIdentity === null ||
    ((payload as Record<string, unknown>).quoteIdentity as Record<string, unknown>).provider !== identity.provider ||
    ((payload as Record<string, unknown>).quoteIdentity as Record<string, unknown>).dataset !== identity.dataset ||
    ((payload as Record<string, unknown>).quoteIdentity as Record<string, unknown>).venue !== identity.venue ||
    ((payload as Record<string, unknown>).quoteIdentity as Record<string, unknown>).canonicalInstrumentId !== identity.canonicalInstrumentId
  ) throw new Error('BIQUOTE quote ticket response failed validation.');
  return (payload as { ticket: string }).ticket;
}

export interface ConnectBiquoteQuoteOptions {
  baseUrl: string;
  identity: BiquoteQuoteIdentity;
  ticket: string;
  getRenewalTicket: () => Promise<string>;
  onQuote: (event: BiquoteQuoteEvent) => void;
  onStatus?: (status: BiquoteQuoteStatus) => void;
  onError?: (error: Error) => void;
  webSocketFactory?: (url: string) => WebSocket;
  heartbeatIntervalMs?: number;
  ticketRenewalIntervalMs?: number;
}

function parseQuoteEvent(payload: unknown, identity: BiquoteQuoteIdentity): BiquoteQuoteEvent | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error('BIQUOTE quote event must be an object.');
  }
  const value = payload as Record<string, unknown>;
  if (value.type === 'market_data.quote.heartbeat') return null;
  if (value.type !== 'market_data.quote.tick') {
    throw new Error('Unsupported BIQUOTE quote event type.');
  }
  if (
    Object.keys(value).some((field) => !QUOTE_EVENT_FIELDS.has(field)) ||
    Object.keys(value).length !== QUOTE_EVENT_FIELDS.size ||
    value.version !== 1 || value.provider !== 'biquote' || value.dataset !== 'INDICATIVE' ||
    value.quoteType !== 'indicative' ||
    value.canonicalInstrumentId !== identity.canonicalInstrumentId ||
    value.venue !== identity.venue ||
    typeof value.bid !== 'string' || !DECIMAL.test(value.bid) ||
    typeof value.ask !== 'string' || !DECIMAL.test(value.ask) ||
    typeof value.mid !== 'string' || !DECIMAL.test(value.mid) ||
    !Number.isFinite(Number(value.bid)) || Number(value.bid) <= 0 ||
    !Number.isFinite(Number(value.ask)) || Number(value.ask) < Number(value.bid) ||
    !Number.isFinite(Number(value.mid)) || Number(value.mid) <= 0 ||
    !Number.isSafeInteger(value.providerTimestampSeconds) ||
    Number(value.providerTimestampSeconds) <= 0 ||
    typeof value.receivedAtNs !== 'string' || !NS.test(value.receivedAtNs) ||
    (value.deliveryMode !== 'snapshot' && value.deliveryMode !== 'live') ||
    'volume' in value || 'last' in value || 'symbol' in value || 'rawSymbol' in value
  ) throw new Error('BIQUOTE indicative quote payload failed validation.');
  return value as unknown as BiquoteQuoteEvent;
}

export function connectBiquoteQuoteStream(options: ConnectBiquoteQuoteOptions): BiquoteQuoteStream {
  assertIdentity(options.identity);
  if (!options.ticket || options.ticket.length < 40 || options.ticket.length > 128) {
    throw new Error('A short-lived BIQUOTE quote ticket is required.');
  }
  const url = apiUrl(options.baseUrl, '/ws/biquote-quotes');
  url.searchParams.set('canonicalInstrumentId', options.identity.canonicalInstrumentId);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = (options.webSocketFactory ?? ((value: string) => new WebSocket(value)))(url.toString());
  let closed = false;
  let authenticated = false;
  let authTimeout: ReturnType<typeof setTimeout> | undefined;
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  let renewalTimer: ReturnType<typeof setInterval> | undefined;

  const clearTimers = () => {
    if (authTimeout) clearTimeout(authTimeout);
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (renewalTimer) clearInterval(renewalTimer);
    authTimeout = undefined;
    heartbeatTimer = undefined;
    renewalTimer = undefined;
  };
  const notifyStatus = (status: BiquoteQuoteStatus) => {
    try { options.onStatus?.(status); } catch { /* UI callbacks must not interrupt transport cleanup. */ }
  };
  const notifyError = (error: Error) => {
    try { options.onError?.(error); } catch { /* Diagnostic callbacks must not interrupt transport cleanup. */ }
  };
  const fail = (error: Error) => {
    if (closed) return;
    notifyError(error);
    notifyStatus('error');
    close();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimers();
    if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
      try { socket.close(1000, 'Client stopped quote stream'); } catch { /* Timers are already cleared. */ }
    }
    notifyStatus('closed');
  };

  notifyStatus('connecting');
  socket.addEventListener('open', () => {
    if (closed) return;
    socket.send(JSON.stringify({
      type: 'auth',
      ticket: options.ticket,
      quoteIdentity: options.identity,
    }));
    authTimeout = setTimeout(() => {
      if (!authenticated) fail(new Error('BIQUOTE quote authentication timed out.'));
    }, 8_000);
    heartbeatTimer = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send('ping');
    }, options.heartbeatIntervalMs ?? 20_000);
    renewalTimer = setInterval(() => {
      void options.getRenewalTicket().then((ticket) => {
        if (!closed && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'auth.renew', ticket }));
        }
      }).catch((error: unknown) => {
        fail(error instanceof Error ? error : new Error('BIQUOTE quote ticket renewal failed.'));
      });
    }, options.ticketRenewalIntervalMs ?? 60_000);
  });
  socket.addEventListener('message', (message) => {
    if (closed) return;
    try {
      const payload: unknown = JSON.parse(String(message.data));
      if (typeof payload === 'object' && payload !== null && !Array.isArray(payload)) {
        const type = (payload as Record<string, unknown>).type;
        if (type === 'market_data.quote.authenticated' ||
            type === 'market_data.quote.auth.renewed') {
          if ((payload as Record<string, unknown>).canonicalInstrumentId !== undefined &&
              (payload as Record<string, unknown>).canonicalInstrumentId !== options.identity.canonicalInstrumentId) {
            throw new Error('BIQUOTE quote authentication identity does not match the selected instrument.');
          }
          authenticated = true;
          if (authTimeout) clearTimeout(authTimeout);
          notifyStatus('connected');
          return;
        }
        if (type === 'market_data.quote.pong') return;
      }
      const quote = parseQuoteEvent(payload, options.identity);
      if (quote) {
        authenticated = true;
        if (authTimeout) clearTimeout(authTimeout);
        notifyStatus(quote.deliveryMode === 'snapshot' ? 'snapshot' : 'live');
        options.onQuote(quote);
      } else if (!authenticated) {
        authenticated = true;
        if (authTimeout) clearTimeout(authTimeout);
        notifyStatus('connected');
      }
    } catch (error) {
      fail(error instanceof Error ? error : new Error('Invalid BIQUOTE quote event.'));
    }
  });
  socket.addEventListener('error', () => {
    fail(new Error('BIQUOTE quote WebSocket connection failed.'));
  });
  socket.addEventListener('close', (event) => {
    if (closed) return;
    closed = true;
    clearTimers();
    notifyStatus('closed');
    if (event.code !== 1000 && event.code !== 1001) {
      notifyError(new Error(event.reason || `BIQUOTE quote socket closed (${event.code}).`));
    }
  });

  return { close };
}
