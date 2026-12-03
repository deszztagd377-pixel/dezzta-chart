# Batch 183 — exact-head Cloudflare billing reconciliation and WebSocket acceptance

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
PR: #19 — OPEN / DRAFT / UNMERGED
Reviewed head before this report: `8e42c782b5a6ef5cfd588a34721a51cf7896a19d`

## Executive disposition

- Exact-head repository CI #3070: completed / success on the documentation head. The source/configuration parent `ff490fe5653737e996d1325a34267078e79270d7` has its own successful full CI #3069. The only change between that parent and the reviewed head was the Batch182 documentation file.
- Cloudflare production ingress: NOT DEPLOYED. Current account inventory does not list `dezzta-chart-production-ingress`.
- Cloudflare billing: NOT VERIFIED. Four read-only billing/subscription endpoints returned HTTP 403 because this connection lacks Billing Read.
- Important plan discrepancy: both listed Worker scripts report `usage_model: standard`; Cloudflare's current pricing documentation says the Standard usage model is available to Workers Paid users. This conflicts with the previously owner-reported dashboard label `Workers Free — Active`. It is not sufficient by itself to conclude an invoice or subscription exists, but it is a hard stop for claiming zero-cost account acceptance.
- No Worker, route, DNS, Tunnel, payment method, plan, usage model, subscription, secret, provider, or deployment was changed.
- Stage 1 remains 30/40 provisional; Gate 10 remains 0/10 locked; Stages 2–6 remain locked. No points are awarded by this report.

## Five distinct work lanes

| Lane | New evidence | Status |
|---|---|---|
| 1. Cloudflare resource inventory | Read-only account inventory returned exactly `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`. No `dezzta-chart-production-ingress` is present. | GREEN — inventory read completed; AMBER — production ingress absent |
| 2. Billing and plan reconciliation | GET requests to `/billing/profile`, `/billing/history`, `/billing/usage`, and `/subscriptions` each returned 403, explicitly requiring Billing Read. Both Worker script records contain `usage_model: standard`. | AMBER — account-wide zero-cost status not proven |
| 3. Cloudflare pricing and quota research | Current official docs list Free at 100,000 requests/day and 10 ms CPU per HTTP request. WebSocket messages over an established connection are not billed as additional HTTP requests; the initial upgrade is one request. | GREEN — official documentation reconciled; workload capacity still bounded |
| 4. WebSocket ingress / backend source audit | Worker route/method/query/header allowlists, HTTPS origin validation, Origin and Authorization preservation, WebSocket handshake pass-through, and bounded URL/query inputs are present with Node/Worker contract tests. Backend ticket store is single-use and 90-second TTL; in-memory store is explicitly non-production. | GREEN — repository contract evidence; AMBER — public origin, production Redis and owner Firebase E2E absent |
| 5. CI / release / governance | Run #3070 passed every substantive workflow step, including Gitleaks, Cloudflare ingress tests, frontend/backend suites, Redis TLS fixture, container build/smoke, Trivy enforcement and dependency audit. PR remains draft/unmerged; no APK or deployment. | GREEN — CI for tested source and docs head; AMBER — production acceptance not complete |

## Billing interpretation — important

Cloudflare's pricing documentation (last updated 18 November 2026) states:
- Workers Free is the default plan and includes limited usage.
- Workers Paid has a minimum account charge of USD 5/month.
- Users on Workers Paid have access to the Standard usage model.
- The Free model lists 100,000 requests/day and 10 ms CPU per invocation.
- A WebSocket connection is charged as its initial HTTP Upgrade request; messages routed over the established connection do not count as additional HTTP requests.

Official source: https://developers.cloudflare.com/workers/platform/pricing/

The Worker API inventory's `usage_model: standard` is therefore a material discrepancy that must be explained by Cloudflare account billing/plan records or by a current dashboard screenshot. Do not change the usage model to try to resolve the discrepancy. Do not deploy the application Worker while this billing ambiguity remains.

