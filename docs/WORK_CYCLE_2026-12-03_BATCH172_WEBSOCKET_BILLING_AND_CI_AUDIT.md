# Batch 172 — WebSocket, Cloudflare billing and CI evidence checkpoint

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN, DRAFT, UNMERGED  
Exact source head inspected: `8325e940471227fac4c44cc84f21d01e90774707`  
Deadline target: 24 December 2026 (21 calendar days remaining from 3 December).

## 1. Executive result

This batch performed five independent workstreams: CI/security, Cloudflare account billing reads, Cloudflare ingress source, backend/provider configuration, and browser/Android WebSocket lifecycle.

- The Gitleaks history scan now completes successfully on the current CI run after the narrowly scoped fingerprint baseline was added for one reviewed documentation false positive.
- CI run `46996887782` is still `in_progress`; its backend test step is running. The run is not certified as complete or successful. Steps 1–27 completed successfully; steps 28–40 and cleanup were not yet terminal at the last check.
- Read-only Cloudflare API calls confirm two deployed Worker scripts and both return `usage_model=standard`.
- Billing profile, history, usage, subscriptions and spend-policy reads return HTTP 403 because the connected Cloudflare OAuth session lacks Billing Read scope. No billing or subscription write was attempted.
- The account-specific dashboard evidence recorded in Batch 168 says Workers Free / Active and no payment method on file. That evidence conflicts with the API usage-model values and must remain unresolved; neither source is discarded.
- The production-ingress Worker source exists in Git, but it is not among the two deployed Worker scripts. The live public WSS route and actual provider feed are therefore not established.
- No deployment, paid-plan selection, billing mutation, payment action, Worker invocation, or provider activation was performed.

## 2. CI and security workstream

Current workflow:
- Run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46996887782
- Run ID: `46996887782`
- Commit: `8325e940471227fac4c44cc84f21d01e90774707`
- Job: `Test and Build`
- Job ID: `143878796755`
- Last observed state: `in_progress`; step 28, `Run backend tests`, was in progress.

Completed workflow steps 1–27 include:
- pinned Gitleaks download and verification;
- full reachable Git refs/history scan;
- frontend dependency installation and audit;
- Cloudflare ingress contract tests;
- synthetic Worker and pinned workerd proof;
- Tunnel Compose validation;
- Durable Object hibernation, alarms and per-series isolation;
- frontend tests and build;
- frontend bundle secret scans;
- read-only Android host preflight and immutable preview publisher tests;
- isolated FastAPI WebSocket proof;
- Redis TLS CA/hostname fixture;
- synthetic WebSocket ACK benchmark artifact.

The Gitleaks baseline is one exact fingerprint entry for a reviewed prose false positive in the Batch 171 documentation. It does not disable the scanner or add a broad path/rule exclusion. The CI workflow was also adjusted to emit redacted finding metadata when the history scan returns a finding; credential values are intentionally excluded.

**CI conclusion at checkpoint: IN PROGRESS — NOT YET TERMINAL.** The previous exact-head CI run `46921339776` succeeded, but it is not a substitute for this current head.

## 3. Cloudflare billing and account verification

Read-only Cloudflare API checks performed in this batch:

| API read | Result |
|---|---|
| List Worker scripts | SUCCESS |
| Worker `dezzta-chart-runner-relay` usage model | `standard` |
| Worker `dezzta-chart-wss-lifetime-probe` usage model | `standard` |
| Billing profile | HTTP 403 — Billing Read scope unavailable |
| Billing history | HTTP 403 — Billing Read scope unavailable |
| Billable usage | HTTP 403 — Billing Read scope unavailable |
| Subscriptions | HTTP 403 — Billing Read scope unavailable |
| Spend policies | HTTP 403 — not authorized by current connector session |

The two usage-model GET calls returned valid API payloads with `usage_model=standard`. Cloudflare's current Workers pricing documentation states that the Standard usage model is available to Workers Paid users; Free has a separate 100,000 requests/day tier and 10 ms CPU per invocation. This is a material discrepancy against the account screenshot recorded in Batch 168 showing Workers Free Active and no payment method on file.

Do not change the usage model. Do not attempt to set `free`: it is not a valid usage-model enum. Do not use legacy `bundled` or `unbound` as a workaround. No mutation is justified while the account evidence conflicts.

Official references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/billing/manage/spend-management/
- https://developers.cloudflare.com/billing/understand/faq/

Billing conclusion: **Workers Free dashboard evidence remains recorded, but whole-account zero-cost certification is OPEN.** A Workers spending limit is not a guaranteed invoice cap: Cloudflare documents reporting/enforcement delays and excluded charges. It must not be represented as a hard maximum bill.

## 4. WebSocket ingress workstream

Inspected `cloudflare/production-ingress/worker.mjs` and `wrangler.jsonc`.

