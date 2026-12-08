# Batch 267.04 — Lease Release Ordering

**Source contract implemented; exact-head CI pending.**

Provider lease release now uses the same operation mutex as heartbeat renewal and lifecycle acquire/renew, including the application lifespan shutdown path. The local lease reference is cleared only when token-checked release returns confirmation. A non-confirmed release is retained for recovery/logging rather than silently clearing local ownership state.

The concurrency regression checks the lifecycle and heartbeat overlap and verifies that shutdown does not create concurrent Redis eval operations.
