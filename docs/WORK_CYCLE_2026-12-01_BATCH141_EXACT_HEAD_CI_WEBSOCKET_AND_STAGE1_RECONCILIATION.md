# Work Cycle — Batch 141
## Exact-HEAD CI closure, WebSocket evidence reconciliation, and Stage 1 boundary

Date: 1 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch134-websocket-evidence-reconciliation`  
PR: [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18) — OPEN, unmerged  
Exact source HEAD: `7d2ee3faaf9be028b254b5176711cf9e208f1675`  
Exact-head workflow: [Automated Tests #46603801484](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46603801484)  
Workflow job: `Test and Build`, job ID `142493548734`  
Deadline: 24 December 2026 — 23 calendar days after 1 December.  
Cost/deployment: ZERO COST. No Vercel deployment, Cloudflare resource creation, paid service, merge, or production activation.

## 1. Executive result

**Exact HEAD CI: SUCCESS.** GitHub reports workflow run `46603801484` completed with conclusion `success` on the exact branch HEAD listed above. Its sole `Test and Build` job completed successfully; all 45 workflow steps are terminal and successful.

The backend test log reports **1,530 passed, 1 skipped, 6 warnings in 69.18 seconds**. The skipped case is `tests/test_shared_guard_tls_integration.py:23` in the broad backend suite because the isolated Redis TLS fixture is not configured in that suite invocation. The workflow separately starts the isolated Redis TLS fixture and runs CA/hostname enforcement; that step completed successfully. The six warnings include upstream WebSocket/Uvicorn deprecation notices and are not silently counted as zero.

This is exact-HEAD repository/CI evidence. It is **not** live production WebSocket acceptance. The public Cloudflare WSS endpoint, owner-controlled backend host, real Firebase project configuration, owner Redis service, and physical Android/browser lifecycle remain unverified in the production environment. No production-readiness percentage is awarded merely because CI passed.

## 2. Five distinct workstreams reconciled

| Workstream | Exact repository evidence | Status |
|---|---|---|
| A — Backend identity and ticket binding | `backend/app/ohlcv_ticket_identity.py`; `backend/tests/test_ohlcv_ticket_identity.py`. Canonical UUID validation and lowercase normalization are present at HEAD and included in the exact-head backend suite. | 🟩 Source + exact-head CI verified |
| B — Browser transport and replay cursor | `src/services/ohlcvWebSocketClient.ts`; `src/services/ohlcvWebSocketClient.test.ts`. SQLite cursor validation rejects malformed, non-canonical, negative and out-of-range values before opening the socket. Frontend unit suite and production build completed in the exact-head workflow. | 🟩 Source + exact-head CI verified |
| C — Cloudflare ingress contract | `cloudflare/production-ingress/worker.mjs` and its Node contract tests are exercised by the workflow. Compose ingress validation and synthetic Worker runtime tests also completed. | 🟩 Repository contract verified; 🟨 live public WSS still pending |
| D — Durable ACK, receipt, replay and fencing | Existing ACK session, receipt ledger, Redis lease/fencing and replay implementation/tests were included in backend validation; ACK remains feature-gated and is not accepted as live production delivery. | 🟩 Repository tests verified; 🟨 owner-host durability/restart proof pending |
| E — Runtime, supply-chain and container | Redis TLS CA/hostname fixture completed; backend container build and shared Redis/persistent-volume smoke completed; Gitleaks, dependency audit, Android host preflight, and Trivy scan/report upload steps completed. | 🟩 CI checks completed; 🟨 owner-host operational acceptance pending |

The five lanes above are separate engineering domains, not five relabelled versions of one test. The CI job also exercised the synthetic FastAPI WebSocket POC; that remains explicitly synthetic and is not counted as production market-data connectivity.

## 3. Exact CI evidence and interpretation

- Workflow run: `46603801484`, conclusion `success`, exact HEAD `7d2ee3faaf9be028b254b5176711cf9e208f1675`.
- Job: `Test and Build`, ID `142493548734`, 43/43 steps completed successfully.
- Backend: 1,530 passed; 1 skipped; 6 warnings.
- Frontend: unit tests and production build completed successfully.
- Cloudflare: production-ingress proxy contract, isolated synthetic Worker proof, Tunnel Compose validation, pinned local workerd Worker tests, and Durable Object hibernation/alarms/per-series isolation completed.
- FastAPI POC: isolated synthetic WebSocket tests completed. The POC's health contract explicitly reports synthetic-only and does not claim production market data.
- Redis: isolated TLS fixture CA/hostname enforcement completed; backend container smoke exercised shared Redis guard, persistence, restart, health and fail-closed outage behavior.
- Security: Gitleaks scan, frontend dependency audit enforcement, bundle secret checks, backend container scan and report upload completed.
- Artifacts: synthetic WebSocket ACK benchmark, synthetic metrics benchmark, synthetic outbox benchmark, and container vulnerability report were uploaded.

Interpretation limits:
1. A successful scanner step means the scanner completed according to its configured policy; it does not prove absence of every vulnerability.
2. The Trivy report is retained as an artifact. This dossier does not infer a zero-vulnerability result from the overall job conclusion.
3. Synthetic benchmark artifacts do not establish production throughput or free-tier usage.
4. CI container Redis is an isolated fixture, not the user's own continuously available production Redis host.
5. A successful Worker/DO local test does not create a Cloudflare DNS zone, named Tunnel, public WSS hostname, or live application ingress.

## 4. Production WebSocket acceptance — remaining evidence

The repository contains substantial real implementation code, but production activation and acceptance require all of the following evidence:

1. Owner-controlled, continuously available backend runtime or an accepted Cloudflare-native runtime adapter.
2. Real Cloudflare public ingress and WSS hostname, with TLS/upgrade and edge-to-origin verification.
3. Real Firebase project issuer/audience/signature/expiry/revocation verification using the intended project.
4. Real user entitlement grant/revocation and canonical instrument/series binding.
5. Redis TLS/ACL and shared ticket/lease behavior under actual runtime restarts.
6. Single-use ticket consumption and replay/ACK/receipt continuity across process restart.
7. Browser and physical Android WebView connect, background/foreground, network handover, fresh-ticket renewal, reconnect and replay acceptance.
8. Load/soak profile, request/message/SQL accounting, retention, alerting, backup and restore evidence against actual workload and current free-tier limits.
9. Owner acceptance of the deployment topology and activation flags.

Cloudflare account inventory previously read in this project showed zero DNS zones and zero named Tunnels, and no owner backend host was evidenced. No resource was provisioned in this batch. The existing Worker scripts are not represented as the live market-data WebSocket endpoint.

**Zero-cost decision:** do not activate a design whose actual traffic or storage write rate has not been measured against current free-tier limits. No architecture can truthfully guarantee unlimited lifetime zero cost.

## 5. Stage and gate controls

- Stage 1: **30/40 provisional (75%)**, unchanged. Ten owner-evidence criteria remain: 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39.
- Gate 10: **0/10 formally validated; closed** until Stage 1 reaches 40/40 and its ordered acceptance evidence is complete.
- Stage 2–6: not authorized until the Stage 1 gate and explicit owner approval.
- Indicators: no indicator implementation work is included in this batch.
- Scanner Pair: not started; remains deferred until the entire WebSocket workstream is accepted at 100% and the owner authorizes the feature.
- Android APK: no final APK is claimed. Debug preview packaging and final signed APK/release acceptance remain Stage 6.
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false` remains the safe default until owner-host production acceptance.
- PR #18 remains open and unmerged. No merge, rebase, force-push or retarget was performed.
- App repository `main` was not modified.
- No Vercel deployment or Cloudflare account mutation occurred.
- The cancelled 10-minute automation remains cancelled; no replacement interval automation was created.

