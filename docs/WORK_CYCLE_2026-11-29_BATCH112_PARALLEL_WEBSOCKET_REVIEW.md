# WORK CYCLE 2026-11-29 — BATCH 112
## Parallel WebSocket acceptance review and delivery-risk reconciliation

**Date:** 29 November 2026  
**Application branch:** `work/batch95-websocket-ack-protocol`  
**PR:** [#13](https://github.com/deszztagd377-pixel/dezzta-chart/pull/13) — OPEN, unmerged  
**PR documentation HEAD at review start:** `075c0be1230b2dda86e706c3dd0d71c8da1e5c07`  
**Source/test HEAD reviewed:** `2a9c2dba186f17842969b97198cb501954261426`  
**Deadline:** 24 December 2026 — 25 calendar days remain by date difference.  
**Cost policy:** ZERO COST. No deployment, billing change, paid service, secret access, or Cloudflare resource creation.

## 1. Verified exact-head CI

All four required workflows target source/test HEAD `2a9c2dba186f17842969b97198cb501954261426` and were read back at job/step level:

| Workflow | Run | Terminal result |
|---|---:|---|
| Automated Tests | [46219367258](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46219367258) | SUCCESS; all listed steps completed successfully |
| CodeQL Python + JavaScript/TypeScript | [46219367260](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46219367260) | Both analysis jobs SUCCESS |
| OCI ARM64 Image Readiness | [46219367280](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46219367280) | SUCCESS |
| Full Git History Secret Audit | [46219367302](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46219367302) | SUCCESS |

Automated Tests includes frontend tests/build, backend tests, TLS-only Redis/ACL fixture, synthetic Cloudflare Worker tests, pinned workerd/Miniflare tests, ACK benchmark, backend container build/smoke, ARM64 image work in its separate workflow, image scan and secret scans.

The latest PR documentation commit at review start is `075c0be...`, a documentation-only commit explicitly marked `[skip ci]`. The four green workflows above validate source/test SHA `2a9c2dba...`, not a newly changed application source revision. No active CI run was found for that exact source/test SHA; all four recorded runs are terminal.

## 2. Six independent workstreams reviewed

### A. Backend ACK, durable receipts and fencing — 🟩 repository evidence / 🟧 production acceptance pending

Reviewed:
- `backend/app/main.py`
- `backend/app/ohlcv_ack_session.py`
- `backend/app/ohlcv_consumer_receipts.py`
- `backend/app/ohlcv_redis_ack_lease.py`
- `backend/tests/test_api.py`
- `backend/tests/test_ohlcv_consumer_receipts.py`
- `backend/tests/test_ohlcv_redis_ack_lease.py`

Verified source ordering:
1. Validate the ACK against the exact event sent on this socket.
2. Recheck Redis lease ownership.
3. Commit the monotonic receipt and durable fence in SQLite.
4. Renew the token-checked Redis lease after the SQLite commit.
5. Advance the in-memory ACK ledger and send the ACK confirmation only after ownership is revalidated.

Route-level regression coverage simulates a lease takeover during receipt commit and verifies the old socket receives no ACK confirmation. Receipt tests cover account/device/series isolation, duplicate idempotency, cursor regression, conflicting event identity, stale fencing tokens, concurrent receipt writes and schema migration.

Production acceptance remains open: actual owner Firebase signature/issuer/audience/revocation/expiry/entitlement E2E; owner-host Redis TLS/ACL and certificate lifecycle; persistent SQLite backup/restore; deployed public WSS; and owner-host load/retention evidence. Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false`.

### B. Browser WebSocket transport and cursor state — 🟩 repository evidence / 🟧 device acceptance pending

Reviewed:
- `src/services/ohlcvWebSocketClient.ts`
- `src/services/ohlcvStreamProtocol.ts`
- `src/services/ohlcvWebSocketClient.test.ts`
- `src/services/ohlcvStreamProtocol.test.ts`

Verified source behavior:
- Stable consumer identity is stored locally when browser storage is available.
- ACK batching is bounded; only the highest contiguous applied event is sent.
- The chart callback must accept the update before it is eligible for ACK.
- The reconnect cursor advances after the server confirms the durable receipt.
- Replay sequence bounds, event digest, stream identity and resnapshot cursor are validated.

Still unproven on actual devices: browser process termination, Android WebView process restart, network handover, offline/online transitions, slow consumers, duplicate replay after reconnect and long-duration lease renewal. Synthetic tests do not replace device E2E.

### C. Cloudflare Worker / Durable Object proof — 🟩 synthetic runtime evidence / 🟧 production wiring pending

Reviewed:
- `cloudflare/proof/worker.mjs`
- `cloudflare/proof/worker.miniflare-test.mjs`
- `cloudflare/proof/worker.durable-object.runtime.mjs`

The proof covers synthetic event persistence, replay, ACK receipts, consumer lease fencing, DO eviction/rehydration, hibernation and alarms. It explicitly reports `synthetic_only_not_market_data`. It is not connected to the real Firebase project, live provider ingestion, production FastAPI route or chart UI.

Read-only Cloudflare account inventory at the prior checkpoint: one runner relay Worker; zero Durable Object namespaces; zero named Tunnels; zero DNS zones. The relay is not the market-data WSS backend. No secret values were read and no resource was created.

### D. Cloudflare zero-cost architecture and quota model — 🟨 architecture candidate

Cloudflare's current official documentation confirms:
- Tunnel is available on all plans and uses an outbound-only origin connection.
- Cloudflare Tunnel supports WebSockets.
- Durable Objects Free includes 100,000 requests/day, 13,000 GB-s/day, 5 million SQL rows read/day, 100,000 SQL rows written/day and 5 GB SQLite storage. Free limits are hard ceilings; exceeding them rejects further operations of that type.

For the current synthetic DO proof, ACK every 10 seconds and heartbeat every 20 seconds produce this simplified write model:
`8,640 ACK/day × 2 row writes + 4,320 heartbeat/day × 1 row write = 21,600 row writes/day`
`100,000 / 21,600 = 4.63` theoretical continuously active consumer-series before event writes, alarms, registration, compaction or other account workloads.

This is source-derived arithmetic, not measured account capacity. It confirms that the current DO proof should not become the default receipt store without reducing write amplification and measuring the complete request/duration/read/write budget.

Preferred zero-cost candidate: Cloudflare Tunnel in front of FastAPI + Redis + SQLite on an existing owner-controlled always-on host. This requires a real host and a domain/zone already available in the connected Cloudflare account. The current inventory has neither a named Tunnel nor DNS zone, so there is no public WSS route yet. No Tunnel was provisioned.

Official references:
- https://developers.cloudflare.com/tunnel/
- https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/
- https://developers.cloudflare.com/network/websockets/
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/limits/

### E. Android packaging and release readiness — 🟨 debug packaging workflow / 🟧 final APK acceptance pending

Reviewed `.github/workflows/android-apk.yml`.

The workflow is manual-dispatch only. It builds a frontend Capacitor debug wrapper from the web bundle; it does not package the Python backend or Redis and the publisher identifies it as frontend-only/demo content. No exact-source-head APK artifact exists for `2a9c2dba...`; no owner-device WebView E2E or final release signing evidence is attached.

A debug APK signature is not a final release signature. Android's official release guidance requires a release signing key and signed release artifact. Do not publish a preview or final release from this workflow until the live API/WSS endpoint and device E2E are accepted.

Official references:
- https://developer.android.com/studio/publish/app-signing
- https://developer.android.com/build/build-for-release

### F. CI, PR graph, deployment budget and governance — 🟩 CI verified / 🟧 PR reconciliation pending

Current GitHub PR metadata:
- PR #13 is OPEN and unmerged.
- PR documentation head at review start: `075c0be1230b2dda86e706c3dd0d71c8da1e5c07`.
- The source/test head `2a9c2dba...` is an earlier commit in that branch; the latest documentation commit does not change application source.
- Current branch comparison: 226 commits ahead and 16 behind `phase-2/market-data-foundation`; compare status is `diverged`.
- GitHub reports `mergeable=false`. No merge, rebase or force-push was performed.

Vercel deployment budget is protected. PR comments show that the Vercel integration hit its free deployment limit (>100 deployments in the 24-hour window). Vercel's official Hobby limit is 100 deployments per 86,400 seconds. No further deployment was triggered.

Official reference: https://vercel.com/docs/limits

## 3. Stage and release controls

- Stage 1: 30/40 provisional (75%); unchanged.
- Gate 10: 0/10 formally validated; not validated in this batch.
- Stage 2: not authorized.
- Indicator feature implementation: not started; only existing foundations remain.
- Production ACK: disabled by default.
- APK: no final release artifact claimed.
- ZERO COST: preserved; no paid resource, deployment, Cloudflare resource or billing change.
- 10-minute recurring automation: remains cancelled; no unattended background work is claimed.

## 4. Remaining WebSocket acceptance evidence

1. Owner Firebase signed-ticket E2E: issuer/audience, signature, expiry, revocation and instrument entitlement.
2. Owner-controlled host and public HTTPS/WSS route through Cloudflare Tunnel, with Origin policy and handshake tests.
3. Redis TLS/ACL, certificate rotation, durable SQLite topology, encrypted backup and restore.
4. Browser and Android WebView reconnect, process restart, network handover, replay, lease takeover and slow-consumer E2E.
5. Production-host ACK throughput, p95/p99 latency, SQLite contention, retention, quota headroom and per-consumer limits.
6. Lawful provider provenance and entitlement evidence.

CI success does not close these owner/environment gates. Gate 10 must remain unvalidated until the full WebSocket acceptance package is complete and the owner explicitly authorizes Gate 10.

## 5. Decision

The repository protocol foundation is substantially implemented and its exact source/test SHA has green CI. The remaining WebSocket work is no longer primarily a missing unit-test problem; it is integration and acceptance against owner-controlled identity, host, Cloudflare ingress, durable storage and devices. The next engineering batch should focus on making those integration tests reproducible without deploying to Vercel or introducing paid infrastructure.

