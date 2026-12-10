import type { Timeframe } from '../types';

/**
 * A selected instrument is passive until its explicit pair switch is ON.
 * Seconds output additionally requires the independent global seconds switch.
 * Minute/hour/day intervals are unaffected by the seconds preference.
 */
export function canRequestOhlcvStream(
  timeframe: Timeframe,
  pairEnabled: boolean,
  secondTimeframesEnabled: boolean,
): boolean {
  if (!pairEnabled) return false;
  if (timeframe.endsWith('s') && !secondTimeframesEnabled) return false;
  return true;
}
