# Batch 264 — Exact-Head Verification and WebSocket Server-Control Integration Audit

**Date:** 7 December 2026  
**Authoritative working branch for this batch:** `work/batch263-provider-stop-confirmation`  
**Exact tested HEAD:** `1993b4ad06412a3e39117515cab05b45fac87bbc`  
**PR:** #41 — open, draft, unmerged  
**Deadline:** 24 December 2026 — 17 calendar days remain by date difference  
**Scope:** exact-head verification, provider lifecycle regression, WebSocket Server ON/OFF integration topology, Cloudflare/runtime evidence, zero-cost boundary, Stage 1/Gate 10 status.

## 1. Executive status

- **GREEN — exact-head automated workflow:** run [#47852007097](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47852007097), terminal SUCCESS, 52/52 steps.
- **GREEN — backend regression suite:** 1,597 passed, 1 skipped, 6 warnings in 64.95 seconds.
- **GREEN — isolated Redis TLS integration:** the general pytest invocation skipped the TLS integration test because its fixture variables were not configured for that invocation. The dedicated ephemeral TLS step then executed `tests/test_shared_guard_tls_integration.py`: 1 passed in 0.08 seconds. Redis TLS-only transport, trusted CA, ACL, AOF data and ACL survival across a real container restart were exercised.
- **GREEN — frontend:** 35 test files, 356 tests passed; frontend build and bundle credential scans passed.
- **GREEN — Cloudflare local fixtures:** pinned local workerd tests, 28 Durable Object runtime tests, and isolated FastAPI ASGI/WebSocket text/binary/close contract tests passed. These are local/synthetic fixtures, not public production WSS.
- **GREEN — backend container smoke:** health, Redis ACL rejection, fail-closed outage behavior, recovery, non-root runtime, persistent-volume ownership, SQLite integrity/restart persistence and HTTP rate limiting passed.
- **GREEN — scoped container scan:** Trivy v0.76.2 reported zero findings for the scanned Alpine 3.24.4 OS packages and Python package metadata at HIGH/CRITICAL threshold. This is not a guarantee for unscanned targets, severities or future image revisions.
- **GREEN — backend dependency audit:** pip-audit reported no known vulnerabilities. Frontend npm audit reported zero vulnerabilities.
- **YELLOW — WebSocket Server ON/OFF integration:** implementation and exact-head CI exist on PR #20's separate branch, but are not integrated into the current PR #41/PR #37 integration line.
- **YELLOW — public WebSocket Production:** no accepted public WSS origin, real licensed provider frames, owner Firebase revocation E2E, target-host Redis durability/replay/ACK acceptance or Android device lifecycle proof.
- **YELLOW — account-wide zero-cost certification:** previous account evidence reports Cloudflare usage model `standard` while Billing Read is unavailable (403). Treat account cost state as potentially billable until independently reconciled. No deployment or billing mutation was made.

## 2. Exact-head CI evidence

Workflow run: [#47852007097](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47852007097)  
HEAD: `1993b4ad06412a3e39117515cab05b45fac87bbc`  
Final result: **52/52 steps completed successfully**.

The job included:
1. Gitleaks full reachable-ref/history scan and redacted metadata.
2. Frontend dependency installation/audit, unit tests, build and credential scans.
3. Cloudflare ingress contract, synthetic Worker and Durable Object runtime tests.
4. Local workerd FastAPI ASGI/WebSocket proof.
5. Isolated Redis TLS CA/hostname/ACL fixture.
6. Backend regression suite.
7. Synthetic SQLite outbox and metrics benchmarks.
8. Backend dependency audit.
9. Backend container build and shared-Redis/persistent-volume smoke test.
10. Trivy OS/library image scan and report export.
11. Final secret/dependency audit enforcement and cleanup.

The backend suite's one skipped test is not represented as a pass. Its dedicated Redis TLS fixture was run separately and passed. The benchmark data source is explicitly synthetic and must not be represented as real market data.

## 3. Server Master ON/OFF — branch and integration truth

### PR #20 feature branch

- PR #20: [owner-controlled WebSocket Server Master switch](https://github.com/deszztagd377-pixel/dezzta-chart/pull/20).
- Feature branch: `work/batch182-websocket-server-master-switch`.
- Exact tested head: `7cd1a9fa2b7c256c5d0fc222145fad20f75899b8`.
- Workflow [#47805576140](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47805576140): terminal SUCCESS, 53 steps, no non-success steps.
- The feature branch contains the owner API, Firebase owner UID check, shared Redis state, gateway admission/close control and provider watchdog path.
- PR #20 remains OPEN and DRAFT; it is not merged into the current PR #37/PR #41 line.

### Current PR #41 / PR #37 integration line

- PR #41 head: `1993b4ad06412a3e39117515cab05b45fac87bbc`; base: `work/batch257-pr18-pr20-exact-head-integration`.
- PR #41 is OPEN/DRAFT and unmerged.
- Source inspection of `backend/app/main.py` on the current PR #41 head found no import or wiring for `websocket_server_control`, no owner WebSocket Server routes and no server-control polling loop.
- The process-local `backend/app/websocket_server_control.py` implementation explicitly states it does not stop the ASGI process or upstream provider. It is not a substitute for the shared production master switch.
- PR #38 (owner settings UI), PR #39 (Cloudflare owner-control ingress) and PR #40 (owner UID config) remain separate open PRs based on the older Batch 134 branch. They have no recorded push workflow runs for their current heads in this audit.

**Acceptance decision:** the Server Master switch is not accepted as integrated into the current authoritative line. Keep it separate from the second-timeframe enable/allowlist controls. Both must default OFF/fail-closed, but they must have independent state, API semantics and tests.

## 4. Five parallel engineering lanes

| Lane | Work area | Current evidence | Status |
|---|---|---|---|
| 1 | Backend provider lifecycle and race safety | Exact-head backend tests and provider shutdown regression suite | GREEN for this commit |
| 2 | Shared WebSocket Server Master control | PR #20 feature branch CI green; integration branch wiring absent | YELLOW |
| 3 | Owner UI and ingress | PR #38 and PR #39 remain separate, unintegrated | YELLOW |
| 4 | Cloudflare runtime and production origin | Local ASGI/workerd proof green; public WSS and owner account route not accepted | YELLOW |
| 5 | Cost, quota, security and operations | CI image/dependency scans green; Cloudflare account-wide $0 state not verified | YELLOW |

## 5. Zero-cost and release safety

- No Workers Paid activation, paid service, paid provider, Vercel deployment, Cloudflare resource creation, billing mutation, APK release or Scanner Pair implementation was performed.
- Cloudflare's previously recorded `standard` usage-model result conflicts with the limited Free-plan selector evidence; Billing Read returned 403. This does not prove a charge exists, but it also does not prove account-wide $0. Do not deploy or create resources while this remains unresolved.
- The isolated CI benchmark and Worker fixtures use synthetic data only.
- Databento production credentials/live/historical access remain disabled by policy.
- WebSocket Production remains OFF; durable consumer ACK remains disabled pending target-host acceptance and separate activation approval.
- Second-based timeframes remain OFF by default with an empty allowlist.
- Existing alert-delivery worker remains disabled by default; no new alert feature is authorized.
- Final APK remains a Stage 6 deliverable only.

## 6. Stage and Gate ledger

| Stage / gate | Current status | Acceptance boundary |
|---|---|---|
| Stage 1 | **30/40 provisional (75%)** | No new points awarded by this batch |
| Gate 10 | **0/10 — locked** | Do not validate until WebSocket Production is accepted and Stage 1 evidence is complete |
| Stage 2 | **LOCKED** | Requires Stage 1 40/40 and owner authorization |
| Stage 3 | **LOCKED** | Must follow approved stage order |
| Stage 4 | **LOCKED** | Indicator development remains parked |
| Stage 5 | **LOCKED** | Android integrated APK work remains gated |
| Stage 6 | **LOCKED** | Final APK release only here |

## 7. Production WebSocket acceptance still required

1. Reconcile PR #20, #38, #39 and #40 with the current PR #37/#41 integration base without overwriting newer provider lifecycle, ticket, Origin, lease or second-timeframe protections.
2. Wire owner-only Server ON/OFF to shared Redis state, deny new admissions while OFF, close existing sockets across instances, and confirm upstream provider stop before reporting OFF.
3. Verify Cloudflare public HTTPS/WSS origin, TLS chain/hostname and HTTP 101 from an external client without creating paid resources.
4. Verify Firebase project, token expiry/revocation, entitlement denial, owner identity and single-use ticket semantics in the owner-controlled runtime.
5. Verify Redis TLS/ACL/persistence/replay/ACK and restart/outage recovery on the intended target runtime.
6. Verify real provider bidirectional market-data frames from a permitted zero-cost source; synthetic fixtures do not satisfy this condition.
7. Verify browser and Android WebView foreground/background, network handover, reconnect, cursor continuity and bounded retry on a physical device.
8. Run bounded quota/load/soak and rollback/recovery tests with measured limits and stop conditions.
9. Close WebSocket Production only after all required evidence is bound to one exact release SHA.
10. Only then validate Gate 10 and proceed to Stage 1 40/40 and the gated stages.

## 8. Top five premortem risks

| Risk | Root cause / early signal | Prevention | Fallback |
|---|---|---|---|
| Server switch appears ON/OFF but only one process observes it | Process-local state or absent polling; instance state diverges | Shared Redis atomic revision, multi-instance test and fail-closed outage behavior | Keep gateway OFF and provider disconnected |
| Provider restart overlaps an unconfirmed stop | SDK start/stop cancellation race; retained source handle | Serialized start/stop and stop acknowledgement before restart | Remain degraded; retry stop, do not start new source |
| Public WSS is mistaken for production market data | Local echo or synthetic Worker proof is treated as a live feed | Require external WSS 101 plus genuine provider frames and source provenance | Keep Production OFF; no fabricated feed |
| Free-tier assumptions create unexpected charges | `standard` usage model / Billing Read 403; quota uncertainty | No deploy/resource creation; read-only account/quota reconciliation before use | Use local-only tests and postpone hosting |
| Android session silently loses continuity | Background suspension, network handover or process recreation | Physical-device lifecycle E2E, bounded reconnect and replay cursor checks | Keep release gated; use explicit reconnect/resnapshot |

## 9. Next execution order

- First: build a dedicated integration branch that reconciles the server master switch and its owner UI/ingress/identity dependencies with the exact PR #37/#41 baseline. No merge to `main`.
- Second: run exact-head CI and inspect each test's purpose, including multi-process OFF propagation and provider stop acknowledgement.
- Third: complete public origin and target-runtime acceptance only after zero-cost/account eligibility is established.
- Fourth: verify real provider source rights, frames, quota and disconnect behavior.
- Fifth: complete Android lifecycle and production soak/recovery evidence.
- Sixth: close WebSocket Production, then Gate 10, Stage 1 40/40, and Stages 2–6 in order.

**No production readiness claim is made by this report.** It records verified source/CI evidence and keeps owner-environment acceptance separate.
