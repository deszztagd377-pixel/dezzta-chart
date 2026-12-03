# Batch 203 — exact-head multi-lane runtime, deployment and zero-cost audit

Date: 2026-12-03  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR: #19 (OPEN / DRAFT / UNMERGED)  
Audited head before this documentation commit: `b821111f633d260721b7643b3fe65bbdb7c786eb`

## Executive result

- Exact-head workflow run #3119 (run ID `47120723392`) is terminal `COMPLETED / SUCCESS`. The latest job response reports the single `Test and Build` job completed successfully; all 46 listed steps are completed successfully.
- This is repository CI evidence, not production WSS acceptance.
- PR #19 remains OPEN / DRAFT / UNMERGED. No merge, Cloudflare deployment, DNS/Tunnel/resource provisioning, billing mutation, secret mutation, usage-model mutation, paid subscription, provider subscription, or Vercel deployment was performed.
- Stage 1 remains 30/40 provisional; Gate 10 remains 0/10 locked. Stages 2–6 remain locked. APK remains Stage 6 only.
- On 3 December 2026, 21 calendar days remain until 24 December 2026.

## Lane A — exact-head CI and purpose-level interpretation

Run #3119 tested head `b821111f633d260721b7643b3fe65bbdb7c786eb`. The completed job included:
- Gitleaks scan across reachable Git refs and commit history.
- Work-branch deployment policy and Cloudflare ingress exposure policy.
- Frontend dependency audit, frontend tests/build, and frontend bundle secret scans.
- Cloudflare ingress proxy contract tests, isolated synthetic Worker tests, local workerd tests, and Durable Object hibernation/alarm/isolation tests.
- Cloudflare Tunnel Compose syntax validation.
- FastAPI WebSocket POC tests, Redis TLS CA/hostname integration fixture, backend tests, synthetic ACK/outbox/metrics benchmarks.
- Backend container build/smoke, Redis ACL/AOF/restart and outage checks, Trivy image scan and fresh-report enforcement.
- Read-only Android host preflight and Android preview publisher tests.

Important interpretation:
- The frontend dependency audit is configured with `continue-on-error: true` so later diagnostics can run, but a final `if: always()` step enforces that the audit outcome is exactly `success`. The completed CI job therefore passed the final dependency-audit gate too.
- Synthetic Worker, Redis and benchmark fixtures are local CI evidence only; they are not public production endpoint, provider, or capacity proof.

Evidence:
- Run #3119: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47120723392
- PR #19: https://github.com/deszztagd377-pixel/dezzta-chart/pull/19

## Lane B — Cloudflare zero-cost and deployment boundary

Source reviewed at the audited head:
- `cloudflare/production-ingress/wrangler.jsonc`: `workers_dev: true`, `preview_urls: false`, observability disabled; no Durable Objects, KV, R2, D1, Queues or Hyperdrive bindings declared.
- `.github/workflows/ci.yml`: CI checks those exposure/binding conditions and has no Wrangler publish/deploy step.
- `cloudflare/tunnel/compose.yaml`: defines a local backend + cloudflared Tunnel runtime; it requires a separately supplied tunnel token file. Provider credentials, live/historical provider flags and durable consumer ACK are explicitly disabled in the Compose environment.
- Android APK workflow is manual-dispatch only; preview release publication is an additional opt-in boolean defaulting false. It was not triggered.

Account billing conclusion:
- Prior owner dashboard screenshots are capture-time evidence of Workers Free — Active, no payment method shown and no invoices shown.
- Cloudflare Billing Read / usage and Worker inventory calls are currently blocked by connector request-scope authorization. No permission bypass was attempted.
- Worker metadata `usage_model: standard` is not sufficient to determine account subscription status.
- Account-wide zero-cost status therefore remains UNVERIFIED. No account billing or plan changes were made.

Current official Cloudflare documentation states:
- Workers Free includes 100,000 requests/day and 10 ms CPU per invocation: https://developers.cloudflare.com/workers/platform/limits/
- Usage-based charges are metered during the billing period and invoiced after the period: https://developers.cloudflare.com/billing/understand/usage-based-billing/
- Workers spending limits cover Workers request/CPU usage, exclude subscription fees and other products, and are not an exact maximum invoice because metering/blocking can lag: https://developers.cloudflare.com/workers/platform/spend-management/
- Workers Standard usage model availability is associated with Workers Paid; the usage model itself is not an account-plan indicator: https://developers.cloudflare.com/workers/platform/pricing/

