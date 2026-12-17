# Batch 162 — Server-side second-timeframe quota guard and zero-cost audit (2 December 2026)

## Authoritative evidence

- Active branch: `work/batch134-websocket-evidence-reconciliation`.
- Source commit tested: `308851ef04d186818e6ecc9f6f51e0d737f8958c`.
- Exact-head CI: [Run #46894188502](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46894188502) — terminal SUCCESS, 45/45 steps.
- Frontend: 35 test files, 355 tests passed.
- Backend: 1,548 passed, 1 skipped, 6 warnings (55.55 seconds).
- Existing Cloudflare ingress/workerd/DO, Redis TLS, FastAPI WebSocket POC, dependency audit, container build/smoke and Trivy report steps completed. The CI is repository/fixture evidence, not a public production WSS acceptance.
- PR #18 remains OPEN and unmerged. No change to `main`.

## Implementation

Files changed:
- `backend/app/config.py`
- `backend/app/main.py`
- `backend/tests/test_config.py`
- `backend/tests/test_api.py`
- `backend/.env.example`

Server-side second-timeframe policy is now fail-closed:
- `WEBSOCKET_LIVE_SECOND_TIMEFRAMES_ENABLED=false` by default.
- `WEBSOCKET_LIVE_SECOND_TIMEFRAMES=` is empty by default.
- Supported explicit intervals are `1s`, `5s`, `15s`, `30s`, and `45s`.
- Enabling requires both the explicit boolean switch and a non-empty allowlist. Inconsistent, duplicate, or unsupported configuration is rejected at startup.
- Ticket issuance rejects non-allowlisted second-based intervals with HTTP 403.
- WebSocket subscription rejects non-allowlisted second-based intervals with close code 4403.
- Test fixtures explicitly enable the supported second intervals only for tests that exercise those paths. Production defaults remain OFF.
- This is a server quota guard only. It does not enable a provider, create a public endpoint, or make any second-level data source production-eligible. The frontend's verified live-second allowlist remains empty.

Verification history:
- The first run exposed an exception-boundary issue in ticket issuance and a mismatch between the new default-OFF policy and existing test fixtures.
- The ticket guard was moved outside the broad ticket-store exception handler so the intended 403 is preserved.
- API test fixtures now opt into second intervals explicitly; separate configuration tests verify production-safe defaults remain OFF.
- Final exact-head run #46894188502 completed successfully.

## Cloudflare read-only and billing reconciliation

Current read-only API inventory:
- Workers: `dezzta-chart-runner-relay`, `dezzta-chart-wss-lifetime-probe`.
- Account `default_usage_model`: `standard`.
- Both Worker usage models: `standard`.
- workers.dev subdomain enabled; preview URLs disabled.
- No custom Worker domains, named Tunnels, or Durable Object namespaces were returned by the inventory.
- The WSS lifetime probe is synthetic-only, not the DEZZTA live market-data service.

Billing API reads for billing profile, billing history, billing usage, subscriptions, spend policies, and billable usage returned HTTP 403 because the connected token lacks the accepted Billing Read permission. The account's current billing plan, subscriptions, invoices, and billable usage therefore remain unverified by API.

Cloudflare's official Workers pricing documentation says the Standard usage model is available to Workers Paid users and the Workers Paid plan has a minimum USD 5/month account charge:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/billing/manage/billable-usage/

This conflicts with the previously recorded dashboard screenshot showing the Workers Free plan selector as current. The API usage-model values and screenshot are not equivalent evidence; do not change any plan or usage model. Account-wide ZERO COST is NOT VERIFIED until Billing Read evidence and current dashboard billing/subscription records reconcile.

Repository billing-code inspection found no Stripe/Paddle/checkout/payment dependency in the root `package.json` or `backend/requirements.txt`, and no billing/checkout implementation in `backend/app/main.py`. This is limited to those inspected files, not a claim that every external account is free.

## Stage and release status

- Deadline: 24 December 2026; 22 calendar days remain as of 2 December.
- Stage 1: 30/40 provisional (75%); owner-environment criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 remain open.
- Gate 10: 0/10 formally validated and locked.
- Stages 2–6 remain locked pending Stage 1 40/40 and explicit owner authorization.
- Public production WSS, owner Firebase end-to-end verification, owner Redis durability/replay/ACK, real provider feed, Android lifecycle acceptance, public origin and soak/recovery evidence remain outstanding.
- No deployment, no paid service, no Cloudflare resource creation or plan change, no Vercel deployment, no interval automation.
- No indicator implementation, no Scanner Pair implementation, and no final APK release. Final APK remains Stage 6 only.

