# Batch 271.09 — Execution Order and Definition of Done

## Ordered next steps

1. **Redis production topology evidence.** Done only when the target Redis endpoint's TLS identity, ACL key permissions, persistence mode, eviction policy, replica topology, and failover behavior are evidenced without changing billing or provisioning a paid service.
2. **Strict external fencing.** Done only when a stale owner cannot publish/use the upstream after a newer owner is accepted. A Redis claim alone is insufficient.
3. **Public WSS origin.** Done only with an externally reachable WSS endpoint and a captured successful HTTP 101 handshake on the intended free deployment path.
4. **Provider data path.** Done only after a permitted zero-cost feed is confirmed and real frames are validated end to end. Keep provider OFF until accepted.
5. **Firebase owner/revocation.** Done only with owner UID authorization and revocation tested against the intended project.
6. **Android lifecycle.** Done only with app background/foreground, reconnect, token expiry, and shutdown behavior tested on the target Android device.
7. **Multi-replica soak and quota.** Done only with cross-replica ON/OFF acknowledgements, bounded reconnect behavior, load evidence, and quota headroom.
8. **Gate 10.** Validate only after every WebSocket Production criterion is accepted.
9. **Stage 2–6.** Start only in the prescribed stage order after Gate 10.
10. **APK.** Final APK only in Stage 6.

## Definition of done

No step is GREEN based on CI alone. Each step requires exact source head, an acceptance test matching its stated purpose, target-environment evidence where applicable, and a zero-cost boundary check. If a required live environment is unavailable, the status remains YELLOW and the feature remains OFF.
