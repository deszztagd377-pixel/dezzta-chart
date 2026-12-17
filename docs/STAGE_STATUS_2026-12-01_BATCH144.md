# DEZZTA CHART — Stage Status Batch 144: Exact-Head CI, Readiness Endpoint, Security and WebSocket Evidence

**Cut-off:** 1 December 2026 (UTC)  
**Delivery target:** 24 December 2026  
**Remaining time by date difference:** 23 calendar days  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**Exact tested source HEAD:** `6e2c181593f969dcda7bc1dc26161fe7bf20c8e3`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
**Workflow:** [DEZZTA CHART - Automated Tests #46615941679](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46615941679)  
**Workflow result:** SUCCESS — 45/45 steps completed successfully  
**Workflow started:** 1 Dec 2026 09:23:18 UTC  
**Workflow completed:** 1 Dec 2026 09:28:17 UTC

---

## 1. Executive summary

This batch adds and validates a distinct backend readiness contract, then closes the exact-head CI run for the resulting source commit.

The main implementation change is `GET /ready`. `GET /health` remains a process-liveness endpoint. `/ready` now reports whether the configured market-data runtime is actually ready:
- **gateway role:** readiness follows the replica worker state;
- **source role:** readiness requires both a running publisher and a connected provider;
- **local/unconfigured role:** returns HTTP 503 and an explicit non-secret reason.

The gateway-specific test now proves that the gateway can be ready while its local provider object is disconnected, because the gateway receives its market-data stream through the replica consumer. This prevents a false readiness result based on an unrelated provider object.

**Important boundary:** the successful workflow validates repository code, local/synthetic runtime contracts, test fixtures, container smoke tests and security checks. It does not prove that a public production WSS endpoint exists or that a live provider is connected. The production WebSocket acceptance boundary therefore remains open.

## 2. Exact commit and workflow evidence

| Item | Verified result |
|---|---|
| Branch HEAD | `6e2c181593f969dcda7bc1dc26161fe7bf20c8e3` |
| Workflow run | [#46615941679](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46615941679) |
| Workflow terminal result | 🟢 SUCCESS |
| Job steps | 🟢 45/45 completed; all 45 concluded success |
| Workflow duration | Approximately 4 minutes 59 seconds |
| Backend test suite | 🟢 1,531 passed, 1 skipped, 6 warnings; 66.13 seconds |
| Dedicated Redis TLS integration | 🟢 1 passed in 0.08 seconds in its dedicated fixture step |
| Frontend suite | 🟢 345 tests passed across 35 test files |
| Durable Object local runtime | 🟢 27 tests passed |
| Frontend dependency audit | 🟢 npm audit reported 0 vulnerabilities |
| Backend dependency audit | 🟢 pip-audit reported no known vulnerabilities |
| Gitleaks history scan | 🟢 3,300 commits / approximately 11.99 MB scanned; no leaks found |
| Trivy backend image scan | 🟢 All displayed Alpine/Python package targets reported 0 vulnerabilities at the configured HIGH/CRITICAL scan threshold |
| Container smoke | 🟢 Health, Redis ACL/AOF persistence across restart, fail-closed outage response, reconnection, non-root execution, volume ownership, SQLite integrity/restart persistence and HTTP rate-limit rejection passed |

### Backend suite skip and warning accounting

The general backend suite reported one skip for `tests/test_shared_guard_tls_integration.py` because the isolated Redis TLS fixture is not configured inside that general-suite invocation. The workflow separately starts the dedicated TLS fixture and runs the integration test; that dedicated invocation reported **1 passed**. Therefore the test was not treated as unexecuted.

The six backend warnings are deprecation warnings associated with the installed `websockets` legacy API and Uvicorn's legacy WebSocket implementation. They did not prevent the suite from completing. They remain a maintenance item for a future controlled dependency/runtime migration; no dependency upgrade is included in this batch.

## 3. Five distinct workstreams completed or reconciled

### Workstream A — Backend readiness and runtime truth

**Delivered**
- Added `GET /ready` without changing the purpose of `GET /health`.
- Source runtime is ready only when publisher state is `running` and provider status reports `connected=true`.
- Gateway runtime is ready only when the replica worker reports `running`.
- Unconfigured local runtime reports `not_ready`, HTTP 503 and reason `production_market_data_runtime_not_configured`.
- Response contains role/state/readiness/reason only; no connection strings, tokens, account IDs, credentials or provider payloads.
- Response includes no-store and security headers.

**Evidence**
- Gateway test verifies HTTP 200 and the expected readiness JSON after the replica worker reaches `running`, while the local provider remains disconnected.
- The exact source commit containing this change passed the complete 45-step workflow.

**Status:** 🟢 repository implementation and exact-head automated test verified. This endpoint is not proof that a production provider or public WebSocket is online.

### Workstream B — Cloudflare ingress and WebSocket transport

**CI evidence**
- Production-ingress Worker proxy contract test: success.
- Isolated synthetic Cloudflare Worker proof: success.
- Production Tunnel ingress Compose validation: success.
- Pinned local workerd runtime test: success.
- Durable Object hibernation, alarms and per-series isolation: 27/27 tests passed.
- FastAPI isolated WebSocket POC workflow step: success.

**Production evidence boundary**
The connected Cloudflare account inventory from the preceding read-only audit reported:
- 2 Worker scripts;
- 0 application Durable Object namespaces;
- 0 named Tunnels;
- 0 DNS zones.

The two Worker scripts are the runner dispatch relay and synthetic WebSocket lifetime probe. Neither is the chart's production market-data ingress. The production-ingress Worker remains an origin-proxy candidate and requires a valid owner-controlled origin.

**Status:** 🟢 local contract and synthetic proof tests; 🟢🟡 production architecture/source prepared but live public WSS acceptance remains open. No Worker, DO namespace, Tunnel, DNS zone or route was created in this batch.

### Workstream C — Backend WebSocket protocol, replay, ACK and Redis

**CI evidence**
- Full backend suite: 1,531 passed, 1 skipped, 6 warnings.
- Dedicated Redis TLS CA/hostname/ACL integration fixture: 1 passed.
- Synthetic bounded SQLite outbox benchmark: completed and artifact uploaded.
- Same-host SQLite metrics collector benchmark: completed and artifact uploaded.
- Synthetic WebSocket ACK benchmark: artifact uploaded.
- Backend container built and smoke-tested with shared Redis guard and persistent volume.
- Redis ACL authentication and AOF data persisted across the smoke-test container restart.
- API fail-closed outage behavior and backend reconnection passed.

**Interpretation**
These tests provide strong repository-level evidence for protocol and persistence components under controlled CI fixtures. They do not prove the owner's eventual host, credentials, retention policy, real production traffic, or cross-service recovery in the target environment.

**Status:** 🟢 CI/fixture evidence; 🟢🟡 owner-host and end-to-end production acceptance remain open. Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until target-environment acceptance.

### Workstream D — Frontend, credentials and Android tooling

**CI evidence**
- Frontend suite: 345/345 tests passed across 35 test files.
- Frontend build passed.
- Source credential scan passed.
- Built frontend bundle credential scan passed.
- Frontend bundle secret-scanner tests passed.
- Read-only Android host preflight test passed.
- Immutable Android preview-release publisher test passed.

**Boundary**
These checks validate frontend source/build and Android release tooling. They are not a physical Android-device WSS lifecycle test and do not constitute a final APK build, installation or release. The user's Android-only constraint remains part of release planning; no PC/laptop action was required for this repository work.

**Status:** 🟢 source/build/test/tooling evidence; 🟢🟡 physical-device and final APK acceptance are reserved for the appropriate later stage.

### Workstream E — Security, supply chain and container operations

**CI evidence**
- Gitleaks 8.30.1 scanned all reachable Git refs/history: 3,300 commits, approximately 11.99 MB; no leaks found.
- npm audit: 0 vulnerabilities.
- pip-audit: no known vulnerabilities found.
- Trivy scanned the built backend image at HIGH/CRITICAL severity; every displayed Alpine/Python target row reported 0 vulnerabilities.
- Backend image build passed.
- Container smoke checks covered service health, persistent Redis ACL/AOF, outage fail-closed behavior, reconnection, non-root identity, mounted-volume ownership, SQLite integrity/restart persistence and HTTP rate limiting.

**Boundary**
A clean scan is scoped to the exact image/dependency snapshot and scanner database at scan time. It is not a lifetime security guarantee or proof that every runtime environment is secure.

**Status:** 🟢 exact-run checks verified.

## 4. Artifact evidence retained by the workflow

The completed run uploaded these artifacts:

| Artifact | Purpose | Status |
|---|---|---|
| `synthetic-websocket-ack-benchmark` | Synthetic ACK throughput/latency evidence | 🟢 uploaded |
| `synthetic-outbox-benchmark` | Synthetic SQLite outbox persistence/replay evidence | 🟢 uploaded |
| `synthetic-metrics-collector-benchmark` | Synthetic metrics collector contention/latency evidence | 🟢 uploaded |
| `container-vulnerability-reports` | Trivy image scan reports | 🟢 uploaded |

These artifacts are synthetic/CI evidence. No benchmark result is presented as measured production capacity. The benchmark report files should be read before using their numeric values for capacity planning.

## 5. Stage and gate roll-up — no score inflation

This batch does not award Stage 1 points merely because CI is green. The prior owner-evidence ledger remains authoritative.

| Stage / gate | Status | Current accounting | Decision |
|---|---|---:|---|
| Stage 1 — Foundation, security, data integrity | 🟢🟡 | **30/40 provisional (75%)** | Continue closing the ten owner-evidence criteria |
| Gate 10 | 🔵 gated | **0/10 validated** | Do not validate before Stage 1 40/40 and explicit owner authorization |
| Stage 2 — Market data infrastructure | 🔵 gated | Not started/authorized | Wait for Stage 1 and Gate 10 sequence |
| Stage 3 — Chart engine/timeframes | 🔵 gated | Not started/authorized | Wait for Stage 2 |
| Stage 4 — Indicators/analytics | 🔵 gated | Not started/authorized | No indicator feature development before its stage |
| Stage 5 — Professional UI/tools | 🔵 gated | Not started/authorized | Wait for preceding stages |
| Stage 6 — Hardening/validation/release | 🔵 gated | Not started/authorized | Final APK only here |

The ten remaining Stage 1 owner-evidence criteria are **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**. Their closure requires the evidence defined in the Stage 1 acceptance matrix and owner-controlled environment; CI-only substitutions do not count.

The POC's current automated scope is accepted as a successful **synthetic/local proof**. It must not be described as a production market-data WebSocket or a completed production acceptance.

## 5A. Official closure — synthetic Cloudflare WSS lifetime POC

**Decision: CLOSED / ACCEPTED for the defined synthetic lifetime-probe scope.**

Owner-submitted test evidence (30 November 2026):
- Same WebSocket connection remained open for **270,167 ms** (270.167 seconds).
- **28 pong** responses were received; ping sequence reached 28.
- The connection ended with a normal close.
- The configured heartbeat interval was 10 seconds.
- The probe was explicitly **synthetic-only**.

The owner test exceeds the 270,000 ms acceptance threshold by 167 ms. This exact lifetime test is accepted as passed; it must not be reopened or requested again absent a specific evidence-integrity concern.

Supporting repository evidence on the tested source head:
- Isolated synthetic Cloudflare Worker proof test passed.
- Pinned local workerd runtime test passed.
- Durable Object hibernation, alarms and per-series isolation tests passed (27/27).
- FastAPI isolated WebSocket POC workflow step passed.
- Production-ingress Worker proxy contract test passed.

**Closure boundary:** this closes the synthetic Cloudflare WSS lifetime POC and its local/synthetic transport proof scope. It does not certify public production ingress, real Firebase identity/revocation, owner-host Redis, production ACK/replay recovery, physical Android lifecycle, or a live market-data feed. Those are application production-integration acceptance items, not reasons to repeat or keep open the 270-second lifetime POC.

**No score inflation:** this closure does not change Stage 1's 30/40 provisional accounting or Gate 10's 0/10 status. No deployment, Cloudflare resource creation, paid service, or PR merge is implied.

## 6. Five independent remaining production acceptance lanes

These lanes can be prepared in parallel, but their external acceptance evidence cannot be fabricated or replaced by a green CI badge.

1. **Cloudflare ingress lane:** select an owner-approved zero-cost topology; establish a real reachable WSS hostname/origin; prove edge-to-origin handshake and disconnect/reconnect behavior.
2. **Identity and entitlement lane:** run real Firebase signed-token, issuer/audience, expiry, revocation, user entitlement grant/revoke and canonical instrument binding E2E.
3. **Durability lane:** provide owner-controlled Redis TLS/ACL/persistence and prove shared single-use ticket, lease, receipt, sequence, replay and restart recovery.
4. **Client lane:** run browser and physical Android WebView foreground/background, process recreation, Wi-Fi/mobile handover, ticket renewal and replay/resume tests.
5. **Operations and quota lane:** measure actual free-tier request/message/CPU/GB-s/storage/write budgets, retention, backup/restore, alert delivery, incident and rollback procedures.

No production data should be enabled until these acceptance checks and the Stage 6 release gate are satisfied.

## 7. Deadline arithmetic and delivery realism

Date difference from 1 December to 24 December 2026 is **23 calendar days**. The target applies to the full six-stage project and APK, not merely Stage 1.

The remaining schedule is highly constrained because Stage 1 still has ten owner-evidence criteria and Gate 10 has not been validated. Parallel repository work can reduce engineering wait time, but cannot eliminate owner-side prerequisites such as a real Firebase project, reachable free-tier hosting/origin, legal data-source access, persistent storage and physical Android acceptance.

A realistic critical path is:
- close Stage 1 owner evidence;
- obtain explicit authorization and validate Gate 10;
- execute Stages 2–5 in order while parallelizing only independent test/design/review work;
- complete Stage 6 build, signing, installation, device QA and immutable APK verification by the target date.

The 24 December target is a schedule objective, not a guarantee. If required owner-side free resources or data rights are unavailable, the zero-cost rule takes priority over silently introducing paid infrastructure or claiming production acceptance.

## 8. Zero-cost, release and repository governance

- No paid service, provider, domain purchase, paid runner or paid monitoring was introduced.
- No Vercel deployment was performed for this batch.
- No Cloudflare production resource was created or changed.
- No live provider ingestion was enabled.
- No final APK was built or released.
- No indicator feature or Scanner Pair implementation was started.
- The 10-minute interval automation remains cancelled; no background execution is claimed.
- Application repository `main` was not modified.
- PR #18 remains OPEN and unmerged; no merge was performed.
- This document is a stage-status record only; it does not change acceptance scores.

## 9. Primary evidence links

- Exact workflow: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46615941679
- PR #18 (open/unmerged): https://github.com/deszztagd377-pixel/dezzta-chart/pull/18
- Stage 1 acceptance matrix: https://github.com/deszztagd377-pixel/dezzta-chart/blob/work/batch134-websocket-evidence-reconciliation/docs/STAGE_1_ACCEPTANCE_MATRIX.md
- Previous Cloudflare inventory/status: https://github.com/deszztagd377-pixel/dezzta-chart/blob/work/batch134-websocket-evidence-reconciliation/docs/STAGE_STATUS_2026-12-01_BATCH140.md

---

**Status semantics:** 🟢 = exact stated repository test/readback verified; 🟢🟡 = meaningful implementation/test evidence exists but the production or owner acceptance boundary remains open; 🔵 = gated or intentionally not started. A green CI result never implies that production WSS is live.