## Lane C — WebSocket client and ingress source review

Reviewed:
- `src/services/ohlcvStreamSupervisor.ts`
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/wrangler.jsonc`
- `backend/app/main.py` and related provider/runtime configuration

Source-level safeguards include:
- Fresh Firebase ID token per connection attempt and ticket renewal, bounded identity timeout, reconnect backoff/jitter, cursor resume and snapshot/resnapshot handling.
- Cloudflare ingress validates configured HTTPS origin, rejects local/private/loop/Workers.dev upstream targets, limits allowed routes/methods, rejects malformed/credential-like query input, and rejects redirects.
- Backend WebSocket authentication, ticket, series identity, replay and shared-Redis lease/ACK controls exist in source and are covered by CI tests.

Production boundary:
- No public production WSS hostname/origin handshake evidence was obtained.
- No real production origin, owner Firebase entitlement E2E, production Redis TLS/ACL endpoint, Android physical lifecycle E2E, reconnect soak/load test, or production replay test was executed.
- A successful local synthetic Worker test is not a substitute for any of these.
- The production WebSocket is NOT ACCEPTED yet. Do not describe it as 100% or production-ready.

## Lane D — real provider and data provenance

- Backend provider integration is explicitly opt-in: Databento key and live/historical flags default empty/false.
- Tunnel Compose explicitly sets provider key empty and live/historical flags false.
- `backend/app/databento_sources.py` labels its SDK calls UNVERIFIED and states they have never been executed against the real SDK with credentials/network.
- Therefore no real market-data feed is currently accepted or proven. Synthetic fixtures and sample OHLC data must not be presented as live market data.
- No free, permanent, license-compatible real-time market-data source has been verified. No provider was connected or subscribed.

## Lane E — Android and update lifecycle

- The CI Android preflight and publisher tests are not a build/install test on the owner's single Android phone.
- The manual APK workflow can build a debug APK in GitHub Actions; it is not a phone-only local build and does not prove physical device lifecycle. It was not run because APK is reserved for Stage 6.
- Dependabot is configured weekly for npm, pip, Docker and GitHub Actions updates, targeted at `phase-2/market-data-foundation`. Updates are proposals/PRs, not guaranteed automatic safe upgrades; CI and review remain required.
- No APK was generated or published.

## Lane F — Scanner Pair foundation only

- `src/services/scannerPairMath.ts` performs deterministic descriptive close-to-close return comparison and excludes invalid, duplicate, stale, future/reversed and time-skewed series.
- The module does not measure order-book depth, spread, executed volume, liquidity, source quality, or predict future direction; it has no UI/live-feed integration.
- Keep it as a foundation only. No indicator expansion or predictive/trading output is authorized in Stage 1.

## Evidence-based progress board

| Workstream | Status | What the evidence proves |
|---|---|---|
| Exact-head CI #3119 | 🟢 | All 46 listed job steps terminal-success on audited head |
| Cloudflare config/deployment guardrails | 🟢 | Static config and CI policy checked; no deployment executed |
| WebSocket client/ingress source controls | 🟢 | Source controls and local contract tests pass |
| Production WebSocket acceptance | 🟡 | Public origin/provider/Redis/Firebase/Android E2E and soak evidence absent |
| Zero-cost account-wide billing proof | 🟡 | Dashboard screenshots are historical; Billing API scopes unavailable |
| Real provider ingestion | 🟡 | Provider adapter is opt-in and explicitly unverified; no live source accepted |
| Scanner Pair foundation | 🟢 | Descriptive math and validation tests exist; no live integration or prediction |
| Android Stage 6 artifact | 🔒 | Correctly not started; no APK generated |

## Stage gates and next critical sequence

1. Preserve Stage 1 scope and close only evidence-backed criteria; current score remains 30/40 provisional.
2. Establish a cost-verified, license-compatible real data source and production origin without enabling paid subscriptions or unbounded usage.
3. Obtain production Redis TLS/ACL and Firebase entitlement runtime evidence; then run real WSS handshake, replay/reconnect, soak and Android lifecycle acceptance.
4. Only after WebSocket evidence is complete, run Gate 10 validation.
5. Enter Stage 2 only after Stage 1 40/40, Gate 10 acceptance and explicit owner authorization. Continue Stages 2–6 in order; APK stays Stage 6.

No score is increased by this documentation or by synthetic CI results.
