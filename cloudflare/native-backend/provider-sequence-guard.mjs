import { providerUint } from "./provider-adapter-primitives.mjs";

// Sequence state is deliberately separate from parsing so each upstream can
// choose the provider's documented continuity rule without conflating venues.
export class ProviderSequenceGuard {
  constructor({ mode = "consecutive" } = {}) {
    if (!["consecutive", "begin_sequence"].includes(mode)) throw new TypeError("Invalid provider sequence mode");
    this.mode = mode;
    this.lastSequence = null;
  }

  seedSnapshot(sequence) {
    this.lastSequence = providerUint(sequence, "provider snapshot sequence");
    return Object.freeze({ status: "snapshot_applied", lastSequence: this.lastSequence });
  }

  acceptUpdate(sequence, { beginSequence = null } = {}) {
    const next = providerUint(sequence, "provider update sequence");
    if (this.lastSequence === null) return Object.freeze({ status: "resync_required", reason: "snapshot_missing", lastSequence: null });
    const currentValue = BigInt(this.lastSequence);
    const nextValue = BigInt(next);
    if (nextValue <= currentValue) return Object.freeze({ status: "duplicate_or_old", lastSequence: this.lastSequence });
    if (this.mode === "begin_sequence") {
      if (beginSequence === null || providerUint(beginSequence, "provider begin sequence") !== this.lastSequence) {
        return Object.freeze({ status: "resync_required", reason: "begin_sequence_mismatch", lastSequence: this.lastSequence });
      }
    } else if (nextValue !== currentValue + 1n) {
      return Object.freeze({ status: "resync_required", reason: "sequence_gap", lastSequence: this.lastSequence });
    }
    this.lastSequence = next;
    return Object.freeze({ status: "applied", lastSequence: this.lastSequence });
  }

  observeHeartbeat(sequence) {
    const observed = providerUint(sequence, "provider heartbeat sequence");
    if (this.lastSequence === null || BigInt(observed) > BigInt(this.lastSequence)) {
      return Object.freeze({ status: "resync_required", reason: "heartbeat_ahead", lastSequence: this.lastSequence });
    }
    return Object.freeze({ status: "heartbeat_ok", lastSequence: this.lastSequence });
  }

  reset() {
    this.lastSequence = null;
  }
}
