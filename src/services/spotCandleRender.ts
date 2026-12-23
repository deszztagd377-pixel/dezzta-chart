import type { UTCTimestamp } from "lightweight-charts";

export interface SpotCandlePoint {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type SpotCandleRenderDecision =
  | { kind: "none" }
  | { kind: "set"; data: readonly SpotCandlePoint[] }
  | { kind: "update"; candle: SpotCandlePoint };

function sameCandle(left: SpotCandlePoint, right: SpotCandlePoint): boolean {
  return left.time === right.time && left.open === right.open &&
    left.high === right.high && left.low === right.low && left.close === right.close;
}

function samePrefix(left: readonly SpotCandlePoint[], right: readonly SpotCandlePoint[], length: number): boolean {
  for (let index = 0; index < length; index += 1) {
    if (!sameCandle(left[index], right[index])) return false;
  }
  return true;
}

/** Use Lightweight Charts' incremental API only when the change is strictly append/latest-candle update. */
export function decideSpotCandleRender(
  previous: readonly SpotCandlePoint[] | null,
  next: readonly SpotCandlePoint[],
): SpotCandleRenderDecision {
  if (previous === null) return { kind: "set", data: next };
  if (previous.length === next.length && samePrefix(previous, next, previous.length)) {
    return { kind: "none" };
  }
  if (previous.length > 0 && next.length === previous.length &&
      samePrefix(previous, next, previous.length - 1) &&
      next[next.length - 1].time === previous[previous.length - 1].time) {
    return { kind: "update", candle: next[next.length - 1] };
  }
  if (previous.length > 0 && next.length === previous.length + 1 &&
      samePrefix(previous, next, previous.length) &&
      next[next.length - 1].time > previous[previous.length - 1].time) {
    return { kind: "update", candle: next[next.length - 1] };
  }
  return { kind: "set", data: next };
}