## 6. Schedule reality

There are 23 calendar days between 1 December and 24 December 2026. The remaining plan spans Stage 1 owner-evidence closure, Gate 10, Stages 2–6, physical Android acceptance, release signing and APK distribution. Repository parallelism reduces engineering discovery time, but it cannot manufacture an owner-controlled host, Firebase project evidence, public domain/Tunnel, or physical-device acceptance. Therefore 24 December remains the target, not a guaranteed delivery date.

## 7. Next execution order

1. Continue source-level WebSocket closure without adding another commit merely to create a CI run.
2. Reconcile all Stage 1 criteria against their authoritative acceptance definitions; award points only when the corresponding evidence exists.
3. Resolve the owner-environment production prerequisites without paid infrastructure or an unapproved deployment.
4. Complete end-to-end WebSocket acceptance before requesting Gate 10 validation.
5. Only after Stage 1 40/40 and explicit owner authorization, validate Gate 10 and proceed to Stage 2.
6. Keep APK release work inside Stage 6; do not represent the frontend-only debug preview as the final application.

## 8. References

- Cloudflare Durable Objects WebSocket best practices: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Cloudflare Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Cloudflare Tunnel setup: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/get-started/
- Firebase Admin ID token verification: https://firebase.google.com/docs/auth/admin/verify-id-tokens
- GitHub Actions run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46603801484
- PR #18: https://github.com/deszztagd377-pixel/dezzta-chart/pull/18
