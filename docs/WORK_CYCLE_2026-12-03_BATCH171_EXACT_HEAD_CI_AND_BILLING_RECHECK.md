# Batch 171 — exact-head CI acceptance and zero-cost billing recheck

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch at audit start: `work/batch144-fresh-trivy-container-gate`
PR #19: OPEN, DRAFT, UNMERGED
Audited head: `86820fdde9abd65bf660cfb479f53f18697bac11`
Deadline: 24 December 2026 — 21 calendar days remained on 3 December.

## 1. Executive result

This batch closes the stale CI evidence item from Batch 170 and performs a read-only Cloudflare billing/Worker inventory recheck. No application source, Worker, billing configuration, usage model, payment method, secret, deployment, or Vercel resource was changed.

- Exact-head GitHub Actions run #46921339776 is terminal SUCCESS for audited head `86820fd...`.
- Job `Test and Build` (ID `143605495124`) is terminal SUCCESS.
- All substantive workflow steps 1–40 and post-job steps 76–81 are recorded completed successfully.
- The workflow includes the production-ingress proxy contract test and a separate synthetic Worker proof. These validate repository fixtures and CI behavior, not a deployed public WSS endpoint or real provider market data.
- Cloudflare read-only inventory still returns two Workers: `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`. Both report `usage_model: standard`.
- Billing profile and billing history API requests still return HTTP 403 because this connector session lacks an accepted `billing:read` or `billing:write` OAuth scope.
- No Cloudflare deployment or billing mutation was attempted.

## 2. Lane A — exact-head CI evidence

Run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46921339776
Audited commit: `86820fdde9abd65bf660cfb479f53f18697bac11`
Run number: 3046
Workflow: `DEZZTA CHART - Automated Tests`
Job: `Test and Build`, ID `143605495124`

Result: **SUCCESS**.

Recorded successful substantive steps include:
- secret-history scan and dependency audits;
- Cloudflare production WebSocket ingress proxy contract test;
- isolated synthetic Worker proof and pinned local workerd test;
- Docker Compose ingress validation;
- Durable Object hibernation/alarms/per-series isolation tests;
- frontend unit tests and production build;
- Android host preflight and immutable preview publisher tests;
- isolated FastAPI WebSocket proof;
- Redis TLS CA/hostname fixture test;
- backend test suite;
- synthetic ACK, SQLite outbox, and metrics benchmarks;
- backend container build/smoke test and Trivy vulnerability gate.

Interpretation: this is green CI evidence for the repository state at the audited SHA. Synthetic fixtures and CI-host simulations do not establish production credentials, live provider delivery, owner-host persistence, public DNS/TLS, physical Android lifecycle behavior, or production soak capacity.

## 3. Lane B — ingress source and test contract

