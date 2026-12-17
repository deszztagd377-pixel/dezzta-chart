# Batch 163 — Five-lane WebSocket, quota-toggle, Cloudflare billing and release audit
Date: 2 December 2026. Branch: work/batch134-websocket-evidence-reconciliation. PR #18 remains OPEN and unmerged.

## Executive decision
This is a five-lane reconciliation. No application source, Cloudflare resource, account setting, billing setting, deployment, or production data was changed. Backend second-timeframe protection is implemented and exact-source CI passed. The UI preference toggle already exists, but is not a live-feed activation switch. Both deployed Cloudflare Workers report usage_model=standard. Cloudflare's official pricing docs associate Standard with Workers Paid users, except for contract-specific Enterprise accounts. Billing Read API is denied, so ZERO COST cannot be certified; treat the account as potentially paid until reconciled.

## Lane A — Backend WebSocket and quota guard
Inspected backend/app/config.py, backend/app/main.py, backend/tests/test_config.py, backend/tests/test_api.py and backend/.env.example.
- WEBSOCKET_LIVE_SECOND_TIMEFRAMES_ENABLED defaults false.
- WEBSOCKET_LIVE_SECOND_TIMEFRAMES defaults empty.
- Allowed intervals are 1s, 5s, 15s, 30s and 45s.
- Both explicit enable and non-empty allowlist are required.
- Invalid, duplicate or inconsistent config is rejected at startup.
- Ticket issuance rejects unapproved second intervals with HTTP 403.
- WebSocket subscription rejects them with close code 4403.
- Test fixtures opt in explicitly; production defaults remain OFF.
This protects the server policy; it does not create a provider feed, public endpoint or remotely controllable UI server setting.

## Lane B — Existing ON/OFF preference and stream lifecycle
Inspected src/App.tsx, src/components/SettingsPanel.tsx, src/components/TimeframeSelector.tsx, src/components/CandlestickChart.tsx and src/services/ohlcvStreamLifecycle.ts.
- Settings already contains “Allow second-based intervals”, defaults OFF and persists the preference locally.
- Turning it ON does not make seconds selectable: verifiedLiveSecondTimeframes is deliberately empty.
- The UI preference and backend environment allowlist are separate controls.
- Batch 156 already releases the chart WebSocket supervisor lease when the Chart tab is inactive, page hidden or device offline, then reacquires it when active/visible/online.
- This is automatic lifecycle pause, not a manual pause control. No second-level feed currently connects.
The correct conclusion is that the requested second-timeframe preference toggle already exists; do not add a misleading switch that appears to activate an unverified provider.

## Lane C — Cloudflare WSS production reality
Read-only inventory lists only dezzta-chart-runner-relay and dezzta-chart-wss-lifetime-probe. No custom Worker domains or Durable Object namespaces were returned. workers.dev is enabled; preview URLs are disabled. The lifetime probe is synthetic echo/heartbeat, not a real market-data feed. No deployed dezzta-chart-production-ingress Worker was found. Repository wrangler config is source, not deployment proof. Public DEZZTA WSS and real provider ingestion remain unaccepted.

## Lane D — Billing and zero-cost
Live API facts:
- Account default usage model: standard.
- Both deployed Workers' usage-model endpoint: standard.
- Billing profile/history/usage/subscriptions/spend-policies/billable-usage reads: HTTP 403 due missing Billing Read permission.
- No billing setting, plan, subscription or usage model was modified.

Official sources:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/

Cloudflare states Workers Paid users have access to Standard usage model and Workers Paid has a minimum USD 5/month account charge. Enterprise accounts can have contract-specific usage models. Thus standard is a strong paid-tier warning signal, not an invoice or definitive account subscription record. This conflicts with the previously recorded dashboard screenshot indicating Free.

Verdict: ZERO COST NOT VERIFIED; treat account as potentially paid. No deployment or further Worker invocation until plan, subscriptions, invoices and spend policies can be reconciled. Do not switch usage model or plan. No trials, paid subscriptions, payment methods, top-ups or paid hosts. Source inspection found no Stripe/Paddle/checkout dependency in root package.json or backend/requirements.txt and no checkout implementation in backend/app/main.py; this limited source scan cannot prove external accounts are free.

## Lane E — Stage gates, CI and Android
- Source CI #46894188502: terminal SUCCESS, 45/45 steps, source HEAD 308851ef04d186818e6ecc9f6f51e0d737f8958c.
- Frontend: 35 test files / 355 tests passed.
- Backend: 1,548 passed, 1 skipped, 6 warnings.
- Documentation CI #46895517011: terminal SUCCESS, 45/45 steps, docs HEAD 0d349f59e7b1595f934976f0fa332bed46f7bf5f.
CI includes repository tests, isolated Worker/workerd/DO fixtures, Redis TLS fixture, container build/smoke and scans. It does not prove public WSS, real provider feed, owner Firebase, owner-host Redis, Android OS lifecycle or production load/soak.

Stage 1 remains 30/40 provisional (75%). Outstanding owner evidence:
- 8: owner-host secret injection, permissions, runtime exposure and rotation.
- 20: real no-billing Firebase sign-in, expiry/revocation, entitlement denial, ticket exchange and browser/Android reconnect.
- 25: owner-host Redis TLS, ACL, private binding, persistence and recovery.
- 30: restore actual application DB to a fresh destination and verify records.
- 31: encrypted off-host backup, separate key custody and successful key-recovery restore.
- 34: owner-host persistent volume, restart durability, disk pressure and recovery.
- 35: backend runtime on existing owner hardware and health/secret-injection evidence.
- 36: authenticated public HTTPS/WSS through owner ingress with browser and Android E2E.
- 38: durable metrics, retention, dashboard, independent alert and recovery evidence.
- 39: delivered alert, acknowledgement, escalation and incident-recovery drill.

Gate 10 remains 0/10 and locked. Stages 2–6 remain locked until Stage 1 is 40/40 and owner explicitly authorizes. Final APK remains Stage 6 only; current Android workflow produces a frontend-only debug APK, not an integrated backend deployment.

## Governance and deadline
- 24 December 2026 deadline; 22 calendar days remain from 2 December.
- PR #18 OPEN/unmerged; main unchanged.
- No Vercel or Cloudflare deployment, resource creation, plan change, paid subscription or production mutation.
- No 10-minute automation.
- No indicator development, Scanner Pair, Gate 10 validation, Stage 2 work or final APK release.
- Android-only workflow: repository CI can run in GitHub; owner-host and physical-device acceptance remain separate.

## Status
| Workstream | Status | Evidence / boundary |
|---|---|---|
| Backend second-timeframe guard | 🟩 Implemented and CI-tested | Default OFF; allowlist empty |
| Settings ON/OFF preference | 🟩 Present | Local preference only; no provider/server activation |
| Chart tab lifecycle pause | 🟩 Implemented and CI-tested | Releases lease when inactive/hidden/offline |
| Cloudflare public production WSS | 🟨 Not accepted | No deployed DEZZTA ingress/provider feed |
| Cloudflare zero-cost account | 🟨 Unverified; paid-tier warning | Standard usage model; Billing Read 403 |
| Stage 1 | 🟨 30/40 provisional | Ten owner criteria remain |
| Gate 10 | 🟨 0/10, locked | Not validated |
| Stages 2–6 / final APK | 🔒 Locked | Stage 1 acceptance and authorization required |
