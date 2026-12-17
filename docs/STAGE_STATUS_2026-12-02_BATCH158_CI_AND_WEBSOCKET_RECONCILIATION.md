# DEZZTA CHART — Batch 158: Exact-Head CI and WebSocket Production Reconciliation

**Date:** 2 December 2026  
**Branch:** work/batch134-websocket-evidence-reconciliation  
**PR:** #18 — OPEN and unmerged  
**Implementation checkpoint:** Batch 157, commit 7ddcac3a5a248c569e4e38d272649e0d2d4beb99  
**Verified PR HEAD:** 3e2e68ab7ed9b5a703d6d4da8285982326932353  
**Deadline:** 24 December 2026 — 22 calendar days remain.

## 1. Executive result

The current PR head has a terminal-success Automated Tests run. The result is repository-level verification, not production WebSocket acceptance. No stage acceptance score changes in this batch.

- Workflow: DEZZTA CHART - Automated Tests
- Run: [#46848036125](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46848036125)
- Trigger: push
- Exact tested HEAD: 3e2e68ab7ed9b5a703d6d4da8285982326932353
- Terminal result: SUCCESS
- Job steps: 45/45 completed successfully
- Run started: 2 December 2026 09:08:44 UTC
- Run completed: 2 December 2026 09:15:50 UTC

The earlier Batch 157 implementation push run #46847923218 and documentation push run #46848000255 were cancelled. They are not counted as successful CI. Run #46848036125 tests the current PR tree, which includes the Batch 157 implementation.

## 2. Verified CI scope and results

### Frontend and Android tooling

- Frontend unit tests: 35 test files passed.
- Frontend build: 1,532 modules transformed; build completed.
- Source/bundle secret scans completed, including a 90-file source scan and the built frontend bundle scan.
- Settings/timeframe tests passed, including the second-timeframe default-off and fail-closed behavior.
- Read-only Android host preflight and immutable Android preview-release tooling tests completed.
- These checks do not constitute a physical Android installation, WebView network handover, or final release APK acceptance.

### Backend and WebSocket

- Backend suite: **1,535 passed, 1 skipped, 6 warnings in 54.16 seconds**.
- The one aggregate-suite skip is the Redis TLS integration test invoked a second time without its fixture environment variables. The workflow has a separate earlier step that creates the ephemeral TLS/ACL Redis fixture, supplies the test CA and wrong-CA paths, and runs that integration test before the aggregate backend suite. The separate fixture step completed successfully; its shell uses fail-fast behavior.
- The isolated FastAPI WebSocket POC test step completed successfully.
- The Cloudflare production-ingress proxy contract tests, isolated synthetic Worker proof, pinned local workerd tests, and Durable Object hibernation/alarm/per-series-isolation tests completed successfully.
- The production-ingress tests are local CI fixtures. They do not prove a public deployed WSS endpoint.

### Redis, durable ACK, replay and container

- The dedicated Redis fixture uses TLS-only transport, a generated CA, a wrong CA, ACL authentication and an AOF-backed volume.
- The workflow verified that Redis AOF data, the TLS-only listener and ACL survived a real container restart.
- The synthetic ACK benchmark exercised 1,000 ACKs across four consumers, confirmed 1,000 lease renewals and four receipt/fence rows, and checked SQLite integrity. The measured ACK/lease path reported p95 9.64 ms and p99 34.70 ms in this CI fixture. These are synthetic CI measurements, not production latency or provider SLOs.
- The SQLite outbox microbenchmark inserted and replayed 1,000 synthetic events with two concurrent replay readers. Its own report explicitly excludes provider latency, WebSocket reconnect storms, production hosting and multi-process capacity.
- Backend container smoke checks passed: health endpoint, shared Redis ACL authentication, AOF persistence across restart, fail-closed Redis outage behavior, backend reconnection, non-root runtime, mounted-volume ownership, SQLite integrity/restart persistence and HTTP rate-limit rejection.
- Frontend dependency audit reported no known vulnerabilities. The container vulnerability scan completed and uploaded its report artifact; the report contents have not been independently reviewed in this checkpoint, so no blanket “zero vulnerabilities” claim is made.

Artifacts produced by this run include:
- synthetic-websocket-ack-benchmark
- synthetic-outbox-benchmark
- synthetic-metrics-collector-benchmark
- container-vulnerability-reports

The artifacts expire on 16 December 2026 unless downloaded or retained separately.

## 3. Parallel engineering reconciliation

These are distinct workstreams reviewed against the current PR tree. “Completed” below means the stated source/CI scope only, not production acceptance.

| Workstream | Evidence now available | Remaining boundary |
|---|---|---|
| Client lifecycle and quota | Chart-tab pause/resume wiring from Batch 156; heartbeat, ticket-renewal and reconnect logic; Batch 157 persisted second-timeframe opt-in defaults OFF | No public-origin Android lifecycle test; verified second-timeframe allowlist is empty, so opt-in does not enable seconds or create a subscription |
| Cloudflare edge ingress | Route/method allowlist, HTTPS origin validation, loop prevention, credential-query rejection, WebSocket upgrade checks and proxy-header filtering; local Node/workerd tests pass | Worker is not deployed as application ingress; no public owner-controlled WSS endpoint |
| Identity, tickets and Origin | Firebase ID-token verification and short-lived single-use ticket path are present; ticket lifetime is 90 seconds; series identity is bound and checked | Ticket/handshake code rejects a supplied non-allowlisted Origin but permits a missing Origin; the browser/WebView versus native-client policy must be explicitly settled and tested |
| Redis, replay and ACK | Redis lease/fencing/receipt code, synthetic TLS/ACL/AOF integration fixture, replay and ACK benchmarks pass in CI | Owner-host Redis durability and cross-instance topology are not proven; WEBSOCKET_CONSUMER_ACK_ENABLED remains false |
| Provider runtime | Provider-demand ownership primitive and tests exist; offline adapter is isolated and deterministic | ProviderDemandCoordinator remains an offline fixture and is not wired to a real ProviderManager/live provider; no zero-cost live data source is verified |
| Android and packaging | Android preflight and immutable preview-release tooling tests pass | No physical-device public-WSS/WebView lifecycle E2E; no final signed APK; final release remains Stage 6 |
| Cost and infrastructure | Static Cloudflare/Vercel inventory and source controls reviewed; no deployment or resource mutation performed | Workers Free versus Standard account state remains unresolved pending owner screenshot and billing evidence |

## 4. Security and architecture findings

### Origin policy

The backend ticket endpoint and WebSocket route reject a supplied Origin that is not in the configured allowlist. They do not require the Origin header to exist. This may be necessary for some native clients, but it is not proof of browser authenticity. The Android app is WebView-based, so its actual Origin behavior must be tested on the packaged app and the supported native-client policy documented before production acceptance.

No policy change is made in this batch because changing the missing-Origin behavior without proving the Android/WebView origin contract could lock out the intended client.

### Cloudflare hosting boundary

Cloudflare Workers support WebSocket endpoints and Durable Objects support WebSocket sessions. Cloudflare's Python Workers documentation supports FastAPI via ASGI, but its FastAPI example demonstrates HTTP routes and does not itself prove the DEZZTA FastAPI WebSocket route, Redis integration, Firebase revocation checks or SQLite persistence on that runtime. Do not port or deploy the backend based on assumption alone.

Durable Objects Free quotas are finite. The documented free allowance includes 100,000 requests/day, 13,000 GB-s/day, 100,000 SQL row writes/day and 5 GB total SQLite storage. Free quota exhaustion stops operations of the affected type; it is not unlimited free capacity. If the account is actually on Workers Paid/Standard, a different billing model applies. No Worker/DO deployment is authorized until account billing and runtime compatibility are reconciled.

## 5. Production acceptance still outstanding

The following owner-environment evidence remains necessary before production WebSocket acceptance:

1. Public owner-controlled HTTPS health and WSS handshake, with the intended TLS/origin path and rollback owner.
2. Explicit Origin policy covering browser, Android WebView and any supported native client; allowlisted and rejected cases tested on the actual public endpoint.
3. Real Firebase project E2E for valid, expired, revoked, wrong-project and unentitled identities, including ticket expiry and single-use behavior.
4. Owner-controlled Redis TLS/CA/hostname/ACL, durable persistence, restart/recovery, shared cross-instance leases and fail-closed outage evidence.
5. A genuine live market-data provider with documented zero-cost rights and a verified provider/runtime path. Databento remains disabled; no API key or live ingestion is configured.
6. Physical Android lifecycle tests: background/foreground, process recreation, network handover, token renewal, reconnect/replay and clean close.
7. Quota/soak measurements, bounded-queue behavior, backup/restore, operational alerts and rollback drill.

The synthetic Worker, POC and Redis fixture results must not be relabelled as these owner-environment results.

## 6. Stage, gate and release status

- Stage 1: **30/40 provisional (75%)**. No points added by this CI run or documentation review.
- Still-open owner criteria: **8, 20, 25, 30, 31, 34, 35, 36, 38, 39**.
- Gate 10: **0/10, locked**.
- Stages 2–6: remain gated until Stage 1 is 40/40 and the owner explicitly authorizes Gate 10 validation and stage progression.
- Indicators: no development.
- Scanner Pair: not implemented; remains deferred until the authorized stage and after WebSocket acceptance.
- Final APK: not released; final packaging/release remains Stage 6.

## 7. ZERO COST and change controls

No Cloudflare plan/usage-model change, Worker deployment, Worker mutation, Durable Object namespace, Tunnel, DNS zone, Vercel deployment, paid provider, paid hosting, paid domain, paid monitoring, billing enablement or recurring 10-minute automation was created or enabled. App main remains untouched and PR #18 remains open/unmerged.

The account and Worker usage model previously returned “standard”, while the owner reports the dashboard shows Workers Free. Billing reads were not available with the current connector permissions. The owner's screenshot is still pending; do not claim the account is Free or that lifetime ZERO COST is verified until the dashboard and billing evidence reconcile.

## 8. Status color and next execution order

- **🟢 Green:** exact PR-head repository CI run #46848036125 completed successfully, 45/45 steps.
- **🟢🟡 Hijau-semu-kuning:** source and synthetic-runtime evidence exists, but owner-controlled production acceptance is still pending. This is the current WebSocket production status; it is not 100%.
- Stage 1 remains 30/40 provisional; Gate 10 remains locked. No red status is used to hide or rename any outstanding acceptance item.

Next execution sequence:
1. Reconcile Origin policy for Android WebView/native clients and add exact tests without weakening authentication.
2. Prove the intended zero-cost Cloudflare runtime path, including actual FastAPI WebSocket support, Firebase compatibility and durable storage; no deployment until cost and rollback are explicit.
3. Complete provider integration architecture and real source eligibility without activating paid or unverified data.
4. Complete owner Redis/Firebase/public WSS evidence and physical Android lifecycle acceptance.
5. Recalculate Stage 1 only after each required acceptance artifact is tied to the exact tested commit.
6. Validate Gate 10 only after Stage 1 40/40 and explicit owner approval; then enter Stages 2–6 in sequence.

**Conclusion:** Batch 158 closes the repository CI verification gap for the current PR head. It does not close production WebSocket readiness, Stage 1, Gate 10 or any later stage. The 24 December target is 22 calendar days away and remains schedule-critical; no completion guarantee is made without the missing owner-environment evidence.


---

## Cloudflare Workers plan screenshot evidence — 2 December 2026

The project owner supplied a Cloudflare Dashboard screenshot captured at approximately 18:36 local time on 2 December 2026. The visible Workers plans page marks **Free — $0** as **Current plan** and shows Paid separately at **$5/month + usage** with an Upgrade button. This is direct visual evidence that the Workers plan selector displayed Free as the current plan at capture time.

**Reconciliation boundary:** an earlier account/Worker API audit returned `usage_model: standard`. Cloudflare's current Workers pricing documentation states that the Standard usage model is available to Workers Paid users, while some legacy usage models may remain configured. The screenshot and API field therefore remain inconsistent and must be reconciled at the account and individual Worker settings level. Do not change the plan or usage model. Do not claim the entire Cloudflare account has no billable subscriptions or invoices based only on this screenshot.

Cloudflare also documents usage-based charges for certain products, separate subscriptions/add-ons, and invoices as the most reliable billing record. The screenshot does not show the Billing/Subscriptions or invoice pages. Accordingly:
- **Workers plan selection:** 🟢 visually confirmed Free ($0) at screenshot time.
- **Account-wide $0 / no paid add-ons / no outstanding invoice:** 🟢🟡 not yet verified.
- **API usage-model mismatch:** 🟢🟡 requires read-only reconciliation; no settings changed.
- **Project cost policy:** unchanged — no upgrades, no paid add-ons, no deployments, and no resource creation authorized.

Official Cloudflare references reviewed on 2 December 2026:
- Workers pricing and usage models: https://developers.cloudflare.com/workers/platform/pricing/
- Usage-based billing and invoice guidance: https://developers.cloudflare.com/billing/understand/usage-based-billing/
- Billing lifecycle and invoice composition: https://developers.cloudflare.com/billing/understand/how-billing-works/
- Workers Free limits and spending-limit caveats: https://developers.cloudflare.com/workers/platform/limits/

