# DEZZTA CHART — LIVE BLOCKER CHECKPOINT (29 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Branch HEAD:** `7b20238f9343ed027211190a80a0cfe4c77c85b1` (documentation-only commit)  
**Latest code HEAD:** `4a7b6b052af0931d8e8b9447d26322f741d02077`  
**Deadline:** before **5 January 2027**.  
**Stage control:** fixed Stages 1–6 only; no new stage, no skipped gate, and no green status without acceptance evidence.

## Status legend

- 🟢 **GREEN / PASS** — exact evidence is terminal and matches the claim.
- 🟡 **YELLOW / PARTIAL** — implementation or limited verification exists, but acceptance is incomplete.
- 🔴 **RED / BLOCKED** — a required production, provider or device condition is not met.
- ⚪ **LOCKED** — downstream stage is not authorized to close.

## Stage overview

| Stage / workstream | Status | Current decision |
|---|---|---|
| Stage 1 | 🔴 OPEN / IN PROGRESS | Real Binance WSS, cTrader depth, Gate 10 and physical Android E2E remain unaccepted. |
| Stage 2 | ⚪ LOCKED | Wait for Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 4 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 5 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 6 | ⚪ LOCKED | Final release only after Stages 1–5 are accepted. |
| S1-a Binance catalogue + real Spot WSS | 🔴 BLOCKED | Production D1 catalogue is empty; no authenticated live event is proven. |
| S1-b Binance → Worker → APK | 🔴 BLOCKED | No same-event physical-device evidence. |
| S1-c cTrader real market depth | 🔴 BLOCKED | Eight required provider configuration items are missing; no real depth event is proven. |
| S1-d Scanner Pair + Gate 10 | 🟡 PARTIAL | Public Level-1 REST scanner code exists; canonical depth integration and Gate 10 remain unaccepted (0/10). |
| S1-e Android real-data E2E | 🔴 BLOCKED | APK CI passed; physical-device E2E has not been evidenced. |
| S1-f Global OFF and lifecycle | 🟡 PARTIAL | Persisted Global/Spot/cTrader OFF states are verified; complete owner-authenticated lifecycle E2E is not. |
| S1-g CI and Stage 1 closure | 🟡 PARTIAL | All five exact-HEAD CI workflows passed; runtime and device acceptance remain open. |

## Exact-HEAD CI and APK evidence

All five workflows completed with **success** on exact branch HEAD `7b20238f9343ed027211190a80a0cfe4c77c85b1`:

