# Stage Status — Batch 153: Exact-Head Cloudflare Runtime and CI Reconciliation

**Date:** 2 December 2026  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**Exact source HEAD:** `9d18e636817ac84c15160efb4ea358b5234b99e5`  
**Pull request:** [#18 — OPEN, not merged](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18)  
**Exact-HEAD CI:** [Automated Tests #46824876605](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46824876605)

## 1. Executive result

**Exact-HEAD Automated Tests: 🟢 SUCCESS — 45/45 steps terminal-success.**

The run completed at 2026-12-02 06:32:58 UTC. No job or step remains running. This is a verified CI result for commit `9d18e636`; it is not a claim that public production WebSocket, the production origin, or Android device E2E has been accepted.

## 2. Parallel evidence lanes

| Lane | Scope | Result |
|---|---|---|
| A — Cloudflare ingress contract | Route/method policy, WebSocket upgrade, authorization forwarding, spoofed-header stripping, upstream-unavailable behavior | 🟢 Verified by CI |
| B — Cloudflare runtime | Pinned Miniflare/workerd HTTP + WebSocket handshake, bidirectional frames, upstream close-code/reason propagation | 🟢 Verified in local runtime harness; 🟢🟡 production transport still unverified |
| C — Durable Objects | SQLite-backed runtime tests, hibernation, alarms, per-series isolation, storage and fan-out | 🟢 27/27 Vitest tests |
| D — Frontend / Android packaging | 347 frontend tests, Vite production build, secret scans, read-only Android host preflight, immutable preview-publisher tests | 🟢 Verified by CI |
| E — Backend / persistence / recovery | FastAPI WebSocket POC, Redis TLS CA/hostname fixture, backend suite, SQLite backup/restore tests, bounded benchmarks, container smoke | 🟢 Verified by CI fixtures |
| F — Supply-chain / image security | Dependency audits, Gitleaks history scan, container scan for HIGH/CRITICAL findings and secrets | 🟢 CI steps successful; Trivy report inspected |

## 3. Exact test evidence and purpose

### 3.1 Cloudflare production-ingress contract

- Worker contract suite: **8/8 passed**.
- Production-ingress manifest checks: **3/3 passed**.
- Existing synthetic Worker proof suite: **38/38 passed**.
- Miniflare/workerd runtime suite: **6/6 passed**.

The six runtime tests cover:
1. HTTP health forwarding through workerd.
2. Ticket authorization and payload forwarding while removing spoofed proxy headers.
3. Fail-closed response when the upstream origin is unavailable.
4. Route and WebSocket-upgrade policy inside workerd.
5. A real workerd WebSocket handshake plus bidirectional frames through a local service-bound fixture.
6. Synthetic Worker WebSocket, Durable Object storage and fan-out behavior.

**Close-frame detail:** the fixture sends close code `1012` with reason `origin restart`. The test verifies that code and reason reach the downstream client. Miniflare reports `wasClean=false` for this upstream-initiated service-bound close; the test now asserts that observed runtime behavior instead of incorrectly requiring `true`. This proves close-code/reason propagation in the local harness. It does **not** prove a clean public-device close handshake or production-origin restart behavior.

### 3.2 Durable Object runtime

- `cloudflare/proof/worker.durable-object.runtime.mjs`: **27/27 passed**.
- The CI job exercised the repository's configured Vitest/Cloudflare runtime, including the existing hibernation, alarm and per-series isolation contracts.
- These tests cover the Durable Object's tested downstream/runtime behavior. They do not validate a permanently connected upstream provider WebSocket.

This remains test-runtime evidence. It does not mean a Durable Object namespace has been deployed in the user's Cloudflare account. Per the Batch 152 lifecycle review, Durable Object outbound WebSockets do not hibernate; a permanently connected provider socket must not be placed inside a Durable Object as an assumed 24/7 zero-cost design.

### 3.3 Frontend and Android checks

- Frontend unit tests: **35 files, 347 tests passed**.
- Vite build: **1,532 modules transformed; build completed**.
- Frontend source secret scan: **90 files checked**.
- Frontend bundle-secret scanner tests: **5/5 passed**.
- Android host preflight test: **1/1 passed**; this is a read-only host check, not a test on the owner's phone.
- Immutable preview APK publisher contract tests completed successfully. No APK was published in this run.

Existing indicator calculation tests ran as part of the frontend suite; no indicator feature or indicator UI was developed in this batch.

### 3.4 Backend, Redis, SQLite and container

- Isolated FastAPI WebSocket POC tests completed successfully; that POC remains explicitly synthetic-only.
- Redis TLS fixture step: **SUCCESS**, including CA and hostname enforcement checks.
- Backend suite: **1,535 passed, 1 skipped, 6 warnings** in 66.11 seconds. The one general-suite skip is the Redis TLS integration test because its fixture variables are scoped to the separate Redis TLS CI step; the separate fixture step itself completed successfully.
- Bounded synthetic SQLite outbox benchmark completed and uploaded its report.
- Same-host SQLite metrics-collector benchmark completed and uploaded its report.
- Backend dependency audit completed successfully.
- Backend container image built successfully.
- Container smoke checks verified backend health, Redis ACL/AOF persistence across container restart, fail-closed outage response, backend reconnection, non-root runtime, mounted-volume ownership, SQLite integrity/restart persistence and HTTP rate-limit rejection.

### 3.5 Security and dependency evidence

- Gitleaks history scan completed successfully.
- Frontend dependency audit and backend dependency audit completed successfully.
- Temporary Miniflare and Cloudflare Vitest dependency audit reports each recorded **0 total / 0 HIGH / 0 CRITICAL** findings.
- Trivy 0.76.2 scanned the CI backend image `dezzta-chart-backend:ci` (Alpine 3.24.4 and Python package inventory) at HIGH/CRITICAL severity. The downloaded JSON report contains **0 HIGH/CRITICAL vulnerabilities and 0 secret findings** in the scanned targets.
- Trivy report artifact: [container-vulnerability-reports](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46824876605/artifacts/15576433786).

The Trivy result is scoped to the CI backend container image and the configured severity filter. It is not a whole-repository or live-account security certification.

## 4. Cloudflare account inventory — read-only

A fresh read-only account inventory during this work returned:
- Existing Worker scripts: `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`.
- Durable Object namespaces: **0**.
- No application production-ingress Worker or production Durable Object namespace was found in this inventory.

No Cloudflare resource was created, changed, or deployed. The application ingress code and local workerd fixture are not the same thing as a deployed public WSS endpoint.

**Billing gate remains 🟢🟡 UNVERIFIED.** The prior account dashboard indicated Workers Free active, while the API-side usage-model information reported `standard` and billing-read scopes were unavailable. Do not infer lifetime zero-cost eligibility from the CI result or from a single dashboard label. No plan, usage model, payment method or subscription was changed.

## 5. Stage and gate ledger

| Area | Status | Evidence / boundary |
|---|---|---|
| Stage 1 | **30/40 provisional (75%) — 🟢🟡** | CI evidence improved; 10 owner-environment acceptance items remain open. No automatic score increase from this CI run. |
| WebSocket ingress CI sub-scope | **6/6 runtime tests — 🟢** | Local workerd/Miniflare test harness only. |
| Complete production WebSocket | **🟢🟡 OPEN** | Durable event/replay/ACK/recovery, lawful live provider, deployed origin, public TLS/WSS and browser/Android E2E are not all accepted. |
| Gate 10 | **0/10 formally closed — 🔵 LOCKED** | Remains closed until Stage 1 reaches 40/40 and production WebSocket evidence is accepted. |
| Stage 2 | **🔵 LOCKED** | Requires Stage 1 40/40 and explicit owner authorization. |
| Stages 3–6 | **🔵 LOCKED** | Must follow their approved stage gates. |
| Final APK | **🔵 DEFERRED** | Final release APK belongs to Stage 6 only. |

### Stage 1's 10 outstanding owner-environment criteria

1. Secret injection and rotation acceptance.
2. Firebase authentication, revocation and entitlement E2E.
3. Redis TLS/ACL/persistence/recovery on the actual owner environment.
4. Database restore and integrity acceptance on the actual owner environment.
5. Encrypted off-host backup and restore evidence.
6. Persistent volume and restart acceptance.
7. HTTPS origin availability and ownership.
8. Public WSS browser and Android E2E.
9. Monitoring, retention and alert delivery.
10. Incident and recovery drill.

CI fixtures can prepare and test these controls, but they cannot substitute for owner-environment evidence.

## 6. Controls preserved

- `main` was not modified.
- PR #18 remains open and unmerged.
- No Vercel deployment was made.
- No Cloudflare write, Worker deployment, Durable Object creation or billing change was made.
- No 10-minute interval automation was created or re-enabled.
- No indicator development, Scanner Pair implementation, broker connection, auto-trading or copy-trading work was started.
- Pair ON/OFF remains a Stage 2 feature and is not implemented ahead of the gate.
- No final APK was built or published.

## 7. Deadline and critical path

From 2 December to 24 December 2026 there are **22 calendar days** remaining.

The deadline is a target, not a verified delivery commitment. Stage 1 still has 10 owner-environment acceptance criteria; Stage 2–6 remain gated and have not been authorized. It would be misleading to promise all six stages and a release APK by 24 December before the owner-controlled Stage 1 evidence and later stage work are completed. The schedule should be re-estimated after each gate using measured execution time, provider quota, and zero-cost eligibility.

## 8. Next ordered engineering actions

1. Preserve the exact-head CI evidence and keep PR #18 unmerged.
2. Complete a stateless Cloudflare Worker outbound-WSS proof using a mock upstream: handshake, bidirectional frames, close propagation, reconnect, runtime updates, CPU and quota bounds. Keep Durable Objects for bounded coordination and hibernatable downstream sockets only; do not host a permanent provider socket inside a DO.
3. Resolve Cloudflare Free-versus-`standard` usage-model/billing ambiguity before any account deployment. No paid upgrade or trial is permitted.
4. Reconcile the full durable event, replay, ACK receipt and restart-recovery contract against the existing Stage 1 acceptance matrix.
5. Only after the complete production WebSocket acceptance evidence exists, re-evaluate Gate 10. Stage 2 remains locked until Stage 1 is 40/40 and explicit authorization is given.

**Final interpretation:** this batch makes the local Cloudflare ingress/runtime test evidence green. It does not make the complete production WebSocket, Stage 1, Gate 10 or the app release green.
