# Batch 175 — ingress Origin regression guard and cost boundary

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
PR: #19 — OPEN / DRAFT / UNMERGED
Source/test commit: `becd36f0d9a73ad931ecdc399c56fd83438934ca`

## 1. Implemented in this batch

Added one regression test to `cloudflare/production-ingress/worker.node-test.mjs`:

- sends an exact browser `Origin: https://chart.example.com` header through the Worker proxy;
- captures the upstream Request;
- asserts the backend receives the unchanged Origin header.

Reason: backend HTTP ticket issuance and WebSocket acceptance enforce exact Origin allowlisting. The ingress allowlist already contains `origin`; this test locks that security contract against future header-filter changes.

The file was fetched back from the exact source commit and the new test snippet passed Node's JavaScript syntax check. **The complete Worker test suite and GitHub Actions were not executed in this session.** The GitHub commit workflow-run lookup returned no run for this SHA, so this change is not CI-accepted and must not be marked GREEN yet.

## 2. Five parallel workstreams — reconciled status

| Workstream | Current evidence | Status |
|---|---|---|
| Cloudflare ingress | Route/method/query/header allowlists and handshake pass-through have existing isolated tests. New Origin-preservation regression test added; exact-head runtime CI pending. | AMBER pending exact-head runtime CI; production public WSS not accepted |
| Backend auth/ticket/series | Exact Origin checks, single-use tickets, canonical series binding, entitlements and subscription-timeframe validation exist in source/tests. | GREEN for existing repository evidence; owner Firebase/public-origin E2E remains open |
| Ingestion/durability | Bounded ingestion, persistence, outbox, replay, cursor and recovery paths have existing isolated CI evidence. | GREEN for repository evidence; owner Redis/feed E2E remains open |
| Provider/real market data | Databento adapter source labels itself UNVERIFIED; fake SDK client tests do not prove a real SDK handshake. Production ZERO MONEY guard blocks its paid credentials/activation. | AMBER; no approved permanent-zero-cost, rights-compatible feed |
| Quota/billing/Android | Second-based intervals default OFF and require explicit enable plus allowlist. Existing PR evidence says the Android preference is local-only and the live-second selector remains empty. Billing connector cannot reconcile account-wide invoice/usage state; physical Android acceptance remains open. | GREEN for fail-closed source defaults; AMBER for account/device acceptance |

## 3. Cost model — official Cloudflare documentation

- Workers Free documents 100,000 requests/day and 10 ms CPU per invocation: https://developers.cloudflare.com/workers/platform/limits/
- A WebSocket upgrade counts as one Worker request; messages over an established connection are not each counted as requests: https://developers.cloudflare.com/workers/platform/pricing/
- Runtime updates can terminate existing WebSocket connections after a grace period of up to 20 minutes; crashes/resource pressure can interrupt earlier. Reconnect and state recovery are required: https://developers.cloudflare.com/workers/runtime-apis/websockets/
- Spending limits block new invocations after they take effect, but Cloudflare states reporting/blocking can be delayed and some charges are excluded; a spending limit is not a guaranteed maximum invoice: https://developers.cloudflare.com/billing/understand/faq/

Implication: a long-lived connection can reduce per-message request count, but does not remove the daily upgrade-request quota, CPU constraints, backend/provider costs, or reconnect requirements. The project must not infer lifetime-zero-cost from a Free label alone.

## 4. Billing-code review boundary

Read-only GitHub code searches in this pass returned no matches for common checkout/payment SDK terms (`stripe`, `paypal`, `paddle`, `lemonsqueezy`, `createCheckoutSession`, `payment_method`). This is a scoped search, not a complete proof that no billing-related logic exists: code search indexing and search terms have limits. No billing SDK, payment flow, plan, trial, secret, or payment method was added or activated.

Cloudflare account-wide billing remains unverified because the connected account's Billing read scope previously returned 403. The owner-provided Workers Free screenshot remains pending as already communicated; no request to re-upload is made in this batch.

## 5. Stage and deadline

- Target: 24 December 2026.
- Remaining from 3 December: 21 calendar days.
- Stage 1: 30/40 provisional; no score increase in this batch.
- Gate 10: 0/10, locked.
- Stages 2–6: locked pending Stage 1 acceptance and owner authorization.
- APK final release: Stage 6 only.
- Indicator development remains deferred.
- Scanner Pair remains deferred and is not implemented.

## 6. Next technical acceptance order

1. Obtain exact-head CI for `becd36f0d9a73ad931ecdc399c56fd83438934ca`; inspect the Worker test step itself, not just the workflow conclusion.
2. Verify the production ingress against an approved HTTPS origin without deployment until account usage/billing is reconciled.
3. Accept an actual permanent-zero-cost source with documented data display/redistribution rights and matching instrument coverage; do not substitute synthetic fixtures or free trials.
4. Validate real provider handshake and first normalized OHLCV bar in a non-billing-risk environment.
5. Complete owner Firebase ticket/entitlement/revocation, Redis durability/replay, public WSS, and physical Android network/background/reconnect acceptance.
6. Only after all WebSocket criteria pass, close the WebSocket checklist and evaluate Gate 10. No automatic Stage 2 transition.

**Disposition:** one ingress security regression test was added and syntax-checked. Its runtime suite is pending exact-head CI. No production readiness claim, Stage 1 points, deployment, provider activation, or billing change is made.
