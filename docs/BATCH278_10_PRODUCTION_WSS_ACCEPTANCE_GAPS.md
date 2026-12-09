# Batch 278 — Production WSS acceptance gaps and next work

Status: YELLOW — Batch 278 safeguards are green; Production WSS remains NOT ACCEPTED.

The following acceptance requirements remain open:
1. A public WSS hostname with valid TLS and externally verified HTTP 101.
2. A reachable production origin and tested reconnect/failure behavior.
3. An approved real market-data provider path with verified zero-cost terms and real frames. Databento remains blocked in production.
4. Provider-native fencing or a durable coordination design that remains safe across Redis failover/data loss. The current persistent Redis claim is fail-closed under ordinary loss of ownership but is not a provider-native fencing token.
5. Firebase owner/revocation end-to-end evidence.
6. Android foreground/background/network-change lifecycle evidence on the phone-only target.
7. Multi-client/multi-replica soak and load evidence with measured reconnect and Cloudflare quota usage.

The immediate external prerequisite is a reachable origin plus public hostname/TLS. No production origin host or managed domain has been verified in the project checkpoint. Do not mark this requirement green by substituting local workerd, ASGI fixtures, synthetic frames, or CI success.

Next execution order:
- continue source-level fencing and fail-closed audit without repeating completed Server Master shutdown work;
- map the public-origin prerequisites and confirm what can be achieved under the permanent zero-cost and phone-only constraints;
- then complete identity revocation, Android lifecycle, and measured soak/quota acceptance.

Stage control remains unchanged: Stage 1 30/40 provisional; Gate 10 0/10 LOCKED; Stages 2–6 gated; final APK release Stage 6 only.
