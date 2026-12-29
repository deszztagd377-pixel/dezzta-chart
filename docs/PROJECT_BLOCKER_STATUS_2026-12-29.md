# DEZZTA CHART — LIVE BLOCKER CHECKPOINT (29 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Latest verified source/test HEAD:** `9c5cd35294fc9a54c6c122da950c869201081ec9`  
**Deadline:** before **5 January 2027**.  
**Stage control:** the existing six stages only; no new stage, no skipped gate, no stage marked complete without acceptance evidence.

## Status legend

- 🟢 **GREEN / PASS** — exact evidence is terminal and matches the claim.
- 🟡 **YELLOW / PARTIAL** — some implementation or CI evidence exists, but acceptance is incomplete.
- 🔴 **RED / BLOCKED** — a required production or device condition is not met.
- ⚪ **LOCKED** — downstream stage is not authorized to start or close.

## Stage overview

| Stage | Status | Current decision |
|---|---|---|
| Stage 1 | 🔴 OPEN / IN PROGRESS | Real provider ingestion, production catalogue, Gate 10 and Android E2E remain unaccepted. |
| Stage 2 | ⚪ LOCKED | Wait for Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 4 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 5 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 6 | ⚪ LOCKED | Final release only after Stages 1–5 and their acceptance gates. |

## Exact-HEAD CI and deployment

Latest exact-HEAD CI on `9c5cd352` is terminal **SUCCESS**:

