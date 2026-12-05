import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  requestOhlcvWebSocketTicket as requestOhlcvWebSocketTicketWithIdentity,
  requestOhlcvConnectionTicket,
  WEBSOCKET_TICKET_REQUEST_TIMEOUT_MS,
} from './ohlcvWebSocketTicket';

const validTicket = 'renewed-ticket-abcdefghijklmnopqrstuvwxyz1234567890';
const identity = { provider: 'databento', seriesType: 'contract' as const, dataset: 'GLBX.MDP3', publisherId: 1, instrumentId: 123, rawSymbol: 'ESZ6', timeframe: '1s' as const };
const canonicalInstrumentId = '11111111-1111-4111-8111-111111111111';
function requestOhlcvWebSocketTicket(baseUrl: string, idToken: string) {
  return requestOhlcvWebSocketTicketWithIdentity(baseUrl, idToken, identity, canonicalInstrumentId);
}
const validPayload = { ticket: validTicket, purpose: 'market-data', expiresIn: 90 };

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('requestOhlcvWebSocketTicket', () => {
  it('posts the Firebase bearer token over the normalized HTTPS endpoint without caching or redirects', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify(validPayload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(requestOhlcvWebSocketTicket(
      'https://market.example.test/api/?discard=1#fragment',
      'firebase-id-token',
    )).resolves.toBe(validTicket);

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('https://market.example.test/v1/auth/websocket-ticket');
    expect(init).toMatchObject({
      method: 'POST',
      headers: { Authorization: 'Bearer firebase-id-token' },
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('requests an origin-bound connection ticket without embedding a series identity', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify(validPayload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(requestOhlcvConnectionTicket(
      'https://market.example.test/api',
      'firebase-id-token',
    )).resolves.toBe(validTicket);

    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('https://market.example.test/v1/auth/websocket-ticket');
    expect(JSON.parse(String(init?.body))).toEqual({ scope: 'connection' });
  });

  it('rejects malformed canonical instrument UUIDs before making a network request', async () => {
    const invalidIds = [
      '',
      'x'.repeat(36),
      '11111111-1111-0111-8111-111111111111',
      '11111111-1111-9111-8111-111111111111',
      '11111111-1111-4111-0111-111111111111',
      '11111111-1111-4111-8111-11111111111',
      '11111111111141118111111111111111',
    ];

    for (const invalidId of invalidIds) {
      await expect(requestOhlcvWebSocketTicketWithIdentity(
        'https://market.example.test',
        'firebase-id-token',
        identity,
        invalidId,
      )).rejects.toThrow(/canonical OHLCV series identity/i);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('accepts an RFC 9562 UUIDv7 canonical instrument identifier', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify(validPayload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
    const uuidV7 = '018f47b2-cb8e-7cc2-98c4-2c4c4c4c4c4c';

    await expect(requestOhlcvWebSocketTicketWithIdentity(
      'https://market.example.test', 'firebase-id-token', identity, uuidV7,
    )).resolves.toBe(validTicket);

    const [, init] = vi.mocked(fetch).mock.calls[0];
    expect(JSON.parse(String(init?.body)).canonicalInstrumentId).toBe(uuidV7);
  });

  it('preserves the authentication-expired signal for the reconnect supervisor', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 401 }));
    const error = await requestOhlcvWebSocketTicket(
      'https://market.example.test',
      'firebase-id-token',
    ).catch((value: Error & { status?: number }) => value);

    expect(error).toMatchObject({ status: 401 });
    expect(error.message).toMatch(/authentication was rejected/i);
  });

  it('aborts a request that never receives response headers at the hard deadline', async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementation((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));

    const pending = requestOhlcvWebSocketTicket(
      'https://market.example.test',
      'firebase-id-token',
    );
    const rejection = expect(pending).rejects.toThrow(/request timed out/i);
    await vi.advanceTimersByTimeAsync(WEBSOCKET_TICKET_REQUEST_TIMEOUT_MS);
    await rejection;
    expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('keeps the same deadline active while reading the response body', async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementation((_input, init) => Promise.resolve({
      status: 200,
      ok: true,
      json: () => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }),
    } as Response));

    const pending = requestOhlcvWebSocketTicket(
      'https://market.example.test',
      'firebase-id-token',
    );
    const rejection = expect(pending).rejects.toThrow(/request timed out/i);
    await vi.advanceTimersByTimeAsync(WEBSOCKET_TICKET_REQUEST_TIMEOUT_MS);
    await rejection;
  });

  it('rejects malformed ticket payloads and never returns an unvalidated ticket', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({
      ticket: validTicket,
      purpose: 'other-purpose',
      expiresIn: 90,
    }), { status: 200 }));

    await expect(requestOhlcvWebSocketTicket(
      'https://market.example.test',
      'firebase-id-token',
    )).rejects.toThrow(/failed validation/i);
  });

  it('rejects plaintext ticket transport in production before making a request', async () => {
    vi.stubEnv('PROD', true);
    await expect(requestOhlcvWebSocketTicket(
      'http://market.example.test',
      'firebase-id-token',
    )).rejects.toThrow(/must use HTTPS/i);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects missing credentials and URLs with embedded credentials before making a request', async () => {
    await expect(requestOhlcvWebSocketTicket('https://market.example.test', ' '))
      .rejects.toThrow(/identity token is required/i);
    await expect(requestOhlcvWebSocketTicket('https://user:pass@market.example.test', 'token'))
      .rejects.toThrow(/without embedded credentials/i);
    expect(fetch).not.toHaveBeenCalled();
  });
});
