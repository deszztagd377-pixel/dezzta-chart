# Batch 188 — WebSocket ingress, Cloudflare billing and observability re-audit

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
PR #19: OPEN / DRAFT / UNMERGED
Reviewed source commit: `17d4b1ebada06abcfb1802a0d0b99a5b63022d8e`
Target: 24 December 2026 (21 calendar days remaining on this audit date).

## Executive decision

This is a five-lane read-only engineering and account audit plus an exact source review. No runtime source, Cloudflare resource, DNS, Tunnel, Worker setting, usage model, billing plan, payment method, secret, Vercel deployment, provider connection, PR merge, Gate 10 decision, Stage transition, indicator, Scanner Pair, or APK release was changed.

- Repository CI run #3075 / run ID `47048605983`: the inspected `Test and Build` job is terminal SUCCESS; all 42 substantive steps and post-job cleanup steps completed. This proves only the checks executed by that workflow.
- Documentation commit `c1552978c9529f0f0d941cced5496e67663819c6` was also tested by CI run #3076 / run ID `47054635184`; its `Test and Build` job is terminal SUCCESS, all 42 substantive steps and cleanup completed. This validates the documentation commit and the CI-tested code paths, not live production WSS.
- Cloudflare Worker account inventory: two scripts present; production ingress Worker absent.
- Both existing Worker usage-model GET endpoints return `standard`.
- Cloudflare billing reads remain unavailable to this connection (HTTP 403 / Billing Read authorization missing).
- Account Observability limit endpoint returns plan `free`, status `normal`, daily allowance 500,000,000 bytes. This is the Observability plan only, not proof of Workers Free or account-wide billing.
- Public production WSS: NOT ACCEPTED.
- Account-wide ZERO COST: NOT CERTIFIED.
- Stage 1: 30/40 provisional. Gate 10: 0/10 locked. Stages 2–6 remain locked pending Stage 1 40/40 and explicit owner authorization.

## Lane 1 — Cloudflare account and usage-model reconciliation

Read-only API evidence:

1. `GET /accounts/{account_id}/workers/scripts` returned exactly:
   - `dezzta-chart-runner-relay`
   - `dezzta-chart-wss-lifetime-probe`
2. `GET .../workers/scripts/dezzta-chart-runner-relay/usage-model` returned:
   - `usage_model: standard`
   - `user_limits: null`
3. `GET .../workers/scripts/dezzta-chart-wss-lifetime-probe/usage-model` returned the same values.
4. Both `/settings` endpoints also report `usage_model: standard`.
5. The Cloudflare API schema says the usage-model enum is `standard`, `bundled`, or `unbound`; there is no `free` enum value. The PUT operation to change an individual Worker usage model explicitly requires a Workers Paid subscription.
6. `GET /accounts/{account_id}/workers/account-settings` returned `default_usage_model: standard` and `green_compute: false`.
7. The existing dashboard screenshots previously supplied by the owner showed `Workers Free — Active`, no payment method on file, no invoices, Billable Usage “No data”, and Spend Limits “No activity yet”. These are capture-time dashboard observations, not an eternal guarantee.

Interpretation:
- The screenshot and API metadata conflict and must be reconciled.
- The account-wide default and both existing Worker records all report `standard`. Cloudflare's pricing documentation says the Standard usage model is available to Workers Paid users; Free usage is separately defined as 100,000 requests/day and 10 ms CPU per invocation.
- The `default_usage_model` setting is a default-configuration field, not a subscription invoice or proof that a Paid subscription is active. The combination is a high-priority discrepancy, not proof of an issued invoice.
- The Billing Read endpoints needed to reconcile active subscription and billable usage return HTTP 403.
- No usage-model or plan write was attempted. Do not change it as a speculative fix.

Official references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/billing/manage/billable-usage/

## Lane 2 — Billing, usage caps and observability

Read-only billing calls:
- `GET /accounts/{account_id}/billable-usage/info`: HTTP 403.
- `GET /accounts/{account_id}/billable-usage`: HTTP 403.
- `GET /accounts/{account_id}/billing/spend-policies`: HTTP 403.
- `GET /accounts/{account_id}/billing/usage`: HTTP 403; response explicitly identifies missing `billing:read` / Billing Read authorization.

