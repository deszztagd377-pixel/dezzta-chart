# Batch 192 — Ingress body-bound enforcement and Cloudflare usage-model reconciliation

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
Starting head: `96744dcf3a1bda1938a5a0b30db1e78e687d0e1c`

## 1. Ingress hardening implemented

The Cloudflare production-ingress ticket route now enforces:
- `application/json` media type.
- Numeric-only Content-Length syntax.
- 16 KiB maximum declared Content-Length.
- A streaming byte counter that rejects oversized bodies even when Content-Length is absent or understated.
- No origin forwarding when the body exceeds the cap.
- Reconstructed upstream request from the bounded byte array; untrusted Content-Length is not forwarded.

Regression tests added for missing media type, malformed and oversized Content-Length, the exact declared boundary, oversized streaming bodies with absent/understated length, and exact 16 KiB forwarding.

The 16 KiB threshold is an application-level limit chosen for a small ticket request; it is not a Cloudflare plan limit. Source and tests were changed together. CI evidence is required before this is marked test-verified.

## 2. Cloudflare usage model: live read-only findings

The connected Cloudflare session returned:
- Account Workers settings: `default_usage_model: standard`.
- Runner Relay usage model: `standard`.
- WSS lifetime probe usage model: `standard`.
- Account subscriptions endpoint: HTTP 403 because this connection lacks Billing Read.
- Runner Relay Observability enabled, 100% sampling, query-string redaction false, persistence false.
- WSS lifetime probe has no Observability block.

Cloudflare's API usage-model endpoint exposes only `standard`, `bundled`, and `unbound`; it does not expose a `free` value. The separate Free/Paid subscription is an account billing state. Cloudflare's official pricing documentation states Workers Free is the default plan, Workers Paid has a $5/month minimum, and Standard usage model is available to Workers Paid users. Legacy Bundled/Unbound models are deprecated.

Previously supplied dashboard evidence indicates Workers Free Active, but the API returns Standard for the account default and both scripts. The subscription endpoint is unreadable from this session. These facts are inconsistent; the API's Standard field alone is not proof of an active $5 subscription, and the dashboard screenshot alone does not reconcile every billing record.

Do not set `bundled` or `unbound` as a supposed Free switch. Those are legacy usage models, not the Free plan. No Cloudflare setting, subscription, payment, or billing resource was changed.

## 3. Why the Billing menu/data may be absent

Cloudflare documents the Billable Usage dashboard as available only to Pay-as-you-go accounts and requiring Billing Read. Its absence does not prove zero usage, no invoice, no debt, or no subscription. The existing local API results remain incomplete; this connected session cannot read subscriptions.

## 4. Zero-cost boundary

- No payment method changed.
- No subscription created, upgraded, downgraded, or cancelled.
- No paid provider, paid hosting, deployment, or Cloudflare resource mutation.
- No Vercel deployment.
- Pair remains OFF.
- No account-wide zero-cost certification claimed.

## 5. Exact-head acceptance

CI must be inspected for the new ingress streaming-boundary cases, backend regression suite, security scan, job conclusions, and skipped tests. Even a successful CI run does not prove public origin, live WSS handshake, billing state, provider redistribution rights, or Android lifecycle acceptance.
