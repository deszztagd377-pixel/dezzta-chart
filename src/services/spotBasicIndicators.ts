import type { UTCTimestamp } from 'lightweight-charts';

export interface ClosePoint {
  time: UTCTimestamp;
  close: number;
}

export interface IndicatorPoint {
  time: UTCTimestamp;
  value: number;
}

export function calculateSma(points: readonly ClosePoint[], period: number): IndicatorPoint[] {
  if (!Number.isSafeInteger(period) || period < 2) throw new Error('Indicator period must be an integer greater than one.');
  const output: IndicatorPoint[] = [];
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const close = points[index].close;
    if (!Number.isFinite(close) || close <= 0) throw new Error('Indicator input contains an invalid close price.');
    sum += close;
    if (index >= period) sum -= points[index - period].close;
    if (index >= period - 1) output.push({ time: points[index].time, value: sum / period });
  }
  return output;
}

export function calculateEma(points: readonly ClosePoint[], period: number): IndicatorPoint[] {
  if (!Number.isSafeInteger(period) || period < 2) throw new Error('Indicator period must be an integer greater than one.');
  if (points.some(point => !Number.isFinite(point.close) || point.close <= 0)) {
    throw new Error('Indicator input contains an invalid close price.');
  }
  if (points.length < period) return [];
  const multiplier = 2 / (period + 1);
  let ema = points.slice(0, period).reduce((sum, point) => sum + point.close, 0) / period;
  const output: IndicatorPoint[] = [{ time: points[period - 1].time, value: ema }];
  for (let index = period; index < points.length; index += 1) {
    ema = (points[index].close - ema) * multiplier + ema;
    output.push({ time: points[index].time, value: ema });
  }
  return output;
}
