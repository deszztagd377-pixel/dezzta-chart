# Batch 179 — Exact-head CI, five-lane WebSocket and zero-cost evidence update

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
PR: #19 — OPEN / DRAFT / UNMERGED
Exact head inspected: `ec7284076e0a7051acdca6fcd0576e5f4403eefc`

## Executive disposition

- **Repository CI at exact head: GREEN.**
- **Cloudflare dashboard Workers Free status: CONFIRMED from owner-provided screenshots.**
- **Account-wide zero-cost guarantee: NOT CERTIFIED; API/billing reconciliation remains open.**
- **Production WebSocket: NOT ACCEPTED / NOT DEPLOYED.**
- **Stage 1: 30/40 provisional; no automatic score increase.**
- **Gate10: 0/10, locked. Stages 2–6 remain locked.**

This update is evidence reconciliation, not a claim of production readiness. No source runtime, Cloudflare resource, deployment, billing setting, subscription, payment method, usage model, or secret was changed.

## Lane 1 — Exact-head CI verification

GitHub Actions run [#47038719523](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47038719523), run number 3068:
- Tested SHA: `ec7284076e0a7051acdca6fcd0576e5f4403eefc`.
- Workflow: completed / success.
- Job `Test and Build`: completed / success.
- All 42 substantive steps: completed / success.

The 42 steps cover secret-history scanning, work-branch deployment exclusion, Cloudflare ingress exposure guard, frontend dependency audit/tests/build, Cloudflare ingress contract and isolated Worker runtime tests, Tunnel Compose validation, Android host/publisher checks, backend tests, Redis TLS CA/hostname fixture, synthetic ACK/outbox/metrics benchmarks, container build/smoke test, fresh Trivy report and vulnerability gate.

Interpretation: this proves repository checks and build/scan outcomes for this exact SHA. It does not prove live public WSS, real upstream market data, external Firebase/Redis production configuration, or physical Android lifecycle behavior.

## Lane 2 — Cloudflare dashboard evidence

Five owner-provided screenshots were inspected in the project conversation:
- Product subscription screen explicitly shows `Workers Free — Active`.
- The same screen shows `No payment method on file`.
- Invoice page shows `No invoices`.
- Current-month Billable Usage shows `No data`.
- Spend Limits history shows `No activity yet`.

These are valid dashboard observations for the account and capture time. They confirm that the dashboard displayed Workers Free as Active and showed no payment method/invoice/usage entries in the captured views. They do not guarantee that all Cloudflare products are free forever or that no future usage can ever become billable.

## Lane 3 — Cloudflare API and billing reconciliation

The prior direct read-only inventory remains:
- Workers listed: `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`.
- No `dezzta-chart-production-ingress` Worker was present in the inventory.
- Both listed Workers returned `usage_model: standard`.
- Billing profile/history/usage/subscription reads returned HTTP 403 because the connected authorization lacks Billing Read permission.
- No billing permission, account plan, Worker usage model, payment method, or secret was changed.

Decision: the screenshot evidence confirms the dashboard's Workers Free label, while API usage-model metadata and missing Billing Read access remain unresolved. Do not infer Paid status solely from `standard`; do not certify account-wide zero cost until the account/subscription/billable-usage evidence is reconciled. Keep the current plan unchanged.

## Lane 4 — WebSocket ingress, protocol and backend

Exact-head CI provides green repository-level evidence for:
- Cloudflare ingress proxy contract and isolated synthetic Worker runtime.
- Origin/query/header restrictions and upstream handshake contracts represented by tests.
- Backend WebSocket proof-of-concept tests.
- Redis TLS CA and hostname validation fixture.
- Backend suite and synthetic ACK/outbox/metrics benchmarks.
- Container build, smoke test and vulnerability report gate.

Production acceptance is still blocked by absent external evidence:
- Public production WSS endpoint and verified production Origin.
- Actual owner Firebase identity, ticket issuance, expiry and revocation E2E.
- Durable external Redis replay/reconnect using the selected zero-cost host.
- Real market-data provider with verified pricing and redistribution rights.
- Physical Android foreground/background/network lifecycle test.

The existing `dezzta-chart-wss-lifetime-probe` is a synthetic echo/heartbeat probe. It is not a live market-data feed. The checked-in ingress proxy is not deployed to Cloudflare. No deployment was attempted.

## Lane 5 — Client lifecycle, quota and release guardrails

The existing repository and CI evidence cover:
- Seconds-based backend intervals OFF by default with an empty allowlist; explicit enable and allowlist are both required.
- UI second-interval preference is local-only and does not activate a provider or backend quota.
- Verified-live seconds timeframe set is empty; no live seconds interval is selectable.
- Chart stream lifecycle is gated by active chart tab, browser visibility and network connectivity; background/offline releases the stream and foreground recovery requests a fresh authenticated snapshot.
- Work branches are excluded from Vercel deployment by repository guard.
- No Vercel deployment or APK release was initiated.

## Zero-cost boundary

Cloudflare Workers Free documented limits are 100,000 requests/day and 10 ms CPU per invocation. The initial WebSocket upgrade counts as one request; established WebSocket messages are not individually counted as HTTP requests. This does not remove provider, hosting, Redis, persistent storage, logging, or account-level billing considerations.

No lifetime-free guarantee is possible because provider plans, quotas, terms and pricing can change. Project control remains: no paid product/provider activation, no plan upgrade, no payment-method change, no trial that auto-converts, and stop before any unverified billable path.

Official references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/network/websockets/
- https://developers.cloudflare.com/billing/understand/usage-based-billing/

## Stage and deadline governance

- Stage 1: 30/40 provisional; the prior outstanding criteria remain 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 pending their own acceptance evidence.
- Gate10: 0/10 and locked.
- Stages 2–6: locked until Stage 1 reaches 40/40 and owner explicitly authorizes transition.
- Final APK: Stage 6 only.
- Indicator implementation and Scanner Pair work remain deferred.
- PR #19 remains OPEN / DRAFT / UNMERGED.
- No merge, Cloudflare deployment, Vercel deployment, paid activation, or APK release was performed.
- From 3 December 2026 to 24 December 2026: 21 calendar days remain.

## Final disposition

**CI GREEN at exact head. Workers Free dashboard label CONFIRMED. Account-wide zero-cost and production WebSocket are still not accepted. Stage 1 remains 30/40 provisional.**

This record deliberately separates repository CI success from external production acceptance.
