# Batch 267.04 — Lease Release Ordering

**Source contract: implemented. Exact-head CI pending.**

Provider lease release now uses the same operation mutex as heartbeat renewal and lifecycle acquire/renew. The local lease reference is cleared only when token-checked release returns confirmation. A non-confirmed release leaves ownership state available for subsequent reconciliation rather than silently clearing it.