Observability:
- `GET /accounts/{account_id}/observability/usage/limit` succeeded:
  - plan: `free`
  - status: `normal`
  - daily limit: 500,000,000 bytes (500 MB decimal)
  - sample_rate: 1
- A separate account-level `/observability/usage` path returned 404; it is not treated as usage evidence.
- `dezzta-chart-runner-relay` script settings report Observability enabled, logs enabled, head sampling rate 1.0, invocation logs enabled, persistence false, traces disabled.
- `dezzta-chart-wss-lifetime-probe` has no Observability settings object.
- The production ingress Wrangler manifest has Observability disabled.

Important date-sensitive pricing correction:
Cloudflare's unified Observability pricing took effect on 1 December 2026. The Free allowance is 0.5 GB ingestion/day with seven-day retention; additional ingestion is not available on Free. Paid accounts include 50 GB ingestion and 10 GB-month storage per billing cycle, then overage rates apply. Legacy Log Explorer is separately priced and is not enabled by this project evidence.

The Runner Relay has logs enabled, so keep its account-level Observability ingestion allowance in the cost review. The current API result confirms the Free Observability allowance, not the Workers plan. No usage volume is asserted by this report.

Official references:
- https://developers.cloudflare.com/observability/pricing/
- https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- https://developers.cloudflare.com/workers/platform/spend-management/

## Lane 3 — Production ingress source and Cloudflare resource state

Reviewed `cloudflare/production-ingress/worker.mjs`, `worker.node-test.mjs`, and `wrangler.jsonc` at the reviewed branch.

Implemented source controls:
- Explicit allowlist: `GET /health`, `POST /v1/auth/websocket-ticket`, `GET /ws/market-data`.
- Route/method allowlisting and rejection of unknown, duplicate, credential-like, or oversized query parameters.
- HTTPS-only configured origin validation; rejects credentials, path/query/fragment, localhost, private-looking IPs, workers.dev origin, and unsupported ports.
- Rejects ingress loops and requires an actual WebSocket Upgrade on the WSS route.
- Strips untrusted forwarding headers and cookies while preserving the browser Origin, Authorization and required WebSocket handshake headers.
- Uses manual redirect handling and rejects upstream 3xx responses rather than exposing the origin Location.
- Missing/invalid origin returns 503; upstream exceptions return a bounded generic response.

Manifest:
- `workers_dev: true`
- `preview_urls: false`
- `observability.enabled: false`
- No configured production origin, vars, secrets, routes, or service bindings in this manifest.

Live account inventory does not contain `dezzta-chart-production-ingress`. No production ingress deployment or public endpoint exists in the connected account inventory. The current code intentionally returns `production_origin_unavailable` until a valid HTTPS origin is configured.

Test interpretation:
- Node and pinned local workerd/Miniflare tests exercise the proxy contract and synthetic upstream handshake/echo behavior.
- These tests do not prove a public Cloudflare WSS handshake or a real backend origin.
- Do not label the ingress production-ready until the actual origin, TLS, public WSS, authentication and reconnect path are accepted.

## Lane 4 — Backend WebSocket, identity and data reality

Reviewed backend application entry point and prior project acceptance records.

- Firebase identity verification, short-lived single-use ticket flow, exact-Origin checks, canonical-series binding, authorization rechecks, replay and ACK/lease code have repository test coverage.
- The backend's in-memory ticket store is not a production substitute for shared Redis.
- Redis TLS/ACL/AOF tests use disposable CI fixtures; no owner-controlled external Redis production endpoint has been accepted.
- The live provider path is not active. `backend/app/databento_sources.py` explicitly labels its SDK wrappers `UNVERIFIED` and states they have never been executed against the real SDK with credentials/network; exact signatures and behavior remain unverified.
- `backend/app/config.py` exposes Databento live/historical flags as false by default and rejects any Databento key or provider-enable flag when `APP_ENV=production` under the ZERO MONEY policy. `provider_configured` only tests whether a Databento API key exists; it is not evidence of a connected provider.
- No lawful, permanent zero-cost replacement feed has been accepted for the required instrument coverage and display/redistribution rights.
- The `dezzta-chart-wss-lifetime-probe` is a synthetic echo/lifetime probe, not a real market-data feed.
- No public HTTPS origin, named Cloudflare Tunnel, owner Firebase E2E, external Redis replay/reconnect, or physical Android lifecycle acceptance is available in the current evidence.

