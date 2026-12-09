# Batch 267.02 — Heartbeat Independence Preserved

**Source contract: implemented. Exact-head CI pending.**

The heartbeat remains a distinct asyncio task. The new lease-operation mutex only protects Redis mutation calls; it does not acquire the provider lifecycle lock and does not span provider startup. The slow-start heartbeat regression remains in place and continues to assert renewal during provider startup.
