import { describe, expect, it } from 'vitest';
import { selectPreferredSpotInstrument, type SpotInstrument } from './spotMarketDataClient';

const instrument = (rawSymbol: string): SpotInstrument => ({
  canonicalInstrumentId: `00000000-0000-4000-8000-${rawSymbol.toLowerCase().padEnd(12, '0').slice(0, 12)}`,
  symbol: rawSymbol,
  rawSymbol,
  baseAsset: rawSymbol === 'BTCUSDT' ? 'BTC' : rawSymbol.slice(0, -3),
  quoteAsset: 'USDT',
  venue: 'binance',
});

describe('Binance Spot default E2E instrument', () => {
  it('selects the real BTCUSDT catalogue row even when it is not first', () => {
    const btc = instrument('BTCUSDT');
    const eth = instrument('ETHUSDT');
    expect(selectPreferredSpotInstrument([eth, btc])).toBe(btc);
  });

  it('falls back to the first permitted catalogue row when BTCUSDT is not allowed', () => {
    const eth = instrument('ETHUSDT');
    expect(selectPreferredSpotInstrument([eth])).toBe(eth);
  });

  it('returns null for an empty provider catalogue rather than creating a fake pair', () => {
    expect(selectPreferredSpotInstrument([])).toBeNull();
  });
});
