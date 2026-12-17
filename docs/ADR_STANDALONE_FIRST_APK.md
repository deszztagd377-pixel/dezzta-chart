# Architecture Decision Record — Standalone-First APK

Date: 2026-12-11
Status: ACCEPTED FOR ARCHITECTURE, IMPLEMENTATION STILL GATED
Applies to: DEZZTA CHART Android APK and its shared frontend
Official roadmap: Stages 1–6 only. This ADR does not create or renumber a project stage.

## Decision

DEZZTA CHART adopts a **Standalone-first, Online-capable, Server-optional** application architecture.

The Android APK must retain its charting and analysis capabilities without requiring a DEZZTA-owned backend process to be running. Cloudflare Workers/Durable Objects/D1 and the existing FastAPI/Docker backend remain optional service implementations; they are not mandatory runtime dependencies for local chart rendering, local preferences, drawing/workspace state, or analysis over data already available on the device.

This decision does not mean that live market data, provider authentication, cross-device synchronization, or remote account services can operate without a network or an authorized external service.

## Non-negotiable invariants

1. Preserve existing chart, timeframe, indicator, drawing, footprint, profile, replay, analytics, and UI contracts. Do not delete a feature or silently replace its implementation as part of server decoupling.
2. Do not label demo, generated, cached, delayed, indicative, or stale data as live exchange data. Preserve source, dataset, timestamps, freshness, and entitlement metadata.
3. Never synthesize OHLCV from indicative bid/ask/mid ticks and never fabricate bid/ask, volume, depth, footprint, or liquidation data.
4. No provider secret, Firebase service credential, signing key, or backend secret may be embedded in the APK. A client-visible provider key is not a secret and may only be used if the provider explicitly authorizes that client-side use.
5. No automatic provider activation. BIQUOTE remains disabled until the owner explicitly approves the applicable terms, permitted in-product display, caching, and redistribution constraints.
6. Offline mode must fail honestly: show locally available data with its provenance and age, or show an explicit unavailable state. Never silently fall back to synthetic candles in a production build.
7. Keep existing backend/API contracts available behind adapters while local capability is implemented and tested. Do not remove Cloudflare/FastAPI code or perform production cutover as part of this ADR.
8. Local persistence must use app-private storage, bounded retention, schema/version migration, corruption handling, and explicit cache freshness. Do not assume browser memory survives process termination.
9. Uninstall/device loss can remove app-private data. Export/restore and encrypted off-device backup are separate capabilities and must not be claimed until implemented and verified.
10. No paid infrastructure, market-data subscription, domain, or hosting plan is authorized by this decision.

## Current implementation facts (baseline audit)

- The Android workflow creates a temporary Capacitor 7 wrapper around the Vite `dist` directory and assembles a debug APK. The repository does not currently retain a checked-in Android native project in this branch.
- The APK workflow is frontend packaging; it does not bundle or supervise FastAPI, Redis, Docker, or a local backend daemon.
- The frontend already persists selected UI preferences through `window.localStorage`.
- The market-data snapshot and keyed series stores are in-memory stores. Their current validated backend snapshots do not become durable offline history merely because the APK is installed.
- The frontend has authenticated backend HTTP/WebSocket clients and Firebase integration. The BIQUOTE quote path and OHLCV path are remote-service paths, not local market-data providers.
- The native Cloudflare backend branch is an isolated optional service foundation. It is not currently wired as the mandatory APK origin and must remain fail-closed until its own production acceptance criteria are satisfied.
- The existing chart has development/demo candle handling. A production standalone build must not use demo fixtures as a substitute for real or locally cached market data.

These facts are repository-level observations, not Android device acceptance.

## Runtime capability boundaries

### Must work without DEZZTA backend

- App shell, navigation, chart rendering engine, timeframe selection and chart interaction.
- Indicators and analytics when a valid candle series is present locally.
- Drawing/workspace state and user preferences, subject to local persistence implementation.
- Replay over a valid historical series already stored or imported on the device.
- Honest offline/unavailable states when no suitable series is available.

### May require an external service or network

- Live quotes and live OHLCV delivery.
- Initial historical market-data downloads.
- Provider catalogue refresh and provider-side entitlements.
- Firebase sign-in, token refresh/revocation checks, and account-bound services.
- News, economic calendar, remote alerts, cloud backup, and cross-device synchronization.

A direct APK-to-provider connection is allowed only when the provider documents and permits client-side access, does not require a protected server secret, and its license permits the intended application use. Otherwise the optional backend must broker access.

## Implementation sequence — remains inside the existing Stage 1

1. **Baseline and dependency inventory:** enumerate all backend-dependent UI, services, endpoints, feature flags, provider contracts, and existing local state. Record exact source commit and tests.
2. **Capability boundary:** introduce explicit local/remote capability states without changing existing API contracts. Ensure chart and analysis UI can run without initializing Firebase or a backend when those services are not requested.
3. **Local persistence design:** choose app-private IndexedDB/Capacitor storage based on measured payload size, transaction needs, WebView support, and migration requirements. Do not add a second competing store.
4. **Validated history cache:** persist only real, licensed, validated OHLCV with provider/dataset/series identity, timestamps, freshness, and schema version. Add atomic writes, bounded retention, corruption recovery, and restore tests.
5. **Offline replay and analysis:** consume the same validated local series through the existing chart/indicator contracts. Preserve no-lookahead, chronological integrity, and source labeling.
6. **Optional online adapters:** keep remote authentication, provider streams, and backend services isolated behind explicit adapters and fail-closed feature gates.
7. **APK verification:** build an exact-commit APK; install and test on an actual Android device, including offline launch, process death/restart, cache recovery, network return, and online reconnect. CI APK success alone is not device acceptance.
8. **Production data acceptance:** verify an approved real provider path end-to-end. No sample fixtures or synthetic prices count as market-data acceptance.

No step may be marked complete without its stated evidence. Blockers remain open and are worked in order; they are not skipped.

## Stage governance

- The official six stages and their names/order remain unchanged.
- Stage 1 remains the active stage until its 40/40 acceptance and Gate 10 requirements are satisfied.
- Stage 2–6 remain gated by the existing roadmap. This ADR does not authorize indicator feature work or any later stage.
- The Stage 1 provisional score remains 30/40 and Gate 10 remains 0/10 until owner-controlled evidence is actually supplied and accepted.
- This ADR awards no acceptance points and does not claim the standalone migration is implemented.

## Acceptance criteria for this decision

- The APK can launch and use local chart UI without a DEZZTA backend URL or backend process.
- No unrequested Firebase/backend initialization blocks local features.
- No network is required to read locally persisted valid history or replay it.
- Local cached data is clearly labeled with source and age and is never represented as live.
- Online adapters reconnect safely without duplicating or corrupting local history.
- All existing tests pass, new offline/persistence tests pass, exact-head APK build succeeds, and actual-device acceptance is recorded.
- No feature/API contract regression, synthetic production data, secret leakage, paid service, or unauthorized deployment occurs.

## Rollback

Keep the existing remote adapters and previous app behavior available behind the existing configuration. If standalone/local persistence fails validation, disable only the new local capability path; do not delete the remote implementation or alter production routing.