Cloudflare's spending-limit documentation also says the Workers spending limit excludes the monthly subscription fee, excludes separate product charges such as Durable Objects, KV and R2, and is not an exact maximum invoice because usage reporting/blocking is delayed. It is not a substitute for remaining on a confirmed no-cost plan.

Official source: https://developers.cloudflare.com/workers/platform/spend-management/

## Account inventory and billing API result

Read-only Worker inventory:
1. `dezzta-chart-runner-relay` — runner relay; not the DEZZTA market-data WSS ingress; metadata usage model `standard`.
2. `dezzta-chart-wss-lifetime-probe` — synthetic lifetime probe; not a real market-data service; metadata usage model `standard`.

No production ingress Worker was returned.

Read-only billing requests:
- `GET /accounts/{account_id}/billing/profile` — HTTP 403, Billing Read permission required.
- `GET /accounts/{account_id}/billing/history` — HTTP 403, Billing Read permission required.
- `GET /accounts/{account_id}/billing/usage` — HTTP 403, Billing Read permission required.
- `GET /accounts/{account_id}/subscriptions` — HTTP 403, Billing Read permission required.

No permission was requested or changed. No credential values were accessed. The owner previously said a new Workers Free screenshot would be supplied when upload limits permit; this report does not claim to have inspected that future screenshot.

## Exact CI interpretation

- PR head before this report: `8e42c782b5a6ef5cfd588a34721a51cf7896a19d`.
- Its parent/source head: `ff490fe5653737e996d1325a34267078e79270d7`.
- Compare confirmed exactly one file added between those commits: Batch182 documentation. No application source or runtime configuration changed in that interval.
- Source CI #3069: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47040606507 — completed / success at the exact source parent.
- Full CI #3070: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47042280992 — completed / success at the documentation head.
- The 42 substantive workflow steps all completed successfully, including ingress contract, synthetic Worker runtime, Redis TLS fixture, frontend/backend tests, container smoke, fresh Trivy report enforcement, Gitleaks and dependency audit.
- These tests do not deploy the Worker, create a public HTTPS origin, connect a real market-data provider, verify owner Firebase/Redis accounts, or exercise the physical Android device.

## Production WebSocket acceptance — current boundary

Repository-side WebSocket transport and backend protocol code are substantially present. Production acceptance remains blocked by independently verifiable external prerequisites:
1. Confirm the Cloudflare plan/billing discrepancy using Billing Read or the owner's current dashboard evidence.
2. Identify a genuinely no-cost backend compute and durable Redis arrangement. No paid trial, auto-converting free tier, or card-required plan is accepted.
3. Establish a real HTTPS origin and public WSS route only in the authorized release activation window; no origin is currently configured.
4. Run owner Firebase identity, ticket expiry/revocation and entitlement E2E.
5. Run external Redis TLS/ACL/persistence/replay/reconnect E2E.
6. Validate a real data feed with exact instrument coverage and documented display/redistribution rights. The existing Databento production path remains disabled under ZERO MONEY; no substitute is approved.
7. Validate reconnect/resnapshot and browser/Android lifecycle. Synthetic fixtures are not a live feed.

Seconds-based intervals remain OFF by default with an empty allowlist. The toggle protects upstream/backend throughput and data/bandwidth budgets; it does not reduce the HTTP request count for each message on an established WebSocket.

## Stage and cost guardrails

- Stage 1: 30/40 provisional; unchanged.
- Gate 10: 0/10; locked.
- Stages 2–6: locked pending Stage 1 40/40 and explicit owner authorization.
- Final APK: Stage 6 only.
- No indicators or Scanner Pair development.
- No Cloudflare or Vercel deployment, no merge, no provider activation, no billing/plan mutation, no payment method, no paid trial, no resource creation, and no secret access.
- Target date 24 December 2026: 21 calendar days remained on 3 December 2026. The date is a planning target, not a basis for bypassing acceptance gates.

**Final disposition:** repository CI GREEN for its executed checks; Cloudflare account-wide ZERO COST and public production WSS remain NOT ACCEPTED. The `standard` usage-model discrepancy must be resolved before any production deployment.
