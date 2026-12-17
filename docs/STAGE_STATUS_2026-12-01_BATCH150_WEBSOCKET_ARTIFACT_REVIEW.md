# DEZZTA CHART — Stage Status Batch 150: WebSocket CI completion and artifact-level review

**Cut-off:** 1 December 2026, 13:10 UTC  
**Target date:** 24 December 2026 — 23 calendar days remain  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
**Audited HEAD:** `6dfd4b66e718b649be42db2807578f892f6bb69f`  
**Exact-head CI:** [#46652388662](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46652388662) — terminal SUCCESS

---

## 1. Executive result

The Batch149 documentation commit has now passed its own full CI run. The run completed with **45/45 steps successful**, including backend tests, a Redis TLS fixture, backend container build, persistent-volume/shared-Redis smoke test, container scan and artifact upload.

The container vulnerability report was downloaded and inspected, not merely inferred from the CI badge:
- Trivy report schema v2, image `dezzta-chart-backend:ci`.
- Alpine 3.24.4 image, Python 3.12.16.
- OS package result: 0 reported vulnerabilities.
- Python package result: 0 reported vulnerabilities.
- Both result classes: 0 reported misconfigurations and 0 reported secrets.
- Scanned image size: 582,229,504 bytes (~555.4 MiB).

This is evidence for this exact CI image and scanner database snapshot only. It is not a guarantee of no future vulnerabilities or a scan of a production deployment.

## 2. Exact-head CI result

Run: [#46652388662](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46652388662)

- Workflow: `DEZZTA CHART - Automated Tests`
- Job: `Test and Build`
- Commit: `6dfd4b66e718b649be42db2807578f892f6bb69f`
- Terminal status: completed / success
- Completed: 1 December 2026, 13:09:04 UTC
- Steps: 45/45 successful; no step recorded as failure or cancelled.

Purpose-level interpretation:
| Step group | Result | Evidence boundary |
|---|---|---|
| Secret scanning and frontend dependency audit | 🟢 | Reachable Git history and configured frontend dependency scope |
| Cloudflare ingress contract | 🟢 | Route allowlist, origin and header rules, credential rejection, fail-closed contract |
| Synthetic Worker and workerd | 🟢 | Local isolated runtime, service-bound test origin, bidirectional test frames |
| Durable Object behavior | 🟢 | Local simulation of hibernation, alarms and per-series isolation; no account namespace provisioned |
| Frontend tests/build and secret scans | 🟢 | CI Node environment and generated bundle |
| Android release tooling | 🟢 | Read-only preflight and immutable preview-publisher tests; no APK final release |
| FastAPI WebSocket POC and backend tests | 🟢 | CI test environment; not a public production origin |
| Redis TLS fixture | 🟢 | Isolated Redis TLS CA/hostname validation |
| SQLite outbox and metrics benchmarks | 🟢 | Synthetic local measurements only |
| Backend container build and smoke | 🟢 | CI image, shared Redis guard and persistent-volume smoke test |
| Trivy image report | 🟢 | Exact CI image scan; zero findings in reported OS/Python vulnerability classes |

## 3. Artifact-level review

Artifacts from this exact run:
- ACK benchmark: [artifact 15492090047](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46652388662)
- SQLite outbox benchmark: [artifact 15491655524](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46652388662)
- Metrics collector benchmark: [artifact 15491715519](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46652388662)
- Container vulnerability report: [artifact 15491601045](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46652388662)

### 3.1 ACK + Redis lease benchmark

The artifact records:
- 1,000 synthetic ACKs across 4 consumers.
- 1,000 confirmed lease renewals.
- 4 verified receipts and 4 fencing rows.
- SQLite integrity: `ok`.
- Redis transport: `rediss`; CA validation required.
- Throughput: 792.282 ACK/s.
- Commit + lease-renewal latency: mean 4.463 ms, p50 2.766 ms, p95 10.495 ms, p99 35.672 ms, max 232.071 ms.

Interpretation: the isolated receipt/lease transaction path completed under the benchmark harness. These are not real market-data messages, not a public WebSocket session and not a production SLO. Production acceptance still requires real host Redis TLS/ACL, persistent receipt recovery, lease takeover/fencing, restart and replay tests.

### 3.2 SQLite outbox benchmark

The artifact records:
- 1,000 synthetic bars inserted and replayed.
- Two concurrent replay readers.
- Persist latency: mean 2.937 ms, p50 2.803 ms, p95 4.037 ms, p99 5.926 ms.
- Concurrent replay page latency: mean 0.686 ms, p95 1.658 ms, p99 1.882 ms.

Interpretation: useful local microbenchmark only. It explicitly does not model provider latency, WebSocket reconnect storms, multiple hosts or production SLOs.

### 3.3 Metrics collector contention finding

The benchmark exercised 899 declared logical series (762 request, 127 latency, 10 WebSocket series).

The 16-worker synthetic case recorded:
- 512 flushes.
- 143 retries.
- Mean flush latency 152.205 ms; p95 552.157 ms; p99 1,388.825 ms; max 4,307.626 ms.
- Mean writer-lock wait 122.838 ms; p95 534.869 ms; p99 835.432 ms.
- SQLite integrity: `ok`.

The 4-worker case recorded 128 flushes and 3 retries. The 1-worker case recorded 32 flushes and no retries.

Engineering interpretation: the collector preserves integrity in this local test, but write contention rises materially at 16 concurrent workers. Do not extrapolate this result to the WebSocket market-data hot path. Keep metrics writes batched, bounded and off the socket send loop; do not increase collector worker count without a new measured concurrency budget. A persistent-volume, multi-host and production cadence benchmark is still required.

### 3.4 Container image security report

The downloaded Trivy JSON was inspected directly:
- OS package findings: 0 vulnerabilities.
- Python package findings: 0 vulnerabilities.
- Misconfigurations: 0 in both result classes.
- Secrets: 0 in both result classes.
- Image digest: `sha256:e4bdf4eb8c312ff51809e1d15a4e224eb3ac9085c913b511edd9e6ca9da17ae0`.

The image is approximately 555.4 MiB. That is not a production security issue by itself, but it is a future optimization candidate for download time, storage and release footprint. Do not shrink it by removing required runtime libraries or weakening cryptographic verification.

## 4. Six independent engineering tracks

1. **CI and supply-chain:** exact commit passed full pipeline and security scans.
2. **Cloudflare ingress:** route and proxy contract tests passed; account inventory still shows production ingress not deployed and no Durable Object namespace.
3. **FastAPI and identity:** backend tests passed; real Firebase token revocation and entitlement through public ingress remain unproven.
4. **ACK/replay/Redis:** synthetic ACK, lease and outbox measurements collected; production Redis and recovery proof remain outstanding.
5. **Runtime/container:** backend image built and smoke-tested with shared Redis guard and persistent volume in CI; no owner-controlled persistent production host is established by this run.
6. **Android/client and release:** frontend and release-tooling CI passed; physical Android WSS lifecycle, mobile-network handover and final APK acceptance remain Stage 6 work.

## 5. Production WebSocket acceptance boundary

The following are still required before production WSS can be marked accepted:
1. Owner-controlled, reachable HTTPS FastAPI origin.
2. Verified `PRODUCTION_ORIGIN_URL` secret for the production ingress Worker.
3. Production ingress Worker deployment on Cloudflare.
4. Durable Object namespace only if the selected runtime design requires it.
5. Real Firebase token, revocation and entitlement E2E through public ingress.
6. Production Redis TLS/ACL, persistent receipt and restart/replay recovery proof.
7. Public WSS handshake, heartbeat, backpressure, reconnect, replay and close-handshake tests.
8. Physical Android app lifecycle and network handover acceptance.
9. Measured load, free-tier quota headroom, monitoring and backup/restore procedure.

A successful local Worker handshake and a successful CI container smoke test do not provide these production conditions. Do not deploy the proxy before the actual origin is available and verified. No Cloudflare production deployment, Vercel deployment or paid resource was used in this batch.

## 6. Stage and gate accounting

| Area | Status | Exact evidence |
|---|---|---|
| Exact-head CI #46652388662 | 🟢 | 45/45 steps, terminal SUCCESS |
| Backend tests and Redis TLS fixture | 🟢 | Exact-head CI steps passed |
| Container build and smoke test | 🟢 | Exact-head CI steps passed |
| Trivy report inspection | 🟢 | Downloaded report: 0 reported OS/Python vulnerabilities |
| ACK/outbox local benchmarks | 🟢 | Artifacts inspected; synthetic-only |
| Metrics collector at 16 workers | 🟢🟡 | Integrity retained, contention elevated; tuning and production topology not accepted |
| Public production WSS | 🟢🟡 | Origin, deployment and real owner-environment E2E absent |
| Stage 1 | 🟢🟡 | 30/40 provisional; 10 owner-evidence criteria open |
| Gate 10 | 🔵 Locked | 0/10 formally validated |
| Stages 2–6 | 🔵 Locked | Stage sequence remains gated |
| Final APK | 🔵 Stage 6 only | No final release claim |

Stage 1 criteria still open: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**. This CI run and its documentation do not award those owner-evidence points.

## 7. Governance

- PR #18 remains OPEN and unmerged.
- App repository `main` remains untouched.
- No Vercel deployment was initiated.
- No Cloudflare production Worker or Durable Object namespace was created.
- The 10-minute interval plan remains cancelled.
- No indicator development or Scanner Pair implementation was started.
- Final APK release remains reserved for Stage 6.
- ZERO COST remains mandatory.

## 8. Deadline

From 1 December to 24 December 2026: **23 calendar days**.

The target remains high-risk because public origin, production identity/data infrastructure, physical Android acceptance and all remaining stages are dependent work. Parallel CI and repository engineering cannot substitute for those owner-environment acceptance tests.

**Batch 150 outcome:** full exact-head CI and container scan are green, and the benchmark artifacts have been reviewed. A measurable SQLite metrics contention limit is now documented. Public production WSS remains green-near-yellow pending the actual origin and owner-environment acceptance; Stage 1 remains 30/40 and Gate 10 remains locked.
