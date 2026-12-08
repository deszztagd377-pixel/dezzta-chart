# Batch 272 — Production acceptance gaps

Despite exact-head CI success, WebSocket Production is NOT ACCEPTED.

Open evidence requirements:
- public WSS hostname, TLS chain, origin reachability, and external HTTP 101 handshake;
- real permitted provider frames and verified provider SDK/API behavior;
- strict fencing across Redis failover/data loss, including stale upstream process behavior;
- production Redis TLS/ACL/persistence/failover topology;
- Firebase owner, token expiry/revocation, and entitlement E2E;
- Android lifecycle E2E on the supported device path;
- multi-replica OFF acknowledgement, reconnect, soak, and load evidence;
- measured production quota behavior.

Provider Server Master remains OFF. No production feed is activated.
