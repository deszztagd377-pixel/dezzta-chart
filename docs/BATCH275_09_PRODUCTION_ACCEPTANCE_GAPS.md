# Batch 275-09 — Production acceptance gaps

The following remain YELLOW / NOT ACCEPTED and are not promoted by Batch 275:

- Public WSS hostname, TLS certificate chain, DNS and externally observed HTTP 101.
- Real permitted market-data provider session, provider-native SDK behavior, and real external frames.
- Strict provider ownership fencing through Redis replica failover and acknowledged-write loss.
- Production Redis TLS/ACL/durability topology and recovery policy.
- Firebase owner authorization and revocation E2E against the production identity project.
- Android app lifecycle E2E on a real device.
- Multi-replica Server Master ON/OFF soak, including slow starts, slow stops, stale replicas, and control-store outage.
- Measured production quota and provider usage under bounded load.

WebSocket Server Master remains OFF; seconds timeframe remains OFF with an empty allowlist. No Scanner Pair, indicator expansion, alerts, or final APK is included.
