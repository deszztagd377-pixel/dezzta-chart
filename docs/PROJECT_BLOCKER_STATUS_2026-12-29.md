# DEZZTA CHART — LIVE BLOCKER CHECKPOINT (29 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Latest code HEAD:** `4a7b6b052af0931d8e8b9447d26322f741d02077`  
**Latest documentation commit:** `0a9d7de510839b888fbc3d3f46684246e23e485f`  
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

## Current-HEAD CI and deployment

Latest code HEAD `4a7b6b0` has the following exact-source evidence:

- 🟢 [Production WSS Smoke #52528029270](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528029270) — readiness and fail-closed provider policy passed. This is not an authenticated live-ingress test.
- 🟢 [Full Git History Secret Audit #52528029534](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528029534) — passed.
- 🟢 [cek-selesai #52528029221](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528029221) — passed.
- 🟡 [Automated Tests #52528029335](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528029335) — pending at the last read.
- 🟡 [Android APK Build #52528029474](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528029474) — in progress at the last read; no artifact is claimed for this HEAD.

Regression evidence:
- The Binance retry test failed on test-only commit `6d118cca` because the catalogue fetch was called once after a transient failure and panel reopen.
- The fix in `39fa5f94` resets the bootstrap retry guard when the panel is inactive. The follow-up test run passed the Binance retry test; its only frontend failure was a test-fixture read-back expectation, corrected in `af5f698f`.
- App-start catalogue bootstrap was added in `afae017b`. Its static contract test passed in the frontend run; that run's single failure was the cTrader diagnostic test, which was added before the UI fix.
- The cTrader panel diagnostic was implemented in `4a7b6b0`; the current-HEAD full test run is pending, so the UI fix is not yet called verified.

**Boundary:** CI proves configured tests/build/readiness checks only. It does not prove a real authenticated Binance event, cTrader depth event, or Android physical-device E2E.

## Live production read-back

Public `/ready` returns HTTP 200 and service status `ready`, but all market feeds remain safely OFF:

- Global WebSocket: `websocketServerEnabled=false`.
- Binance Spot: `status=blocked`, reason `market_data_disabled`, `ingestEnabled=false`. The Worker currently reports source approval, provider terms and zero-cost flags as true, but the provider-terms flag needs revalidation against the current API Market Data Terms and intended app use before it is accepted as verified.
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

Current Binance licensing boundary:
- The official [Binance API Market Data Terms v1.0](https://bin.bnbstatic.com/static/cms/cg08ou2ak0tn7mcplvfg/file/357e770240217327e18cb0709bffb5012253c00efaa7b52eb96add4d2fdb99c9.pdf), last updated 4 December 2026, provides free access under CC BY-NC-SA 4.0 for non-commercial use. Commercial use requires a separate written enterprise data licence; commercial exploitation of derived real-time feeds and use in commercial financial products are expressly restricted.
- Do not assume that a free public endpoint means unrestricted redistribution. Keep Spot OFF until the intended DEZZTA use is confirmed to fit the non-commercial terms or an appropriate written licence exists.
- The current Worker `BINANCE_SPOT_PROVIDER_TERMS_VERIFIED=true` is a configuration assertion, not proof of the intended use's legal fit.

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

The owner-authenticated browser bootstrap path was introduced in commit `cbe22775` and is now called on authenticated app startup in `afae017b`:

1. On app startup, the signed-in app reads the canonical Binance Spot catalogue from D1.
2. If D1 is empty, the app fetches the public Binance Spot `exchangeInfo` snapshot directly from the browser.
3. It submits the validated snapshot to `/v1/owner/spot/catalog/sync` with the Firebase ID token from the signed-in app session.
4. The Worker validates owner identity, exact source endpoint, snapshot age, symbol structure and allowlist before writing canonical instruments and provider mappings to D1.
5. The app then reads D1 back and compares the exact symbols/count with the sync acknowledgement using `assertSpotCatalogReadback`.
6. The catalogue sync does **not** switch Spot or Global WebSocket ON.

A regression test proved that a transient browser failure previously prevented another automatic attempt after reopening Markets. The retry guard was fixed in `39fa5f94`. A later app-start bootstrap was added so the owner does not have to navigate to Markets for the first catalogue sync. These code changes do not prove the production app has executed the owner-authenticated call: the latest production D1 read still shows zero instruments/mappings, and the latest-HEAD Automated Tests/APK build are not yet terminal. The deployed scheduled Worker path still recorded `network_error` across seven Binance REST hosts; the browser path is intended to bypass that Worker egress failure.

Cloudflare observability logs/traces are configured with persistence disabled. The D1 failure record therefore contains host/outcome but not a retained stack trace or resolver cause. No paid logging retention was enabled.

## Remaining blockers and safe execution path

### 1. Binance catalogue → real WSS
- The latest Android build must be installed and launched while the configured owner is signed in; app startup now attempts the browser catalogue bootstrap automatically when D1 has no instruments.
- After that call, re-read D1 and `/ready`. Acceptance requires non-zero canonical instruments and mappings, a real authenticated Binance event through the Worker, and verified event identity/sequence/freshness.
- Confirm the intended app use fits Binance's current non-commercial API Market Data Terms before treating the provider-terms flag as verified. A commercial use would require a separate written enterprise licence, which conflicts with the Rp0 requirement.
- Only the owner-authenticated control path may enable the feed. Do not write the D1 switches directly or bypass Firebase owner verification.

### 2. cTrader depth
- The deployed Worker is missing the cTrader app credentials, refresh token, account ID and allowed symbol mapping. The Android panel now renders the exact missing readiness keys without exposing secret values (commit `4a7b6b0`; current-HEAD UI test pending).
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
