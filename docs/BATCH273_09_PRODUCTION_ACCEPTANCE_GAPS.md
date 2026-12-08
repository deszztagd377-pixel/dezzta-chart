# Batch 273-09 — Production acceptance gaps

The local ingress sub-contract is GREEN. WebSocket Production remains YELLOW / NOT ACCEPTED.

Still open:
- Public WSS hostname, DNS, TLS chain, and external HTTP 101 handshake.
- Real permitted provider frames and verified provider SDK/API behavior.
- Production origin availability and network path.
- Strict provider fencing across Redis replica failover/data loss.
- Production Redis TLS/ACL, persistence, eviction, and failover topology.
- Firebase owner/token expiry/revocation and entitlement E2E.
- Android lifecycle and network-handover E2E.
- Multi-replica OFF acknowledgement, reconnect, soak/load, and measured quota behavior.

Local service-binding fixtures must not be described as public production WSS acceptance.
