# Work Cycle 2026-11-29 — Batch 121: ACK lease renewal regression and exact-head acceptance

## Verified repository checkpoint

- Repository: `deszztagd377-pixel/dezzta-chart`
- PR #13: OPEN, unmerged, GitHub reports `mergeable=false`.
- Branch: `work/batch95-websocket-ack-protocol`
- Source/test head: `cbfba5fd4c100cbcb6f408795499869d8b91ef29`.
- Base tip at compare: `106082a92b1876125ccdf24065b751c000f1de8a`.
- Merge base: `4979bd4a69dfd37b4571a125790150931c4154ee`.
- Compare: 265 ahead / 16 behind. No merge, rebase, force-push, or retarget.
- Batch 121 source change: commit `cbfba5fd4c100cbcb6f408795499869d8b91ef29`, adds a focused backend route regression test in `backend/tests/test_api.py`.

## Exact-head CI — 4/4 terminal SUCCESS

All four workflows below ran against the same source/test SHA `cbfba5fd4c100cbcb6f408795499869d8b91ef29`.

| Workflow | Run | Result |
|---|---:|---|
| Automated Tests | [46229024979](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46229024979) | SUCCESS |
| Full Git History Secret Audit | [46229024982](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46229024982) | SUCCESS |
| CodeQL Security Analysis | [46229024992](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46229024992) | SUCCESS |
| OCI ARM64 Image Readiness | [46229024999](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46229024999) | SUCCESS |

Automated Tests reached terminal SUCCESS. The backend test step, frontend unit tests/build, isolated Redis TLS CA/hostname validation, synthetic Cloudflare Worker and Durable Object runtime tests, Tunnel Compose validation, SQLite outbox/metrics benchmarks, backend image build, Redis-guard/persistent-volume container smoke test, image scan, vulnerability-report export, and dependency-audit enforcement all completed successfully.

Synthetic benchmark artifacts from run 46229024979:
- WebSocket ACK: artifact `15296739053`.
- Outbox: artifact `15297436417`.
- Metrics collector: artifact `15296877584`.
- Container vulnerability reports: artifact `15297670870`.

These are synthetic/CI artifacts, not production-host performance or deployment evidence.

## Batch 121 source change

Added `test_production_websocket_ack_closes_when_consumer_lease_renewal_is_lost`.

The test:
1. Enables the ACK route only inside the isolated test fixture.
2. Authenticates a synthetic consumer and completes replay.
3. Simulates the Redis consumer lease renewal no longer being confirmed.
4. Verifies the server closes the socket with retryable close code 1013.

The test protects the periodic ACK-lease refresh path, separate from the existing post-receipt renewal and lease-takeover race tests. The exact-head Automated Tests workflow passed with this test included.

No production feature flag was enabled. `WEBSOCKET_CONSUMER_ACK_ENABLED=false` remains the default and production-safe setting.

## Six distinct engineering workstreams reviewed in parallel

1. **Backend WebSocket route and lease lifecycle.** ACK negotiation remains gated; periodic lease refresh, post-receipt lease renewal, ticket renewal, entitlement revalidation, and fail-closed socket closure were checked. Batch 121 adds a route-level regression for periodic ACK lease loss.
2. **Redis ownership and fencing.** Exclusive `SET NX PX` acquisition, random ownership token, compare-token renewal/release Lua scripts, and durable monotonically allocated SQLite fencing tokens remain in place. The old socket cannot confirm after ownership changes.
3. **SQLite receipt durability and replay.** Receipt writes use a file-backed SQLite store and serialized `BEGIN IMMEDIATE` transactions; duplicate ACKs are idempotent, stale fences/cursors are rejected, and receipt identity is bound to account, installation, and exact series.
4. **Outbox, replay, and slow consumers.** Global cursor continuity, retention-floor handling, replay/live handoff, bounded event queues, and explicit resnapshot behavior have focused tests. A cursor gap or expired cursor must not silently advance a client.
5. **Browser client ACK lifecycle.** Stable installation ID, bounded ACK batching, sequence/digest checks, replay checkpoint deferral, durable-ACK-only cursor advancement, and ticket renewal remain covered by frontend tests.
6. **Cloudflare and delivery pipeline.** Tunnel Compose validation, synthetic Worker/DO runtime tests, Redis TLS fixture checks, backend container smoke test, image scan, CodeQL, full-history secret audit, and ARM64 readiness all completed on the exact source/test head.

## Cloudflare account and ingress verification

A read-only inventory of the connected Cloudflare account found:
- One accessible Cloudflare account.
- Zero DNS zones.
- Zero named Cloudflare Tunnels.

