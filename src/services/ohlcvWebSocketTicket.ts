/** Exchange Firebase credentials over HTTPS; never put the ID token in a WSS frame or URL. */

import type { MarketSeriesIdentity } from './marketDataStore';
import { getBucketPolicyForTimeframe } from '../utils/ohlcvBucketPolicy';

export const WEBSOCKET_TICKET_REQUEST_TIMEOUT_MS = 10_000;
const CANONICAL_INSTRUMENT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function requestOhlcvWebSocketTicket(baseUrl: string, idToken: string, identity: MarketSeriesIdentity | null, canonicalInstrumentId?: string): Promise<string> {
  if (typeof idToken !== 'string' || !idToken.trim()) throw new Error('A Firebase identity token is required.');
  if (identity === null ? canonicalInstrumentId !== undefined :
      (typeof canonicalInstrumentId !== 'string' || !CANONICAL_INSTRUMENT_UUID.test(canonicalInstrumentId))) {
    throw new Error(identity === null
      ? 'A connection-scoped ticket must not include a series identity.'
      : 'A canonical OHLCV series identity is required.');
  }
  let endpoint: URL;
  try { endpoint = new URL(baseUrl); } catch { throw new Error('Market-data backend URL is invalid.'); }
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error('Market-data backend URL must use HTTP(S) without embedded credentials.');
  }
  if (import.meta.env.PROD && endpoint.protocol !== 'https:') {
    throw new Error('Production WebSocket ticket requests must use HTTPS.');
  }
  endpoint.pathname = '/v1/auth/websocket-ticket';
  endpoint.search = '';
  endpoint.hash = '';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), WEBSOCKET_TICKET_REQUEST_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(endpoint.toString(), {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(identity === null ? { scope: 'connection' } : {
          canonicalInstrumentId,
          series: {
            provider: identity.provider ?? 'databento',
            dataset: identity.dataset,
            publisherId: identity.publisherId,
            instrumentId: identity.instrumentId,
            seriesType: identity.seriesType ?? 'contract',
            rawSymbol: identity.rawSymbol,
            timeframe: identity.timeframe,
            bucketPolicy: identity.bucketPolicy ?? getBucketPolicyForTimeframe(identity.timeframe),
            calendarId: identity.calendarId ?? '',
            calendarVersion: identity.calendarVersion ?? '',
          },
        }),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) {
        throw new Error('The market-data WebSocket ticket request timed out.');
      }
      throw new Error('The market-data WebSocket ticket service is temporarily unavailable.');
    }

    if (response.status === 401) {
      const error = new Error('Firebase authentication was rejected during WebSocket ticket renewal.') as Error & { status?: number };
      error.status = 401;
      throw error;
    }
    if (!response.ok) throw new Error('The market-data WebSocket ticket service is temporarily unavailable.');

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (controller.signal.aborted) {
        throw new Error('The market-data WebSocket ticket request timed out.');
      }
      throw new Error('The market-data WebSocket ticket response is invalid.');
    }
    if (
      typeof payload !== 'object' || payload === null || Array.isArray(payload) ||
      typeof (payload as Record<string, unknown>).ticket !== 'string' ||
      ((payload as Record<string, unknown>).ticket as string).length < 40 ||
      ((payload as Record<string, unknown>).ticket as string).length > 128 ||
      (payload as Record<string, unknown>).purpose !== 'market-data' ||
      (payload as Record<string, unknown>).expiresIn !== 90
    ) throw new Error('The market-data WebSocket ticket response failed validation.');
    return (payload as Record<string, string>).ticket;
  } finally {
    clearTimeout(timeout);
  }
}


/** Request an origin-bound, one-use socket ticket; series authorization remains server-side per subscribe. */
export function requestOhlcvConnectionTicket(baseUrl: string, idToken: string): Promise<string> {
  return requestOhlcvWebSocketTicket(baseUrl, idToken, null);
}