The single-phone constraint remains material: the backend and Redis are not packaged inside the current frontend-only APK. The Termux APT signature trust issue remains open; do not bypass APT signature verification or migrate the app distribution without explicit review.

## Lane 5 — CI, client lifecycle and scope governance

Run #3075 / run ID `47048605983` job inspection:
- `Test and Build`: completed / success.
- 42 substantive workflow steps: completed / success.
- Covered Gitleaks/history scanning, work-branch deployment policy, Cloudflare ingress exposure guard, Node ingress contract tests, isolated synthetic Worker/workerd runtime, DO synthetic hibernation/isolation tests, frontend tests/build/secret scan, Android host preflight tooling, FastAPI WebSocket POC, Redis TLS CA/hostname fixture, backend suite, synthetic ACK/outbox/metrics benchmarks, container build/smoke, Trivy report enforcement and dependency audit.
- These results validate the tested repository code and CI fixtures only. They do not prove public production WSS, real market data, owner Firebase/Redis, account billing or physical Android behavior.

Seconds timeframe:
- The existing UI preference remains OFF by default.
- The verified-live seconds allowlist remains empty.
- This is a provider/backend throughput guard, not a per-message Workers request counter. Cloudflare counts the initial WebSocket upgrade as one request; messages on the established connection are not each new HTTP requests.
- Keep the second timeframe disabled until an actual approved feed and quota model are available.

Governance:
- No indicator feature implementation.
- No Scanner Pair implementation.
- No Stage 2 work or Gate 10 validation.
- No Vercel deployment to spend preview/build quota.
- Final APK remains Stage 6 only.

## WebSocket production acceptance checklist

Production WSS cannot be marked complete until all of these have direct evidence:
1. Resolve the Workers Free versus `standard` usage-model discrepancy with authorized billing/plan evidence.
2. Confirm account-wide cost boundary, including Workers, Observability, DO, storage, tunnel/origin hosting and any provider.
3. Establish a genuinely zero-cost, reachable HTTPS origin and production ingress topology compatible with the single Android device.
4. Deploy only after the account cost gate is reconciled and deployment is explicitly authorized.
5. Complete public WSS TLS handshake and bidirectional frames through the actual Cloudflare ingress.
6. Verify owner Firebase token issuance, ticket one-time use, expiry, revocation, exact Origin and entitlement end-to-end.
7. Verify persistent Redis/alternative storage TLS, ACL, replay, ACK, restart, retention and reconnect using the actual production host.
8. Validate a real market-data provider, instrument coverage, timestamps, continuity and documented display/redistribution rights.
9. Run physical Android foreground/background, network loss/recovery, process restart and fresh-snapshot acceptance.
10. Record quota/soak measurements and recovery/rollback behavior without exceeding free allowances.

## Stage and schedule

- Stage 1: 30/40 provisional; criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 remain open.
- Gate 10: 0/10; locked.
- Stages 2–6: locked until Stage 1 40/40 and explicit owner authorization.
- Deadline: 24 December 2026; 21 calendar days remain on 3 December 2026.

## Non-actions

No Cloudflare API write, usage-model mutation, billing permission change, subscription/payment change, resource creation/deletion, Worker deployment, DNS/Tunnel change, Vercel deployment, provider activation, secret read/write, PR merge, Stage transition, indicator/Scanner Pair implementation, or APK release was performed.

**Final disposition:** CI checks GREEN for their executed scope. Cloudflare account-wide ZERO COST and public production WSS remain NOT ACCEPTED. Stage 1 remains 30/40 provisional; Gate 10 remains locked.
