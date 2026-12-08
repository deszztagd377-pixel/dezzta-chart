# Batch 125 — Stage 1 operational load evidence and acceptance-package plan

Date: 29 November 2026  
Branch: `work/batch95-websocket-ack-protocol`  
Reviewed PR head: `ea670b29154ef430609b9680fe35e370b46fdebc`  
PR: [#13](https://github.com/deszztagd377-pixel/dezzta-chart/pull/13) — OPEN, unmerged  
Deadline: 24 December 2026 (25 calendar days from this report)

## 1. Scope and decision

This report follows the two requested Stage 1 work items:

1. **Uji beban dan operasional:** throughput, p50/p95/p99, contention, retention, quota, logging, alert, and incident recovery.
2. **Kompilasi paket acceptance Stage 1:** collect traceable evidence for all 40 criteria, verify that no criterion is supported only by documentation or simulation, and assess the complete 40/40 matrix.

These are work items within the existing official **Stage 1 — Foundation, Security & Data Integrity**. They are not new official stages and do not authorize Gate 10 or Stage 2.

**Current formal position is unchanged:** Stage 1 = 30/40 provisional (75%); Gate 10 = 0/10 formally validated. No acceptance points are awarded merely for this report, a CI rerun, a synthetic benchmark, or a documentation update.

## 2. Exact-head CI evidence

All four required workflows reached terminal SUCCESS on the reviewed PR head `ea670b29154ef430609b9680fe35e370b46fdebc`:

| Workflow | Run | Result |
|---|---:|---|
| Automated Tests | [46235949838](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949838) | SUCCESS; Test and Build job 43/43 steps completed |
| CodeQL Security Analysis | [46235949785](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949785) | SUCCESS |
| Full Git History Secret Audit | [46235949808](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949808) | SUCCESS |
| OCI ARM64 Image Readiness | [46235949890](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949890) | SUCCESS |

Automated Tests on this exact head reported **1,514 passed, 1 skipped, 6 warnings** in 76.02 seconds. The skipped test is the general-suite invocation of `test_shared_guard_tls_integration.py`, because the isolated TLS fixture variables are not present in that pytest step. The dedicated Redis TLS/ACL fixture ran separately and passed **1/1**; its log confirms the TLS-only listener, ACL and AOF data survived a container restart.

The backend dependency audit reported no known vulnerabilities. The container scan reported zero vulnerabilities for the scanned Alpine 3.24.4 image and listed Python package target. The container smoke test checked persistent SQLite data, Redis ACL behavior, and fail-closed API protection when Redis was stopped.

These results establish repository-level CI evidence. They do not establish owner-host production acceptance.

## 3. Parallel engineering evidence streams

The following streams were checked independently against the exact-head workflow and source files.

### 3.1 Durable WebSocket ACK + Redis lease benchmark

Artifact: [synthetic-websocket-ack-benchmark](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949838/artifacts/15300546023)

- Data source: synthetic only; no provider or market data.
- 4 consumers × 250 ACKs = 1,000 ACK operations.
- Redis TLS transport: `rediss`; CA validation required.
- Confirmed lease renewals: 1,000/1,000.
- Durable receipts verified: 4/4; fence rows: 4; receipt rows: 4.
- SQLite integrity: `ok`.
- Throughput: **841.223 ACK/s**.
- Combined SQLite receipt commit + Redis lease-renewal latency: p50 **2.433 ms**, p95 **15.496 ms**, p99 **37.181 ms**, max **130.525 ms**.

Interpretation: this is a reproducible component benchmark for receipt commit plus Redis lease renewal. It excludes WebSocket network transport, public Cloudflare ingress, Firebase authorization, provider ingestion, Android/browser clients, production host contention and multi-host topology. It is not a production SLO or capacity claim.

### 3.2 SQLite OHLCV outbox persistence and replay

Artifact: [synthetic-outbox-benchmark](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949838/artifacts/15299868357)

- 1,000 synthetic bars persisted and 1,000 events replayed.
- Two concurrent replay readers each read 1,000 events.
- Persist latency: p50 **2.447 ms**, p95 **7.936 ms**, p99 **19.507 ms**.
- Replay page latency (batch size 250): p50 **2.816 ms**, p95 **3.119 ms**; four page samples.
- Concurrent replay page latency: p50 **0.373 ms**, p95 **1.568 ms**, p99 **18.488 ms** over 3,945 samples.

The benchmark itself explicitly identifies a single-process SQLite setup with one writer and reader threads. It is not a multi-process, reconnect-storm, provider, or production-host benchmark.

### 3.3 Metrics collector and SQLite writer contention

Artifact: [synthetic-metrics-collector-benchmark](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949838/artifacts/15300451650)

The CI benchmark exercised 1, 4 and 16 worker threads, plus a four-process staggered-start case. Every case verified 899 logical series and SQLite integrity `ok`.

Important contention observations:

| Synthetic case | Flush p50 | Flush p95 | Flush p99 | Retries |
|---|---:|---:|---:|---:|
| 1 worker thread | 9.890 ms | 10.427 ms | 10.465 ms | 0 |
| 4 worker threads | 16.499 ms | 117.444 ms | 303.967 ms | 1 |
| 16 worker threads | 30.781 ms | 574.917 ms | 1,190.019 ms | 151 |
| 4 staggered OS processes | 19.434 ms | 202.230 ms | 288.591 ms | 19 |

Interpretation: the 16-thread case shows material SQLite writer contention under this synthetic workload. The measured retry count and tail latency must remain visible in the engineering decision; the result must not be summarized as a blanket capacity pass. The next implementation/review task is to profile write serialization, transaction duration, retry/backoff behavior, WAL checkpoint interaction and collector batching, then rerun the same matrix. No production throughput threshold has been supplied, so no pass/fail SLO is invented here.

### 3.4 Redis TLS, ACL, AOF and container resilience

Verified in the Automated Tests job:

- Dedicated TLS fixture: 1 passed.
- Trusted CA and hostname validation are exercised; invalid trust/hostname and plaintext downgrade paths are checked by the fixture.
- ACL rejects unauthenticated, wrong-password and unrelated SET operations.
- AOF data, TLS-only listener and ACL survived a real ephemeral-container restart.
- Backend container smoke test checked persistent SQLite volume data and fail-closed API behavior when Redis is unavailable.

Boundary: ephemeral CI Redis and container storage are not the owner's long-running Redis host, credentials, storage device or backup policy. Criterion 25 still needs owner-host evidence.

### 3.5 Cloudflare ingress and deployment topology

Source checked: `cloudflare/tunnel/compose.yaml`.

Repository configuration includes a backend service, a cloudflared sidecar, backend health-gated startup, a named SQLite volume, a token-file Docker secret, no host-published backend port, and conservative provider/ACK defaults. Compose validation passed in CI.

Fresh account inventory recorded in Batch 124 returned **zero DNS zones and zero named Tunnels**. Therefore no live public WSS hostname, named Tunnel, external TLS handshake or public client connection is claimed. No Cloudflare resource was created.

### 3.6 SQLite backup/restore and persistence

Source checked: `backend/app/sqlite_restore_drill.py`, with existing synthetic tests and backup/restore helpers. The drill verifies SQLite integrity, foreign keys, required tables, schema/content hashes, outbox identity and domain-level readback without emitting row values.

Repository-level tests are useful evidence, but criteria 30 and 31 require an owner-host restore drill and encrypted off-host backup verification, including key custody and a measured restore result. A local synthetic restore does not close either criterion.

### 3.7 Browser / Android WebSocket lifecycle

The browser client and supervisor contain reconnect, ACK batching, replay/checkpoint and cursor-advance rules. CI exercises frontend tests/build. The current evidence does not include an actual Android WebView or browser running against a public owner-host WSS endpoint through network handover, process restart, reconnect storm and lease takeover. This remains an owner-device acceptance item.

### 3.8 Identity, entitlement and secret lifecycle

Production configuration requires Firebase project configuration and Redis TLS/ACL settings. Ticket credentials are short-lived and single-use; current audit records that ticket payload is not cryptographically bound to Origin and canonical series context. Real Firebase signed-ticket, entitlement and revocation E2E is still outstanding. Keep public exposure gated until the binding/threat-model review and owner-side identity evidence are complete.

## 4. Stage 1 acceptance criteria still requiring evidence

The current matrix records these ten open criteria. The descriptions below distinguish repository groundwork from acceptance proof.

| Criterion | Required evidence to close | Current evidence boundary |
|---:|---|---|
| 8 — Secret injection / hygiene | Owner-host secret injection, permissions, rotation and proof secrets are absent from logs/artifacts | Docker secret-file pattern and CI scanning exist; owner-host rotation evidence pending |
| 20 — Firebase identity / entitlement | Real project token signature, issuer/audience, expiry, revocation and entitlement E2E | Source/test seams exist; real Firebase E2E pending |
| 25 — Redis TLS / ACL / persistence | Owner Redis TLS CA/hostname, ACL least privilege, persistence and restart proof | Ephemeral CI TLS/ACL/AOF passed; owner host pending |
| 30 — SQLite restore drill | Owner-host backup restore, integrity and domain readback with measured RTO | Synthetic drill/tests exist; owner host pending |
| 31 — Encrypted off-host backup | Encrypted backup, off-host copy, key custody/rotation and restore verification | No owner-controlled off-host evidence |
| 34 — Persistent volume | Owner-host restart/recreate test proving data survives container replacement | Compose named volume and CI smoke test exist; owner host pending |
| 35 — Backend HTTPS / runtime config | Public HTTPS origin, strict runtime config, health/readiness and secret validation | Repository Compose validation only; public owner endpoint pending |
| 36 — Public WSS / client connection | Public WSS handshake, auth, Origin policy, reconnect and client E2E | No active named Tunnel/DNS/public WSS in connected account |
| 38 — Metrics / logging / retention | Production metrics, structured/redacted logs, retention floor, quota and alert thresholds | Synthetic metrics benchmark exists; production retention/quota evidence pending |
| 39 — Alert / incident recovery | Alert delivery, operator runbook, Redis/DB/network incident drill and recovery evidence | CI fail-closed smoke exists; owner-host alert/incident drill pending |

**Scoring rule:** do not increase 30/40 from this report. A criterion is accepted only when its required evidence is attached to the exact implementation/configuration and verified in the intended owner environment. Documentation-only and synthetic-only evidence cannot be the sole acceptance basis.

## 5. Operational load and recovery execution protocol

The following is the required sequence for the owner-host acceptance run. It is a test protocol, not a claim that production tests have already run.

1. **Freeze the acceptance envelope.** Record owner-approved expected/peak concurrent connections, event rate, ACK rate, payload sizes, duration, p95/p99 limits, availability objective, retention period, quota ceiling/headroom, backup RPO and restore RTO. Do not invent numeric SLOs where the owner has not specified them.
2. **Capture a clean baseline.** Record host CPU, memory, disk IOPS/free space, Redis memory/evictions/connected clients, SQLite DB/WAL size, active WebSocket connections, queue depth, ACK throughput, reconnects, lease contention, event lag and structured-log volume.
3. **Run controlled load profiles.** Execute baseline, expected load, forecast peak, burst and soak profiles using synthetic events. Increase concurrency in bounded steps. Record throughput and p50/p95/p99 at each step, not only an overall average.
4. **Measure contention and backpressure.** Track Redis lease conflicts/renewals, SQLite busy/retry counts, WAL growth/checkpoint duration, outbox high-water, consumer lag, slow-consumer behavior, replay page size and resnapshot frequency. Confirm bounded queues and predictable recovery.
5. **Verify retention and quotas.** Exercise retention-floor transitions, stale-consumer resnapshot, per-account/global connection limits, Cloudflare plan limits, storage ceilings and alert thresholds. Verify that the system rejects or degrades safely before exhausting a quota.
6. **Run resilience drills.** In a controlled environment, test Redis restart/unavailability, backend restart, host/container recreation, interrupted network, expired/revoked identity, lost lease, duplicate/stale ACK, SQLite restore and backup recovery. Confirm no false ACK confirmation and no cursor advancement before durable acceptance.
7. **Verify observability and incident handling.** Confirm redacted structured logs, correlation IDs, metrics continuity, alert delivery, severity routing, operator acknowledgement, runbook execution, recovery timestamps and post-incident evidence.
8. **Repeat and compare.** Repeat the same profiles after any tuning. Attach raw benchmark JSON, run metadata, environment inventory and a concise before/after analysis. Preserve exact commit/config SHA.

A production load test is not authorized or possible from the current connected account state: the owner DNS zone, named Tunnel, reachable host and owner-controlled credentials are not available in the verified inventory. No deployment or paid resource should be created to simulate those prerequisites.

## 6. Acceptance package contents (40/40 dossier)

The final Stage 1 dossier must contain:

- The 40-row acceptance matrix with criterion owner, status, evidence link, exact source/config SHA, test command, environment, timestamp and reviewer.
- Exact-head CI run links and terminal job/step outcomes.
- Backend/frontend test summaries, CodeQL, full-history secret audit, dependency audit and container scan reports.
- Redis TLS/ACL/AOF evidence from both CI and owner host.
- Firebase identity, entitlement and revocation E2E evidence from the real owner project.
- Public HTTPS/WSS handshake, Origin/authentication, browser and Android WebView lifecycle recordings/logs.
- SQLite persistent-volume, backup encryption, off-host copy, restore integrity and measured RPO/RTO evidence.
- Load/soak/burst benchmark reports with throughput, p50/p95/p99, CPU/memory/disk, contention, retention, quota and consumer-lag measurements.
- Logging, alert delivery, incident drill and recovery evidence.
- Explicit review that no row is accepted solely from documentation, a synthetic fixture, a local-only test or a preview build.
- A signed-off 40/40 assessment. Only after that assessment may Gate 10 be considered, and only after explicit owner authorization.

## 7. Execution ordering and critical path

Parallel work is appropriate for independent engineering streams, but production acceptance has a dependency chain:

- **Parallel repository work:** ticket/Origin/series binding review; Redis/SQLite contention profiling; outbox/retention edge tests; alert/logging test coverage; browser/WebView test harness preparation; CI and supply-chain evidence collation.
- **Owner-environment prerequisites:** owner DNS zone + named Cloudflare Tunnel + host; Firebase project credentials and test identities; Redis ACL/TLS credentials; backup destination and encryption-key custody; real browser/Android test device.
- **Sequential acceptance:** provision/configure owner host → public HTTPS/WSS → Firebase auth/entitlement E2E → Redis/SQLite persistence and restore → browser/Android lifecycle → load/retention/quota/alert/incident drills → 40/40 dossier review.

No Gate 10 validation, Stage 2 work, indicator feature development, merge, rebase, force-push, Vercel deployment, production activation of consumer ACK, paid service or Cloudflare resource creation is authorized by this report.

## 8. Project controls and status

- Stage 1: **30/40 provisional (75%) — unchanged**.
- Gate 10: **0/10 — closed pending Stage 1 100% and explicit authorization**.
- Stage 2–6: not started/authorized under the current stage controls.
- PR #13: OPEN, unmerged; branch comparison is diverged (280 commits ahead / 16 behind at this review). No integration operation performed.
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false` remains the safe default.
- Cloudflare is part of the WebSocket ingress plan; current account inventory does not yet provide a live zone/Tunnel.
- ZERO COST: no paid services, domain purchase, production deployment, Vercel deployment or Cloudflare resource creation.
- Dependency updates: Dependabot weekly reviewable PRs; not silent automatic production updates.
- Deadline: 24 December 2026. Twenty-five calendar days remain from 29 November. Completing all six stages by the target is high risk because Stage 1 still requires owner-side evidence and the later stages have not been authorized or executed. This report does not promise a delivery date that the current dependency state cannot substantiate.

## 9. References

- [Stage 1 acceptance matrix](STAGE_1_ACCEPTANCE_MATRIX.md)
- [Batch 124 exact-head CI, Cloudflare inventory and wiring review](WORK_CYCLE_2026-11-29_BATCH124_EXACT_HEAD_CI_CLOUDFLARE_AND_WIRING_AUDIT.md)
- [Automated Tests exact-head run](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949838)
- [CodeQL exact-head run](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949785)
- [Full Git History Secret Audit exact-head run](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949808)
- [OCI ARM64 exact-head run](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46235949890)
