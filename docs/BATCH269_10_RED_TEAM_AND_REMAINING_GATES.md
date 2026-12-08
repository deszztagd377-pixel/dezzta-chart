# Batch 269.10 — Red-Team Findings and Remaining Gates

Date: 8 December 2026
Source HEAD: d6df8fa57c2e6242d690296e435bf75e0e7fef36

## Closed in this batch
- Mixed-revision control/ACK reads.
- Empty registry JSON representation.
- Noncanonical control revision metadata.
- Snapshot path integration in the production owner-status reader.
- Fake Redis and real Redis Lua regression coverage.

## Still open
1. Redis lease TTL is not an upstream fencing token; a paused process may retain an already-open socket.
2. Public WSS origin and HTTP 101 production handshake are not accepted.
3. Production Redis TLS/ACL/durability topology is not accepted.
4. A real permitted zero-cost provider feed has not been accepted in production.
5. Firebase owner identity and revocation E2E are not accepted.
6. Android lifecycle/reconnect acceptance is not complete.
7. Cross-replica OFF acknowledgement has source and CI coverage, but no production multi-process soak acceptance.
8. Production load, reconnect, and quota headroom evidence remains open.
9. Account-wide zero-cost status remains unverified.
10. Gate 10 remains locked until WebSocket Production and Stage 1 acceptance are complete.

## Release boundary
WebSocket Production remains OFF. Seconds timeframe remains OFF. Scanner Pair and indicator development remain deferred. No final APK before Stage 6.