The repository contains `cloudflare/tunnel/compose.yaml` and an owner setup runbook. Compose validation is green, but no live Tunnel, owner DNS zone, public API hostname, or public WSS endpoint exists yet. No Cloudflare production resource was created.

Cloudflare's current Tunnel troubleshooting guidance notes that long-lived WebSocket sessions can be interrupted by service-path changes and that idle QUIC sessions may be sensitive to UDP timeouts; it recommends application-layer keepalives and testing HTTP/2 as a diagnostic when idle disconnects occur. The application already has an application-level heartbeat path; real owner-host WSS lifecycle evidence is still needed. See [Cloudflare Tunnel common errors](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/troubleshoot-tunnels/common-errors/).

## Ten architecture/operational approaches evaluated

| # | Approach | Decision |
|---:|---|---|
| 1 | Existing FastAPI + Redis exclusive lease + SQLite receipt/fence + Cloudflare Tunnel | **Selected** — smallest change, preserves the current stack, no paid platform dependency |
| 2 | Redis-only ACK receipt | Rejected — receipt durability would depend on Redis persistence/failover semantics |
| 3 | SQLite-only consumer lock | Rejected — no distributed lease ownership across independent backend processes |
| 4 | Redis Streams consumer groups as the whole ACK model | Rejected — useful transport primitive, but does not replace account/device/series receipt identity and durable fencing |
| 5 | Cloudflare Durable Objects as the production ACK store | Deferred — repository proof is synthetic and not connected to Firebase, FastAPI, or the chart client |
| 6 | Cloudflare D1 as the receipt database | Rejected for this stage — requires a backend/data architecture change and is not the current FastAPI persistence path |
| 7 | Hosted managed database/Redis | Rejected — violates the zero-cost constraint |
| 8 | Send ACK confirmation before durable SQLite commit | Prohibited — a client could persist a cursor that the server has not durably accepted |
| 9 | Enable ACK in production before owner-host acceptance | Prohibited — public WSS, real Firebase, Redis TLS/ACL, and restore evidence are absent |
| 10 | Temporary Quick Tunnel as production ingress | Rejected — an ephemeral test endpoint is not a stable owner-controlled production hostname |

The selected architecture retains the two-phase ACK contract: resolve an event actually sent on the socket, verify lease ownership, commit the fenced durable receipt, renew the token-checked Redis lease, then send the ACK confirmation.

The Redis design follows the official `SET NX PX` and compare-token Lua locking pattern; Redis documents Lua script execution as atomic. References: [Redis SET](https://redis.io/docs/latest/commands/set/) and [Redis Lua scripting](https://redis.io/docs/latest/interact/programmability/eval-intro/). The route-level test uses FastAPI's documented `TestClient` WebSocket testing pattern: [FastAPI Testing WebSockets](https://fastapi.tiangolo.com/advanced/testing-websockets/). Application ping/pong is consistent with [RFC 6455](https://www.rfc-editor.org/rfc/rfc6455/).

## Stage, scope, and cost controls

- **Deadline:** 24 December 2026; 25 calendar days remain by date difference from 29 November.
- **Stage 1:** 30/40 provisional (75%); no new formal acceptance points are claimed by this regression test.
- **WebSocket:** repository-level exact-head CI is green; production acceptance is not yet 100%.
- **Gate 10:** 0/10; do not validate until WebSocket acceptance is fully evidenced and the owner explicitly authorizes it.
- **Stage 2:** not authorized. Indicator feature implementation remains out of scope; foundations only.
- **Stage 6 boundary:** APK packaging, refinement, release signing, and final device acceptance belong to Stage 6. They are not Stage 1 WebSocket acceptance gates.
- **Production ACK:** keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false`.
- **ZERO COST:** no paid service, no Vercel deployment, no production deployment, and no Cloudflare resource creation.
- **Governance:** PR remains open and unmerged; no merge/rebase/force-push/retarget.

## Remaining owner-controlled WebSocket acceptance

1. Owner-controlled domain/zone and Linux/Docker host for the Cloudflare Tunnel.
2. Active named Tunnel and published hostname routed to the backend service.
3. Public HTTPS health check and authenticated public WSS handshake.
4. Real Firebase signed-ticket, issuer/audience/expiry/revocation, and instrument-entitlement E2E.
5. Owner-host Redis TLS/ACL validation and SQLite backup/restore drill.
6. Browser and supported WebView reconnect, process restart, network handover, replay, and lease-takeover E2E.
7. Production-host throughput, p95/p99 latency, retention-floor, and quota-headroom measurements.

A green CI run, Compose validation, or synthetic benchmark does not substitute for these owner-side acceptance items.
