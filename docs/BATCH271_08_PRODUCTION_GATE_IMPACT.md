# Batch 271.08 — WebSocket Production Gate Impact

This batch closes one source-level gap: the provider-owner claim key now fits the Redis ACL namespace, and exact-head CI proves the claim operations against a real TLS/ACL Redis fixture plus an AOF-backed restart canary.

It does **not** complete WebSocket Production. The following remain open:

- Provider-native fencing or an authoritative egress relay that prevents stale owners from continuing upstream.
- Production Redis TLS/ACL, AOF/replication, eviction policy, failover, and multi-instance topology evidence.
- Public WSS endpoint and real production HTTP 101 handshake.
- Real permitted provider frames in the target environment.
- Firebase owner identity and revocation E2E.
- Physical Android lifecycle acceptance.
- Multi-replica Server Master OFF acknowledgement soak/load.
- Reconnect, quota headroom, and operating-cost evidence.

The current production defaults remain OFF. Gate 10 remains 0/10 and locked. Stage 2–6 work remains gated. Scanner Pair ALL PAIR is an educational feature and stays deferred until WebSocket Production is accepted.
