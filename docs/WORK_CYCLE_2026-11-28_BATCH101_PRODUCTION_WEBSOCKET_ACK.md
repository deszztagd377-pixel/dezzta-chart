# Batch 101 — Production WebSocket ACK integration and CI acceptance

**Date:** 28 November 2026  
**Application integration SHA:** `dd3e504e1f91a3cc77d04a07396c46005dc1115f`  
**Latest verified tree / CI HEAD:** `d9bdd7a919a5c76e91aa2de85d91b11dc1a21eee`  
**Branch:** `work/batch95-websocket-ack-protocol`  
**PR:** [#13](https://github.com/deszztagd377-pixel/dezzta-chart/pull/13)

## Result

The production FastAPI WebSocket route now contains an opt-in durable consumer ACK v1 path. The implementation is feature-gated and CI-tested, but the flag remains false by default. No claim is made that public WSS is live or production owner-host acceptance is complete.

## Implementation

- Configuration: `WEBSOCKET_CONSUMER_ACK_ENABLED=false` by default. Startup fails closed if the flag is enabled without the shared Redis guard client.
- Client identity: a random, non-secret installation ID is persisted in browser local storage. If storage or secure random generation is unavailable, ACK negotiation is omitted and ordinary streaming remains available.
- Lease: a token-checked Redis lease is scoped by verified account subject, consumer ID and canonical series digest. The lease uses `SET NX PX`, and token-checked Lua scripts renew and release ownership.
- Fencing: after winning the Redis lease, the route allocates a monotonic fence in the durable SQLite receipt database, binds it to the lease, then rechecks lease ownership. Receipt commit verifies the submitted fence is the latest allocated fence, preventing an older owner from committing after a newer fence has been issued.
- Event validation: replay/live events are registered only after successful socket send. The connection ledger validates contiguous sequence, exact stream identity, durable cursor, event ID and SHA-256 digest.
- Durable ACK: the server resolves the ACK to an event actually sent on that socket, verifies Redis lease ownership, commits the receipt transactionally, advances the in-memory ledger, then sends `market_data.acknowledged`.
- Failure behavior: duplicate ACKs are idempotent. Invalid/stale ACK, lease loss and storage errors fail closed. Lease release is attempted in `finally`; Redis TTL is the fallback.

## Added/updated tests

- FastAPI WebSocket replay → ACK → durable SQLite receipt → duplicate ACK.
- Durable fencing token monotonicity, scope and persistence after reopening SQLite.
- A stale owner cannot commit after a newer fence is allocated.
- Redis lease contention, renewal, ownership loss, token-safe release and identity-hashed key.
- Contract test verifies the feature flag defaults off, the lease is acquired before fence allocation, and durable receipt commit occurs before ACK confirmation.

## Exact-head CI — all terminal

| Workflow | Run | State |
|---|---:|---|
| Automated Tests | [46157683134](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683134) | SUCCESS — 41/41 steps |
| CodeQL | [46157683166](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683166) | SUCCESS |
| OCI ARM64 | [46157683128](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683128) | SUCCESS |
| Secret History Audit | [46157683132](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683132) | SUCCESS |

Automated test totals: 35 frontend test files passed; backend 1,509 passed, 1 skipped, 6 warnings. The broad backend-suite invocation reports one skipped duplicate because it does not inherit the dedicated fixture environment. The preceding isolated Redis TLS fixture passed 1/1 against a real ephemeral Redis 7 container: trusted CA and ACL operations succeeded; wrong hostname, wrong CA, and plaintext downgrade were rejected; TLS-only listener, ACL, and AOF data survived a container restart. This is strong CI integration evidence, not proof of the target production Redis deployment.

## Explicitly not accepted yet

- Public WSS deployment and TLS/reverse-proxy acceptance.
- Real Firebase ticket verification, revocation and entitlement E2E.
- Production Redis deployment TLS/ACL, network policy, credential rotation and restore acceptance.
- Multi-process/multi-host durable receipt topology. The current receipt store is file-backed SQLite; independent per-host files are not a shared durable store.
- Browser and Android WebView E2E for reconnect/replay, restart, lease takeover, invalid digest, slow consumer and duplicate delivery.
- Android debug APK build [46154686017](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46154686017) passed on frontend source SHA `23b25c78780e485b918e3a81bc898362b34c94ab`; the later commits through tested SHA `dd3e504e` changed backend files only, so the packaged frontend/client source is unchanged. The 3.89 MB debug APK artifact expires 5 December 2026. This is not the final integrated production APK; the Android WebView E2E gate remains open.
- Receipt/fence retention, per-account consumer quota and concurrent ACK throughput benchmark.

## Repository and stage status

- PR #13 remains OPEN; the branch diverges from its base (191 ahead, 16 behind) and GitHub reports it non-mergeable. No merge, rebase or force-push performed.
- Vercel preview contexts remain quota-limited by the free-tier build-rate cap; no paid upgrade performed.
- Stage 1 remains 30/40 provisional; Gate 10 remains 0/10 formal. Stage 2 remains unauthorized.
- No Footprint, Volume Profile or Heatmap feature development was performed.
- No paid service, deployment, billing change or new Cloudflare resource was used.

**Next engineering gate:** verify the target production Redis deployment's TLS/ACL and credential lifecycle, prove the durable SQLite topology, then run owner-controlled public WSS/Firebase/browser/Android acceptance. Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until those gates are satisfied.
