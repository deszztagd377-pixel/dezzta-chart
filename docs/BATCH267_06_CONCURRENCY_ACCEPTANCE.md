# Batch 267.06 — Lease Concurrency Acceptance

**Acceptance test added; exact-head CI pending.**

The new lifecycle test waits for multiple renewals with an injected 20 ms Redis eval delay while heartbeat cadence and control polling are both 10 ms. The acceptance condition is `max_active_eval_calls == 1`, at least two successful renewals, and exactly one live provider start.
