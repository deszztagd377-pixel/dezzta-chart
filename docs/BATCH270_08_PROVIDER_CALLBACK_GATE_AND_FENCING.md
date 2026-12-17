# Batch 270.08 — Provider Callback Gate and Upstream Fencing

**Historical note:** this document originally described the provider ownership mechanism as TTL-based. Batch 271 supersedes that description.

## Current source state (8 December 2026)

- ProviderManager closes its active callback gate before cancelling lifecycle tasks and beginning source shutdown.
- A retained callback invoked after stop cannot enqueue another record; this regression passed exact-head CI.
- Provider shutdown retains the source handle when unconfirmed and blocks successor start until a later stop retry confirms shutdown.
- The Redis provider-owner claim is now **persistent / non-expiring**, token-checked, and released only after confirmed provider stop.
- The provider-owner key uses `dezzta:{guard-ws}:provider-owner:<digest>`, matching the repository's restricted Redis ACL namespace.
- Batch 271 exact-head CI verified the claim against a real TLS/ACL Redis fixture and proved the no-expiry key survived an AOF-backed Redis container restart.

## Remaining strict fencing boundary

The persistent claim prevents TTL expiry from authorizing a successor while an old process may still hold its upstream socket. It is **not** a provider-native fencing epoch. Redis failover/data loss, eviction, or a stale process retaining an active external session remain separate concerns.

WebSocket Production remains **YELLOW / NOT ACCEPTED** until provider-native fencing or an authoritative egress relay is proven, and the remaining production gates are satisfied.

See `docs/STAGE_STATUS_2026-12-08_BATCH271_EXACT_HEAD_AND_REDIS_ACL_ACCEPTANCE.md` and Batch 271 records 01–09.