- 🟢 [Automated Tests #52528458563](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528458563).
- 🟢 [Android APK Build #52528458526](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528458526).
- 🟢 [Production WSS Smoke #52528458601](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528458601). This validates readiness and fail-closed policy; it does not prove authenticated live provider ingress.
- 🟢 [Full Git History Secret Audit #52528458578](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528458578).
- 🟢 [cek-selesai #52528458629](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528458629).

APK artifact on the same exact branch HEAD:
- Artifact: `dezzta-chart-android-debug-apk` (artifact ID `18145979736`).
- Size: 14,969,863 bytes.
- SHA-256: `862421e7efa76c3a549d522566fa5eeccdcb2b842cb167d431c377217f11c940`.
- Expires: 5 January 2027.
- Build job passed; optional preview-publish job was skipped. This is a debug APK artifact, not physical-device E2E proof or a final production release.

**Verification boundary:** CI success proves only the configured test/build/smoke/audit jobs. It does not prove live Binance events, cTrader depth, device delivery, pair switching or app-exit shutdown.

## Fresh live production read-back (read-only)

### Worker topology and service

- 🟢 The deployed path exists: public ingress Worker `dezzta-chart-public-wss` → service binding `PRODUCTION_ORIGIN` → origin Worker `dezzta-chart-wss-origin` → service binding `FASTAPI_BACKEND` → `dezzta-chart-native-backend`.
- 🟢 Public `/ready` returned HTTP 200 and `status=ready`; D1, Firebase verifier, owner control and Durable Object bindings are configured.
- 🟢 The public ingress/origin/native Worker chain is present. Do not describe the Worker as missing or undeployed.
- No production data feed was activated during this inspection.

### Binance Spot

- 🟢 Worker config assertions currently read `BINANCE_SPOT_SOURCE_APPROVED=true`, `BINANCE_SPOT_PROVIDER_TERMS_VERIFIED=true`, and `BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED=true`; allowed symbols are `ALL_TRADING_SPOT`.
- 🔴 `/ready` reports Spot `status=blocked`, `reason=market_data_disabled`, `ingestEnabled=false`.
- Root cause of that readiness reason is confirmed in production D1: `spot_market_data_control.enabled=0` (`updated_by=system-default-off`). This is the deliberate fail-closed control state. It is **not** a missing Binance approval flag. Do not change it automatically.
- 🔴 Production catalogue state is `pending`, `item_count=0`, with `last_error_code=binance_exchange_info_unavailable`. The recorded scheduled Worker attempt had `network_error` for seven REST hosts and no upstream HTTP status.
- 🔴 Production D1 counts: `instruments=0`, `spot_provider_mappings=0`, `spot_instrument_shards=0`.
- 🟢 The official public Binance Spot `exchangeInfo` URL used by the app bootstrap returned a real JSON catalogue during the external source check. This proves the public endpoint was reachable from the research fetch only; it does not prove the user's Android WebView executed the owner-authenticated sync.
- The app code already attempts the owner-authenticated bootstrap on signed-in startup: read D1 catalogue → fetch real public `exchangeInfo` in the app → POST `/v1/owner/spot/catalog/sync` with the app's Firebase ID token → read D1 back and validate count/symbol parity. The sync does not enable Spot or Global WSS.
- The remaining Binance action is operational: install and launch the verified APK while signed in as the configured owner, then read D1 and `/ready` again. If D1 remains empty, capture the app's displayed catalogue sync error and diagnose the browser-to-Worker request boundary. Do not ask the owner to paste an ID token into chat.
- A real authenticated Binance WSS event, sequence/depth integrity and same-event APK delivery are still required for acceptance.

### Binance provider terms boundary

- Official [Binance API Market Data Terms v1.0](https://bin.bnbstatic.com/static/cms/cg08ou2ak0tn7mcplvfg/file/357e770240217327e18cb0709bffb5012253c00efaa7b52eb96add4d2fdb99c9.pdf), last updated 4 December 2026: free access is subject to a non-commercial CC BY-NC-SA 4.0 licence; commercial utilization requires a separate written enterprise data licence.
- A `true` Worker environment flag is a configuration assertion, not independent evidence that the intended distribution/monetization model fits the licence. Do not claim unrestricted redistribution or commercial rights.

### cTrader Open API

- 🟢 The deployed native Worker contains cTrader adapter/runtime entry points (`CtraderMarketHub`, `connectCtraderWebSocket`, ticket/control/readiness handlers); the Android panel contains real readiness diagnostics and depth rendering.
- 🔴 `/ready` reports cTrader `enabled=false`, `credentialsConfigured=false`, `accountIdValid=false`, `symbolsConfigured=false`, all source/terms/zero-cost flags false, and no runtime depth evidence.
- 🔴 Exact missing configuration keys: `CTRADER_CLIENT_ID`, `CTRADER_CLIENT_SECRET`, `CTRADER_REFRESH_TOKEN`, `CTRADER_ACCOUNT_ID`, `CTRADER_ALLOWED_SYMBOLS`, `CTRADER_SOURCE_APPROVED`, `CTRADER_PROVIDER_TERMS_VERIFIED`, `CTRADER_ZERO_COST_BILLING_VERIFIED`.
- 🔴 Production D1 `ctrader_provider_mappings` count is 0; cTrader control reads `enabled=0`.
- Official cTrader documentation confirms an application must be registered and authorized, the account authentication flow yields a refresh token, and depth subscriptions require the authorized account ID and provider symbol ID: [application registration](https://help.ctrader.com/open-api/api-application/), [account authentication](https://help.ctrader.com/open-api/account-authentication/), [messages](https://help.ctrader.com/open-api/messages/), [depth/symbol data](https://help.ctrader.com/open-api/symbol-data/).
- cTrader adapter code can be reviewed/tested independently, but live acceptance cannot be fabricated without provider authorization, credentials, account/symbol mapping, verified rights and zero-cost evidence. An eligible, authorized provider/app administrator must provision credentials directly into Cloudflare secret storage. Never paste secrets or OAuth tokens into chat.
- Keep cTrader source/terms/zero-cost flags false until supporting evidence exists. Do not enable the cTrader control while readiness is incomplete.

### Production control state

| Control | Current value | Evidence |
|---|---:|---|
| Global WebSocket | OFF (`0`) | D1 `websocket_server_control` |
| Binance Spot | OFF (`0`) | D1 `spot_market_data_control`; `updated_by=system-default-off` |
| cTrader | OFF (`0`) | D1 `ctrader_market_data_control` |
| OHLCV | OFF (`0`) | Prior verified control; no activation in this inspection |

All inspected D1 reads reported `rows_written=0` and `changed_db=false`. No feed state was changed.

## Existing implementation and remaining acceptance

### Binance

1. The public catalogue parser validates `TRADING` + `isSpotTradingAllowed`, canonical symbol identity, uniqueness and size limits.
2. The owner-authenticated sync validates source endpoint, snapshot freshness, owner identity and allowlist before writing canonical instruments and mappings.
3. App startup invokes the bootstrap and checks D1 read-back parity; retry behavior was fixed after a regression test reproduced the one-shot retry defect.
4. The scanner's public `bookTicker` snapshot is Level-1 best bid/ask only. It must not be described as full order-book depth or as proof of live WSS.
5. Remaining: run the APK bootstrap, prove D1 population, enable only through explicit owner controls when authorized, prove real WSS event identity/sequence, then verify the same event reaches the Android app.

### cTrader

1. The Worker has an Open API adapter and Durable Object hub path; the UI surfaces exact missing configuration names without revealing secret values.
2. Readiness requires credentials, a valid account ID, allowed symbol mapping, source approval, provider terms and zero-cost verification.
3. Runtime acceptance additionally requires authenticated real quote/depth events, sequence/snapshot integrity and freshness.
4. Remaining: authorized provider administrator supplies the configuration through secret storage; then run authenticated cTrader depth probe and end-to-end event verification. Keep OFF until every gate is met.

### Scanner Pair, Gate 10 and Android lifecycle

- 🟡 Scanner Pair has a real public Level-1 REST scanner path for spread, top-of-book notional and imbalance. It is not full depth and does not satisfy canonical depth/DOM requirements by itself.
- 🔴 Gate 10 remains **0/10 formally accepted** until each criterion has explicit evidence.
- 🔴 No physical Android test currently proves the same provider event identity and timestamp through Worker to APK.
- 🟡 Production Global/Spot/cTrader OFF defaults and D1 values are verified. Full owner-authenticated lifecycle E2E is still required: deliberate ON/OFF, pair switch closes old stream before new one, app exit closes upstream, and OFF persists across reopen until deliberate ON.

## Next execution sequence (parallel where independent)

1. **Binance owner bootstrap:** install and launch the exact-HEAD APK signed in as the configured owner; inspect catalogue sync message; re-query D1 and `/ready`.
2. **cTrader adapter path:** continue code/parser/sequence tests independently while the authorized administrator prepares the missing provider configuration outside chat.
3. **Scanner/Gate 10:** validate each gate against actual event evidence; keep unsupported depth features marked unavailable rather than inferred from Level-1.
4. **Android E2E:** after real events exist, capture same-event provider/Worker/APK evidence and lifecycle behavior.
5. Re-run relevant CI after any code change; do not rework green jobs or relabel incomplete provider/device gates green.

## Non-negotiable boundaries

- Rp0: no paid plan, paid data source, VPS, paid tier or billing upgrade.
- No synthetic, delayed or Level-1-only data presented as full live depth.
- No direct D1 mutation to bypass Firebase owner verification.
- Global and provider feeds remain OFF until deliberate owner action and all readiness gates pass.
- Preserve the existing six stages; Stage 6 APK release is only after Stages 1–5 and all acceptance gates are green.
