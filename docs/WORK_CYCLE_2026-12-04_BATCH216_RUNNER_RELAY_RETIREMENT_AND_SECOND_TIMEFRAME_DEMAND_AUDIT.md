# DEZZTA CHART — Batch 216
## Runner Relay retirement audit, second-timeframe control truth, and WSS demand boundary
Date: 2026-12-04
Branch: `work/batch144-fresh-trivy-container-gate`
Pull request: #19 (draft; unmerged)

## Executive result

This batch corrects the project record around the cancelled 10-minute runner interval and closes a misleading UI statement about the second-timeframe preference.

- 🟢 Cloudflare Cron Trigger inventory: both inspected Workers have an empty schedule list at audit time.
- 🟢 Runner Relay classification: legacy/manual workflow-dispatch bridge, not a live market-data source and not an active Cron workload.
- 🟢 Default live-source configuration: `DATABENTO_LIVE_ENABLED=false`, empty live-symbol allowlist.
- 🟢 Default second-timeframe admission: `WEBSOCKET_LIVE_SECOND_TIMEFRAMES_ENABLED=false`, empty allowed timeframe list.
- 🟠 Second-timeframe preference: browser-local preference only; it is not a server-side provider kill switch.
- 🟠 Live provider demand: the existing demand coordinator is only wired to the `offline-fixture` WebSocket path. The configured provider manager can start its live supervisor from application lifespan when live settings are enabled.
- 🟠 Account billing: both remaining Cloudflare Workers report `usage_model=standard`; this conflicts with the previously supplied Workers Free dashboard evidence and is not resolved by the available Billing Read permission.
- 🔒 No deployment, plan change, Worker deletion, Worker settings write, or live data activation was performed.

## Lane 1 — Cloudflare Runner Relay: direct account inspection

Read-only Cloudflare API inspection of `dezzta-chart-runner-relay` established:

- The Worker still exists in the account.
- Its Cron Trigger API response was `schedules: []`.
- Its script is a fetch-only HTTP handler; no `scheduled()` handler is present.
- `GET /health` returns a standby status.
- `POST /trigger` is the only dispatch route. It requires the configured secret and sends a GitHub Actions workflow-dispatch request to the separate `dezzta-chart-runner` repository, workflow `preflight.yml`, on `main`.
- It has secret bindings named `CRON_SECRET` and `GITHUB_TOKEN`; secret values were not read or exposed.
- The separate `dezzta-chart-runner` repository contains five workflows; none declares a `schedule` trigger. Its recent Preflight run history shows `workflow_dispatch` events at 10-minute spacing on 2026-11-26, with the newest listed run at 14:10 UTC; the recent run list contains no `schedule` event and no later run. This matches the cancelled interval being historical rather than an active recurring workflow.
- Settings report `usage_model=standard`, observability enabled, and no tail consumers.

Interpretation: the cancelled 10-minute interval is not represented by an active Cloudflare Cron Trigger. The Worker remains as a manually callable legacy relay, but it is not part of DEZZTA CHART's market-data WebSocket path. No invocation was sent. No delete or configuration change was made.

The `dezzta-chart-wss-lifetime-probe` Worker was also inspected: its Cron Trigger list is empty; it remains a synthetic test/probe, not a production market-data feed.

## Lane 2 — Cloudflare usage-model and cost boundary

Both inspected Worker settings returned `usage_model=standard`. Cloudflare's official Workers pricing documentation states that the Standard usage model is available to Workers Paid plan users. This metadata must be reconciled with the previously supplied dashboard evidence showing Workers Free before any deployment or new Worker invocation is authorized.

The account-level Billing Read permission was not available in this connector session. No inference of zero charges is made from the unavailable billing endpoint. No paid plan was selected and no usage-model mutation was attempted.

Official references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/schedules/

## Lane 3 — Second-timeframe UI behavior

Source inspection found:

- `secondTimeframesEnabled` is persisted in browser `localStorage`.
- `verifiedLiveSecondTimeframes` is an empty set, so no second-based chart interval is selectable, even after local opt-in.
- The Settings control changes local preference and the selected chart timeframe; it does not call a backend provider-control endpoint.
- Backend ticket admission defaults to disabled and the allowed second-timeframe list defaults to empty.

A small UI copy correction was committed so the control no longer implies that switching it OFF proves upstream usage is stopped. The settings now explicitly distinguish local opt-out from server-side upstream lifecycle control.

