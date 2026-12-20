import { describe, expect, it } from "vitest";
import { assessSequenceWindow } from "./scannerPairFeedIntegrity";

describe("assessSequenceWindow", () => {
  it("accepts an initial provider window without inventing a prior ID", () => {
    expect(assessSequenceWindow(null, 100, 105)).toEqual({ status: "accepted", nextFinalUpdateId: 105 });
  });
  it("accepts the exact next contiguous update", () => {
    expect(assessSequenceWindow(105, 106, 110)).toEqual({ status: "accepted", nextFinalUpdateId: 110 });
  });
  it("accepts an overlapping window containing the next expected ID", () => {
    expect(assessSequenceWindow(105, 103, 108)).toEqual({ status: "accepted", nextFinalUpdateId: 108 });
  });
  it("reports duplicate or stale windows without moving the high-water mark", () => {
    expect(assessSequenceWindow(105, 99, 105)).toEqual({ status: "duplicate", nextFinalUpdateId: 105 });
    expect(assessSequenceWindow(105, 100, 104)).toEqual({ status: "duplicate", nextFinalUpdateId: 105 });
  });
  it("reports a forward gap with the exact expected ID", () => {
    expect(assessSequenceWindow(105, 107, 110)).toEqual({
      status: "gap", expectedUpdateId: 106, receivedFirstUpdateId: 107, previousFinalUpdateId: 105,
    });
  });
  it("rejects inverted update windows", () => {
    expect(assessSequenceWindow(105, 110, 109)).toEqual({ status: "invalid", reason: "invalid_sequence" });
  });
  it("rejects negative, fractional and non-finite IDs", () => {
    expect(assessSequenceWindow(105, -1, 1)).toEqual({ status: "invalid", reason: "invalid_sequence" });
    expect(assessSequenceWindow(105, 1.5, 2)).toEqual({ status: "invalid", reason: "invalid_sequence" });
    expect(assessSequenceWindow(105, 1, Number.NaN)).toEqual({ status: "invalid", reason: "invalid_sequence" });
  });
  it("rejects an invalid previous high-water mark", () => {
    expect(assessSequenceWindow(-1, 1, 2)).toEqual({ status: "invalid", reason: "invalid_sequence" });
  });
  it("rejects arithmetic overflow instead of wrapping sequence IDs", () => {
    expect(assessSequenceWindow(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER))
      .toEqual({ status: "duplicate", nextFinalUpdateId: Number.MAX_SAFE_INTEGER });
    expect(assessSequenceWindow(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1))
      .toEqual({ status: "invalid", reason: "invalid_sequence" });
  });
  it("does not advance the high-water mark on a gap", () => {
    const result = assessSequenceWindow(500, 502, 505);
    expect(result.status).toBe("gap");
    if (result.status === "gap") expect(result.previousFinalUpdateId).toBe(500);
  });
});
