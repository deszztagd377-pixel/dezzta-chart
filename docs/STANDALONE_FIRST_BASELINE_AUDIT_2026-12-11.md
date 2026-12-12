# Standalone-first baseline dependency audit

Date: 2026-12-11
Audited source commit: 391c1e044b66e01c752eea9288c85ebbdbab33a4
Branch: work/cloudflare-native-backend
Scope: Stage 1 implementation sequence item 1 (baseline and dependency inventory).
Status: INVENTORY RECORDED; no implementation acceptance points awarded.
Cost: ZERO COST.

## Executive result

The repository already has a substantial remote market-data client and chart/indicator pipeline, but it does not yet have a durable local OHLCV history repository. The current chart snapshot stores are process-memory JavaScript stores. UI preferences and a durable WebSocket consumer identifier use localStorage, which is not a substitute for a validated OHLCV database.

The Android workflow creates a temporary Capacitor 7 wrapper around the Vite build. The checked-in source does not currently provide a maintained native Android project or an implemented Room/SQLite history layer.

The standalone-first migration is therefore not implemented. Do not claim offline historical replay, process-restart history recovery, or backend-independent authenticated chart operation as accepted.

## Dependency inventory

| Area | Current source boundary | Observed dependency | Standalone-first implication |
|---|---|---|---|
| App shell and navigation | src/App.tsx | React/Vite UI; preferences read/write localStorage | Can remain local; browser/WebView storage errors need explicit handling. |
| Auth lifecycle | src/main.tsx, src/auth/AuthProvider.tsx, src/services/firebase.ts | AuthProvider wraps the entire App and starts Firebase auth observer on mount; config is read from VITE_FIREBASE_* | Firebase is currently initialized eagerly when configured, even before the user requests an account-bound feature. A lazy/optional auth boundary is required before claiming Firebase-independent local mode. |
| OHLCV snapshot | src/services/ohlcvClient.ts | HTTP request to configured backend base URL with fresh Firebase ID token | Remote-only today; needs a remote adapter and a separate local repository read path. |
| OHLCV live stream | src/services/ohlcvWebSocketClient.ts, src/services/ohlcvStreamSupervisor.ts, src/services/ohlcvWebSocketTicket.ts | Authenticated WebSocket ticket, Firebase token refresh, backend stream, cursor/replay protocol | Online capability; keep existing contract. Local cache must not impersonate a live stream. |
| BIQUOTE quotes | src/services/biquoteQuoteClient.ts | Authenticated quote REST/WebSocket against configured backend | Indicative quote path only. It is not a substitute for validated OHLCV candle history or exchange-traded volume. |
| Instrument catalogue | src/services/instrumentCatalogClient.ts | Configured backend HTTP API | Remote catalogue today. Offline use requires a versioned cached catalogue with provenance and expiry. |
| Legacy chart snapshot | src/services/marketDataStore.ts | Module-level singleton in-memory snapshot | Lost on process/page termination. Not durable offline history. |
| Keyed chart series | src/services/marketDataSeriesStore.ts | Map-based in-memory entries, bounded to 32 series and 5,000 bars per series by default | Supports concurrent chart panels in-process, not process-restart persistence. |
| Chart UI | src/components/CandlestickChart.tsx | lightweight-charts; useAuth; OHLCV supervisor; keyed snapshot store; DEV-only demo fallback | Rendering is local-capable, but authenticated remote data path and empty/offline state must be separated. |
| Indicator consumers | src/indicators/useMarketIndicators.ts | Shared market-data snapshots | Computation can be local when a validated local series is available; no local durable series currently supplied by these stores. |
| Preferences | src/utils/preferences.ts and src/App.tsx | localStorage | Local persistence exists for small preferences only; not a transactional OHLCV store. |
| Android packaging | .github/workflows/android-apk.yml | Temporary Capacitor 7 wrapper around Vite dist; debug APK CI artifact | Build success is not actual-device storage, offline, or reconnect acceptance. |

## Provider and backend boundary

- The frontend selects a backend origin through VITE_MARKET_DATA_API_BASE_URL. This is an endpoint setting, not a provider credential.
- The current frontend OHLCV path is a backend HTTP/WebSocket contract using Firebase ID tokens and one-time WebSocket tickets.
- The isolated Cloudflare-native Worker PR currently exposes health/readiness, authenticated BIQUOTE instrument catalogue, ticket issuance, Server Master control, and BIQUOTE indicative quote WebSocket behavior. It is not yet a general multi-asset OHLCV history API or a Databento OHLCV stream replacement.
- BIQUOTE indicative bid/ask/mid quotes must not be converted into synthetic OHLCV candles or represented as exchange-traded volume.
- Existing Databento-oriented contracts and metadata are present in the frontend/backend source. Their actual provider authorization, credentials, and production end-to-end acceptance are separate from the Cloudflare Worker deployment.
- Cloudflare Workers can replace a traditional always-on application server for compatible API and streaming workloads, but it does not itself supply market data. Provider license, credentials, rate limits, protocol support, and data provenance remain required.
- Docker/FastAPI files remain in the repository as optional existing service implementation/evidence. They are not needed by the Cloudflare-native Worker runtime or by the APK packaging workflow. Do not delete them as part of this inventory.

## Blocking gaps before implementation can be accepted

1. Define a capability boundary so app shell/chart UI can render without Firebase initialization when account-bound services are not requested.
2. Specify the local history storage contract and choose one durable app-private storage implementation based on Android WebView/Capacitor support, transactions, payload size, migration, and corruption recovery. Do not add competing stores.
3. Define repository interfaces so the chart consumes the same validated series contract from either local storage or remote adapters.
4. Persist only validated/licensed OHLCV with complete series identity, source, dataset, timestamps, freshness, and schema version. Preserve chronology and bucket/calendar identity.
5. Add atomic writes, bounded retention, corruption handling, version migration, and tests for process restart and partial-write recovery.
6. Prove offline launch, offline history read, replay, process death/restart, cache recovery, network return, and online reconnect on an actual Android device.
7. Complete a real-provider path through an authorized source and Cloudflare Worker to the APK before claiming production live market data.

## Non-regression controls

- Preserve all existing chart, timeframe, indicator, drawing, footprint, profile, replay, analytics, UI, API, and stream contracts.
- Do not seed synthetic/demo candles into production local history.
- Do not label cached, delayed, indicative, or stale data as live.
- Do not embed provider secrets or Firebase service credentials in the APK.
- Do not activate BIQUOTE without explicit owner approval of applicable terms and permitted use.
- No paid services, no new Cloudflare resources, no production cutover, and no main-branch changes in this audit.

## Stage governance

This document records the baseline inventory only. It does not close Stage 1 criteria, does not change the provisional 30/40 score or Gate 10 0/10 status, and does not authorize Stage 2. Implementation sequence item 1 is documented; remaining items stay open until code, tests, APK and actual-device evidence exist.
