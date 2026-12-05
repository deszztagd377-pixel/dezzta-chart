# Batch 178 — Exact-head CI acceptance and Cloudflare zero-cost reconciliation

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
PR: #19 — OPEN / DRAFT / UNMERGED
Exact head inspected: `75f5b52b4be340da1eeac0a69378992cf3283146`

## Executive disposition

**Repository CI: GREEN for the exact head and the checks actually executed.**
**Cloudflare account-wide ZERO COST: NOT VERIFIED.**
**Production WebSocket: NOT ACCEPTED.**
**Stage 1: remains 30/40 provisional; no score increase from this audit.**

This is a read-only verification and evidence record. No Worker was deployed, no Cloudflare configuration was changed, no Vercel deployment was initiated, no billing/subscription/payment setting was mutated, and no secret value was read or exposed.

## Lane 1 — Exact-head CI, inspected by job and step

GitHub Actions run [#47037552042](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47037552042), run number 3067:
- Exact tested SHA: `75f5b52b4be340da1eeac0a69378992cf3283146`.
- Workflow status: `completed`; conclusion: `success`.
- Job `Test and Build`: `completed / success`.
- All 42 substantive steps in the job completed successfully.

Inspected step families:
- Pinned Gitleaks download and all-reachable-refs/commit-history scan.
- Vercel `work/*` deployment exclusion guard.
- Cloudflare production ingress zero-cost exposure guard.
- Frontend dependency audit and source/bundle credential scans.
- Cloudflare ingress proxy contract, isolated synthetic Worker runtime, and Tunnel Compose validation.
- Frontend tests and build.
- Android host preflight and immutable preview publisher tests.
- Backend tests, Redis TLS CA/hostname fixture, synthetic ACK benchmark, SQLite outbox/metrics benchmarks.
- Backend dependency audit, container build, container smoke test, fresh Trivy report and vulnerability gate.

Interpretation: these tests establish repository contracts and build/scan outcomes at this SHA. They do not establish a live public WSS endpoint, production Firebase/Redis identity/replay, a real market-data provider, or physical Android lifecycle acceptance.

## Lane 2 — Direct Cloudflare account and Worker inventory

Read-only API inventory returned two Worker scripts:
1. `dezzta-chart-runner-relay`
2. `dezzta-chart-wss-lifetime-probe`

The production ingress script `dezzta-chart-production-ingress` was not present in this account inventory. Therefore the checked-in ingress proxy and its CI tests must not be described as a deployed production Worker.

For `dezzta-chart-runner-relay`, the API returned:
- Worker `usage_model: standard`.
- Script settings `usage_model: standard`.
- Workers.dev subdomain enabled; preview URLs disabled.
- Observability enabled; logs enabled; log sampling rate 1; invocation logs enabled; `persist: false`.
- Traces disabled; trace persistence metadata reports true, but traces are disabled.
- Two secret bindings are listed by name only: `CRON_SECRET`, `GITHUB_TOKEN`. No secret values were read.

For `dezzta-chart-wss-lifetime-probe`:
- Worker `usage_model: standard`.
- Workers.dev subdomain enabled; preview URLs disabled.
- No bindings were returned.
- This remains a synthetic probe, not a production market-data ingress.

The account metadata `type: standard` and each Worker `usage_model: standard` are distinct API fields. Do not interpret the account type as a plan name. Cloudflare's current Workers pricing documentation associates the Standard usage model with Workers Paid. The dashboard claim of Workers Free Active has not yet been reconciled with the API result. No usage-model change was attempted.

## Lane 3 — Usage and billing evidence

A read-only Cloudflare Observability usage query was made for 26 November 2026 00:00 UTC through 3 December 2026 12:00 UTC, timezone Asia/Jakarta:
- API response: success.
- Total returned events: 0.
- Breakdown: empty.

This is evidence that this Observability usage endpoint returned no events for that query window. It is not an account-wide invoice or subscription statement and does not establish that every Cloudflare product had zero billable usage.

Read-only requests to:
- `GET /accounts/{account_id}/billing/profile`
- `GET /accounts/{account_id}/billing/history`
- `GET /accounts/{account_id}/billing/usage`
- `GET /accounts/{account_id}/subscriptions`

were rejected with HTTP 403 because the connected authorization does not include the accepted Billing Read scope. No permission change or reconnection was initiated. Consequently invoice history, payment profile, account subscription status and billable usage remain unverified through this connection.

### Zero-cost conclusion

The combination of Workers `standard` usage-model metadata and unavailable Billing Read endpoints means account-wide zero-cost status cannot be certified. The owner-provided Workers Free dashboard screenshot remains pending because the owner has stated their upload limit is reached; this audit does not ask them to resend it now.

No lifetime-free guarantee is possible. Free tiers, quotas, terms and billing rules can change. The engineering control is to keep paid products/providers unactivated, avoid payment-method or plan changes, and revalidate before release.

## Lane 4 — WebSocket production acceptance

Accepted repository evidence at the exact head:
- Ingress proxy contract tests pass.
- Exact Origin preservation contract is covered.
- URL/query/header restrictions and upstream handshake behavior are covered by repository tests.
- Second-based subscriptions remain OFF by default, with an empty allowlist and explicit enable/allowlist requirements.
- Redis TLS fixture and backend tests pass.
- Synthetic Worker and ACK/replay-related benchmarks pass within their test harnesses.

Still not accepted:
- Public production WSS endpoint and configured production origin.
- Owner Firebase identity, ticket issuance, expiry and revocation against the actual project.
- Durable external Redis replay/reconnect against the owner's selected provider.
- Real upstream market-data feed with verified cost and redistribution rights.
- Physical Android foreground/background/network lifecycle test.

A synthetic echo/heartbeat endpoint is not a real market-data cable. Production activation remains blocked until all required external evidence exists and the cost boundary is independently verified.

## Lane 5 — Release governance and deadline

- Stage 1: 30/40 provisional.
- Gate 10: 0/10, locked.
- Stages 2–6: locked pending Stage 1 40/40 and explicit owner authorization.
- Final APK: Stage 6 only.
- Indicator development and Scanner Pair remain deferred; no directional price/market prediction feature is included in this stage.
- PR #19 remains OPEN / DRAFT / UNMERGED.
- No merge or production deployment is authorized by this audit.

From 3 December 2026 to 24 December 2026: 21 calendar days remain.

## Official Cloudflare references checked

- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers pricing and usage models: https://developers.cloudflare.com/workers/platform/pricing/
- Observability pricing effective 1 December 2026: https://developers.cloudflare.com/observability/pricing/
- Usage-based billing: https://developers.cloudflare.com/billing/understand/usage-based-billing/
- WebSocket request counting: https://developers.cloudflare.com/network/websockets/

Relevant current documented constraints:
- Workers Free: 100,000 requests/day and 10 ms CPU per invocation.
- The initial WebSocket upgrade counts as a request; messages over an established connection are not individually counted as HTTP requests.
- From 1 December 2026, Observability Free includes 0.5 GB ingestion/day and seven-day retention; Paid continues ingestion beyond included allowances at published rates. The observed zero-event result does not substitute for billing-profile access.

## Actions and non-actions

Completed:
- Rechecked exact PR head and terminal CI state.
- Inspected all substantive CI step outcomes.
- Re-read production ingress Wrangler config.
- Queried Cloudflare account Worker inventory, script settings, subdomain state and Observability usage read-only.
- Recorded billing-scope restrictions and unresolved plan discrepancy.

Not performed:
- No deployment.
- No source or Worker setting mutation.
- No billing, plan, payment method or usage-model mutation.
- No secrets read, printed, copied or rotated.
- No provider activation.
- No PR merge.
- No Stage gate transition.
- No APK build.

**Final disposition: repository CI GREEN; Cloudflare billing and production WSS remain unaccepted. Stage 1 remains 30/40 provisional.**
