# Batch 168 — Cloudflare Workers Free dashboard evidence reconciliation

Date: 2 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
PR #19: OPEN, DRAFT, UNMERGED
Scope: reconciliation of the owner-provided Cloudflare dashboard screenshot with prior read-only API observations. No account setting, subscription, payment method, Worker, route, deployment, or production data was changed.

## 1. New owner-provided dashboard evidence

The screenshot supplied in the project conversation shows:

- Cloudflare dashboard > Billing > Subscriptions.
- Product: Compute.
- Subscription: Workers Free.
- Status: Active.
- Payment method: No payment method on file.
- The page separately advertises “Upgrade to Workers Paid” at USD 5/month plus usage.

This is direct dashboard evidence that the Workers Free subscription is displayed as Active at the time of the screenshot. The upgrade offer is not evidence that the account has upgraded. “No payment method on file” is a useful additional safeguard signal, but does not by itself prove that every Cloudflare product/account is incapable of incurring charges.

## 2. Reconciliation against earlier API evidence

Batch 163 recorded that the account default usage model and both deployed Workers returned `standard`, while Billing Read API calls returned HTTP 403. The prior documentation correctly treated this as a paid-tier warning, not an invoice or definitive subscription record.

The new screenshot provides stronger direct evidence for the Workers subscription listing:
- Workers Free is shown Active.
- No payment method is shown on file.

However, the screenshot does not expose the account-level and per-Worker Usage Model settings. The previously observed `standard` values remain an unresolved contradiction and must not be silently discarded. The screenshot and the API response may refer to different settings/scopes or a stale/inconsistent account view; available evidence does not establish which explanation is correct.

## 3. Current Zero Cost determination

**Workers subscription UI: GREEN — Workers Free shown Active in owner screenshot.**

**Whole Cloudflare account / all possible billable products: AMBER — not fully certified.**

Reason:
1. The screenshot is direct evidence for the Workers subscription row only.
2. Usage Model API previously returned `standard` for account default and both Workers.
3. Billing Read permission remains unavailable, so invoices, subscriptions and billable usage cannot be independently reconciled through API.
4. No payment method on file reduces the available billing path but is not a complete guarantee against every contractual, account, or third-party charge.
5. No new deployment or invocation was made to test billing behavior.

Do not call the account “zero cost forever” based on one screenshot. The defensible statement is: **Workers Free is displayed Active and no payment method is on file; the Standard usage-model discrepancy remains open.**

## 4. Required read-only reconciliation

When dashboard access is available, inspect without changing settings:
1. Workers & Pages > Overview > Usage Model (account default).
2. Each deployed Worker > Settings > Usage Model.
3. Billing > Subscriptions (confirm Workers Free Active and inspect all other subscribed products).
4. Billing > Invoices (confirm whether any invoice exists).
5. Billing > Billable usage (usage-based charges; note that fixed subscriptions may be listed separately).

Do not click Upgrade, Start trial, Add payment method, Change usage model, or any purchase/activation control. Do not create test traffic or deploy to infer billing status.

## 5. Engineering controls retained

- No Cloudflare plan, subscription, usage model, payment method, spend limit, Worker, route, domain, or Durable Object was changed.
- No Worker invocation or synthetic soak test was run.
- No Vercel deployment was made.
- Second-timeframe allowlist remains empty and server setting defaults OFF.
- Provider selection remains blocked until a permanent no-cost entitlement, compatibility, and display/redistribution rights are documented.
- Synthetic lifetime probe remains explicitly non-market-data.
- PR #19 remains unmerged; this documentation does not authorize merge or production activation.

## 6. Stage status

| Area | Status | Evidence boundary |
|---|---|---|
| Workers subscription row | GREEN | Owner screenshot shows Workers Free — Active |
| Payment method | GREEN | Screenshot says no payment method on file |
| Account/per-Worker Usage Model | AMBER | Prior API value `standard` conflicts; dashboard detail not captured |
| Complete Cloudflare billing reconciliation | AMBER | Billing Read API 403; invoice/billable usage not independently read |
| Real compatible permanent free market-data source | AMBER | No provider approved |
| Public production WSS | AMBER | No deployed production ingress/provider E2E accepted |
| Stage 1 | AMBER | 30/40 provisional; ten owner criteria remain |
| Gate 10 | LOCKED | 0/10; not started |
| Stages 2–6 | LOCKED | Stage 1 acceptance and owner authorization required |

## 7. Decision

Treat the supplied screenshot as valid evidence that **Cloudflare Workers Free is currently displayed Active**. Do not describe it as proof that every Cloudflare resource is free forever while the Standard usage-model discrepancy and billing records remain unresolved. Preserve the current no-deployment/no-payment posture and close the remaining read-only reconciliation before any production ingress activity.
