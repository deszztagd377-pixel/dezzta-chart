import { describe, expect, it } from 'vitest';
import { calculateEma, calculateSma } from './spotBasicIndicators';

const points = [1, 2, 3, 4, 5].map((close, index) => ({ time: index as never, close }));

describe('provider-candle basic indicators', () => {
  it('calculates SMA only after a complete period', () => {
    expect(calculateSma(points, 3)).toEqual([
      { time: 2, value: 2 }, { time: 3, value: 3 }, { time: 4, value: 4 },
    ]);
  });
  it('calculates EMA from an initial SMA seed and subsequent closes', () => {
    const result = calculateEma(points, 3);
    expect(result).toHaveLength(3);
    expect(result[0].value).toBe(2);
    expect(result[1].value).toBe(3);
    expect(result[2].value).toBe(4);
  });
  it('rejects invalid periods and invalid close values', () => {
    expect(() => calculateSma(points, 1)).toThrow();
    expect(() => calculateEma([{ time: 1 as never, close: 0 }], 2)).toThrow();
  });
  it('returns no EMA points before the period is complete', () => {
    expect(calculateEma(points.slice(0, 2), 3)).toEqual([]);
  });
});
