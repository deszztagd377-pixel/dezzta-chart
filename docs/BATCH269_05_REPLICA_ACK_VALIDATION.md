# Batch 269.05 — Replica ACK Validation in the Snapshot Path

Date: 8 December 2026
Source HEAD: d6df8fa57c2e6242d690296e435bf75e0e7fef36

## Registry parser
The snapshot method reuses the strict replica-record parser. It rejects malformed JSON, unexpected fields, noncanonical revision strings, mismatched ACK revisions, invalid provider-stopped flags, negative timestamps, and invalid replica identities.

## Confirmation rule
A replica contributes to OFF confirmation only when ack_revision equals the current desired revision and provider_stopped is true. Stale records remain visible and continue to block false global confirmation.

## Operational consequence
A process that disappears without a confirmed shutdown can leave a stale registry record. That record is intentionally not auto-expired because TTL expiry alone cannot prove the old process has released an upstream connection.

## Boundary
The source contract and tests are GREEN. Cross-replica production soak and upstream fencing remain OPEN.
