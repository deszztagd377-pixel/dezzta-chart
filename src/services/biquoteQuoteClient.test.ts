import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  connectBiquoteQuoteStream,
  fetchBiquoteInstruments,
  requestBiquoteQuoteTicket,
  setBiquoteAccountFeedEnabled,
  type BiquoteQuoteIdentity,
} from './biquoteQuoteClient';

const identity: BiquoteQuoteIdentity = {
  provider: 'biquote',
  dataset: 'INDICATIVE',
  venue: 'fx',
  canonicalInstrumentId: '11111111-1111-4111-8111-111111111111',
};
const ticket = 'biquote-ticket-abcdefghijklmnopqrstuvwxyz1234567890';

const instrumentPayload = {
  provider: 'biquote',
  dataset: 'INDICATIVE',
  quoteType: 'indicative',
  instruments: [{
    canonicalInstrumentId: identity.canonicalInstrumentId,
    symbol: 'EURUSD',
    name: 'Euro / US Dollar',
    venue: 'fx',
    baseCurrency: 'EUR',
    quoteCurrency: 'USD',
  }],
};

const quoteEvent = {
  type: 'market_data.quote.tick',
  version: 1,
  provider: 'biquote',
  dataset: 'INDICATIVE',
  venue: 'fx',
  canonicalInstrumentId: identity.canonicalInstrumentId,
  quoteType: 'indicative',
  bid: '1.08000',
  ask: '1.08010',
  mid: '1.08005',
  providerTimestampSeconds: 1_800_000_000,
  receivedAtNs: '1800000000000000000',
  deliveryMode: 'live',
};

class MockWebSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];
  close = vi.fn(() => { this.readyState = MockWebSocket.CLOSED; });

  send(value: string) {
    this.sent.push(value);
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.dispatchEvent(new Event('open'));
  }

  message(value: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) }));
  }
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal('WebSocket', MockWebSocket);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('BIQUOTE quote REST contracts', () => {
  it('fetches only server-authorized canonical FX instruments without raw provider symbols', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify(instrumentPayload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(fetchBiquoteInstruments({
      baseUrl: 'https://market.example.test/api',
      idToken: 'firebase-token',
    })).resolves.toEqual(instrumentPayload.instruments);

    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('https://market.example.test/v1/biquote/instruments');
    expect(init).toMatchObject({
      method: 'GET',
      headers: { Authorization: 'Bearer firebase-token' },
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    });
  });

  it('requests a purpose-bound quote ticket using the canonical identity only', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({
      ticket,
      purpose: 'biquote-quote',
      expiresIn: 90,
      quoteIdentity: identity,
    }), { status: 200 }));

    await expect(requestBiquoteQuoteTicket({
      baseUrl: 'https://market.example.test',
      idToken: 'firebase-token',
    }, identity)).resolves.toBe(ticket);

    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('https://market.example.test/v1/auth/websocket-ticket');
    expect(JSON.parse(String(init?.body))).toEqual({
      purpose: 'biquote-quote',
      quote: identity,
    });
  });

  it('rejects malformed catalog identities and mismatched ticket identities', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({
      ...instrumentPayload,
      instruments: [{ ...instrumentPayload.instruments[0], canonicalInstrumentId: 'not-a-uuid' }],
    }), { status: 200 }));
    await expect(fetchBiquoteInstruments({
      baseUrl: 'https://market.example.test',
      idToken: 'token',
    })).rejects.toThrow(/failed validation/i);

    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({
      ticket,
      purpose: 'biquote-quote',
      expiresIn: 90,
      quoteIdentity: { ...identity, venue: 'metals' },
    }), { status: 200 }));
    await expect(requestBiquoteQuoteTicket({
      baseUrl: 'https://market.example.test',
      idToken: 'token',
    }, identity)).rejects.toThrow(/failed validation/i);
  });
});

describe('connectBiquoteQuoteStream', () => {
  it('authenticates, validates indicative quote events, and never accepts volume fields', async () => {
    const socket = new MockWebSocket();
    const onQuote = vi.fn();
    const onStatus = vi.fn();
    let socketUrl = '';
    const stream = connectBiquoteQuoteStream({
      baseUrl: 'https://market.example.test',
      identity,
      ticket,
      getRenewalTicket: async () => ticket,
      onQuote,
      onStatus,
      webSocketFactory: (url) => {
        socketUrl = url;
        return socket as unknown as WebSocket;
      },
    });

    socket.open();
    expect(socketUrl).toBe(`wss://market.example.test/ws/biquote-quotes?canonicalInstrumentId=${identity.canonicalInstrumentId}`);
    expect(JSON.parse(socket.sent[0])).toEqual({
      type: 'auth',
      ticket,
      quoteIdentity: identity,
    });

    socket.message({
      type: 'market_data.quote.authenticated',
      version: 1,
      canonicalInstrumentId: identity.canonicalInstrumentId,
    });
    socket.message(quoteEvent);
    expect(onQuote).toHaveBeenCalledOnce();
    expect(onQuote).toHaveBeenCalledWith(quoteEvent);
    expect(onStatus).toHaveBeenCalledWith('live');

    socket.message({ ...quoteEvent, volume: '100' });
    expect(onQuote).toHaveBeenCalledOnce();
    expect(onStatus).toHaveBeenCalledWith('error');
    stream.close();
  });

  it('clears transport timers and closes the socket even when diagnostic callbacks throw', () => {
    vi.useFakeTimers();
    const socket = new MockWebSocket();
    const onError = vi.fn(() => { throw new Error('diagnostic callback failed'); });
    const onStatus = vi.fn(() => { throw new Error('status callback failed'); });
    const stream = connectBiquoteQuoteStream({
      baseUrl: 'https://market.example.test',
      identity,
      ticket,
      getRenewalTicket: async () => ticket,
      onQuote: vi.fn(),
      onError,
      onStatus,
      webSocketFactory: () => socket as unknown as WebSocket,
    });

    expect(() => socket.open()).not.toThrow();
    expect(() => socket.message({ type: 'unsupported.quote.event' })).not.toThrow();
    expect(onError).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    expect(() => stream.close()).not.toThrow();
  });

  it('rejects a quote event for another canonical instrument', () => {
    const socket = new MockWebSocket();
    const onQuote = vi.fn();
    const onError = vi.fn();
    connectBiquoteQuoteStream({
      baseUrl: 'https://market.example.test',
      identity,
      ticket,
      getRenewalTicket: async () => ticket,
      onQuote,
      onError,
      webSocketFactory: () => socket as unknown as WebSocket,
    });
    socket.open();
    socket.message({ ...quoteEvent, canonicalInstrumentId: '22222222-2222-4222-8222-222222222222' });
    expect(onQuote).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
  });
});
