# Batch 277 — Production WSS gaps and next gate

Status: YELLOW — local concurrency evidence improved; Production WSS is not accepted.

Still required before Production WSS can be marked 100%:
1. Public WSS hostname, valid TLS, and externally verified HTTP 101 handshake.
2. Reachable production origin and tested failure/reconnect behavior.
3. Approved real provider frames and a verified zero-cost provider path.
4. Redis failover fencing and production topology evidence.
5. Firebase owner/revocation end-to-end verification.
6. Android foreground/background/network-change lifecycle verification.
7. Multi-client, multi-replica soak/load test with measured reconnect and quota usage.

Stage control remains unchanged until each checklist item is mapped to evidence:
- Stage 1: 30/40 provisional.
- Gate 10: 0/10, LOCKED.
- Stages 2–6: gated.
- Final APK: Stage 6 only.

Next execution order: close the public-origin architecture prerequisite first; audit provider and SDK activation boundaries in parallel; then finish Redis fencing, Firebase revocation, Android lifecycle, and soak/quota acceptance. No production deployment is authorized by this document.