Source contract includes:
- explicit route/method allowlist for health, ticket issuance and market-data WebSocket;
- HTTPS-only configured origin, standard HTTPS port, no userinfo/query/fragment;
- rejection of loopback, private, local, workers.dev and malformed hostnames as production origins;
- URL/query length bounds, exact query allowlist, duplicate-value rejection and credential-like query rejection;
- mandatory WebSocket Upgrade on the market-data route;
- strict upstream request-header allowlist and manual redirect behavior.

The Wrangler file still has `workers_dev: true` and `preview_urls: false`. This is configuration source, not evidence that a production ingress has been deployed. The account inventory lists only the two scripts above; it does not list `dezzta-chart-production-ingress`.

Therefore:
- ingress source contract: present;
- isolated ingress tests: completed successfully in the current CI steps 10 and 14;
- public production WSS endpoint: NOT ESTABLISHED;
- edge-to-real-origin handshake: NOT ESTABLISHED;
- real provider data: NOT ESTABLISHED.

## 5. Backend/provider and timeframe controls

Inspected `backend/app/config.py` and `backend/app/main.py`.

- Second-based WebSocket intervals default OFF.
- The server requires both explicit enablement and a non-empty allowlist.
- The allowlist is validated against supported intervals; configuration inconsistency is rejected.
- Production configuration explicitly rejects Databento credentials or provider-enable flags under the repository's ZERO MONEY policy.
- The frontend's second-interval setting is only a saved opt-in preference; it does not activate a feed or bypass the empty verified interval list.

This means the repository has a real authenticated WebSocket transport contract, but no approved no-cost production market-data provider is currently enabled. Synthetic fixtures remain test-only and must not be represented as market data.

## 6. Client lifecycle and Android workstream

Inspected:
- `src/services/ohlcvWebSocketClient.ts`
- `src/services/ohlcvStreamSupervisor.ts`
- `src/services/ohlcvStreamLifecycle.ts`
- `src/components/SettingsPanel.tsx`

Source contains:
- HTTPS-to-WSS conversion for production;
- short-lived ticket authentication and renewal;
- snapshot/watermark validation, replay and cursor handling;
- heartbeat and reconnect bounds;
- explicit terminal handling for authentication, authorization and protocol-policy close codes;
- lease release when the chart is inactive, page hidden or device offline;
- second-based interval preference default OFF.

CI has a read-only Android host preflight and immutable preview-publisher test. These are not physical Android install/lifecycle acceptance and do not produce the final APK. Final APK remains Stage 6 only.

## 7. Stage and cost governance

- Stage 1: 30/40 provisional (75%); no new points awarded by this batch.
- Gate 10: 0/10, locked.
- Stages 2–6: locked until Stage 1 is accepted at 40/40 and the applicable authorization is given.
- Production WebSocket: not 100% accepted; public ingress, real origin/provider and owner-environment acceptance remain absent.
- Scanner Pair: not started; feature work remains deferred. No directional price-prediction/trading signal implementation is included in this batch.
- Indicators: no development.
- Final APK: Stage 6 only.
- No Vercel deployment, Cloudflare deployment, plan upgrade, trial, payment-method addition, spend-policy change, DNS/Tunnel/DO creation, or paid provider was initiated.

## 8. Status matrix

| Workstream | Status | Evidence |
|---|---|---|
| Gitleaks history scan | GREEN | Current run step 5 success |
| Frontend audit/tests/build | GREEN | Current run steps 9, 16, 18 success |
| Cloudflare ingress contract tests | GREEN — TEST SCOPE | Current run steps 10, 14 success; isolated tests |
| Redis TLS fixture | GREEN — FIXTURE SCOPE | Current run step 26 success |
| Backend test suite | IN PROGRESS | Current run step 28 |
| Outbox/metrics/container/Trivy gates | PENDING | Current run steps 29–40 |
| Worker inventory and usage-model reads | GREEN — READ ONLY | Two scripts; both standard |
| Workers Free subscription screenshot | GREEN — SCREENSHOT SCOPE | Batch 168 owner screenshot |
| Billing API/account-wide reconciliation | BLOCKED | Billing Read OAuth scope unavailable; 403 |
| Production ingress deployment | NOT DONE | No deployment performed; Worker absent from inventory |
| Public production WSS and real provider | NOT ACCEPTED | No real origin/provider E2E evidence |
| Stage 1 | 30/40 PROVISIONAL | Ten owner-environment criteria remain |
| Gate 10 | LOCKED — 0/10 | Not validated |

## 9. Next execution order

1. Recheck run `46996887782` until it reaches a terminal state; inspect every completed step and the Trivy report artifact, not only the top-level conclusion.
2. Keep billing reads strictly read-only. Billing API certification requires the existing connection to be granted Billing Read; no Billing Write permission is needed for this audit.
3. Reconcile the Workers Free screenshot with the two Standard usage-model API values through account-level billing records before any production Worker deployment.
4. Keep production WebSocket activation deferred until an accepted no-cost provider, public origin, TLS/WSS route, Firebase owner project and durable shared Redis topology exist.
5. Do not award Stage 1 points from source or CI alone. Require owner-environment evidence for the ten outstanding criteria before Gate 10.
