# Batch 276.02 — Acquisition State Machine

Date: 8 December 2026  
Status: GREEN — implementation merged; focused regression suite passed.

Acquisition transitions:
1. A previously lost local lease is rejected.
2. A first SET NX success claims the persistent key and marks local ownership acquired.
3. A normal SET NX contention result returns not-acquired without reading or changing another owner's key.
4. An exception from SET NX triggers a read-back of the same key.
5. Exact local token (string or UTF-8 bytes) restores the local claimed/acquired state.
6. A different token or absent key does not grant ownership.
7. A read-back exception raises the lease-unavailable condition and leaves local ownership false.

The algorithm never deletes another owner's key, never adds a TTL, and never interprets key existence alone as proof of ownership.