- 🟢 [Automated Tests #52523359702](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52523359702) — all 68 test/build/audit steps passed; the optional real Binance benchmark steps were **SKIPPED**, not passed.
- 🟢 [Android APK Build #52523359762](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52523359762) — APK assembled, package/signature/checksum verified, artifact uploaded.
- 🟡 [Production WSS Smoke #52523359637](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52523359637) — readiness/policy passed; authenticated ingress and authenticated Global OFF were skipped on the push event.
- 🟢 [Full Git History Secret Audit #52523359633](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52523359633)
- 🟢 [cek-selesai #52523359726](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52523359726)
- 🟡 Last successful Production WSS deployment: [#52520421008](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52520421008) on source commit `cbe22775`, not exact HEAD `9c5cd352`. The intervening `9c5cd352` commit changes the bootstrap test assertion; no deployment run is recorded for that exact HEAD.

**Boundary:** CI proves configured tests/build/deployment. It does not prove a real authenticated Binance event, cTrader depth event, or Android physical-device E2E.

**Boundary:** CI proves configured tests/build/deployment. It does not prove a real authenticated Binance event, cTrader depth event, or Android physical-device E2E.

## Live production read-back

Public `/ready` returns HTTP 200 and service status `ready`, but all market feeds remain safely OFF:

- Global WebSocket: `websocketServerEnabled=false`.
- Binance Spot: `status=blocked`, reason `market_data_disabled`, `ingestEnabled=false`. Source approval, provider terms and zero-cost flags are true, but the feed control remains OFF.
- cTrader: `status=blocked`, reason `market_data_disabled`, `enabled=false`, `credentialsConfigured=false`, `accountIdValid=false`, `symbolsConfigured=false`; source approval, provider terms and zero-cost flags are false.
- OHLCV: `serverEnabled=false`, `sourceApproved=false`, `providerTermsVerified=false`.

Production D1 database `dezzta-chart-native` (`9938dbbf-05dc-4492-a8ea-712ba6764717`) was read without writes:

| Production table | Rows |
|---|---:|
| `instruments` | 0 |
| `spot_provider_mappings` | 0 |
| `spot_instrument_shards` | 0 |
| `ctrader_provider_mappings` | 0 |
| `ohlcv_provider_mappings` | 0 |

Provider catalogue state (latest read-only D1 read):
- 🔴 Binance Spot: `pending`, `item_count=0`, `binance_exchange_info_unavailable`; `last_error_detail` records `network_error` for all seven Binance REST hosts, with no upstream HTTP status.
- 🔴 BIQUOTE: `blocked`, `item_count=0`, display-rights and zero-cost review required.
- 🔴 cTrader Open API: `blocked`, `item_count=0`, provider credentials, source approval, terms and zero-cost gate missing.
- 🔴 BIQUOTE: `blocked`, display-rights and zero-cost review required.
- 🔴 cTrader Open API: `blocked`, provider credentials, source approval, terms and zero-cost gate missing.

Persisted Global WebSocket, Spot, cTrader and OHLCV controls are all OFF. No production control was changed during this read-back.

## Existing Stage 1 task colours

| Task | Status | Verified boundary |
|---|---|---|
| S1-a — Binance Spot WSS real event | 🔴 BLOCKED | Browser catalogue bootstrap is implemented and unit-tested, but the owner-authenticated production app path has not yet populated D1; no real WSS event is proven. |
| S1-b — Binance → Worker → APK | 🔴 BLOCKED | No same-event Android device proof. |
| S1-c — cTrader real depth event | 🔴 BLOCKED | Missing provider credentials/account/symbol configuration and approval flags; no authenticated depth event. |
| S1-d — Scanner Pair + Gate 10 | 🟡 PARTIAL | UI and public Level-1 scanner exist; canonical D1 mappings are empty and Gate 10 remains 0/10. |
| S1-e — Android real-time candle E2E | 🔴 BLOCKED | APK build passed, physical-device E2E did not. |
| S1-f — Global OFF and lifecycle | 🔴 BLOCKED | Safe OFF defaults are confirmed; full lifecycle E2E is not. |
| S1-g — CI and Stage 1 closure | 🟡 PARTIAL | CI/build/deploy passed, but production-feed and device acceptance gates remain open. |

## Work already implemented for Binance catalogue

Commit `cbe22775` (included in latest HEAD `9c5cd352`) adds an owner-authenticated browser bootstrap path:

1. The app reads the official public Binance Spot exchangeInfo endpoint from the browser.
2. It validates the snapshot and submits it to `/v1/owner/spot/catalog/sync` with the Firebase ID token from the signed-in app session.
3. The Worker validates the owner identity, exact source endpoint, snapshot age, symbol structure and allowlist before writing canonical instruments and provider mappings to D1.
4. The catalogue sync does **not** switch Spot or Global WebSocket ON.

The latest exact-HEAD Automated Tests and Android APK Build both passed. The Worker unit test proves the backend accepts a fresh browser-fetched catalogue without Worker outbound egress and without enabling the feed. The production D1 read still shows zero instruments/mappings, so the authenticated Android owner invocation has not yet been observed. This does not yet prove the production Android app has executed that authenticated call. The deployed scheduled Worker path still recorded `network_error` across the seven Binance REST hosts; the browser bootstrap is the fallback intended to bypass that Worker egress failure.

Cloudflare observability logs/traces are configured with persistence disabled. The D1 failure record therefore contains host/outcome but not a retained stack trace or resolver cause. No paid logging retention was enabled.

## Remaining blockers and safe execution path

### 1. Binance catalogue → real WSS
- The updated Android build must run while the configured owner is signed in; opening the Spot panel triggers the browser catalogue bootstrap automatically when D1 has no instruments.
- After that call, re-read D1 and `/ready`. Acceptance requires non-zero canonical instruments and mappings, a real authenticated Binance event through the Worker, and verified event identity/sequence/freshness.
- Only the owner-authenticated control path may enable the feed. Do not write the D1 switches directly or bypass Firebase owner verification.

### 2. cTrader depth
- The deployed Worker is missing the cTrader app credentials, refresh token, account ID and allowed symbol mapping.
- cTrader's official Open API documentation requires a registered/approved application and its Client ID/Client Secret, an OAuth token flow, and account/symbol IDs for depth subscription. See [application registration](https://help.ctrader.com/open-api/api-application/), [account authentication](https://help.ctrader.com/open-api/account-authentication/), [messages](https://help.ctrader.com/open-api/messages/) and [depth quote data](https://help.ctrader.com/open-api/symbol-data/).
- These credentials must be provisioned by an authorized account/app administrator and stored directly in the approved secret store. They must not be pasted into this chat. The cTrader approval, terms and zero-cost flags must remain false until documented evidence exists.

### 3. OHLCV and BIQUOTE
- OHLCV has no approved provider mapping; source approval and provider-terms verification remain false. Keep its server switch OFF until a real provider, display/redistribution terms and zero-cost evidence are verified.
- BIQUOTE remains blocked on display-rights and zero-cost review. Do not relabel indicative quotes as market depth.

### 4. Android lifecycle and Gate 10
- Physical-device tests must prove the same real event reaches the app, candles update from real events, pair switching stops the previous stream, app exit closes upstream, and persisted OFF remains OFF until explicit owner action.
- Gate 10 remains **0/10 formally accepted** until its ten criteria have evidence. Do not infer closure from CI.

## Non-negotiable safety/cost boundaries

- Rp0 target: no paid plan, paid data source, VPS, billing upgrade or service activation.
- No synthetic or delayed feed presented as live.
- No direct D1 mutation to bypass owner controls.
- All feeds remain OFF until the authenticated owner deliberately enables the appropriate control.
- Preserve the existing six stages and stage labels. Do not mark Stage 1 or Gate 10 green prematurely.
