# Batch 265 — WebSocket Server Master source integration and exact-head verification

**Date:** 8 December 2026  
**Working branch:** `work/batch263-provider-stop-confirmation`  
**Exact source/test HEAD:** `4eb0ef627d66328b4bfdbdeed4d444601c0eade9`  
**PR:** #41 — OPEN / DRAFT / unmerged; base `work/batch257-pr18-pr20-exact-head-integration`  
**Deadline:** 24 December 2026 — 16 calendar days remain by date difference.

## 1. What changed since Batch 264

Batch 264's integration note was stale relative to the current working branch. A fresh source inspection of the exact current branch now finds the WebSocket Server Master wiring in `backend/app/main.py`:

- shared Redis state is required in production; process-local `InMemoryWebSocketServerControl` is limited to non-production;
- production default state is OFF;
- owner endpoints `GET /v1/owner/websocket/server` and `POST /v1/owner/websocket/server` are wired;
- owner authorization compares the verified Firebase principal subject against the backend-only `WEBSOCKET_SERVER_OWNER_UID`;
- new WebSocket admission checks the authoritative shared switch;
- OFF drains local sockets and the control loop reconciles provider lifecycle;
- loss of the shared control plane fails closed and triggers local socket drain/provider stop reconciliation;
- seconds-timeframe allowlist remains a separate control.

The current branch includes the owner Settings UI and bounded Cloudflare ingress route slices from PR #38 and PR #39, both merged into this working branch. PR #40 was closed without merge; do not treat its PR state as evidence of integration. The current source branch does contain the owner UID setting and production validation, and the exact-head workflow below validates that source.

## 2. Exact-head verification

Workflow: [Automated Tests #47956891002](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47956891002)  
Exact HEAD: `4eb0ef627d66328b4bfdbdeed4d444601c0eade9`  
Terminal result: **SUCCESS — 52/52 workflow steps succeeded; 0 non-success steps.**

Evidence read directly from the completed job log:

- Backend regression suite: **1,597 passed, 1 skipped, 6 warnings** in 64.95 seconds.
- The skipped general-suite Redis TLS integration test was separately executed in the dedicated TLS fixture and passed.
- Frontend: **35 test files passed**.
- npm audit: **0 vulnerabilities**.
- Frontend build, frontend bundle credential scans, local pinned workerd/Cloudflare fixtures, local FastAPI ASGI/WebSocket contract tests, backend container build/smoke checks, Redis TLS/ACL/AOF restart fixture, dependency audits, Gitleaks and Trivy scan enforcement all completed successfully.
- New focused regression file: `backend/tests/test_websocket_provider_lifecycle.py`. It covers owner switch start/stop, OFF at startup, retry after an unconfirmed stop, draining sockets before provider stop on a remote OFF mutation, and fail-closed behavior during shared-control outage.

This is exact-source and isolated-fixture evidence. It is not production environment acceptance.

## 3. Status ledger

| Workstream | Status | Evidence / remaining boundary |
|---|---|---|
| Provider shutdown lifecycle and race protection | GREEN | Exact-head backend suite and focused regression coverage |
| Shared WebSocket Server Master source wiring | GREEN | Redis-shared store contract, production shared-state guard, owner routes, admission gate and provider reconciliation are present in source |
| Owner Settings UI source slice | GREEN | PR #38 merged into this working branch; no live Firebase owner acceptance |
| Cloudflare owner ingress source slice | GREEN | PR #39 merged into this working branch; no public deployed origin acceptance |
| Owner identity configuration | GREEN | `WEBSOCKET_SERVER_OWNER_UID` exists in current source; production guard requires it |
| Server Master multi-instance runtime acceptance | YELLOW | No external multi-instance production acknowledgement/soak; watchdog cadence is 10 seconds |
| Public WSS / TLS / HTTP 101 | YELLOW | No accepted public production endpoint |
| Real zero-cost provider frames | YELLOW | No accepted live provider feed; synthetic fixtures do not qualify |
| Firebase production owner/revocation E2E | YELLOW | Verified-principal unit fixtures only; live project identity/revocation not proven |
| Target-host Redis durability/replay/ACK | YELLOW | CI/container fixture evidence only; target host not accepted |
| Android WebView lifecycle | YELLOW | No physical-device acceptance |
| Account-wide zero-cost certification | YELLOW | Cloudflare usage model previously read as `standard`; Billing Read returned 403; no deployment/resource creation permitted |
| Stage 1 | YELLOW | 30/40 provisional (75%); no new points awarded |
| Gate 10 | LOCKED | 0/10; do not validate until WebSocket Production and Stage 1 acceptance |
| Stages 2–6 / final APK | LOCKED | Follow approved stage order; final APK remains Stage 6 |

## 4. Important semantic gap to close before production

Source inspection confirms `WEBSOCKET_SERVER_CONTROL_POLL_SECONDS = 10.0`. The owner POST persists the desired OFF state, signals the local control loop and closes local sockets, then returns the stored desired state. Provider lifecycle reconciliation occurs asynchronously in the control loop. The focused test verifies that the provider eventually stops, but it does not establish a global multi-instance stop acknowledgement before the owner UI receives the OFF response.

Therefore:
- treat the API's `enabled: false` as **desired gateway state**, not proof that every process has completed upstream shutdown;
- keep production OFF;
- before production acceptance, add/verify explicit per-instance effective-state acknowledgement or another bounded drain protocol, and test delayed/failed provider shutdown across at least two independent backend processes;
- the UI must distinguish desired OFF from confirmed provider-stopped state rather than imply they are identical.

The switch must remain distinct from the seconds-timeframe preference. The latter remains OFF by default with an empty allowlist.

## 5. Zero-cost and release boundary

No Cloudflare Worker deployment, DNS/custom-domain creation, Vercel deployment, paid service activation, Workers Paid activation, provider activation, billing mutation, APK release or Scanner Pair implementation was performed.

Account-wide $0 is not certified. Prior account evidence reports a Cloudflare `standard` usage model while Billing Read returns 403. This is insufficient to prove either an invoice or a zero-cost account. Continue local/CI-only verification and do not create resources or deploy while this conflict is unresolved.

WebSocket Production stays OFF. Seconds timeframes stay OFF. Durable ACK stays OFF. No final APK before Stage 6. No work on `main`.

## 6. Next execution sequence

1. Close the desired-state/effective-state semantic gap with a bounded multi-instance provider-stop acknowledgement contract.
2. Add tests for two independent backend instances, delayed stop, failed stop, shared Redis outage, and restart while a stop is unconfirmed.
3. Re-run the complete workflow on the exact resulting source HEAD and inspect the purpose/results of the new tests.
4. Reconcile account-wide zero-cost eligibility read-only before any external hosting or deployment.
5. Only after zero-cost eligibility is established, verify public WSS/TLS/HTTP 101 and target-host Redis behavior without enabling the market-data provider.
6. Verify real permitted provider frames, Firebase owner/revocation, Android lifecycle, quota and soak evidence.
7. Close WebSocket Production only with all evidence bound to one exact release SHA; then validate Gate 10 and Stage 1 40/40 before Stage 2.

**No production readiness claim is made by this batch.**
