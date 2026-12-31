import test from "node:test";
import assert from "node:assert/strict";
import { ProviderSequenceGuard } from "./provider-sequence-guard.mjs";

test("consecutive sequence guard accepts next update and fails closed on gap", () => {
  const guard = new ProviderSequenceGuard();
  assert.equal(guard.seedSnapshot("5").status, "snapshot_applied");
  assert.equal(guard.acceptUpdate("6").status, "applied");
  assert.equal(guard.acceptUpdate("6").status, "duplicate_or_old");
  assert.deepEqual(guard.acceptUpdate("8"), {
    status: "resync_required", reason: "sequence_gap", lastSequence: "6",
  });
});

test("Lighter begin_nonce guard follows documented previous-nonce continuity", () => {
  const guard = new ProviderSequenceGuard({ mode: "begin_sequence" });
  guard.seedSnapshot("20");
  assert.equal(guard.acceptUpdate("25", { beginSequence: "20" }).status, "applied");
  assert.equal(guard.acceptUpdate("30", { beginSequence: "25" }).status, "applied");
  assert.deepEqual(guard.acceptUpdate("35", { beginSequence: "29" }), {
    status: "resync_required", reason: "begin_sequence_mismatch", lastSequence: "30",
  });
});

test("heartbeat ahead of applied sequence forces resynchronization", () => {
  const guard = new ProviderSequenceGuard();
  guard.seedSnapshot("10");
  assert.equal(guard.observeHeartbeat("10").status, "heartbeat_ok");
  assert.deepEqual(guard.observeHeartbeat("11"), {
    status: "resync_required", reason: "heartbeat_ahead", lastSequence: "10",
  });
});

test("sequence guard rejects unsafe numeric IDs and requires a snapshot", () => {
  const guard = new ProviderSequenceGuard();
  assert.equal(guard.acceptUpdate("1").reason, "snapshot_missing");
  assert.throws(() => guard.seedSnapshot(Number.MAX_SAFE_INTEGER + 1), /snapshot sequence/);
});
