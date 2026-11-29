# Batch 127 — Exact-head CI, parallel workstreams and performance evidence

**Date:** 29 November 2026  
**Application PR:** [#13](https://github.com/deszztagd377-pixel/dezzta-chart/pull/13)  
**Branch:** `work/batch95-websocket-ack-protocol`  
**Exact reviewed HEAD:** `9acb8c7a5ff211336c945b5f6a17fbe293b95cc8`  
**Deadline:** 24 December 2026 — 25 calendar days remain by date difference.

## 1. Exact-head verification

The latest PR branch commit is `9acb8c7a5ff211336c945b5f6a17fbe293b95cc8`. GitHub Actions was queried for this exact SHA after completion:

| Workflow | Run | Terminal conclusion |
|---|---:|---|
| Automated Tests | [46242956797](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46242956797) | SUCCESS — 43/43 job steps |
| OCI ARM64 Image Readiness | [46242956829](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46242956829) | SUCCESS |
| CodeQL Security Analysis | [46242956804](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46242956804) | SUCCESS |
| Full Git History Secret Audit | [46242956788](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46242956788) | SUCCESS |

All four are terminal SUCCESS on the same exact SHA. Automated Tests has one completed job and all 43 steps terminal SUCCESS. This establishes repository CI evidence, not production owner-environment acceptance.

## 2. Five independent workstreams reviewed

### A — WebSocket ACK protocol and frontend transport

- Backend source contains bounded ACK event ledger, single-use ticket authentication, exact-Origin ticket binding, durable SQLite receipts, Redis consumer leases and fencing.
- Ticket store stores and compares the exact Origin during initial authentication and renewal.
- Frontend transport uses stable installation consumer ID where persistent browser storage is available, cursor/replay safeguards, digest verification, ACK batching, heartbeat and ticket renewal.
- Dedicated backend and frontend tests are included in the exact-head Automated Tests workflow.

**Repository evidence:** CI green.  
**Remaining protocol/security acceptance:** the ticket is not yet bound to the canonical OHLCV series identity at issuance. The subscription's series authorization occurs after ticket authentication. Keep this as an explicit security acceptance item before public exposure. Production ACK remains disabled by default.

### B — Durable receipt, Redis lease and SQLite integrity

Exact-head synthetic ACK artifact: [15302677484](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46242956797).

Verified from the artifact JSON:
- 1,000 ACKs, 4 consumers.
- 741.087 ACK/s.
- ACK + lease renewal latency p50 2.931 ms, p95 11.072 ms, p99 56.278 ms.
- 1,000/1,000 Redis TLS lease renewals.
- 4 durable receipt rows and 4 fence rows verified.
- SQLite integrity: `ok`; Redis transport `rediss`; CA validation required.

These are CI synthetic measurements, not production throughput guarantees.

### C — Cloudflare Worker, Durable Objects and Tunnel deployment model

- Synthetic Worker Node/workerd tests and Durable Object hibernation/alarms/isolation tests passed in exact-head CI.
- Cloudflare Tunnel Compose model validation passed.
- Compose explicitly leaves `WEBSOCKET_CONSUMER_ACK_ENABLED=false`, provider ingestion disabled, and uses a persistent backend volume plus cloudflared token file.
- Synthetic proof is not a production market-data service. No Cloudflare resources were created and no public WSS hostname is claimed.

**Repository evidence:** CI green.  
**Owner-environment acceptance:** named Tunnel, DNS route, public HTTPS/WSS and origin reachability remain dependent on actual owner account resources and credentials.

### D — SQLite outbox, persistence and replay

Exact-head outbox artifact: [15301844991](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46242956797).

Verified:
- 1,000 bars inserted and 1,000 events replayed.
- Persist latency p50 2.901 ms, p95 4.274 ms, p99 6.343 ms.
- Concurrent replay page p50 0.511 ms, p95 1.655 ms, p99 1.928 ms.
- Two readers each received 1,000 replay events.

Boundary: one local SQLite process with a writer and concurrent reader threads; it does not establish multi-process or production persistent-volume capacity.

### E — Metrics collector contention, observability and operational capacity

Exact-head artifact: [15302802287](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46242956797).

The benchmark verified the full 899 logical-series envelope and SQLite integrity `ok` in all cases.

| Synthetic case | Flush p95 | Writer-lock p95 | Retries |
|---|---:|---:|---:|
| 1 thread | 12.247 ms | 0.011 ms | 0 |
| 4 threads | 147.501 ms | 79.324 ms | 5 |
| 16 threads | 600.414 ms | 580.872 ms | 172 |
| 4 OS processes | 88.826 ms | 53.507 ms | 3 |
| 16 startup-staggered threads | 280.931 ms | see artifact | 36 |

The 16-thread simultaneous-start case is a measurable SQLite writer-lock contention hotspot. It is not a data-integrity issue in this benchmark: all 512 flushes succeeded and integrity check returned `ok`. However, the latency/retry profile is not a production acceptance pass.

**Next optimization experiment (not yet implemented):** separate the telemetry writer from request/market-data hot paths, evaluate a bounded single-writer queue or batching/coalescing, compare bounded busy-timeout/backoff strategies, and measure queue depth/drop policy. Any design must preserve idempotent worker deltas, bounded memory, process lifecycle behavior, retention, crash recovery and explicit telemetry-loss accounting. Do not change SQLite concurrency settings based on one CI runner benchmark alone.

## 3. PR integration status

PR #13 remains OPEN and unmerged. The current source HEAD is `9acb8c7a5ff211336c945b5f6a17fbe293b95cc8`. Comparison against `phase-2/market-data-foundation` reports diverged, 290 commits ahead / 16 behind; mergeability is false/dirty. No merge, rebase, force-push, retarget or deployment was performed.

The semantic conflict review must preserve both base-side behavior and PR-side protocol contracts, especially `backend/app/main.py`, ticket lifecycle, entitlement checks, Redis leases, SQLite receipts and stream replay. Do not resolve this by selecting one entire file from either side.

## 4. Official Stage 1 / Gate 10 boundary

- Stage 1 remains **30/40 provisional (75%)**.
- Gate 10 remains **0/10 formally validated**.
- Remaining owner-evidence criteria remain **8, 20, 25, 30, 31, 34, 35, 36, 38, 39**.
- No acceptance point is added for a CI rerun or benchmark artifact alone.
- Stage 2 remains unauthorized until Stage 1 is 40/40 and the owner explicitly authorizes transition.
- Indicator feature development remains out of scope during Stage 1.

The outstanding owner-evidence classes are secrets/permissions/rotation; real Firebase signed-token/revocation/entitlement; owner-host Redis TLS/ACL/persistence; SQLite restore and encrypted off-host backup; persistent-volume recreation; public HTTPS/WSS; real browser/Android WebView; production metrics/retention/quota/alerts and incident recovery.

## 5. Zero-cost, deployment and automation controls

- No Vercel deployment, Cloudflare resource creation, paid plan, domain purchase, billing mutation or production deployment was performed.
- Cloudflare remains the selected architecture; synthetic Worker proof is not repurposed as production market data.
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false` remains the production-safe default.
- Recurring 10-minute automation remains cancelled. No replacement schedule or autonomous background process was created.
- APK debug artifact is not final release-signed/device-accepted APK.

## 6. Work items carried forward

1. PR divergence: build a per-path semantic conflict map for the 16 base-side commits and overlap paths; integrate only on an isolated branch after review.
2. WebSocket security: close canonical-series ticket-binding gap; verify Origin/trusted proxy rules, revocation and entitlement under real Firebase identity.
3. Cloudflare: owner-zone/Tunnel/public WSS acceptance and secret injection; keep Free-tier quota guardrails and fail-closed behavior.
4. SQLite telemetry: benchmark bounded writer queue/batching alternatives against the current exact-head baseline; preserve data-loss accounting and bounded memory.
5. Persistence/release: owner-host backup/restore, persistent volume, load/soak, Android/browser lifecycle, final APK signing and device acceptance.

No workstream is declared production-complete solely from repository CI. All numeric performance results in this report are from the downloaded exact-head synthetic artifacts and must not be generalized beyond their documented test topology.
