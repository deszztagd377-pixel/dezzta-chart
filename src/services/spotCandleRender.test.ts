import { describe, expect, it } from "vitest";
import type { UTCTimestamp } from "lightweight-charts";
import { decideSpotCandleRender, type SpotCandlePoint } from "./spotCandleRender";

const candle = (time: number, close = 10): SpotCandlePoint => ({
  time: time as UTCTimestamp, open: 9, high: Math.max(11, close), low: 8, close,
});

describe("Spot chart incremental rendering", () => {
  it("uses update for an in-progress latest candle revision", () => {
    const previous = [candle(1), candle(2)];
    const next = [candle(1), candle(2, 10.5)];
    expect(decideSpotCandleRender(previous, next)).toEqual({
      kind: "update", candle: next[1],
    });
  });

  it("uses update when a new candle is appended", () => {
    const previous = [candle(1), candle(2)];
    const next = [...previous, candle(3)];
    expect(decideSpotCandleRender(previous, next)).toEqual({
      kind: "update", candle: next[2],
    });
  });

  it("does not redraw unchanged candles when only freshness status changes", () => {
    const previous = [candle(1), candle(2)];
    expect(decideSpotCandleRender(previous, [...previous])).toEqual({ kind: "none" });
  });

  it("replaces the series for historical corrections or bounded-window shifts", () => {
    const previous = [candle(1), candle(2), candle(3)];
    const corrected = [candle(1), candle(2, 10.5), candle(3)];
    expect(decideSpotCandleRender(previous, corrected).kind).toBe("set");
    const shifted = [candle(2), candle(3), candle(4)];
    expect(decideSpotCandleRender(previous, shifted).kind).toBe("set");
  });

  it("uses setData when a same-length replacement advances the final timestamp", () => {
    const previous = [candle(1)];
    const next = [candle(2)];
    expect(decideSpotCandleRender(previous, next)).toEqual({
      kind: "set", data: next,
    });
  });

  it("uses setData for the initial snapshot and empty replacement", () => {
    const next = [candle(1)];
    expect(decideSpotCandleRender(null, next)).toEqual({ kind: "set", data: next });
    expect(decideSpotCandleRender([candle(1)], [])).toEqual({ kind: "set", data: [] });
  });
});
