# Batch 269.01 — Atomic Server Master Snapshot Contract

Date: 8 December 2026
Source HEAD: d6df8fa57c2e6242d690296e435bf75e0e7fef36

## Change
RedisSharedGuard now exposes get_websocket_server_control_snapshot(). Its Lua script reads the shared control hash and the replica registry in one EVAL operation. The returned snapshot contains one control revision and the registry values observed in that same Redis execution.

## Why
The previous owner-status path performed a control-state read and a registry read separately. A control mutation could occur between those reads, allowing a response to combine a newer desired state with older replica acknowledgements, or vice versa.

## Invariants
- Both Redis keys use the same {guard-ws} hash tag for Redis Cluster compatibility.
- Redis executes the Lua script atomically relative to other commands.
- The owner endpoint calculates effectiveState only from the state and replica records returned by the same snapshot.
- Redis read or decode uncertainty returns an unavailable response; it does not imply OFF confirmation.

## Acceptance
Exact-head workflow #48055512858 passed 52/52 steps. Backend regression suite passed 1,655 tests, with 1 skipped and 12 warnings. Production runtime acceptance remains separate.
