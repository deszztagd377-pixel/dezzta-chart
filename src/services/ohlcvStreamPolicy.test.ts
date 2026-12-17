import { describe, expect, it } from 'vitest';
import { canRequestOhlcvStream } from './ohlcvStreamPolicy';

describe('canRequestOhlcvStream', () => {
  it('never requests data for a pair that is OFF', () => {
    expect(canRequestOhlcvStream('1s', false, true)).toBe(false);
    expect(canRequestOhlcvStream('1m', false, true)).toBe(false);
  });

  it('blocks second-based streams when the global seconds switch is OFF', () => {
    expect(canRequestOhlcvStream('1s', true, false)).toBe(false);
    expect(canRequestOhlcvStream('5s', true, false)).toBe(false);
    expect(canRequestOhlcvStream('15s', true, false)).toBe(false);
  });

  it('allows second-based streams only when both independent switches are ON', () => {
    expect(canRequestOhlcvStream('1s', true, true)).toBe(true);
    expect(canRequestOhlcvStream('15s', true, true)).toBe(true);
  });

  it('keeps minute and higher timeframes independent of the seconds switch', () => {
    expect(canRequestOhlcvStream('1m', true, false)).toBe(true);
    expect(canRequestOhlcvStream('5m', true, false)).toBe(true);
    expect(canRequestOhlcvStream('1h', true, false)).toBe(true);
    expect(canRequestOhlcvStream('1d', true, false)).toBe(true);
  });
});