Batch 170 source remains unchanged at the audited head:
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/production-ingress/wrangler.jsonc`

The Worker source validates:
- exposed route/method allowlist;
- exact HTTPS public-origin shape and standard port;
- URL and query-value bounds;
- credential-bearing query rejection;
- duplicate and unapproved query rejection;
- WebSocket Upgrade requirement on the market-data route;
- loop prevention;
- upstream header allowlist and removal of spoofable forwarding headers;
- manual redirect handling and bounded upstream error response.

The Node regression suite recorded in Batch 170 is 9/9. The exact-head CI workflow additionally passed its ingress contract step.

Production boundary remains: the Wrangler config has `workers_dev: true`, and the Worker source has not been deployed as a public production ingress. No accepted public WSS URL, owner origin, DNS/TLS evidence, or real end-to-end handshake exists in this evidence set.

## 4. Lane C — Cloudflare billing and resource inventory

Read-only API recheck on 3 December:
- `GET /accounts/{accountId}/workers/scripts`: success; two Workers returned.
- `GET /accounts/{accountId}/billing/profile`: HTTP 403.
- `GET /accounts/{accountId}/billing/history`: HTTP 403.
- Billing API error: connector OAuth session was not granted an accepted `billing:read` or `billing:write` scope.

Worker inventory:
1. `dezzta-chart-runner-relay` — `usage_model: standard`.
2. `dezzta-chart-wss-lifetime-probe` — `usage_model: standard`.

Previously owner-provided dashboard evidence shows a Workers Free subscription marked Active, no payment method on file, and no invoices at the time of the screenshot. That dashboard evidence has not been re-supplied or re-captured in this batch.

### Billing interpretation

Cloudflare's current official Workers pricing documentation states:
- Workers Free: 100,000 requests/day and 10 ms CPU per invocation.
- Workers Standard: 10 million requests/month included, then $0.30 per additional million requests; CPU overage is separately priced.
- Workers Paid has a $5/month minimum account charge.
- A WebSocket connection is billed as one initial Upgrade request; messages routed through an established WebSocket are not each counted as requests.

The official API schema exposes `usage_model` values `standard`, `bundled`, and `unbound`; it does not expose a `free` usage_model value. Cloudflare's pricing docs associate Standard usage with Workers Paid, but the account dashboard previously showed Workers Free. The per-script `standard` field therefore remains a material discrepancy to reconcile, not sufficient by itself to assert that a paid subscription or invoice exists.

No usage model, subscription, payment method, spend limit, or Worker was changed. A Workers spending limit is not a complete invoice cap: Cloudflare states that reporting/blocking is delayed and some charges are excluded. It must not be treated as a guarantee against every charge.

Official sources:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/billing/understand/faq/
- https://developers.cloudflare.com/api/typescript/resources/workers/

## 5. Lane D — real WebSocket and provider readiness

Source and CI acceptance are not equivalent to production service acceptance.

Still not evidenced:
1. A deployed Cloudflare production ingress and owner-controlled public DNS/TLS endpoint.
2. A reachable owner backend origin and real edge-to-origin WebSocket handshake.
3. Firebase token verification, expiry/revocation and entitlement denial against the real owner project.
4. Owner Redis TLS/ACL/private network/persistence/recovery.
5. A compatible real market-data provider with perpetual no-cost terms and documented display/redistribution rights.
6. Browser and physical Android E2E, including reconnect, process recreation, offline recovery, and token renewal.
7. Production metrics, independent alert delivery, incident acknowledgement and recovery drill.

The `dezzta-chart-wss-lifetime-probe` remains a synthetic echo/heartbeat probe. It is not a market-data feed and must not be described as a real copper-wire production data source.

## 6. Lane E — stage gates and delivery controls

- Stage 1: **30/40 provisional**, unchanged.
- Outstanding owner-environment criteria: 8, 20, 25, 30, 31, 34, 35, 36, 38, 39.
- Gate 10: **0/10, locked**.
- Stages 2–6: locked until Stage 1 reaches 40/40 and Gate 10 is validated.
- Final APK: Stage 6 only.
- No indicator feature development.
- No Scanner Pair implementation.
- No provider activation.
- No production deployment.
- No Vercel deployment.

The 30/40 score is not raised by CI because CI cannot produce owner-environment evidence.

## 7. Evidence-based status

| Work item | Status | Evidence / remaining proof |
|---|---|---|
| Ingress source hardening | GREEN | Audited source and regression suite |
| Exact-head repository CI | GREEN | Run #46921339776, job SUCCESS |
| CI synthetic WebSocket fixtures | GREEN | Named workflow steps completed |
| Public production WSS endpoint | RED / NOT ACCEPTED | No deployed ingress, public DNS/TLS or real handshake |
| Real provider data | RED / NOT ACCEPTED | No perpetual no-cost compatible source and rights evidence |
| Cloudflare account-wide zero-cost certification | BLOCKED | Dashboard/API discrepancy; Billing API 403 |
| Stage 1 | 30/40 provisional | Ten owner-environment criteria remain |
| Gate 10 | LOCKED | 0/10 |
| Stages 2–6 | LOCKED | Stage 1 and Gate 10 prerequisites |

Status colors describe evidence, not desired appearance. No missing production evidence is relabeled green to satisfy a presentation preference.

## 8. Governance

PR #19 remains OPEN, DRAFT and UNMERGED. No automatic merge is authorized. No account mutation, deployment, billing change, provider selection, or secret handling was performed in this batch.

Batch 171 closes the exact-head CI evidence gap recorded in Batch 170. It does not certify WebSocket production readiness, Stage 1 40/40, Gate 10, or account-wide lifetime zero cost.
