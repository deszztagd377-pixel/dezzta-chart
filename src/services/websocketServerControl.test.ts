import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  WEBSOCKET_SERVER_CONTROL_TIMEOUT_MS,
  getWebSocketServerState,
  isWebSocketOffActionDisabled,
  isWebSocketOnActionDisabled,
  setWebSocketServerEnabled,
  WebSocketServerControlError,
} from './websocketServerControl';

afterEach(() => {
  vi.unstubAllGlobals();
});

const state = {
  schema_version: 1,
  enabled: false,
  revision: 4,
  updatedAtMs: 1_796_500_000_000,
  scope: 'shared',
};

const allProvidersOff = {
  status: 'stopped',
  enabled: false,
  confirmed: true,
  providers: [
    { provider: 'websocket', confirmed: true },
    { provider: 'ohlcv', confirmed: true },
    { provider: 'binanceSpot', confirmed: true },
    { provider: 'ctrader', confirmed: true },
  ],
};

describe('WebSocket Server Master API client', () => {
  it('keeps the OFF action available when status is unknown, and disables it only when already OFF', () => {
    expect(isWebSocketOffActionDisabled(null)).toBe(false);
    expect(isWebSocketOffActionDisabled({ enabled: true })).toBe(false);
    // The quote gateway can be OFF while another provider is still active.
    expect(isWebSocketOffActionDisabled({ enabled: false })).toBe(false);
    expect(isWebSocketOnActionDisabled(null)).toBe(true);
    expect(isWebSocketOnActionDisabled({ enabled: true })).toBe(true);
    expect(isWebSocketOnActionDisabled({ enabled: false })).toBe(false);
  });

  it('allows the backend bounded cross-replica OFF acknowledgement to complete', () => {
    expect(WEBSOCKET_SERVER_CONTROL_TIMEOUT_MS).toBeGreaterThan(12_000);
  });

  it('reads the authoritative owner state without cookies or cache', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(state), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getWebSocketServerState('https://api.example.test/', 'firebase-id-token')).resolves.toEqual(state);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.test/v1/owner/websocket/server');
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('omit');
    expect(init.cache).toBe('no-store');
    expect(init.redirect).toBe('error');
    expect(init.headers.Authorization).toBe('Bearer firebase-id-token');
  });

  it('sends a strict boolean state mutation', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...state, enabled: true, revision: 5 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await setWebSocketServerEnabled('https://api.example.test', 'firebase-id-token', true);
    expect(result.enabled).toBe(true);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ enabled: true });
    expect(init.headers['Content-Type']).toBe('application/json');
  });

  it('routes manual Master OFF through the four-provider shutdown and rereads persisted state', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(allProvidersOff), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...state, revision: 5 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(setWebSocketServerEnabled('https://api.example.test', 'firebase-id-token', false))
      .resolves.toEqual({ ...state, revision: 5 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/v1/owner/market-feeds/off');
    expect(fetchMock.mock.calls[0][1].keepalive).toBe(true);
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.example.test/v1/owner/websocket/server');
    expect(fetchMock.mock.calls[1][1].method).toBe('GET');
  });

  it('does not report manual Master OFF successful when any provider is unconfirmed', async () => {
    const partial = {
      ...allProvidersOff,
      status: 'partial_failure',
      confirmed: false,
      providers: allProvidersOff.providers.map(provider =>
        provider.provider === 'ctrader' ? { ...provider, confirmed: false } : provider),
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(partial), { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(setWebSocketServerEnabled('https://api.example.test', 'firebase-id-token', false))
      .rejects.toThrow('cTrader');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, 'Firebase'],
    [403, 'hak pemilik'],
    [503, 'belum dikonfigurasi'],
  ])('maps owner API status %i without exposing server details', async (status, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status })));
    await expect(getWebSocketServerState('https://api.example.test', 'token'))
      .rejects.toThrow(message);
  });

  it('rejects malformed state responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...state, enabled: 'false' }), { status: 200 })));
    await expect(getWebSocketServerState('https://api.example.test', 'token'))
      .rejects.toThrow('tidak lolos validasi');
  });

  it('preserves and validates the cross-replica effective OFF acknowledgement', async () => {
    const effective = {
      ...state,
      effectiveState: 'provider_stopped_confirmed',
      registeredInstanceCount: 2,
      acknowledgedInstances: 2,
      pendingInstances: [],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(effective), { status: 200 })));
    await expect(getWebSocketServerState('https://api.example.test', 'token')).resolves.toEqual(effective);
  });

  it('accepts an ON state only when every registered replica is unacknowledged for OFF', async () => {
    const effective = {
      ...state,
      enabled: true,
      effectiveState: 'enabled',
      registeredInstanceCount: 2,
      acknowledgedInstances: 0,
      pendingInstances: ['replica-a', 'replica-b'],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(effective), { status: 200 })));
    await expect(getWebSocketServerState('https://api.example.test', 'token')).resolves.toEqual(effective);
  });

  it('accepts an OFF state with no registered replicas only as explicitly pending', async () => {
    const effective = {
      ...state,
      effectiveState: 'provider_stop_pending',
      registeredInstanceCount: 0,
      acknowledgedInstances: 0,
      pendingInstances: ['no_registered_instances'],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(effective), { status: 200 })));
    await expect(getWebSocketServerState('https://api.example.test', 'token')).resolves.toEqual(effective);
  });

  it.each([
    {
      label: 'ON command with pending OFF state',
      payload: { ...state, enabled: true, effectiveState: 'provider_stop_pending', registeredInstanceCount: 1, acknowledgedInstances: 0, pendingInstances: ['replica-a'] },
    },
    {
      label: 'ON state with a stale OFF acknowledgement',
      payload: { ...state, enabled: true, effectiveState: 'enabled', registeredInstanceCount: 1, acknowledgedInstances: 1, pendingInstances: [] },
    },
    {
      label: 'OFF pending count inconsistent with replica count',
      payload: { ...state, effectiveState: 'provider_stop_pending', registeredInstanceCount: 2, acknowledgedInstances: 1, pendingInstances: [] },
    },
    {
      label: 'OFF confirmed with zero replicas',
      payload: { ...state, effectiveState: 'provider_stopped_confirmed', registeredInstanceCount: 0, acknowledgedInstances: 0, pendingInstances: [] },
    },
    {
      label: 'duplicate pending replica identity',
      payload: { ...state, effectiveState: 'provider_stop_pending', registeredInstanceCount: 2, acknowledgedInstances: 0, pendingInstances: ['replica-a', 'replica-a'] },
    },
  ])('rejects inconsistent replica metadata: $label', async ({ payload }) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 })));
    await expect(getWebSocketServerState('https://api.example.test', 'token'))
      .rejects.toThrow('Status efektif replica WebSocket');
  });

  it('rejects a false global OFF confirmation with pending replicas', async () => {
    const inconsistent = {
      ...state,
      effectiveState: 'provider_stopped_confirmed',
      registeredInstanceCount: 2,
      acknowledgedInstances: 1,
      pendingInstances: ['replica-b'],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(inconsistent), { status: 200 })));
    await expect(getWebSocketServerState('https://api.example.test', 'token'))
      .rejects.toThrow('Status efektif replica WebSocket');
  });

  it('rejects embedded credentials in the backend URL', async () => {
    await expect(getWebSocketServerState('https://user:pass@api.example.test', 'token'))
      .rejects.toThrow(WebSocketServerControlError);
  });
});
