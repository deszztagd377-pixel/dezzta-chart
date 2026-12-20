export type SequenceWindowResult =
  | { status: "accepted"; nextFinalUpdateId: number }
  | { status: "duplicate"; nextFinalUpdateId: number }
  | { status: "gap"; expectedUpdateId: number; receivedFirstUpdateId: number; previousFinalUpdateId: number }
  | { status: "invalid"; reason: "invalid_sequence" | "sequence_overflow" };

/** Pure continuity check for inclusive provider update-ID windows. No feed or socket is mutated. */
export function assessSequenceWindow(
  previousFinalUpdateId: number | null,
  firstUpdateId: number,
  finalUpdateId: number,
): SequenceWindowResult {
  if (!Number.isSafeInteger(firstUpdateId) || firstUpdateId < 0 ||
      !Number.isSafeInteger(finalUpdateId) || finalUpdateId < 0 ||
      firstUpdateId > finalUpdateId ||
      (previousFinalUpdateId !== null &&
        (!Number.isSafeInteger(previousFinalUpdateId) || previousFinalUpdateId < 0))) {
    return { status: "invalid", reason: "invalid_sequence" };
  }
  if (previousFinalUpdateId === null) {
    return { status: "accepted", nextFinalUpdateId: finalUpdateId };
  }
  if (finalUpdateId <= previousFinalUpdateId) {
    return { status: "duplicate", nextFinalUpdateId: previousFinalUpdateId };
  }
  if (previousFinalUpdateId === Number.MAX_SAFE_INTEGER) {
    return { status: "invalid", reason: "sequence_overflow" };
  }
  const expectedUpdateId = previousFinalUpdateId + 1;
  if (firstUpdateId > expectedUpdateId) {
    return { status: "gap", expectedUpdateId, receivedFirstUpdateId: firstUpdateId, previousFinalUpdateId };
  }
  return { status: "accepted", nextFinalUpdateId: finalUpdateId };
}
