import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSpotInstruments } from './spotMarketDataClient';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('fetchSpotInstruments HTTP transport', () => {
  it('rejects insecure HTTP transport in production before sending the identity token', async () => {
    vi.stubEnv('PROD', true);
    const fetchImpl = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchImpl);

    await expect(fetchSpotInstruments({
      baseUrl: 'http://market.example.test/api/',
      idToken: 'test-firebase-id-token',
    })).rejects.toThrow('Production market-data requests must use HTTPS.');

    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
