# Batch 214 — exact-head WebSocket production-gap and Cloudflare account audit

Date: 4 December 2026  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN / DRAFT / UNMERGED  
Exact branch HEAD at audit start: `89ffddd4a723f5cf495a522f6882132ec40e6db5`  
Exact-head CI: [run #47277951875](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47277951875) — terminal SUCCESS.

## Executive decision

The repository's Cloudflare ingress proxy and local WebSocket runtime contract are strongly tested. Production WSS is not live and cannot be accepted yet: the production-ingress Worker does not exist in the Cloudflare account, the current proxy requires a reachable HTTPS origin, and no owner-controlled production backend origin/provider is evidenced.

The Cloudflare account's two deployed Workers both report `usage_model=standard`. Cloudflare's current pricing documentation states that the Standard usage model is available to Workers Paid users (with contract-specific Enterprise exceptions). This conflicts with the previously observed Workers Free dashboard label. Billing Read remains unavailable. Treat account-wide zero-cost as UNVERIFIED and do not deploy, change usage model, or create resources until the discrepancy is resolved.

No source runtime, Worker, account setting, billing setting, deployment, Vercel project, or production resource was modified in this audit. This document is an evidence update only.

## 1. Exact-head CI — purpose-level inspection

GitHub read-back confirms:
- PR #19 head is `89ffddd4a723f5cf495a522f6882132ec40e6db5`.
- Run #47277951875 completed with terminal conclusion SUCCESS.
- Job `Test and Build`, ID `144856223254`, completed successfully.
- The workflow's purpose-specific steps succeeded: zero-deployment policy, Cloudflare ingress exposure policy, ingress contract tests, local workerd runtime, Durable Object runtime, frontend tests/build and secret scans, FastAPI WebSocket POC, Redis TLS fixture, backend tests, container build/smoke and vulnerability report enforcement.

Relevant test results inspected in the job log:
- Cloudflare production-ingress Node contract: 18/18 passed.
- Local workerd integration: 6/6 passed. Test 5 performs a real workerd WebSocket handshake and bidirectional frames through a service-bound origin fixture, checks upstream close propagation (1012 / origin restart), and opens a fresh connection after origin restart.
- Synthetic Worker/DO proof: 1/1 runtime test passed in the same workerd run.
- Durable Object Vitest suite: 27/27 passed.
- Frontend: 36 test files / 368 tests passed.
- Backend: 1,555 passed, 1 skipped, 6 warnings.
- Redis TLS fixture, Android host preflight, and immutable preview publisher steps completed successfully.

Interpretation: this is meaningful local runtime/protocol evidence, not merely a mocked HTTP response. It does not prove a public Cloudflare deployment, real origin, real market-data provider, owner Firebase/Redis, or physical Android acceptance.

## 2. Live Cloudflare account read-only audit

Account inventory returned exactly two deployed Worker scripts:
1. `dezzta-chart-runner-relay`
2. `dezzta-chart-wss-lifetime-probe`

A read-only lookup for `dezzta-chart-production-ingress` returned HTTP 404 / Worker does not exist. No production-ingress deployment was found because the Worker itself is absent.

Read-only script settings:
- `dezzta-chart-runner-relay`: usage model `standard`; observability enabled; invocation logs enabled; 100% head sampling; bindings are `CRON_SECRET` and `GITHUB_TOKEN`.
- `dezzta-chart-wss-lifetime-probe`: usage model `standard`; no bindings.
- Both existing scripts have workers.dev subdomain enabled and preview URLs disabled.

The usage-model endpoint initially returned HTTP 415 when the request omitted an explicit JSON content type. Repeating the same GET with `Content-Type: application/json` succeeded and returned `standard` for both scripts. This was a read-only request; no setting was changed.

### Billing interpretation

Official Cloudflare pricing reference:
- https://developers.cloudflare.com/workers/platform/pricing/

Cloudflare states that Workers Paid users have access to the Standard usage model; Enterprise contracts may have contract-specific usage models. Therefore, `standard` is a material paid-tier warning signal, not an invoice or definitive subscription record by itself. The dashboard screenshot previously showing Workers Free and the API metadata now showing `standard` remain unreconciled. Billing Read API access was previously denied (403).

**Cost gate: NOT CLEARED.** No Worker deployment, Worker usage-model change, paid plan activation, payment-method change, DO creation, DNS/Tunnel change, Vercel deployment, or provider activation is permitted while this discrepancy remains.

## 3. Real WSS topology — exact blocker

The repository's `cloudflare/production-ingress/worker.mjs` is a real allowlisted proxy implementation. It:
- Exposes only `/health`, `/v1/auth/websocket-ticket`, and `/ws/market-data` with explicit methods.
- Requires an actual WebSocket upgrade on the WSS route.
- Rejects credential-bearing query parameters and unexpected query keys.
- Bounds URL, query values and ticket request bodies.
- Filters forwarded headers and preserves the browser Origin and authorization handshake headers needed by the backend.
- Rejects unsafe origin configurations, loops and redirects; returns bounded errors when the origin is unavailable.
- Forwards the upstream 101 handshake rather than synthesizing a fake success.

The Worker is configured by `PRODUCTION_ORIGIN_URL`. The Wrangler manifest does not contain an origin URL or secret, and the Cloudflare account does not contain the corresponding deployed Worker. Therefore the proxy source cannot serve production WSS yet.

The backend's production market-data path also requires runtime-owned dependencies:
- `OHLCV_REDIS_ENABLED` defaults OFF.
- When enabled, explicit publisher/gateway role and matching injected runtime factories are mandatory.
- Production requires TLS Redis with ACL credentials and Firebase project identity.
- Databento live/historical access is explicitly disabled by the zero-money policy.
- The backend does not construct the owner-specific publisher/replica factories from environment variables alone.

This is deliberately fail-closed. Do not weaken startup guards or substitute a synthetic feed to make the readiness endpoint appear green.

## 4. Timeframe quota control

The second-based timeframe backend guard is implemented and CI-tested:
- `WEBSOCKET_LIVE_SECOND_TIMEFRAMES_ENABLED=false` by default.
- The allowlist is empty by default.
- Supported second intervals are explicit and bounded.
- Both the enable flag and a non-empty allowlist are required.
- Ticket issuance denies unapproved intervals; the WebSocket subscription path rejects them too.

The Settings UI preference is not proof that a live second-based feed is connected. Keep second-based live traffic disabled until the production provider and server-side budget are accepted.

## 5. Quota facts relevant to architecture

Official references:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Durable Objects WebSocket pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Durable Objects WebSocket best practices: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Workers WebSocket API: https://developers.cloudflare.com/workers/runtime-apis/websockets/

Current Workers Free documentation lists 100,000 requests/day and 10 ms CPU per invocation. A WebSocket connection to a Worker counts as one initial Upgrade request; messages routed through a Worker do not count as additional Worker requests. Durable Objects have separate request, duration, SQL and storage meters; incoming WebSocket message billing uses a 20:1 ratio for request billing. These limits are finite and must be budgeted; they do not justify assuming unlimited free capacity.

For the current proxy architecture, the initial WSS upgrade is the Worker request. Do not route every market-data message through a Durable Object without a measured message-rate and SQL-write budget. If a native Durable Object architecture is selected, its own free-tier budget and storage model must be evaluated separately.

## 6. Status ledger

| Area | Status | Evidence boundary |
|---|---|---|
| Exact-head CI | 🟢 GREEN | Run #47277951875 on exact PR head |
| Ingress source contract | 🟢 GREEN | 18/18 Node tests |
| Workerd proxy WebSocket | 🟢 GREEN | 6/6; bidirectional frame, close propagation, reconnect through service-bound fixture |
| Durable Object synthetic runtime | 🟢 GREEN | 27/27 runtime tests |
| Frontend/backend repository tests | 🟢 GREEN | 368 frontend; 1,555 backend passed, 1 skipped, 6 warnings |
| Second-timeframe server guard | 🟢 GREEN | Explicit OFF default and allowlist tested |
| Cloudflare production-ingress Worker | 🟠 OPEN | Worker absent from account; no deployment |
| Public production origin | 🟠 OPEN | No verified owner-controlled origin URL/handshake |
| Real market-data source | 🟠 OPEN | Provider live path disabled; no approved permanent-zero-cost source |
| Firebase + owner Redis E2E | 🟠 OPEN | No owner-environment acceptance |
| Cloudflare account-wide $0 | 🟠 OPEN / COST GATE | Both Workers report Standard; dashboard discrepancy and Billing Read gap |
| Physical Android lifecycle | 🟠 OPEN | CI preflight is not handset acceptance |
| Stage 1 | 🟠 30/40 provisional | No score increase from this audit |
| Gate 10 | 🔒 0/10 | Locked until Stage 1 is evidenced 40/40 |
| Stages 2–6 / final APK | 🔒 LOCKED | Preserve stage order; final APK only in Stage 6 |

## 7. Next engineering actions

1. Keep the existing ingress proxy source and tested behavior unchanged unless a reproducible gap is found.
2. Continue a source-only Cloudflare-native candidate that removes the mandatory external FastAPI origin, but keep it isolated from production. Its acceptance must include real workerd WSS, auth/ticket semantics, durable replay, eviction/reconnect, and quota budget—not a synthetic echo alone.
3. Audit every imported backend dependency before porting: Firebase revocation semantics, Redis TCP dependency, local SQLite/persistent-file assumptions, provider SDK and native wheels.
4. Preserve current Firebase revocation and canonical series entitlement rules. No auth bypass or synthetic subject in a production path.
5. Resolve the Cloudflare usage-model/billing discrepancy before any account deployment. Do not switch usage models or create resources.
6. Do not run Vercel deployments to test WebSockets; the current zero-cost and deployment-quota gates remain in force.
7. Do not promote Stage 1 score, validate Gate 10, enter Stage 2, or release an APK from this audit.

## Integrity statement

The current repository transport foundation is materially tested, including a real local workerd WebSocket exchange. Production WSS remains unaccepted because the account has no production ingress Worker, the proxy has no verified origin, the live provider path is disabled, owner identity/storage E2E is absent, and the account-wide cost signal is contradictory. This is the shortest evidence-backed explanation for why WSS is not yet complete. No production or billing mutation was made.
