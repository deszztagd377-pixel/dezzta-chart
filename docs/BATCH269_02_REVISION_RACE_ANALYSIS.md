# Batch 269.02 — Server Master Revision Race Analysis

Date: 8 December 2026
Source HEAD: d6df8fa57c2e6242d690296e435bf75e0e7fef36

## Previous read window
The owner status reader previously read the control hash and replica registry through separate Redis calls. If an owner changed ON/OFF between those calls, the endpoint could inspect ACK records against a revision that was no longer current.

## Corrected read
The new Lua snapshot reads HMGET(enabled, revision, updated_at_ms) and HGETALL(replica registry) in one Redis script invocation. Redis serializes the script as one atomic operation, so another command cannot interleave between the two reads.

## Race outcomes
- OFF revision N with ACKs for N: eligible for provider_stopped_confirmed when every registered instance is acknowledged.
- OFF revision N with ACKs for N-1: provider_stop_pending.
- ON revision N: effective state remains enabled; stale OFF ACKs do not qualify for OFF confirmation.
- A concurrent owner mutation after the snapshot is returned is reflected by the next read; the snapshot itself remains internally consistent.

## Remaining boundary
This closes the mixed-revision read window. It does not prove that every deployed replica is alive, that a remote upstream socket is fenced, or that a public WSS origin is operational.
