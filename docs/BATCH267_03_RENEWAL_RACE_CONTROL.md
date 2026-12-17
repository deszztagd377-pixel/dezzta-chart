# Batch 267.03 — Concurrent Renewal Race Control

**Source contract: implemented. Exact-head CI pending.**

Previously the heartbeat and lifecycle poller could issue overlapping token-checked renewals. A heartbeat timeout could mark local ownership lost while another in-flight renewal was returning. Serializing the Redis operations prevents concurrent local renewal outcomes from racing over the lease object's ownership flags.