Regression test added to assert that disclosure.

## Lane 4 — Provider demand and upstream lifecycle

Source audit found an existing `ProviderDemandCoordinator` with reference-counted leases, idempotent acquisition, retryable release, and tests for concurrent owners and stop failures.

However, the live application wiring is narrower than the abstraction:

- The coordinator is constructed with `InMemoryOfflineProviderAdapter`.
- WebSocket demand acquisition is currently used only for `provider_id == "offline-fixture"`.
- The live `ProviderManager` is started from application lifespan when source-mode runtime is selected.
- When configured for live operation, `ProviderManager.start()` starts the `ohlcv-1s` supervisor independently of a real WebSocket subscriber lease.

Therefore the coordinator's current tests prove offline-fixture lease semantics, not production upstream subscription control. This is a material production-readiness gap and is not marked green.

Important data-path constraint: `ohlcv-1s` is currently the source schema used by ingestion and timeframe aggregation. Turning off the one-second client interval does not necessarily permit stopping that shared upstream schema while larger intervals still depend on it. A correct server-side design must separate client delivery entitlement from the shared source-feed demand, and only stop the source when no active consumer requires that source. The implementation must be proven with provider start/stop counters and cancellation tests; a UI-only toggle is insufficient.

## Lane 5 — Exact-head source and test changes

Two source changes were made on the existing PR branch:

1. `src/components/SettingsPanel.tsx`: second-timeframe wording now states that the setting is local and does not start or stop the server upstream feed.
2. `src/components/SettingsPanel.test.tsx`: a regression test asserts the local-only disclosure.

No backend provider lifecycle code was changed in this batch. No production origin, owner Firebase identity, Redis runtime, or licensed live feed was added. No indicator or Scanner Pair feature was developed.

## CI and deployment evidence

The prior Batch 215 exact-head workflow run #47288404761 passed its purpose-specific checks, but it did not establish a public production WSS origin or a real market-data feed.

Run #47292836269 was observed running the backend test step at the time of the preceding checkpoint. This batch creates a newer source head; its exact-head CI result must be read from GitHub before accepting the copy/test change.

No Vercel deployment, Cloudflare Worker deployment, Cloudflare setting change, APK build, or APK release was performed.

## Gate and stage ledger

| Deliverable | Status | Evidence |
|---|---|---|
| Runner Relay Cron schedule cancellation | 🟢 | Direct API returned empty schedules |
| Runner Relay excluded from WSS production path | 🟢 | Source dispatches separate runner repo workflow |
| Default live provider OFF | 🟢 | Source defaults false and empty symbols |
| Default second-timeframe admission OFF | 🟢 | Source defaults false and empty allowlist |
| UI preference disclosure accuracy | 🟢 | Copy + regression test added; CI pending |
| Server-side upstream demand control | 🟠 | Live provider manager not wired to demand coordinator |
| Production ingress Worker | 🟠 | Not deployed |
| Public production origin | 🟠 | No verified owner-controlled origin |
| Real live data provider | 🟠 | No accepted permanent-zero-cost feed |
| Firebase + Redis owner E2E | 🟠 | Not demonstrated in owner environment |
| Android physical-device E2E | 🟠 | Not demonstrated |
| Cloudflare account-wide $0 proof | 🟠 | Standard usage metadata vs Free dashboard discrepancy; Billing Read unavailable |
| Stage 1 | 🟠 30/40 provisional | No score increase |
| Gate 10 | 🔒 0/10 | Locked until Stage 1 evidence is complete |
| Stage 2–5 | 🔒 | Stage order preserved |
| Stage 6 / final APK | 🔒 | No final APK |

## Next engineering order

1. Complete and test a production-capable provider-demand adapter without enabling any paid or live source.
2. Refactor provider lifecycle so source-feed startup and shutdown are explicitly lease-controlled, with shutdown confirmation and cancellation propagation.
3. Add route-level tests proving that the final lease release stops the upstream source, while other active timeframe consumers keep required shared source data alive.
4. Add a runtime status surface that distinguishes local preference, ticket admission, active subscriber demand, and upstream source state.
5. Reconcile `usage_model=standard` with the owner dashboard and billing evidence before any deployment or production invocation.
6. Obtain an owner-controlled production origin and verify Firebase/Redis runtime ownership before a public WSS test.

No claim of WSS 100%, Gate 10 completion, or Stage 1 completion is made in this batch.
