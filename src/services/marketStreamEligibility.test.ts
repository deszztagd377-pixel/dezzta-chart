import { describe, expect, it } from 'vitest';
import { canBiquoteStream, canSpotStream } from './marketStreamEligibility';

describe('single active market stream policy', () => {
  it('allows BIQUOTE only when the main chart stream and Spot chart are inactive', () => {
    expect(canBiquoteStream(true, false, false)).toBe(true);
    expect(canBiquoteStream(true, false, true)).toBe(false);
    expect(canBiquoteStream(true, true, false)).toBe(false);
    expect(canBiquoteStream(false, false, false)).toBe(false);
  });

  it('allows Spot streaming only for the instrument currently opened in the main chart', () => {
    expect(canSpotStream(null, 'spot-btc')).toBe(false);
    expect(canSpotStream(undefined, 'spot-btc')).toBe(false);
    expect(canSpotStream('spot-eth', 'spot-btc')).toBe(false);
    expect(canSpotStream('spot-btc', 'spot-btc')).toBe(true);
  });
});
