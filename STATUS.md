# CURRENT ENGINEERING CHECKPOINT — 2 JAN 2027 — CODE HEAD ea47f16

**Branch:** `work/cloudflare-native-backend`  
**Latest application code/test HEAD:** `ea47f167ca220a080e4a6bd777f21c68e2992450`  
**Latest provider/backend code head:** `64c00e7f0a1958f5c1bad297d67dbe05bdf6037b`  
**Latest production deployment:** GitHub Actions #53257600005 — SUCCESS on the exact code/test HEAD above.  
**Architecture:** MPOFAE provider-specific market data + GLPE Global-to-Local Precision Entry.  
**Fixed roster:** Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, Hibachi. cTrader remains retired.  
**Stage boundary:** Stage 1 remains OPEN/RED; successful CI, APK build, and Worker deployment do not close S1-b, Gate 10, or physical Android E2E.  
**PR #570:** OPEN and unmerged; do not merge without reconciling its divergent history.

## 2 Jan 2027 — exact-head engineering and production verification

- Exact code/test HEAD `ea47f167ca220a080e4a6bd777f21c68e2992450`: Automated Tests #53257600046 SUCCESS; Android APK Build + preview publish #53257600027 SUCCESS; Full Git History Secret Audit #53257599995 SUCCESS; `cek-selesai` #53257600010 SUCCESS.
- Preview release: [`android-preview-ea47f167ca22`](https://github.com/deszztagd377-pixel/dezzta-chart/releases/tag/android-preview-ea47f167ca22). It is a debug/preview APK, not a production-signing or physical-device E2E result.
- Production deployment and post-deploy verification #53257600005 SUCCESS. Cloudflare API independently shows the four application Workers deployed at 100%: native backend, WSS origin, HTTP ingress and public WSS ingress. D1 migration ledger is 17/17.
- Production probes: `/health` HTTP 200; `/ready` HTTP 200; Binance Spot catalogue 1,389 real instruments, duplicate-free. Public Spot WSS route returned 503 fail-closed; cTrader route returned 410 `provider_retired`. No authenticated live WSS upgrade was attempted because owner-authorized smoke inputs were absent.
- D1 effective feed state: `mpofae_market_data_control=0`, `websocket_server_control=0`, `ohlcv_server_control=0`, no per-user account-feed rows, and cTrader control disabled. The separate legacy Spot control bit is 1, but it is insufficient to open the stream: the server WSS gate is OFF and the public route fails closed. The authenticated owner Global OFF route returned 401 without an ID token; authenticated OFF persistence remains NOT TESTED.
- Direct upstream WSS diagnostic #53257530257 SUCCESS on provider/backend code head `64c00e7`: Lighter 464 events, Strike 756 MBO events, Alcor 8 MBO events, Hibachi 58 events; zero parse errors. This is upstream-provider evidence, not Worker-to-APK same-event evidence.
- Provider catalogue state in production remains fail-closed: Binance Spot `ready` (1,389); Lighter, Strike, Alcor and Hibachi remain `rights_verification_required`; BiQuote catalogue remains `pending/catalogue_not_bootstrapped`; cTrader remains `provider_retired`.
- Alcor adapter/session now supports chain-scoped Telos, WAX and XPR venues. The diagnostic resolves market ID and symbol from the live catalogue. The previous diagnostic label `TLOS-USDT` for Telos market ID 2 was wrong: the live catalogue identifies market ID 2 as BNB-USDC. Current smoke selected WAX market ID 7, POL-USDT. `order_truncated` has no order ID and is emitted as a venue event, not an MBO order mutation; trade/open/cancel/reduced events require provider order identity.
- BiQuote Terms permit in-product display/storage of quotes, including commercial products, but prohibit raw-feed redistribution/bulk download and preserve upstream-source terms. XAUUSD and US500 are listed, but their last observed quotes were stale with market closed; backend authorization remains FX-only and the canonical registry has no `precious_metal` class. XAUUSD is not a live feed at this checkpoint.
- Gate 10 runtime acceptance remains 0/10. S1-b same-event proof, authenticated owner OFF verification, per-user lifecycle E2E and physical Android E2E remain outstanding. Stage 1 remains OPEN/RED.


## 2 Jan 2027 — live public Worker health/readiness probe (read-only)

- Direct HTTPS GET `/health`: HTTP 200; payload reports `status=ok`, service `dezzta-chart-native-backend`, backend `cloudflare-workers`.
- Direct HTTPS GET `/ready`: HTTP 200; payload reports `status=ready`, storage `d1`, schema `native-v2`, WebSocket implementation `durable-object`, and D1 migration ledger `appliedCount=17/latestId=17`.
- Readiness reports `websocketServerEnabled=false`; OHLCV `serverEnabled=false`, `sourceApproved=false`, `providerTermsVerified=false`. No feed was enabled or mutated by this probe.
- Readiness reports Binance Spot `status=ready` with `ingestEnabled/sourceApproved/providerTermsVerified/zeroCostBillingVerified=true`. This is configuration/readiness evidence only; it does not prove a live Binance event, Worker-to-APK same-event delivery, or physical-device E2E while the WebSocket server remains OFF.
- `legacyProviders.ctrader=retired` is confirmed in the live payload; cTrader remains outside the fixed provider roster.
- This is one live read-only HTTP observation, not a sustained availability test. Gate 10 runtime acceptance remains 0/10; Stage 1 remains OPEN/RED.
- Exact endpoints: `https://dezzta-chart-public-wss.deszztagd377.workers.dev/health` and `https://dezzta-chart-public-wss.deszztagd377.workers.dev/ready`.




## 2 Jan continuation — Gate 10 readiness contract alignment

- Root cause: \`.github/workflows/gate10-health-alert.yml\` still required an active \`ctrader\` readiness object and validated obsolete cTrader account/depth/freshness fields. The current Cloudflare Worker \`/ready\` contract intentionally returns \`legacyProviders: { ctrader: "retired" }\` and no active cTrader object. The monitor therefore had a stale contract and could report a false readiness incident.
- Corrected the health monitor to validate the current native Worker contract: D1 + Durable Objects, D1 migration ledger, Binance Spot approval/zero-cost flags and reason consistency, WebSocket control state, BIQUOTE approval flag, OHLCV control state, and cTrader retirement marker. The probe remains read-only and does not enable or disable feeds.
- Updated \`scripts/gate10-health-alert.node-test.mjs\` to test the current contract and reject active cTrader readiness assumptions.
- Commits: \`c98852a073f1ceb4538f14d022f351dd017f0462\` (workflow implementation); \`a5f8f99d7bc7e2bd832ca758f618886bf8e544f3\` (correct jq selector-count regression assertion).
- Independent source-contract parity check: 12/12 checks passed against \`cloudflare/native-backend/worker.mjs\`, the updated workflow, and its regression test. This is source-level verification, not a live production \`/ready\` probe.
- First exact-head CI on \`c98852a\` exposed one test-only regex mismatch in the jq selector-count assertion. No production-code failure was reported by that assertion. The selector was corrected in \`a5f8f99\`; exact-head CI rerun is pending. No CI success is claimed for \`a5f8f99\` yet.
- Gate 10 remains **0/10 formally accepted**. This monitor correction does not close any Gate 10 criterion, does not activate provider feeds, and does not prove authenticated WSS, Android E2E, or physical-device E2E. Stage 1 remains OPEN/RED.

## 2 Jan continuation execution — GLPE capability registry

- Added `src/glpe/glpeIndicatorCapabilities.ts`: machine-readable mapping for all 25 fixed indicators, required source inputs, provider/asset-class source capabilities, calculation status and explicit limitations.
- Added `src/glpe/glpeIndicatorCapabilities.test.ts`: tests for the exact 25 IDs, asset-class mapping, no BiQuote-as-trade-volume assumption, and unavailable liquidation/MBO coverage outside mapped Crypto venues.
- Integrated the registry into `src/glpe/useGlpeAnalysis.ts`; the hook now exposes capabilities for the selected target asset class. This is metadata/UI integration, not implementation of the 25 indicator algorithms.
- Commits: `9071dfc7c71c4719d1c10b75b95b5db72a116686` (registry), `2a94c61bbe06d3f577816fde9101565fa9c571b4` (tests), `dde7995a4efd986e80a078b18152c6b4d776b57d` (hook integration).
- Source commit `9071dfc` was covered by Automated Tests [#53239291914](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53239291914): frontend unit tests, TypeScript typecheck, frontend build and backend tests have passed; dependency/container audit tail is still running. Important: this run predates test-file commit `2a94c61`, so it does not execute `glpeIndicatorCapabilities.test.ts`. APK build job [#53239291933](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53239291933) completed SUCCESS and uploaded a debug artifact; it also predates the test-file and hook commits.
- Exact current code-head checks for `dde7995` (which includes the registry test and hook integration): Full Git History Secret Audit [#53239397197](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53239397197) SUCCESS; `cek-selesai` [#53239396969](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53239396969) SUCCESS; Automated Tests [#53239396961](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53239396961) QUEUED; Android APK Build [#53239397004](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53239397004) IN PROGRESS. The new registry test and hook integration are not yet exact-head verified.
- The preceding full test run on registry commit `9071dfc` and APK build are still running; exact-head completion for `dde7995` remains pending.
- The registry keeps source capability distinct from calculation implementation. Indicators marked UNAVAILABLE/UNVERIFIED are not represented as active or NATIVE calculations. The 25 algorithms are not complete.
- Stage 1 remains OPEN/RED. No production feed was activated. No production deployment, provider-to-Android same-event proof, or physical-device E2E is inferred from these commits.


## 2 Jan continuation — asset-class visibility and explicit capability flags

- Root cause: `getGlpeIndicatorCapabilitiesForAssetClass()` filtered out indicators with no mapped provider. FX, precious metals and index CFD therefore returned only indicator 25, hiding the other 24 fixed indicators rather than representing them as unavailable.
- Fix cycle 1: registry now returns all 25 identities for every supported asset class. Missing provider mappings remain empty and are not promoted to NATIVE/available.
- Fix cycle 2: introduced `GlpeAssetClassIndicatorCapability` with explicit `assetClass`, `availableProviders`, and `hasNativeInputs`; `useGlpeAnalysis` now returns this typed asset-class view. Algorithm `calculationStatus` remains independent from source-input availability.
- Regression tests assert all 25 IDs for Crypto, FX, Metals and Indices CFD; BiQuote is only mapped to indicative reference context for FX/Metals/Indices, and unsupported trade/depth/MBO/liquidation inputs remain unavailable.
- Commits: `262a515477daad9c86a03b9d0e55a0ff854a0a3d` (all 25 visible), `8b8d04c83b4adc1480d8e2a810c9ede681c260b0` (tests), `553bbb8fa2453b7a8e4f3669f2b65cd84a64be64` (typed capability result), `f99016a834a240935146e0fc54348f563d6f0465` (typed flags tests), `37c64aec9644b35de9ff4c34acd558b0e5074658` (hook type integration).
- Exact-head workflows for `37c64ae`: `cek-selesai` [#53240062568](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53240062568) SUCCESS; Automated Tests [#53240062512](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53240062512) PENDING; Full Git History Secret Audit [#53240062553](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53240062553) IN PROGRESS; Android APK Build [#53240062583](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53240062583) PENDING. No test/build success is claimed for this exact HEAD yet.
- Earlier intermediate runs were cancelled by newer commits; they are not treated as failed tests or passed verification. Preserve only exact-head results above.
- Scope remains capability metadata and hook typing. It does not implement indicator algorithms, add provider feeds, change the fixed roster, enable data, or establish redistribution rights. Stage 1 remains OPEN/RED.

## 2 Jan engineering delta — bounded MPOFAE L2 replay

- `src/services/mpofaeMarketDataStore.ts`: retain the latest full L2 snapshot separately from the 32-event recent ring; retain an ordered, bounded list of book mutations since that snapshot.
- If more than 31 book mutations arrive without a fresh snapshot, the store clears the replay anchor and moves to `resync_required`. It does not let GLPE calculate from an incomplete delta sequence.
- A provider `book_reset` or oversized/omitted book payload clears the replay anchor and book mutation buffer.
- `src/glpe/glpeEngine.ts`: construct GLPE input from the retained snapshot anchor, bounded book mutation sequence, and recent non-book events while preserving provider/venue attribution and event timestamps.
- Tests added for snapshot retention after the recent-event ring rolls over, fail-closed behavior after the bounded delta window is exceeded, recovery on a fresh snapshot, and GLPE spread availability after 40 intervening trade events.

## Exact-HEAD CI evidence

- `cek-selesai` run [#53232723719](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53232723719) — SUCCESS at this HEAD.
- Full Git History Secret Audit [#53232723718](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53232723718) — SUCCESS at this HEAD.
- Automated Tests [#53232723722](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53232723722) — CANCELLED after checkpoint capture; no test-pass claim.
- Android APK Build [#53232723709](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53232723709) — CANCELLED after checkpoint capture; the earlier build at parent code HEAD `d25d893` succeeded, but does not prove this HEAD builds.
- No production deployment, provider live-event, Android E2E, or physical-device E2E is inferred from these CI jobs.

## Remaining technical limits

- Lighter replay requires validated sequence integrity.
- Hibachi V1 does not expose a provider sequence in the currently integrated adapter; its replay must remain labelled with provider sequence unavailable.
- Strike and Alcor L3/MBO lifecycle processing is separate from L2 replay and is not upgraded to GREEN by these changes.
- Provider live WSS, rights/redistribution, zero-cost operational limits, instrument catalogue completeness, user-scoped lifecycle, and Android same-event proof remain separately gated.
- The fixed six-provider roster and three GLPE user modes are unchanged.

---

# AUTHORITATIVE LIVE CHECKPOINT — 1 JAN 2027 — CODE HEAD f88d00a

**Branch:** `work/cloudflare-native-backend`  
**Verified code HEAD:** `f88d00ae9fd90dfa74cdbc24b45ba94a789db89b`  
**Architecture:** MPOFAE multi-provider market-data layer + GLPE Global-to-Local Precision Entry analysis layer.  
**Fixed provider roster:** Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, Hibachi. cTrader is retired.  
**Stage boundary:** Stage 1 remains OPEN/RED. Stages 2–6 remain locked.  
**PR #570:** OPEN, unmerged, mergeable=false. No merge was performed.

## Exact-HEAD evidence

- Automated Tests [#53164301594](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53164301594) — SUCCESS, 78/78 workflow steps.
- Android APK Build [#53164301637](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53164301637) — SUCCESS. 84 test files passed, 1 skipped; 862 tests passed, 1 skipped; GLPE suite 15/15; Gradle assemble, apksigner verification, checksum and provenance passed.
- APK artifact: [dezzta-chart-android-debug-apk.zip](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53164301637/artifacts/18411052840), artifact SHA-256 `12c4ca6d47c65b1929a1ca99071edd44de27ae9657fe0dc72922e5209c178cee`. Debug artifact only; physical-device acceptance is not implied.
- Full Git History Secret Audit [#53164301642](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53164301642) — SUCCESS.
- `cek-selesai` [#53164301587](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53164301587) — SUCCESS; status consistency only.
- Production WSS deployment and post-deploy verification [#53164301555](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53164301555) — SUCCESS. Exact CI gate, four Worker deployments and verify job all passed.
- Upstream MPOFAE WSS diagnostic [#53164301632](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53164301632) — SUCCESS; read-only provider probes, no auth, no database writes, no feed activation.

## Actual engineering work in this cycle

1. **Strike/Alcor subscription lifecycle:** REST snapshots are requested only after subscription ACK; duplicate snapshot requests are suppressed while a snapshot is loading.
2. **Global OFF integrity:** shutdown waits for every requested upstream/downstream/control socket; repeated OFF retains prior close requirements and can add new ones. Reentrant downstream close events no longer pre-empt the control-plane `stopped` ACK.
3. **MPOFAE book-state integrity:** MBO events after a snapshot transition the source state to `snapshot_plus_deltas`; a snapshot-only book is no longer presented as current after a mutation.
4. **GLPE engine + hook:** `src/glpe/glpeEngine.ts` and `src/glpe/useGlpeAnalysis.ts` implement GLOBAL_MODE, INDONESIA_MODE and PRECISION_MODE_ENTRY_FOR_INDONESIA with components A–F, freshness/sequence/quality checks, crossed-book invalidation, source attribution, venue spreads, conflict evidence and BUY/SELL/WAIT bias. Confidence is explicitly heuristic, not probability.
5. **Source adapters into GLPE:** Binance Spot trade + L1 bookTicker adapter (stable trade-ID dedupe and expected-symbol check); BiQuote indicative quote adapter (spread/reference only, not executed trades); MPOFAE snapshot adapter for the four provider-session feeds.
6. **Strike diagnostic policy:** removed the stale closed-beta block from public read-only WSS diagnostics. Raw-feed redistribution remains a separate rights question; a successful probe is not a redistribution licence.

## Direct upstream WSS evidence — run #53164301632

| Provider | Actual WSS events | Sequence | Result |
|---|---:|---|---|
| Lighter BTC perpetual | 543 | Available | Live events, no parse errors |
| Strike BTC-USD | 2,321 MBO | Available | Live events, no parse errors |
| Alcor Telos TLOS-USDT | 18 MBO | Available | Live events, no parse errors |
| Hibachi ETH/USDT-P | 60 | Unavailable | Live events, no parse errors |

These are direct upstream diagnostic events, not proof of Worker → Android delivery. Hibachi sequence remains unavailable and must not be described as sequence-validated.

## Production deployment and fail-closed state

- Native backend, service-binding origin, HTTP ingress and public WSS ingress deployed successfully.
- D1 migration ledger: 17 applied, latest ID 17; no pending migrations.
- Binance Spot catalogue: 1,389 instruments; duplicate-free public readback; sync hash `04b5c2426e5c7ae4662503959fef72783fd53c55a22ce2c26136bf32617a138b`.
- Catalogue sync reported `marketDataControlChanged=false` and `providerActivationChanged=false`.
- Preflight confirmed `globalWebSocketOff=true` and `globalOhlcvOff=true`.
- HTTP health 200; Capacitor CORS preflight 204; public catalogue fresh; public WSS health/readiness 200.
- Unauthenticated Spot route returned 503 because the account feed was not enabled; no authenticated live probe was attempted. cTrader returns 410 `provider_retired`.
- Worker deploy logs showed `*_PROVIDER_TERMS_VERIFIED=false` for Lighter, Strike, Alcor and Hibachi; Binance Spot was true. Those provider rights flags were not changed. Provider feeds remain OFF. Strike public WSS access is technically verified; raw-feed redistribution and provider terms remain separate gates.

## GLPE / 25-indicator implementation boundary

- GLPE engine foundation and 15 tests are implemented; the 25-indicator suite is **not** implemented by this engine alone.
- The current Binance adapter handles Spot trades and L1 bookTicker; BiQuote contributes indicative bid/ask and spread only.
- The four MPOFAE session sources retain provider/venue identity; order books are never merged across venues.
- Full provider-specific L2/MBO book reconstruction after incremental deltas is still incomplete. The engine fails closed rather than reusing a stale snapshot.
- Indodax, FLOQ and Pluang adapters are not yet implemented. Binance is the only Indonesia-listed source with an existing Spot adapter.
- GLPE mode selector/UI integration is not yet complete. No all-25-indicator production mapping is claimed.

## Stage acceptance

| Item | Current status | Remaining proof |
|---|---|---|
| S1-a Binance Spot catalogue/public WSS | 🟡 | Authenticated same-event path to a physical Android APK |
| S1-b Binance → Worker → APK same event | ⛔ BLOCKED | Owner-authorized live probe and matching source identity/timestamp on device |
| S1-c Lighter, Strike, Alcor, Hibachi | 🟡 | Rights/zero-cost flags, catalogues/mappings and Worker/Android same-event delivery |
| S1-d Scanner Pair + Gate 10 | 🟡 | Gate 10 runtime acceptance remains 0/10 |
| S1-e Android APK | 🟡 | Physical install, live feed rendering and lifecycle E2E |
| S1-f Per-user ON/OFF lifecycle | 🟡 | Physical pair-switch, app-exit/reopen, reconnect and manual-OFF persistence E2E |
| S1-g CI/deployment/closure | 🟡 | CI and deployment are GREEN; Stage 1 closure still depends on S1-b through S1-f |

## Next engineering priorities

1. Preserve provider feeds OFF until each source's rights, zero-cost, catalogue and mapping gates are verified.
2. Complete the Worker/DO → Android same-event proof without enabling a feed by default.
3. Reconstruct provider-specific L2/MBO state safely after deltas; keep each venue book isolated.
4. Continue the 25-indicator capability implementation using only verified inputs; no synthetic data.
5. Add the remaining Indonesia crypto adapters (Indodax, FLOQ, Pluang) without changing the fixed six-provider roster.
6. Complete physical-device ON/OFF and app lifecycle E2E.

**No stage was added. Stage 1 remains OPEN/RED; no physical-device E2E is claimed.**

---

# PREVIOUS CHECKPOINT — 31 DEC 2026 — e75b73e

**Branch:** work/cloudflare-native-backend  
**Code HEAD at previous checkpoint:** e75b73e8f24966d59519a9b45e36e4758d523c15

This follow-up commit removes the stale cTrader smoke-policy requirements and corrects the Global OFF endpoint to the server-wide admin route. Exact-HEAD rerun is pending.  
**Architecture:** MPOFAE — Complementary Multi-Provider Coverage.  
**Fixed roster:** Binance, Lighter, Strike Finance, biquote, Alcor Exchange, Hibachi. cTrader is retired.

## Actual progress
1. Repository/Worker/D1/DO/CI audit and cTrader readiness retirement.
2. Added parser and subscription-contract modules for Lighter, Strike L3, Alcor MBO and Hibachi V1.
3. Added provider sequence guard and dedicated tests; the corrected CI step now actually runs them.
4. Added the four provider candidates to provider_catalog.py.
5. Added the 25-indicator mapping in docs/MPOFAE_INDICATOR_PROVIDER_MATRIX.md, including venue scope, input families, calculation outlines, limitations and rights gates.
6. Retired cTrader owner control/ticket/WSS handlers with HTTP 410; /ready no longer requires cTrader binding or readiness.
7. Corrected production smoke script to assert cTrader retired/410, not an active provider.
8. Identified and corrected Global OFF semantics: /v1/owner/market-feeds/off is user-scoped; server-wide Global OFF is POST /v1/admin/market-feeds/global with {enabled:false}. The response now exposes per-domain shutdown confirmation, including legacy cTrader shutdown only.

## Exact-HEAD evidence — e75b73e
- Automated Tests #52979718584: success, including ProviderSequenceGuard tests and syntax check for public-wss-live-smoke.mjs.
- Android APK Build #52979718603: success.
- Full Git History Secret Audit #52979718559: success.
- cek-selesai #52979718624: success.
- Deploy Production WSS Chain #52979718657: success, including deployed readiness verification.
- Production WSS Smoke #52979718607: failed at the policy-test step because that test file still expected cTrader live-probe inputs. This follow-up commit removes those live-probe requirements, switches Global OFF to the server-wide admin endpoint and exposes per-domain shutdown confirmation; exact-HEAD rerun is pending.
- Default deployment verification does not prove authenticated Binance live event acceptance or any new-provider WSS event.

## Four direct REST checks outside CI
- Lighter public catalogue returned active BTC market_id 1 with market_type perp.
- Strike BTC-USD L3 snapshot returned last_sequence and individual order IDs/sizes.
- Alcor Telos market 2 snapshot returned sequence and individual order ID/side/price/remaining quantity/expiry fields.
- Hibachi inventory returned live SOL/USDT-P contract metadata.
These are REST reachability/schema checks only, not WSS handshake/event proof.

## Hard blockers / unproven items
- No WSS handshake or actual market event from Lighter, Strike, Alcor or Hibachi has yet been proven through the production Worker/Durable Object and Android APK.
- Strike WSS is not probed because reviewed terms describe closed-beta eligibility and third-party use requiring agreement.
- Lighter, Alcor and Hibachi redistribution rights remain unverified; public REST/WSS availability is not a redistribution licence.
- No MPOFAE Worker/Durable Object/D1 provider feed integration or Android delivery for the four new providers.
- Stage 1 remains OPEN/RED: S1-b same-event APK proof, S1-c new-provider WSS integration, Gate 10 acceptance and physical Android E2E remain incomplete. Stages 2–6 remain locked.

## Next work
1. Rerun Production WSS Smoke on the correction commit and verify the server-wide Global OFF response contract.
2. Add bounded read-only upstream WSS smoke for Lighter, Alcor and Hibachi; keep Strike blocked pending written access/rights.
3. Build and test the MPOFAE per-user provider feed path, with rights gates enforced before any production activation.
4. Continue Android event delivery and physical ON/OFF E2E only after the upstream path is real.

---

# LATEST CHECKPOINT — 31 DEC 2026 — CTRADER SMOKE CONTRACT FIX

- Code HEAD at checkpoint: 9a9702ec55852cbaa073af0fa4899c6732180dd1.
- Exact-HEAD Automated Tests, Android APK Build, existing Production WSS Smoke, Full Git History Secret Audit and cek-selesai succeeded.
- Production deployment stages for native backend, service-binding origin, HTTP ingress and public WSS ingress succeeded.
- Final deployed verification failed because public-wss-live-smoke.mjs still asserted that /ready expose a boolean cTrader availability field. Actual deployed /health and /ready returned HTTP 200; /ready correctly reports legacyProviders.ctrader="retired". The cTrader WSS route correctly returns HTTP 410 provider_retired.
- The smoke script correction is prepared: assert cTrader retired/410 and do not attempt cTrader credentials or depth probes. The corrected script still needs exact-HEAD CI/deploy verification.
- ProviderSequenceGuard exists, but its dedicated tests have not run because the commands were misplaced in the CI step name. Corrected YAML is prepared and must run.
- Four new provider parser/subscription modules and provider catalogue entries exist; 25-indicator matrix is included in docs/MPOFAE_INDICATOR_PROVIDER_MATRIX.md. These do not prove live provider WSS events or Worker/Durable Object/Android integration.
- Rights/redistribution for Lighter, Strike, Alcor and Hibachi remain blocked/unverified; Strike terms additionally describe closed-beta eligibility restrictions.
- Stage 1 remains OPEN/RED. S1-b same-event APK proof, S1-c four-provider live WSS integration, Gate 10 acceptance and physical Android E2E remain incomplete.

---

# LATEST CHECKPOINT — 31 DEC 2026 — MPOFAE PROVIDER ADAPTER FOUNDATION

**Branch:** `work/cloudflare-native-backend`  
**Current code HEAD:** `3daadc5f2a988d37b07bdde750a14254e4280254`  
**Architecture:** MPOFAE — Complementary Multi-Provider Coverage.  
**Fixed roster:** Binance, Lighter, Strike Finance, biquote, Alcor Exchange, Hibachi. cTrader retired by owner decision; legacy code remains under controlled review.

## Actual work in this cycle
1. Read current AGENTS.md, status.json, STATUS.md, native Worker source, Durable Object bindings, CI workflow, migrations and provider catalog.
2. Confirmed current Worker has Binance Spot + biquote implementations but no dedicated Lighter/Strike/Alcor/Hibachi adapter modules.
3. Retrieved official WebSocket contracts for Lighter, Strike L3, Alcor order-book events and Hibachi V2.
4. Added shared strict decimal/sequence/timestamp parsing primitives and provider-specific Lighter, Strike L3, Alcor MBO and Hibachi V2 parser modules.
5. Added four provider-specific Node regression test files and wired them into Automated Tests CI.
6. First CI attempt at commit `00b2e3e` failed in the new parser test step; root cause found in over-escaped decimal regex. Fixed in `3daadc5`.
7. Exact-HEAD CI rerun for `3daadc5` is pending; do not count tests as passed yet.

## Verification boundary
- The parser slice is code in the repository, not an upstream WSS connector.
- No live WSS handshake/event has been proven for these four providers in this cycle.
- No MPOFAE Durable Object, D1 mapping, per-user provider ticket/control, Worker route, production deployment, or Android event delivery has been added by these commits.
- No provider is production-approved for redistribution solely because a public API works. Rights and recurring-zero-cost gates remain separate.
- Stage 1 remains OPEN/RED; Stages 2–6 remain locked.

## CI for exact HEAD 3daadc5
- Automated Tests: pending/queued at checkpoint capture.
- Android APK Build: pending/queued at checkpoint capture.
- Production WSS Smoke: in progress at checkpoint capture.
- Full Git History Secret Audit: success.
- cek-selesai: success (status consistency only; not Stage 1 closure).

**Next engineering action:** wait for exact-HEAD CI; fix any parser failures; then add provider snapshot/delta sequence engines and wire upstream WSS lifecycle into a user-scoped MPOFAE Durable Object without touching the existing Binance/biquote paths.

---

# LATEST EXECUTION CHECKPOINT — 30 DEC 2026 — PUBLIC BINANCE WSS PATH

**Branch:** `work/cloudflare-native-backend`  
**Code/workflow commit:** `ff7cebda49b283b8590f1244496830b13c2e50f0`  
**Execution cycle:** MULTI-WORK · PARALLEL-WORK · X10THINK  
**Feed architecture:** Per-User Isolated Feed Control + User-Scoped ON/OFF + Isolated WebSocket Subscription.

## Verified implementation boundary

- 🟢 Binance upstream code uses public market-data endpoint `wss://data-stream.binance.vision`; it does not use Binance API keys, signed endpoints, user streams, or trading APIs.
- 🟢 Binance upstream subscribes to aggregate trades, 1-minute klines, and depth updates for the selected symbol; depth is synchronized against a public REST snapshot and ordered sequence updates.
- 🟢 Production WSS Smoke #52738379054 on exact HEAD runs a live BTCUSDT public WSS + sequence-synchronized depth benchmark without exchange credentials: 255 frames in 21.63s; 105 aggregate trades, 6 klines, 144 depth updates; synchronized book READY; 137 depth updates applied; 0 sequence gaps, 0 duplicates/replays, 0 out-of-order; 1,040 bid and 1,014 ask levels. Public source benchmark only, not Worker→APK proof.
- 🔴 This source-level CI benchmark does not prove Cloudflare Worker → authenticated DEZZTA user → Android APK same-event delivery. Authenticated Spot probe was not attempted; readiness smoke showed a stale/consumed smoke ticket response (401), not a Binance API-key failure.
- 🔴 cTrader adapter and central OAuth Durable Object path exist, but production provider authorization/configuration is still absent. Exact-HEAD readiness read-back: `ctraderConfigurationReady=false`, route `503 ctrader_feed_not_configured`, no authenticated depth event.
- 🔴 Gate 10 runtime acceptance remains 0/10; physical phone A/B isolation and lifecycle E2E remain open.

## Feature preservation / credential boundary

- Binance public market data retains aggregate trades, klines and depth feeds; no Binance user account/API key is required for these public datasets.
- cTrader remains read-only market data through the centrally managed OAuth provider connection. APK users do not need individual cTrader accounts or provider secrets.
- cTrader central app authorization and an authorized provider account remain mandatory; this cannot be replaced by a code-only workaround.
- No market-intelligence feature is intentionally removed by this access model. Private account streams and trading/order APIs are outside DEZZTA's market-intelligence scope.
- User-scoped Firebase ON/OFF remains separate from provider authentication. Feeds stay OFF unless explicitly enabled.

## Stage board

| Stage | Status | Acceptance boundary |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Binance Worker→APK same-event proof, cTrader authenticated depth, Gate 10 runtime and physical account-isolation/lifecycle E2E remain open. |
| Stage 2 | ⚪ LOCKED | Opens after Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Opens after Stage 2 acceptance. |
| Stage 4 | ⚪ LOCKED | Opens after Stage 3 acceptance. |
| Stage 5 | ⚪ LOCKED | Opens after Stage 4 acceptance. |
| Stage 6 — Release | ⚪ LOCKED | Opens after Stage 1–5 acceptance and release checks. |

**Color invariant:** 🔵 only when every technical gate is green and only APK installation + physical phone E2E remains. Stage 1 is not blue.

---

# LATEST AUTHORITATIVE CHECKPOINT — 30 Dec 2026 17:40 WIB

**Branch:** `work/cloudflare-native-backend`  
**Deployed code HEAD:** `a3356cac7d46bb9964971c43929d37813e8c2fef`  
**Current documentation HEAD before this checkpoint:** `8e9edd170eb2aeb154ee0624b27052374dbc6132`  
**Execution cycle:** MULTI-WORK · PARALLEL-WORK · X10THINK · Result-Driven Execution  
**Feed architecture:** Per-User Isolated Feed Control + User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Deadline:** Stage 1–6 before 5 January 2027; Stage 1 closeout target today before 22:00 WIB.

## Stage board

| Stage | Status | Acceptance boundary |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Authenticated Binance Worker→APK same-event proof, cTrader authenticated depth proof, Gate 10 runtime acceptance, and physical account-isolation/lifecycle E2E remain open. |
| Stage 2 | ⚪ LOCKED | Opens only after Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Opens only after Stage 2 acceptance. |
| Stage 4 | ⚪ LOCKED | Opens only after Stage 3 acceptance. |
| Stage 5 | ⚪ LOCKED | Opens only after Stage 4 acceptance. |
| Stage 6 — Release | ⚪ LOCKED | Opens only after Stage 1–5 acceptance and final release checks. |

## Exact-HEAD verification

- 🟢 Automated Tests #52728980472 — rerun completed successfully: **1,862 passed**. Latest docs-only HEAD verification #52732846838 also completed successfully, including backend tests, container smoke/security and scanner checks. The earlier ASGI child-process startup failure did not recur.
- 🟢 Android APK Build #52728980471 and latest docs-only HEAD #52732846840 — build and immutable preview publication succeeded.
- 🟢 Production WSS Smoke #52728980464 — readiness and fail-closed policy passed; authenticated provider live probes were not attempted.
- 🟢 Full Git History Secret Audit #52728980591 and #52732846878.
- 🟢 cek-selesai #52728980515.
- 🟢 Code deployment remains the successful exact-SHA deployment #52727027072 for code HEAD `a3356cac7d46bb9964971c43929d37813e8c2fef`. The later `8e9edd1` and this checkpoint are documentation-only changes; no production code was changed by them.

## Production and live-data read-back

- 🟢 Production WSS and HTTP ingress readiness were previously read back as ready; D1 migration ledger is 15/15.
- 🟢 Binance Spot provider approval/terms/zero-cost configuration is true. Production catalogue sync returned 1,389 symbols.
- 🟢 Latest Automated Tests live Binance public REST scanner check: catalogue 1,314; accepted 1,314; missing 0. This is a live top-of-book REST snapshot, **not** authenticated Worker→APK WSS proof or full-depth E2E.
- 🟢 Cloudflare architecture read-back confirms public WSS routes through the production origin to the native backend; the backend is bound to D1 and the provider Durable Objects.
- 🟡 User-scoped feed control remains intentionally OFF: `account_market_feed_controls` has no active rows; `websocketServerEnabled=false` and OHLCV server feed remains OFF.
- 🔴 Authenticated Binance same-event delivery to the APK has not been demonstrated.
- 🔴 cTrader live depth is not configured/authorized in the deployed provider environment; no authenticated depth event was observed.
- 🔴 Gate 10 runtime acceptance remains 0/10; policy/unit coverage is not runtime identity/revocation acceptance.

## Parallel blocker board

| Workstream | Status | Evidence / remaining acceptance |
|---|---|---|
| Binance catalogue + Scanner Pair snapshot | 🟢 VERIFIED | 1,389-symbol production catalogue sync; latest live REST scanner accepted 1,314/1,314 eligible symbols with zero missing. |
| Binance WSS → APK same-event proof | 🔴 BLOCKED | No authenticated provider event with matching identity/timestamp has been observed in the physical APK. |
| cTrader authenticated market depth | 🔴 BLOCKED | Provider-side configuration/authorization is unavailable in the deployed environment; no live depth proof. |
| Gate 10 runtime | 🟡 CODE/CI GREEN · 🔴 RUNTIME OPEN | Policy and automated tests pass; runtime acceptance remains 0/10. |
| Android APK + physical E2E | 🟡 BUILD GREEN · 🔴 DEVICE E2E OPEN | [Latest preview APK](https://github.com/deszztagd377-pixel/dezzta-chart/releases/download/android-preview-93251015b5e9/dezzta-chart.apk); SHA-256: `39f4bc5767e861d33f99f8ce19f744a07b4e6d77740af845a1ce62303cd3041f`. Real feed/candle, account A/B isolation, pair switch, OFF, exit/reopen remain untested on the phone. |
| User-scoped OFF + isolated subscriptions | 🟡 CODE/CI GREEN · 🔴 DEVICE E2E OPEN | Per-user control and isolated WSS implementation/tests pass. Runtime A/B account isolation and app lifecycle on the phone remain unproven. |
| CI + deployed code | 🟢 VERIFIED | All required workflows on the documentation HEAD passed after the Automated Tests rerun; deployed code remains `a3356cac`. |

## Per-user control and production observability read-back — 30 Dec 2026 17:42 WIB

- 🟢 `/v1/owner/market-feeds/off` authenticates the current Firebase principal and passes the same principal into the Binance Spot and cTrader account-control handlers. The response declares `scope: "authenticated-user-only"`.
- 🟢 The provider control handlers read/write `account_market_feed_controls` by authenticated subject and provider. Normal APK ON/OFF uses the Firebase session token automatically; **users do not type or paste smoke tokens, owner IDs or secrets to operate ON/OFF**. The owner UID check belongs to the separate administrator Global override route.
- 🟢 Read-only production D1 query: `account_market_feed_controls=0` rows; `websocket_server_control.enabled=0`; `ohlcv_server_control.enabled=0`; Spot and cTrader provider master controls are availability gates, not account subscriptions. Binance Spot mappings=1,389; cTrader mappings=0.
- 🟢 Persistent Workers Logs and Traces read back enabled on all four production Workers. Query strings are redacted; Logpush remains OFF:
  - `dezzta-chart-native-backend`: logs 100%, traces 10%.
  - `dezzta-chart-public-wss`: logs 1%, traces 1%.
  - `dezzta-chart-wss-origin`: logs 1%, traces 1%.
  - `dezzta-chart-http-ingress`: logs 1%, traces 1%.
- 🟢 Cloudflare Observability account read-back: plan=`free`, status=`normal`, daily allowance=500,000,000 bytes; today's measured usage at the check was 6 events / 6,907 bytes. No active Worker issues/occurrences were reported for the four services. Free-plan ingestion stops at the daily allowance and resumes at the next UTC reset; it does not create overage charges. Seven-day retention is included. [Official pricing](https://developers.cloudflare.com/observability/pricing/) · [Workers Logs limits](https://developers.cloudflare.com/workers/observability/logs/workers-logs/).
- 🟢 Latest docs-only HEAD `93251015b5e96ac5ca89eeb2a65d537573bd46c5` also passed Automated Tests #52732846838, Android APK Build #52732846840, Production WSS Smoke #52732846916, Secret Audit #52732846878 and `cek-selesai` #52732846897. Automated Tests completed successfully; no failures.
- 🔴 Authenticated Binance Worker→APK event, cTrader authenticated depth, Gate 10 runtime acceptance and physical phone E2E remain open. Persistent observability and green CI do not substitute for these live acceptance proofs.

**Latest APK:** [dezzta-chart.apk](https://github.com/deszztagd377-pixel/dezzta-chart/releases/download/android-preview-93251015b5e9/dezzta-chart.apk)  
**SHA-256:** `39f4bc5767e861d33f99f8ce19f744a07b4e6d77740af845a1ce62303cd3041f`

## Status color rules and invariants

- 🔵 is allowed only when every technical acceptance gate is green and the only remaining work is installing the APK and physical E2E on the user's phone. **Stage 1 is not blue.**
- Stage 1 remains 🔴 until Binance same-event proof, cTrader depth acceptance, Gate 10 runtime, and account-isolation/lifecycle acceptance are complete.
- Account A OFF must not change Account B's control row or per-user Durable Object.
- App exit invokes authenticated account-scoped OFF, never an administrator-wide OFF.
- No automatic feed activation; no synthetic data presented as real; no secrets in APK or chat.
- Rp0 remains mandatory; no paid resources or billing-risk actions.

**Decision:** Stage 1 remains 🔴 OPEN. Stages 2–6 remain ⚪ LOCKED. Do not advance stages based on CI/build/readiness alone.

---

# LATEST AUTHORITATIVE CHECKPOINT — 30 DEC 2026 15:57 WIB

**Branch:** `work/cloudflare-native-backend`  
**Exact code HEAD:** `232c45bfa1a9ff95542de1da1177ec7e84de2bea`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Feed architecture:** Per-User Isolated Feed Control + User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Deadline:** before 5 January 2027.

## Stage board

| Stage | Status | Current acceptance boundary |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Binance real event through Worker to physical APK, cTrader authenticated depth, Gate 10 formal runtime acceptance and physical lifecycle E2E remain open. |
| Stage 2 | ⚪ LOCKED | Opens only after Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Opens only after Stage 2 acceptance. |
| Stage 4 | ⚪ LOCKED | Opens only after Stage 3 acceptance. |
| Stage 5 | ⚪ LOCKED | Opens only after Stage 4 acceptance. |
| Stage 6 — Release | ⚪ LOCKED | Opens only after Stage 1–5 acceptance and final release checks. |

## Exact-HEAD verification — all six workflows GREEN

The exact branch HEAD `232c45bfa1a9ff95542de1da1177ec7e84de2bea` has six completed successful workflows:

- 🟢 [cek-selesai #52705013000](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52705013000)
- 🟢 [Full Git History Secret Audit #52705013007](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52705013007)
- 🟢 [Production WSS Smoke #52705013062](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52705013062) — readiness and policy smoke; authenticated live probe was skipped.
- 🟢 [Android APK Build #52705012971](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52705012971) — installable debug APK assembled, package/signature/checksum validated, preview published.
- 🟢 [Automated Tests #52705012972](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52705012972) — backend, Worker, account-isolation, Binance adapter, cTrader adapter, Gate 10 policy, frontend and Android preflight test steps passed.
- 🟢 [Deploy Production WSS Chain #52705013109](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52705013109) — exact-HEAD CI gate, native backend, origin, HTTP ingress, public WSS ingress, Binance catalogue sync and post-deploy checks succeeded.

Deployment boundaries:
- 🟢 D1 preflight verified production migration ledger, public catalogue and server-wide OFF state.
- 🟢 Native backend, service-binding origin, HTTP ingress and public WSS ingress deployments completed.
- 🟢 Real Binance Spot catalogue sync through GitHub OIDC succeeded; post-deploy catalogue read-back succeeded.
- 🟡 Wrangler D1 migration step was skipped because the GitHub Actions Cloudflare token still lacks **D1 Edit**. This is not a deployment failure: production D1 ledger was already 15/15 and the preflight passed.
- 🟡 Authenticated Binance live event, cTrader depth and persisted Global OFF probes were skipped because their explicit owner inputs were not supplied. Readiness smoke is not a live-event proof.

## Production D1 read-back — read-only, 30 Dec 2026

- 🟢 Migration ledger: 15/15 (IDs 1–15).
- 🟢 `instruments=1,389`; `spot_provider_mappings=1,389`; active `instrument_entitlements=2,778`.
- 🟢 Binance Spot catalogue state: `ready`, `item_count=1,389`, no last error.
- 🟢 `account_market_feed_controls` exists and has zero rows; no account feed was enabled.
- 🟡 Provider availability controls: Binance Spot enabled=1; cTrader enabled=1. These are availability/master gates, not user subscriptions.
- 🟢 Global WebSocket enabled=0; OHLCV enabled=0. All feeds remain OFF at the global switch.
- 🔴 cTrader catalogue state remains blocked with `provider_credentials_source_approval_terms_and_zero_cost_gate_missing`.
- 🟢 No production data or feed-control rows were mutated during this verification.

## Parallel blocker board

| Workstream | Status | Evidence / next acceptance |
|---|---|---|
| Binance catalogue + read-only discovery | 🟢 VERIFIED | 1,389 instruments and mappings; 2,778 active entitlements; catalogue sync ready; deploy post-check passed. |
| Binance WSS → physical APK | 🔴 BLOCKED | No same real provider event ID/timestamp captured from Worker and physical phone. Requires owner-authorized live probe and device observation. |
| cTrader authenticated live depth | 🔴 BLOCKED | No credentials, account/symbol mapping or documented source/terms/zero-cost approvals. Authorized administrator provisioning required. |
| Scanner Pair + Gate 10 | 🟡 CODE/CI GREEN | Scanner/adapter and Gate 10 policy tests pass; formal runtime acceptance remains 0/10 pending real-feed/runtime evidence. |
| Android APK + physical E2E | 🟡 BUILD GREEN / 🔴 DEVICE BLOCKED | Preview from exact HEAD: [APK](https://github.com/deszztagd377-pixel/dezzta-chart/releases/download/android-preview-232c45bfa1a9/dezzta-chart.apk). SHA-256: `56e167c2cf5fe40b01beb56bc920f4f0805ba6171b303f63cbe0f79a64dc8a49`. No physical-device real-event/candle/lifecycle proof yet. |
| User-scoped OFF + isolated subscriptions | 🟡 CODE/D1 VERIFIED | D1 table present and empty; account isolation tests pass; Global WebSocket/OHLCV remain OFF. Physical two-account and app-exit lifecycle proof remains open. |
| CI + production deployment | 🟢 EXACT-HEAD CI/DEPLOY GREEN | Six workflows above succeeded on `232c45bfa1a9ff95542de1da1177ec7e84de2bea`; D1 Edit permission is still needed for future automated migrations. |

## Required owner-side inputs (no secrets in chat)

1. Cloudflare API token for GitHub Actions: least-privilege **Account → D1 → Edit**, scoped only to this Cloudflare account; update repository Actions secret `CLOUDFLARE_API_TOKEN` directly in GitHub. Never paste the token into ChatGPT or commit it.
2. cTrader: authorized app/account admin must provision client/account authorization, symbol mapping and server-side secrets, and approve source rights, terms and Rp0 billing. No cTrader approval flag is to be set true without evidence.
3. Physical Android: install the exact-HEAD preview APK above and capture the app's real event identity/timestamp plus ON→pair switch→OFF→app exit/reopen behavior. This cannot be honestly marked green from CI alone.

## Safety invariants

- Account A OFF never changes Account B's control row or cTrader Durable Object.
- Shared Binance upstream stays alive while another authorized account remains subscribed; last subscriber OFF closes it.
- App exit invokes authenticated account-scoped OFF, never administrator Global OFF.
- No automatic feed activation; provider availability remains separate from user opt-in.
- No simulated data presented as real; no provider credentials in APK/chat.
- Rp0 remains mandatory; no paid resources or billing-risk actions.

**Decision:** Stage 1 remains 🔴 OPEN. Stages 2–6 remain ⚪ LOCKED. Do not advance stages based on green CI alone.


## Fresh public production read-only probe — 30 Dec 2026

- 🟢 HTTP ingress `/health`: HTTP 200, `status=ok`, service `dezzta-chart-native-backend`.
- 🟢 Public WSS ingress `/health`: HTTP 200, `status=ok`, service `dezzta-chart-native-backend`. This is health-only, not a WebSocket upgrade or provider-event proof.
- 🟢 Public Binance Spot catalogue `/v1/public/spot/instruments`: HTTP 200, `catalogueStatus=fresh`, `lastSyncError=null`, `access=public-read-only`.
- 🔴 No authenticated Binance event, cTrader depth delta, or phone E2E was generated by these read-only checks. No feed was enabled or mutated.

**Color rule:** Stage 1 stays 🔴. Android physical E2E is not yet the only remaining acceptance item; the repository's status validator explicitly rejects 🔵 on S1-e until S1-a, S1-b, S1-c and S1-d are green. Keep the blue label reserved for the true device-only final verification state.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 · CODE HEAD 186dbe9

**Branch:** `work/cloudflare-native-backend`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Architecture:** Per-User Isolated Feed Control / User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Deadline:** before 5 January 2027 — six calendar days remain from this checkpoint.

## Stage status

| Stage | Status | Acceptance gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK event, authorized cTrader depth proof, Gate 10 formal acceptance and physical lifecycle E2E remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and final release checks required. |

## Production D1 read-back — 30 Dec 2026

- 🟢 **Migration ledger 15/15.** IDs 1–15 now appear in `d1_migrations`.
- 🟢 Migration 13 was reconciled safely: `provider_catalog_sync_state.last_error_detail` already existed, so the missing ledger row was recorded without re-running its non-idempotent `ALTER TABLE`.
- 🟢 Migrations 14 and 15 were applied through the connected Cloudflare D1 control plane and read back.
- 🟢 Production `instruments=1,389`, active Binance Spot mappings `=1,389`, active public entitlements `=1,389`.
- 🟢 `account_market_feed_controls` exists and currently has `0` rows. No account feed was turned ON.
- 🟢 Persisted Global WebSocket `enabled=0`; OHLCV Global `enabled=0`.
- 🟡 Spot and cTrader provider master gates are `enabled=1` as availability gates for account opt-in. They are **not** account subscriptions. Global WebSocket remains OFF and account control rows remain empty.

## Exact code HEAD and workflow evidence — 186dbe9

- 🟢 [Production WSS Smoke #52703809906](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52703809906) — SUCCESS. Readiness-only, unauthenticated fail-closed smoke; it did not attempt authenticated live feeds.
- 🟢 [cek-selesai #52703809915](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52703809915) — SUCCESS.
- 🟡 [Automated Tests #52703809929](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52703809929) — PENDING while the previous exact-commit CI run finishes. The prior `c1c3449` run exposed an assertion-message mismatch in the new D1 preflight test; that test was corrected in `186dbe9`.
- 🟡 [Deploy Production WSS Chain #52703809924](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52703809924) — WAITING for successful CI on exact SHA `186dbe9`. No deployment of this SHA is claimed yet.
- 🟡 APK preview from backend-parent commit `55694d8`: [DEZZTA CHART preview APK](https://github.com/deszztagd377-pixel/dezzta-chart/releases/download/android-preview-55694d81d657/dezzta-chart.apk). SHA-256: `7e71505f9bf202f4835aa6a6ec1ccdfa736db66708013b5dabf9738ac7770d38`. Preview only; no physical-device E2E proof and not a final release.

## Deployment-token limitation and mitigation

- Wrangler's remote D1 migration step failed with Cloudflare error `7403`: the GitHub Actions `CLOUDFLARE_API_TOKEN` is not authorized for D1 migration access.
- The current production migrations were applied and read back through the connected Cloudflare D1 control plane.
- `.github/workflows/deploy-wss-production.yml` now has an explicit `apply_d1_migrations` dispatch input (default OFF) and a fail-closed production preflight for migration ledger, public catalogue and Global OFF. The one-time legacy-readiness bootstrap is limited to the deployment immediately after parent SHA `55694d8`.
- For future automated Wrangler migrations, the GitHub Actions token still needs Cloudflare **D1 Edit** permission. Do not claim automated migration capability until that permission is verified.

## Parallel blocker board

| Workstream | Status | Verified progress / next acceptance |
|---|---|---|
| Binance catalogue + public read-only discovery | 🟢 D1 + smoke verified | 1,389 instruments, 1,389 mappings and 1,389 public entitlements in production; public WSS readiness smoke passed. |
| Binance WSS → physical APK | 🔴 BLOCKED | No same real provider event identity/timestamp verified through Worker and physical Android APK. |
| cTrader authenticated market depth | 🔴 BLOCKED | Provider configuration, credentials, symbol mapping, source/terms and zero-cost approval are not present. Must be provisioned by an authorized administrator; no credentials are requested in chat. |
| Scanner Pair | 🟡 CODE + CI VERIFIED | Selected-pair depth/analytics pipeline exists; frontend tests and public catalogue smoke pass. Physical real-feed acceptance remains open. |
| Gate 10 | 🟡 POLICY TESTS VERIFIED | Identity/revocation and health/recovery policy coverage exists; formal runtime acceptance remains 0/10. |
| Android physical E2E | 🔴 BLOCKED | Preview APK exists, but no physical phone proof of real event/candle movement and lifecycle has been recorded. |
| User-Scoped OFF / isolated subscriptions | 🟡 CODE + D1 VERIFIED | Subject-scoped batch OFF and isolated cTrader DO regression tests exist; production control table is present and empty; Global OFF remains separate. Physical lifecycle E2E remains open. |
| CI / production deployment | 🟡 IN PROGRESS | Production smoke and preflight logic updated; exact-HEAD Automated Tests and deployment chain still pending. |

## Safety invariants

- Account A OFF must not change account B's D1 feed rows or cTrader Durable Object.
- Shared Binance upstream remains while another authorized account is subscribed; last subscriber OFF closes it.
- App exit uses authenticated account-scoped OFF; it never invokes administrator Global OFF.
- Provider availability gates remain distinct from per-account ON/OFF.
- No automatic feed activation, no credentials in APK/chat, no simulated feed represented as real.
- Rp0 constraint remains; no paid resource or billing-risk action was taken.

## Evidence boundary

Production D1 migration/read-back and readiness smoke do not prove a real Binance Worker→phone event, authenticated cTrader depth, or physical lifecycle. Gate 10 remains 0/10 formally accepted. Stage 1 stays 🔴 OPEN; Stages 2–6 stay ⚪ LOCKED.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 · EXACT HEAD 62748c8

**Branch:** `work/cloudflare-native-backend`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Architecture:** Per-User Isolated Feed Control / User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Deadline:** before 5 January 2027.

## Stage status

| Stage | Status | Acceptance gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK event, authorized cTrader depth, Gate 10 formal acceptance, and physical lifecycle E2E remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and final release checks required. |

## Exact-HEAD CI — 62748c8

- 🟢 [Production WSS Smoke #52698831199](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52698831199) — SUCCESS for deployed readiness/fail-closed checks. Authenticated live WSS ingress probe and post-live Global OFF cleanup were skipped; this is not live-feed acceptance.
- 🟢 [Android APK Build #52698831232](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52698831232) — SUCCESS. Exact-commit preview release: [android-preview-62748c8fc049](https://github.com/deszztagd377-pixel/dezzta-chart/releases/tag/android-preview-62748c8fc049). APK SHA-256: `17670b98ecd06c116c92bd61e33193b2722641033835e23ee8905b26f0634347`. Release notes mark this as frontend-only preview; demo/sample chart content is not live exchange data and this is not final production release.
- 🟢 [Full Git History Secret Audit #52698831286](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52698831286) — SUCCESS.
- 🟢 [cek-selesai #52698831220](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52698831220) — SUCCESS.
- 🔴 [Automated Tests #52698831233](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52698831233) — one remaining failure: `scripts.test_verify_d1_backup_dump` expected 28 required columns while the current verifier's explicit contract contains 29. Worker unit tests (including signed-Firebase per-user batch OFF), 15-migration chain, D1 Gate 10 contract, status dependency tests, Durable Object integration, frontend tests, live public catalogue smoke, type-check, and build passed. This checkpoint changes the stale test expectation to 29.
- 🔴 [Deploy Production WSS Chain #52698831214](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52698831214) — waiting at exact-commit CI gate. No deployment of 62748c8 is claimed.

## Production D1 read-only audit — 30 Dec 2026

- 🟡 Production database currently records migrations `0001`–`0012` only; branch contains 15 ordered migrations. `0013_catalog_failure_diagnostics.sql`, `0014_account_scoped_market_feed_controls.sql`, and `0015_public_spot_catalog_entitlements.sql` are not yet applied.
- 🔴 `account_market_feed_controls` is absent from production D1. Therefore the new per-account OFF/ON persistence is not yet live in production, despite its Worker/unit-test coverage.
- 🟢 Existing catalogue read-back: `instruments=1389`, `spot_provider_mappings=1389`, `spot_instrument_shards=0`.
- 🟢 Current read-only controls: Spot provider gate OFF, cTrader provider gate OFF, WebSocket Global OFF, OHLCV Global OFF. No controls were changed.
- The existing deploy workflow applies remote D1 migrations before deploying the native backend, then deploys origin/HTTP/public WSS and performs catalogue read-back. Do not manually race this workflow with direct D1 writes.
- Migration 0014 deliberately enables provider-availability gates for account opt-in, while account rows are created OFF by default. It does not enable an account feed or the WebSocket/OHLCV Global controls.

## Parallel blocker board

| Workstream | Status | Verified progress / next acceptance |
|---|---|---|
| Binance catalogue + REST all-pair discovery | 🟢 CI + D1 READ-BACK | 1,389 instruments and mappings in production; public catalogue smoke passed. D1 migrations 13–15 and exact-HEAD deployment still pending. |
| Binance WSS → physical APK | 🔴 BLOCKED | No same real provider event identity/timestamp verified through Worker and physical APK. Keep feeds OFF until authorized E2E. |
| cTrader authenticated market depth | 🔴 BLOCKED | Adapter and read-only contract tests pass; live account/app credentials, allowed symbols, source/terms and zero-cost approval must be provisioned by an authorized administrator. |
| Scanner Pair | 🟡 CODE + CI VERIFIED | Selected-pair Binance depth stream, sequence/freshness validation, spread/depth bands, imbalance, large visible levels, liquidity changes and trade-flow/CVD modules exist; frontend tests, type-check and public catalogue smoke passed. Physical feed/E2E remains open. |
| Gate 10 | 🟡 POLICY TESTS VERIFIED | Identity/revocation and health/recovery policy tests passed. Formal runtime acceptance remains 0/10 until owner/runtime evidence is recorded. |
| Android physical E2E | 🔴 BLOCKED | Exact-commit preview APK exists; it is frontend-only and not live-data proof. No physical phone proof of a real event/candle or lifecycle has been recorded. |
| User-scoped OFF / isolated subscriptions | 🟡 CODE + WORKER TESTS VERIFIED | Spot/cTrader use subject-scoped controls; signed-Firebase account A OFF regression now passes in CI and preserves B's controls. Production D1 table and deployment remain pending; physical lifecycle E2E remains open. |
| CI / production deploy | 🔴 BLOCKED | Update backup verifier test from 28 to 29 required columns, pass exact-HEAD CI, then verify migration 13–15 application and deployed SHA/readiness. |

## Safety invariants

- Account A OFF must not change account B's D1 feed rows or cTrader Durable Object.
- Shared Binance upstream remains while another authorized account is subscribed; last subscriber OFF closes it.
- App exit uses authenticated account-scoped OFF; it never invokes admin Global OFF.
- Provider availability gates remain distinct from per-account ON/OFF.
- No automatic feed activation, no credentials in APK/chat, no simulated feed represented as real.
- Rp0 constraint remains; no paid resource or billing-risk action was taken.

## Evidence boundary

CI and D1 read-only evidence do not prove a real Binance Worker→phone event, authenticated cTrader depth, or physical multi-account lifecycle. Gate 10 remains 0/10 formally accepted. Stage 1 stays 🔴 OPEN; Stages 2–6 stay ⚪ LOCKED.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 · EXACT HEAD 13ba7e3

**Branch:** `work/cloudflare-native-backend`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Architecture:** Per-User Isolated Feed Control / User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Deadline:** before 5 January 2027.

## Stage status

| Stage | Status | Acceptance gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Worker→physical APK real event, authorized cTrader depth, Scanner/Gate 10 formal acceptance, and physical lifecycle E2E remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and final release checks required. |

## Exact-HEAD verification — 13ba7e3

- 🟢 [Production WSS Smoke #52697091144](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52697091144) — SUCCESS.
- 🟢 [Full Git History Secret Audit #52697091358](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52697091358) — SUCCESS.
- 🟢 [cek-selesai #52697091195](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52697091195) — SUCCESS.
- 🟢 [Android APK Build #52697091246](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52697091246) — SUCCESS; installable debug APK artifact uploaded (SHA-256 `452b69d00e37b4ddb8a6c3d9c9de762e8cd3c4e4f05a1231838735f90d253177`). Preview publisher job also succeeded. CI build is not physical-device E2E or final production release.
- 🔴 [Automated Tests #52697091161](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52697091161) — FAILED at the D1 backend foundation step from one over-strict assertion in the new account batch-OFF regression. Actual provider outcomes correctly include additive diagnostics `status: 200` and `error: null`; the assertion expected only `provider` and `confirmed`. This checkpoint fixes the test expectation, preserving the runtime response and diagnostics.
- 🔴 [Deploy Production WSS Chain #52697091189](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52697091189) — stopped at exact-HEAD CI gate; deploy and authenticated production verification were skipped. No deployment is claimed from this HEAD.

## Parallel blocker board

| Workstream | Status | Verified progress / next acceptance |
|---|---|---|
| Binance catalogue + REST all-pair discovery | 🟢 CI VERIFIED | Live public catalogue smoke and frontend all-pair catalogue test passed. Production D1 parity/read-back and deployment still need exact-HEAD proof. |
| Binance WSS → physical APK | 🔴 BLOCKED | No same real provider event identity/timestamp verified through Worker and physical APK. Keep feed OFF until authorized E2E. |
| cTrader authenticated market depth | 🔴 BLOCKED | Adapter and read-only contract tests pass; live account/app credentials, allowed symbols, source/terms and zero-cost approval must be provisioned by an authorized administrator. |
| Scanner Pair | 🟡 CODE + CI VERIFIED | Selected-pair Binance depth stream, sequence/freshness validation, spread/depth bands, imbalance, large visible levels, liquidity changes and trade-flow/CVD modules exist; frontend tests and type-check passed. Real physical feed and end-to-end acceptance remain open. |
| Gate 10 | 🟡 POLICY TESTS VERIFIED | Identity/revocation and health/recovery policy tests passed in CI. Formal runtime acceptance remains 0/10 until owner/runtime evidence is recorded. |
| Android physical E2E | 🔴 BLOCKED | APK CI artifact exists; no physical phone proof of the same real event/candle or lifecycle has been recorded. |
| User-scoped OFF / isolated subscriptions | 🟡 IMPLEMENTED · REGRESSION FIX IN CI | Spot and cTrader use subject-scoped controls; app-exit endpoint is account-scoped and separate from admin Global OFF. This HEAD's regression failed only on response-shape assertion; corrected assertion is awaiting exact-HEAD CI. |
| CI / production deploy | 🔴 BLOCKED | D1-step assertion fix must pass exact-HEAD CI; deployment chain must then pass and deployed SHA be read back. |

## Safety invariants

- Account A OFF must not change account B's D1 feed rows or cTrader Durable Object.
- Shared Binance upstream remains while another authorized account is subscribed; last subscriber OFF closes it.
- App exit uses authenticated account-scoped OFF; it never invokes admin Global OFF.
- Provider availability gates remain distinct from per-account ON/OFF.
- No automatic feed activation, no credentials in APK/chat, no simulated feed represented as real.
- Rp0 constraint remains; no paid resource or billing-risk action was taken.

## Evidence boundary

The APK build, frontend tests, policy tests and Worker unit tests are CI evidence only. They do not prove a real Binance Worker→phone event, authenticated cTrader depth, or physical multi-account lifecycle. Stage 1 stays 🔴 OPEN; Stages 2–6 stay ⚪ LOCKED.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 14:48 WIB

**Branch:** `work/cloudflare-native-backend`  
**Parent:** `73612ec5f96ffd2800ce6edeeac4a5893561702f`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Architecture:** Per-User Isolated Feed Control / User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Deadline:** before 5 January 2027.

## Stage status

| Stage | Status | Acceptance gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK event, cTrader authenticated depth, Scanner Pair/Gate 10, physical E2E and lifecycle acceptance remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and release checks required. |

## Exact-HEAD state before latest regression commit

- 🟢 Production WSS Smoke #52696676516 — SUCCESS on `0189944`.
- 🟢 Full Git History Secret Audit #52696676463 — SUCCESS on `0189944`.
- 🟢 `cek-selesai` #52696676434 — SUCCESS on `0189944`.
- 🟡 Automated Tests #52696676528 — queued.
- 🟡 Android APK Build #52696676561 — queued.
- Previous exact-HEAD run `e3b0679` failed D1 restore test because expected required columns was 24 rather than 28; commit `0189944` corrected it. New run must confirm.
- Deployment remains gated; no deployment claimed.

## Per-user isolation implementation

- Spot A OFF closes only A's downstream sockets; B remains connected; shared upstream remains until the last subscriber leaves.
- cTrader controls are keyed by Firebase subject/provider; DO identity is `ctrader:user:<subject>`; cTrader A stop leaves B's adapter live.
- App exit/background uses authenticated batch account OFF, not administrator Global OFF.
- Latest test exercises a real signed Firebase token for account A with no owner UID configured. It checks A's two provider controls OFF, B's controls remain ON, provider master gates are not written, and only A's cTrader DO is stopped.
- Global OFF remains a separate administrator-only override.

## Parallel blocker board

| Workstream | Status | Next proof |
|---|---|---|
| Binance catalogue + public entitlement | 🟡 IN PROGRESS | Exact-HEAD CI, deploy and authenticated production read-back. |
| Binance WSS → APK | 🔴 BLOCKED | Authorized activation and same real event identity/timestamp on physical Android. |
| cTrader authenticated depth | 🔴 BLOCKED | Authorized server-side provider credentials/account/symbol config and source/terms/zero-cost approval. |
| Scanner Pair + Gate 10 | 🟡 PARTIAL | Selected-pair Binance depth analytics are wired; Gate 10 remains 0/10 formally accepted pending owner/runtime evidence. |
| Android physical E2E | 🔴 BLOCKED | Same real provider event/candle verified on phone. |
| User-scoped OFF / isolation | 🟡 IN PROGRESS | Spot, cTrader DO, D1 control and authenticated batch app-exit regressions added; exact-HEAD CI and physical lifecycle remain open. |
| CI / deployment | 🟡 IN PROGRESS | Verify 28-column D1 restore contract and new batch test on exact HEAD. |

## Safety invariants

- Per-user OFF cannot mutate another user's account row or isolated cTrader DO.
- Shared Binance Spot upstream remains while any authorized subscriber remains; last subscriber OFF stops it.
- App exit is authenticated account OFF; it is not Global OFF.
- Admin Global OFF remains separate, privileged and overriding.
- Provider availability gates are distinct from active account subscriptions.
- No automatic feed activation; no secrets in APK/chat.

## Evidence boundary

New batch test is code-level coverage, not physical multi-account E2E. CI is not production event proof. Stage 1 remains red until Worker→APK and all external acceptance evidence pass.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 14:42 WIB

**Branch:** `work/cloudflare-native-backend`  
**Parent:** `018994442306b70123a50e8449f18980ed03f817`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Architecture:** Per-User Isolated Feed Control / User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Deadline:** before 5 January 2027.

## Stage status

| Stage | Status | Acceptance gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK event, cTrader authenticated depth, Scanner Pair/Gate 10, physical E2E and lifecycle acceptance remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and release checks required. |

## Exact-HEAD checks before this commit

- 🟢 Production WSS Smoke #52696676516 — SUCCESS on `0189944`.
- 🟢 Full Git History Secret Audit #52696676463 — SUCCESS on `0189944`.
- 🟢 `cek-selesai` #52696676434 — SUCCESS on `0189944`.
- 🟡 Automated Tests #52696676528 — pending.
- 🟡 Android APK Build #52696676561 — pending.
- Previous exact-HEAD CI `e3b0679`: D1 backup restore tests exposed stale expected required-column count (24 vs actual 28); commit `0189944` corrected this to 28. Exact-HEAD rerun is pending.
- Deployment remains gated; no deployment is claimed.

## Per-user isolation implementation and new regression

- Binance Spot: account A OFF closes only A's downstream sockets; account B remains connected; shared upstream remains until the last subscriber leaves.
- cTrader: D1 account controls are keyed by Firebase subject/provider; Worker routes to `ctrader:user:<subject>`; cTrader hub A stop does not stop hub B.
- App exit/background: one authenticated batch endpoint calls both provider account OFF controls, not administrator Global OFF.
- This commit adds a Worker-level authenticated batch OFF test: account A's Binance and cTrader controls become OFF, account B's two controls stay ON, provider master gates are read but never mutated, no owner UID is required, and only A's cTrader DO is stopped.
- Global OFF remains a separate administrator-only override.

## Parallel blocker board

| Workstream | Status | Next proof |
|---|---|---|
| Binance catalogue + public entitlement | 🟡 IN PROGRESS | Exact-HEAD CI, deploy and authenticated production read-back. |
| Binance WSS → APK | 🔴 BLOCKED | Authorized activation and same real event identity/timestamp on physical Android. |
| cTrader authenticated depth | 🔴 BLOCKED | Authorized server-side credentials/account/symbol config and source/terms/zero-cost approval. |
| Scanner Pair + Gate 10 | 🟡 PARTIAL | Selected-pair real Binance depth analytics are wired; Gate 10 remains 0/10 formally accepted pending owner/runtime evidence. |
| Android physical E2E | 🔴 BLOCKED | Same real provider event/candle verified on phone. |
| User-scoped OFF / isolation | 🟡 IN PROGRESS | Spot shared-upstream, cTrader DO and Worker account-control regression coverage added; new batch app-exit test awaits CI. |
| CI / deployment | 🟡 IN PROGRESS | D1 restore column contract 28; exact-HEAD CI after test updates. |

## Safety invariants

- Per-user OFF cannot mutate another user's D1 row or cTrader DO.
- Shared Binance Spot upstream remains while any authorized subscriber remains; last subscriber OFF stops it.
- App exit is authenticated account OFF; it is not Global OFF.
- Admin Global OFF remains separate, privileged and overriding.
- Provider availability gates are distinct from active account subscriptions.
- No automatic feed activation, no secrets in APK/chat.

## Evidence boundary

The new batch test is code-level coverage, not physical multi-account E2E. CI is not production event proof. Stage 1 remains red until Worker→APK and all external acceptance evidence pass.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 14:31 WIB

**Branch:** `work/cloudflare-native-backend`  
**Parent:** `e3b067997e7d10893e9c0cf53921404eacc2fcfe`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Architecture:** Per-User Isolated Feed Control / User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Deadline:** before 5 January 2027.

## Stage status

| Stage | Status | Acceptance gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK event, cTrader authenticated depth, Scanner Pair/Gate 10, physical E2E and lifecycle acceptance remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and release checks required. |

## Exact-HEAD CI follow-up

- 🟢 Production WSS Smoke #52696188082 — SUCCESS on `e3b0679`.
- 🟢 Full Git History Secret Audit #52696187962 — SUCCESS on `e3b0679`.
- 🟢 `cek-selesai` #52696188011 — SUCCESS on `e3b0679`.
- 🟡 Android APK Build #52696188084 — queued/in progress on `e3b0679`.
- 🟡 Automated Tests #52696187990 — D1 foundation step failed; runtime integration step was still running when inspected.
- 🟡 Deploy #52696187975 — waiting for exact-HEAD CI; no deployment claim.

## D1 backup verifier correction

The current schema has 20 required tables and **28 required columns** in the restore contract. The table-count assertion had been updated to 20; this checkpoint corrects the remaining stale expected-column count from 24 to 28. The verifier distinguishes the two server-wide Global OFF controls from Spot/cTrader provider-availability gates and independently rejects any account-scoped feed row with enabled=1.

## Per-user isolation work completed in code/tests

- Spot: account A OFF closes only A's downstream socket; account B remains connected; shared upstream stops only after B (last subscriber) also turns OFF.
- cTrader: account A/B are stored under separate D1 subject/provider rows and routed to `ctrader:user:<subject>`; a new Durable Object regression test starts two account hubs and verifies A stop leaves B live.
- App exit/background: authenticated account-scoped batch OFF is used; it does not call administrator Global OFF. App foreground never auto-enables.
- Global OFF: separate administrator-only override; it disables provider masters and resets all account rows OFF.

## Parallel blocker board

| Workstream | Status | Next proof |
|---|---|---|
| Binance catalogue + public entitlement | 🟡 IN PROGRESS | Exact-HEAD CI, deployment and authenticated production read-back. |
| Binance WSS → APK | 🔴 BLOCKED | Authorized activation and same real event identity/timestamp on physical Android. |
| cTrader authenticated depth | 🔴 BLOCKED | Authorized server-side provider credentials/account/symbol configuration and source/terms/zero-cost approval. |
| Scanner Pair + Gate 10 | 🟡 PARTIAL | Selected-pair depth pipeline and full analytics are wired; Gate 10 remains 0/10 formally accepted pending owner/runtime evidence. |
| Android physical E2E | 🔴 BLOCKED | Same real provider event/candle verified on phone. |
| User-scoped OFF / isolation | 🟡 IN PROGRESS | Spot regression and cTrader DO isolation test added; exact-HEAD CI and physical lifecycle remain open. |
| CI / deployment | 🟡 IN PROGRESS | Correct expected backup schema column count to 28; rerun exact-HEAD suite. |

## Safety invariants

- Per-user OFF cannot alter another user's account row or isolated cTrader DO.
- Shared Binance Spot upstream remains while any authorized subscriber remains; last subscriber OFF stops it.
- cTrader hub identity is subject-scoped; one account's stop cannot affect another account's adapter.
- Admin Global OFF remains separate, privileged and overriding.
- Provider availability gates are not equivalent to a live account subscription.
- No secrets in APK/chat; no automatic provider activation.

## Evidence boundary

CI tests do not prove physical Worker→APK delivery, real cTrader depth, or Gate 10 acceptance. Stage 1 remains red until all required proof is present.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 14:24 WIB

**Branch:** `work/cloudflare-native-backend`  
**Parent:** `401a66e0d1f472b325a4cd1f3aeebe38b6d942a6`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Architecture:** Per-User Isolated Feed Control / User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Deadline:** before 5 January 2027.

## Stage status

| Stage | Status | Acceptance gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK event, cTrader authenticated depth, Scanner Pair/Gate 10, physical E2E and lifecycle acceptance remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and release checks required. |

## Current implementation proof being extended

- Binance Spot has a shared one-symbol upstream per instrument shard with per-subject downstream sockets. Regression test proves A OFF leaves B connected and only last subscriber OFF closes the upstream.
- Worker D1 controls are keyed by authenticated Firebase subject and provider; account A/B control tests prove separate Spot and cTrader opt-in state.
- cTrader routes each authenticated subject to deterministic DO identity `ctrader:user:<subject>`.
- This checkpoint adds a direct cTrader Durable Object isolation regression: two independent account hubs start live; stopping A leaves B live and does not alter either provider master gate.
- Scanner Pair already has a real depth-analysis path for selected-pair Binance `@depth@100ms` updates: sequence-synchronized upstream depth, validated snapshots, feed-integrity counters, spread, depth bands, imbalance, visible large levels, liquidity changes, trade flow/CVD, and pair-specific descriptive evidence. It does not infer spoofing/iceberg intent from a single snapshot.

## Exact-HEAD CI

The previous exact-HEAD run on `401a66e` was queued/in progress when inspected:
- 🟢 Secret Audit #52695987058 — SUCCESS.
- 🟡 Automated Tests #52695987043 — pending.
- 🟡 APK Build #52695987066 — pending.
- 🟡 Production WSS Smoke #52695987059 — in progress.
- 🟡 `cek-selesai` #52695987069 — in progress.
- Deployment remains gated; no production deploy claimed.

## Parallel blocker board

| Workstream | Status | Next proof |
|---|---|---|
| Binance catalogue + public entitlement | 🟡 IN PROGRESS | Exact-HEAD CI, deploy, authenticated production read-back. |
| Binance WSS → Worker → APK | 🔴 BLOCKED | Authorized activation and same real event identity/timestamp on physical Android. |
| cTrader authenticated depth | 🔴 BLOCKED | Provider administrator must provision server-side credentials/account/symbols and source/terms/zero-cost approval. |
| Scanner Pair + Gate 10 | 🟡 PARTIAL | Full depth analytics are wired to selected-pair stream; live event/coverage evidence and Gate 10 acceptance still required. |
| Android physical E2E | 🔴 BLOCKED | Same real provider event/candle verified on phone. |
| User-scoped OFF / isolation | 🟡 IN PROGRESS | Spot shared-upstream test and Worker account-control tests exist; this checkpoint adds cTrader DO A-OFF/B-stays-live regression. Physical app lifecycle remains open. |
| CI / deployment | 🟡 IN PROGRESS | Exact-HEAD tests after backup restore contract correction and new cTrader isolation test. |

## Safety invariants

- Per-user OFF never changes another user's control or isolated cTrader DO.
- Shared Binance Spot upstream remains while any authorized subscriber remains; last subscriber OFF stops it.
- cTrader hub identity is subject-scoped; one account's stop cannot affect another account's adapter.
- Global OFF remains administrator-only and overrides provider/account controls.
- Provider availability gates are distinct from server-wide Global OFF; per-account rows default OFF.
- No feed is activated automatically. No secrets in APK/chat.

## Honest evidence boundary

CI tests prove code contracts only. They do not prove two physical accounts, Worker→APK delivery, cTrader provider readiness, or production feed activation. Stage 1 stays red until these are independently verified.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 14:12 WIB

**Branch:** `work/cloudflare-native-backend`  
**Parent:** `5110848db841583b949f7994e8a81455615da638`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Architecture:** Per-User Isolated Feed Control / User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Deadline:** before 5 January 2027.

## Stage status

| Stage | Status | Acceptance gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK, cTrader authenticated depth, Scanner Pair/Gate 10, physical E2E and lifecycle acceptance remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and release checks required. |

## Architecture clarification

Migration 0014 intentionally enables the **provider availability** controls for Binance Spot and cTrader so an authenticated account can opt in independently. These are not the administrator Global OFF controls. Actual live subscription requires the account-scoped row to be ON, a valid authenticated ticket, provider approvals, and the relevant provider configuration. The true server-wide Global OFF controls are `websocket_server_control` and `ohlcv_server_control`; the restore verifier must require those two to remain OFF. Separately, every row in `account_market_feed_controls` must remain OFF in a backup restore. This preserves per-account autonomy without misclassifying provider availability as a live global stream.

## Exact-HEAD evidence

- 🟢 APK Build #52695683354 — in progress when this checkpoint was prepared.
- 🟢 Production WSS Smoke #52695683339 — in progress.
- 🟢 Secret Audit #52695683307 — SUCCESS.
- 🟢 `cek-selesai` #52695683365 — in progress.
- 🟡 Automated Tests #52695683343 — in progress; previous HEAD `2580b9c` failed three D1 backup verifier assertions (table count 19→20 and incorrect expectations for Spot/cTrader provider availability).
- Deployment remains gated on exact-HEAD CI; no deploy is claimed.

## Fixes in this checkpoint

- The backup verifier enforces OFF for the two actual server-wide Global controls only.
- It continues to enforce OFF for every per-account feed row.
- A regression test now explicitly allows provider-availability gates to be ON while rejecting any account-level ON row in a backup image.
- The required D1 table count is 20, including `account_market_feed_controls`.

## Parallel blocker board

| Workstream | Status | Next proof |
|---|---|---|
| Binance catalogue + public entitlement | 🟡 IN PROGRESS | Exact-HEAD CI, deployment and authenticated production read-back. |
| Binance WSS → Worker → APK | 🔴 BLOCKED | Owner-authorized activation and same real event identity/timestamp on physical Android. |
| cTrader authenticated depth | 🔴 BLOCKED | Authorized server-side credentials/account/symbol config and source/terms/zero-cost approvals. |
| Scanner Pair + Gate 10 | 🟡 PARTIAL | Existing snapshot analytics and selected-pair live stream need full live-depth acceptance and Gate 10 proof. |
| Android physical E2E | 🔴 BLOCKED | Same real provider event/candle verified on phone. |
| User-scoped OFF / isolation | 🟡 IN PROGRESS | Spot A-OFF/B-remains-connected regression added; cTrader per-user DO and full app lifecycle still require acceptance. |
| CI / deployment | 🟡 IN PROGRESS | Run exact-HEAD CI after backup verifier correction; deploy only after required checks pass. |

## Isolation invariants

- Account A OFF closes only A's downstream subscription.
- Account B remains connected while its own control is ON.
- Shared Spot upstream remains active while at least one authorized subscriber remains; last subscriber OFF stops it.
- cTrader DO is keyed per Firebase account subject.
- Admin Global OFF overrides provider/account controls and resets account rows OFF.
- No feed auto-starts from a default OFF account row.
- No secrets in APK/chat; provider credentials require authorized server-side provisioning.

## Honest evidence boundary

Level-1 bookTicker is not DOM; CI build is not physical E2E; direct public Binance benchmark is not Worker→APK proof. Stage 1 stays red until all required gates are proven.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 14:05 WIB

**Branch:** `work/cloudflare-native-backend`  
**Parent:** `2580b9c215a1868d45bec5ba9dd76ec023c005c1`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Deadline:** before 5 January 2027.  
**Architecture decision:** Per-User Isolated Feed Control / User-Scoped ON/OFF Control + Isolated WebSocket Subscription.  
**Production controls:** Global and provider master gates remain OFF pending authorized activation.

## Stage board

| Stage | Status | Acceptance gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK event, authenticated cTrader depth, Scanner Pair/Gate 10, Android physical E2E and lifecycle acceptance remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and release checks required. |

## Exact-HEAD CI evidence — `2580b9c215a1868d45bec5ba9dd76ec023c005c1`

- 🟢 Android APK Build #52694378724 — SUCCESS.
- 🟢 Production WSS Smoke #52694378753 — SUCCESS.
- 🟢 Full Git History Secret Audit #52694378674 — SUCCESS.
- 🟢 `cek-selesai` #52694378683 — SUCCESS.
- 🔴 Automated Tests #52694378657 — FAILURE in D1 backup restore verifier tests; exact failures: required table count was stale (19 vs 20), and verifier allowed Spot/cTrader provider master controls to be enabled in a restored backup.
- 🔴 Deploy Production WSS #52694378741 — FAILURE at exact-commit CI gate; deployment and production verification jobs were skipped.
- 🟢 Spot Durable Object isolation regression was added at this HEAD, but the CI failure prevents treating the overall suite as accepted.

## CI fix in this checkpoint

The restore verifier now fails closed when **any** provider master control is ON: WebSocket, OHLCV, Binance Spot, or cTrader. This preserves the administrator Global OFF safety boundary while account-scoped feed switches remain separate. The expected current schema table count is corrected from 19 to 20, matching the added `account_market_feed_controls` table.

## Parallel blocker board

| Workstream | Status | Next proof |
|---|---|---|
| Binance catalogue + public entitlement | 🟡 IN PROGRESS | Exact-HEAD tests, deploy, authenticated production read-back. |
| Binance WSS → Worker → APK | 🔴 BLOCKED | Owner-authorized activation and same real event identity/timestamp on physical Android. |
| cTrader authenticated depth | 🔴 BLOCKED | Authorized server-side credentials/account/symbol config and verified provider/source/terms/zero-cost approval. |
| Scanner Pair + Gate 10 | 🟡 PARTIAL | Existing order-book analysis tests; confirm live depth snapshot ingestion and complete 10-gate evidence. |
| Android physical E2E | 🔴 BLOCKED | Same real provider event and candle identity verified on phone. |
| User-scoped OFF / isolation | 🟡 IN PROGRESS | Spot A-OFF/B-remains-connected regression exists; verify cTrader per-user DO and app pair-switch/exit/reopen behavior. |
| CI / deployment | 🟡 IN PROGRESS | Re-run exact-HEAD Automated Tests and deploy gate after this correction. |

## Isolation contract retained

- User A ON/OFF controls only A's subscription.
- User B remains subscribed when A switches OFF.
- A shared Spot upstream stays open while any account remains subscribed; last subscriber OFF stops it.
- cTrader hub remains keyed per account subject.
- Global/provider master OFF overrides all account controls and remains administrator-only.
- Default account feed state remains OFF; no automatic feed activation.
- No secrets in APK/chat; cTrader provider configuration requires authorized server-side provisioning.

## Evidence boundaries

- Level-1 bookTicker is not full DOM.
- Direct Binance public CI benchmark is not Cloudflare Worker→physical APK proof.
- APK CI build is not physical Android E2E.
- Do not deploy or mark Stage 1 closed until required exact-HEAD CI and external acceptance gates pass.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 13:38 WIB

**Branch:** `work/cloudflare-native-backend`  
**Parent:** `54acabcbba0b897befb8afb84c914f7576f46d9b`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Deadline:** before 5 January 2027.  
**Production controls:** Global, Binance Spot and cTrader remain OFF pending authorized activation.

## Stage status

| Stage | Status | Gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK event, cTrader authenticated depth, Scanner Pair/Gate 10, physical Android E2E and lifecycle acceptance remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and release checks required. |

## Exact-HEAD queue before this commit

- 🟡 Automated Tests #52694128041 — pending on parent HEAD; this commit adds a missing two-account Durable Object regression test.
- 🟡 Android APK Build #52694128038 — pending on parent HEAD.
- 🟡 Production WSS Smoke #52694128088 — queued on parent HEAD.
- 🟡 Secret Audit #52694128008 — queued on parent HEAD.
- 🟡 `cek-selesai` #52694128035 — queued on parent HEAD.
- 🟡 Deploy #52694128021 — queued and gated on exact-HEAD CI.
- The previous two CI blockers have been fixed: stale shutdown error assertion, CI concurrency policy, and migration-count assertions (14→15).
- Public Spot listing SQL now binds exactly three values for its three placeholders; the test asserts public entitlement remains required.

## Parallel blocker board

| Workstream | Status | Next acceptance proof |
|---|---|---|
| Binance public catalogue entitlement | 🟡 IN PROGRESS | 15-migration D1 chain, authenticated listing, production deploy/read-back. |
| Binance WSS → Worker → APK | 🔴 BLOCKED | Owner-authorized single-pair activation and same-event identity/timestamp on physical phone. |
| cTrader authenticated depth | 🔴 BLOCKED | Authorized server-side OAuth/account/symbol config and source/terms/zero-cost approvals; then real depth event. |
| Scanner Pair + Gate 10 | 🟡 PARTIAL | Level-1 is not DOM. Full depth acceptance and Gate 10 evidence remain open. |
| Android physical E2E | 🔴 BLOCKED | Real provider event/candle proof on phone; CI build alone is insufficient. |
| Per-account OFF / pair switch / app exit | 🟡 PARTIAL | New regression test covers A OFF while B remains connected on same shared Spot instrument upstream; physical app lifecycle and full multi-account acceptance remain open. |
| CI / deployment | 🟡 IN PROGRESS | Exact-HEAD CI after fixes; deployment must remain blocked until required checks pass. |

## Isolation regression added

The Spot Durable Object regression test now exercises two authenticated subjects subscribed to the same instrument shard:
- Account A OFF closes only A's downstream socket.
- Account B remains connected and the shared Binance upstream remains running.
- Account B OFF closes B; only then is the shared upstream stopped.

This is a code-level regression test, not a claim that two physical accounts have passed E2E.

## External gates

- Do not bypass Firebase authentication or mutate production D1 directly.
- Binance global/provider activation must be explicitly performed by its authorized owner.
- cTrader secrets and approval evidence must be provisioned server-side by an authorized provider administrator.
- Keep all market feeds OFF until that authorization exists; no secrets in chat or APK.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 13:31 WIB

**Branch:** `work/cloudflare-native-backend`  
**Parent:** `98623f2f02674cf7c2d5dcb1a0c3d5f3f50f5035`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Deadline:** before 5 January 2027.  
**Production controls:** Global, Binance Spot and cTrader remain OFF until authorized activation.

## Stage board

| Stage | Status | Acceptance gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK event, cTrader authenticated depth, Scanner Pair/Gate 10, physical Android E2E and lifecycle acceptance remain incomplete. |
| Stage 2 | ⚪ LOCKED | Stage 1 acceptance required. |
| Stage 3 | ⚪ LOCKED | Stage 2 acceptance required. |
| Stage 4 | ⚪ LOCKED | Stage 3 acceptance required. |
| Stage 5 | ⚪ LOCKED | Stage 4 acceptance required. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and release checks required. |

## Latest exact-HEAD checks

- 🟡 Automated Tests #52693954908 — pending at previous HEAD `98623f2`; this checkpoint adds the migration-count correction discovered by reading the next CI gate.
- 🟡 APK Build #52693954892 — pending at previous HEAD.
- 🟡 Production WSS Smoke #52693954933 — queued at previous HEAD.
- 🟡 Secret Audit #52693954927 — queued at previous HEAD.
- 🟡 `cek-selesai` #52693954920 — queued at previous HEAD.
- 🟡 Deploy #52693954861 — pending and must wait for exact-HEAD required CI.
- Prior exact HEAD `84ce0f9` failures already corrected in commits `e9fa2a2` and `98623f2`: stale global-OFF error assertion, CI concurrency policy, and the extra D1 query binding.

## Newly identified migration gate

Migration `0015_public_spot_catalog_entitlements.sql` raised the D1 chain from 14 to 15. The dedicated public-entitlement test already checks the 15-migration chain, but the Gate 10 contract test and inline CI D1 foundation test still expected 14. This commit updates both assertions to 15 without changing any production schema or relaxing safety checks.

## Parallel blocker board

| Workstream | Status | Next proof |
|---|---|---|
| Binance public Spot catalogue entitlement | 🟡 IN PROGRESS | Exact-HEAD migration and D1 endpoint tests, then deploy/read-back. |
| Binance WSS → Worker → APK | 🔴 BLOCKED | Owner-authorized one-pair activation and same-event physical-device proof. |
| cTrader authenticated depth | 🔴 BLOCKED | Authorized server-side credentials, account/symbol config and source/terms/zero-cost approvals. |
| Scanner Pair + Gate 10 | 🟡 PARTIAL | Full depth scanner acceptance and Gate 10 evidence remain open; Level-1 REST is not full DOM. |
| Android physical E2E | 🔴 BLOCKED | Real provider event/candle verified on the phone; CI APK build alone is insufficient. |
| Account OFF / pair switch / app exit | 🟡 PARTIAL | Two-account isolation and full lifecycle proof remain open. |
| CI / deployment | 🟡 IN PROGRESS | Exact-HEAD CI rerun after the two prior test fixes and migration assertion update. |

## Safety / execution constraints

- Public Binance catalogue entitlement is read-only and available only after Firebase authentication; per-account feed controls remain separate.
- No Firebase auth bypass, no direct production D1 writes, no automatic provider activation.
- cTrader credentials and approvals must be supplied by an authorized provider administrator and stored server-side; never request secrets in chat.
- Keep data labels honest: bookTicker is Level-1, not full depth; CI public WSS benchmark is not Worker→APK proof.
- Deploy only after required exact-HEAD CI passes. Do not mark Stage 1 green from code or test-only evidence.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 13:25 WIB

**Branch:** `work/cloudflare-native-backend`  
**Parent:** `e9fa2a265a21a42b1067fcbac200e6564f443e29`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Deadline:** before 5 January 2027.  
**Production safety:** Global, Binance Spot and cTrader remain OFF until authorized activation.

## Stage board

| Stage | Status | Gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK, cTrader authenticated depth, Scanner Pair/Gate 10, Android physical E2E and lifecycle acceptance remain incomplete. |
| Stage 2 | ⚪ LOCKED | Stage 1 must be accepted. |
| Stage 3 | ⚪ LOCKED | Stage 2 must be accepted. |
| Stage 4 | ⚪ LOCKED | Stage 3 must be accepted. |
| Stage 5 | ⚪ LOCKED | Stage 4 must be accepted. |
| Stage 6 — Release | ⚪ LOCKED | Stage 1–5 acceptance and release checks required. |

## Latest evidence before this commit

- 🟢 APK CI Build #52693795008 — queued at checkpoint creation; prior exact HEAD APK build passed.
- 🟢 Production WSS Smoke #52693794978 — queued at checkpoint creation; prior exact HEAD smoke passed.
- 🟢 Secret Audit #52693795002 — queued at checkpoint creation; prior exact HEAD audit passed.
- 🟢 `cek-selesai` #52693794977 — queued at checkpoint creation; prior exact HEAD check passed.
- 🟡 Automated Tests #52693794979 — queued at checkpoint creation after fixes to the stale global-OFF error assertion and CI concurrency policy.
- 🟡 Deployment #52693795004 — queued and must remain gated on exact-HEAD CI.
- 🔴 Prior exact HEAD `84ce0f9`: the public Spot instrument-list SQL had three placeholders but supplied four bindings, causing D1 to reject the query and the endpoint to return 503. This commit removes the obsolete UID binding; public catalogue entitlement is keyed by `__public__`, while Firebase authentication is still mandatory.

## Blocker board

| Workstream | Status | Evidence boundary |
|---|---|---|
| Binance catalogue + public entitlement | 🟡 IN PROGRESS | Migration 0015 grants public read-only entitlement to active Binance Spot mappings. Corrected D1 binding is under exact-HEAD CI; production read-back after deployment still required. |
| Binance WSS → Worker → APK | 🔴 BLOCKED | No authenticated same-event proof on physical Android. Provider/global controls remain OFF. |
| cTrader authenticated depth | 🔴 BLOCKED | Production provider credentials, account/symbol configuration and source/terms/zero-cost approvals absent; authorized administrator provisioning required. |
| Scanner Pair + Gate 10 | 🟡 PARTIAL | Catalogue/Level-1 foundation exists; complete depth acceptance and Gate 10 remain open (0/10). |
| Android physical E2E | 🔴 BLOCKED | APK CI success does not prove real market event/candle delivery on device. |
| Per-account OFF, pair switch, app exit | 🟡 PARTIAL | Code path exists; two-account isolation and full lifecycle acceptance still require tests/device evidence. |
| CI / deployment | 🟡 IN PROGRESS | Two prior exact-HEAD CI failures were fixed; new exact-HEAD runs must pass before deployment. |

## Parallel execution

- Binance: public catalogue read entitlement and account feed-control remain separate. The app must authenticate; each account must explicitly opt in; provider master/global gates remain administrator-controlled.
- cTrader: continue adapter/parser/runtime tests independently, but do not fabricate credentials, account IDs, symbol permissions or approvals.
- Scanner Pair: continue code-side tests independently of production credentials. Do not label Level-1 ticker snapshots as full DOM/depth.
- Android: build success is not physical E2E. Use a real same-event ID/timestamp check on the phone after authorized activation.
- No direct D1 mutation, auth bypass, fake data or production feed activation in this work cycle.

---

# AUTHORITATIVE CHECKPOINT — 30 DEC 2026 13:17 WIB

**Branch:** `work/cloudflare-native-backend`  
**Parent checkpoint:** `84ce0f99f5ea75c628c4f6e1a939d6c10caf8860`  
**Execution:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Deadline:** before 5 January 2027.  
**Scope:** Stage 1–6 only. No PR, no new stage, no synthetic data presented as live.  
**Production safety:** keep Global, Binance Spot and cTrader controls OFF until an authorized owner/provider administrator deliberately approves activation.

This checkpoint supersedes older status snapshots below. Older entries are retained as history, not current state.

## Stage status

| Stage | Status | Acceptance boundary |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→physical APK event, authenticated cTrader depth (if retained as Stage 1 requirement), Scanner Pair + Gate 10, physical Android E2E and lifecycle proof remain incomplete. |
| Stage 2 | ⚪ LOCKED | Opens only after Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Opens only after Stage 2 acceptance. |
| Stage 4 | ⚪ LOCKED | Opens only after Stage 3 acceptance. |
| Stage 5 | ⚪ LOCKED | Opens only after Stage 4 acceptance. |
| Stage 6 — Release | ⚪ LOCKED | APK release only after Stage 1–5 acceptance and release checks. |

## Current exact-HEAD evidence — `84ce0f99f5ea75c628c4f6e1a939d6c10caf8860`

- 🟢 Android APK Build — [run #52689214589](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52689214589), SUCCESS. This proves CI build only, not physical-device E2E.
- 🟢 Production WSS Smoke — [run #52689214632](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52689214632), SUCCESS. It is not an authenticated provider-to-device event.
- 🟢 Full Git History Secret Audit — [run #52689214555](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52689214555), SUCCESS.
- 🟢 `cek-selesai` — [run #52689214570](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52689214570), SUCCESS.
- 🔴 Automated Tests — [run #52689214683](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52689214683), FAILURE: 1 Node assertion mismatch, D1 foundation suite halted at that failure, and 1 backend workflow-policy test failed; 1,861 backend tests passed.
- 🔴 Deploy Production WSS Chain — [run #52689214577](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52689214577), FAILURE at exact-commit CI gate; deploy and production verification steps were skipped.
- 🟢 Real Binance public Spot benchmark inside CI completed successfully on the exact HEAD. It measures direct public Binance connectivity from the GitHub runner only; it does not prove Cloudflare ingress or Android delivery.

## Parallel blocker board

| Workstream | Status | Evidence / next boundary |
|---|---|---|
| Binance public catalogue | 🟡 READY IN PRIOR PRODUCTION READ-BACK; current entitlement migration awaiting CI/deploy | 1,389-item catalogue was previously read back in production. Commit `84ce0f99f5ea75c628c4f6e1a939d6c10caf8860` adds public Spot catalogue entitlements for authenticated app accounts. Verify exact D1 migration and read endpoint after deployment. |
| Binance Spot WSS → Worker → APK | 🔴 BLOCKED | Global/provider gates remain OFF; no same-event physical APK proof. Keep one-pair-only stream and per-account isolation. |
| cTrader authenticated depth | 🔴 BLOCKED | Adapter/runtime tests exist; production credentials, account/symbol config and source/terms/zero-cost approvals are absent. An authorized provider administrator must provision server-side values. |
| Scanner Pair + Gate 10 | 🟡 PARTIAL | Public Spot metadata and Level-1 foundation exist; full depth scanner acceptance and Gate 10 0/10 remain open. |
| Android physical E2E | 🔴 BLOCKED | APK CI build is green; real provider event/candle identity and timestamp have not been verified on the phone. |
| Account OFF / pair switch / app exit | 🟡 PARTIAL | Account-scoped controls exist in code; multi-account isolation, pair switch, app exit/reopen and persistent OFF need full acceptance tests and physical verification. |
| CI / deployment | 🔴 BLOCKED | Two concrete test failures block the exact-HEAD deployment gate. Fix and rerun before any deployment. |

## Confirmed exact-HEAD CI failures to fix

1. `cloudflare/native-backend/worker.node-test.mjs`: the shared WebSocket Master OFF failure contract now returns the stable generic `websocket_server_disabled_stop_unconfirmed` error; the test still expected the retired `server_disabled_stop_unconfirmed` plus `detail` shape.
2. `backend/tests/test_ci_dependency_audit_order.py`: the workflow-policy test requires `cancel-in-progress: false` so active critical CI runs finish while GitHub replaces only stale pending runs. `.github/workflows/ci.yml` currently violates that policy with `true`.
3. The D1 foundation suite stops when the Node contract test fails. The separate migration test already verifies the 15-migration chain and public Spot entitlement migration; do not change provider defaults or weaken migration assertions to hide the failure.

## External authorization blockers — do not bypass

- Binance live activation requires the authorized owner to use the owner-authenticated control. Do not bypass Firebase authentication, directly mutate production D1, or enable feeds on the user's behalf.
- cTrader requires authorized provider-side account configuration and verified source/terms/zero-cost approval. Do not fabricate credentials or approvals; never put secrets in chat or the APK.
- No production feed was enabled by this checkpoint.

## Execution rule

Fix the two exact test/policy failures independently, update this checkpoint and `status.json`, rerun exact-HEAD CI, and deploy only after all required exact-HEAD checks pass. In parallel, continue code-side Scanner Pair and adapter validation that does not depend on production credentials. Do not call Stage 1 complete from CI or direct-provider benchmark evidence alone.

---

# CURRENT CHECKPOINT — 30 DEC 2026

**Code checkpoint:** `679d074538270ad7a2dd55e9619e99f248f3e87c`  
**Branch:** `work/cloudflare-native-backend`  
**Execution cycle:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Deadline:** before 5 January 2027.  
**Production feed state:** Global OFF · Binance Spot OFF · cTrader OFF.  
**Evidence rule:** CI, adapter tests, and direct-provider benchmarks do not count as Worker-to-Android live E2E.

## Latest verified code / deployment

- 🟢 cTrader OAuth refresh fix committed at `679d0745`: refresh request now includes `Accept: application/json` and `Content-Type: application/json`.
- 🟢 Test-first regression proof: the new test failed against the previous implementation because Content-Type was absent; it passed after the implementation fix.
- 🟢 [Automated Tests #52669965159](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52669965159) — SUCCESS on exact code SHA.
- 🟢 [Android APK Build #52669965113](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52669965113) — SUCCESS on exact code SHA; this is not physical-device E2E.
- 🟢 [Production WSS Smoke #52669965118](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52669965118) — SUCCESS; provider live probes were skipped.
- 🟢 [Full Git History Secret Audit #52669965095](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52669965095) — SUCCESS.
- 🟢 [cek-selesai #52669965126](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52669965126) — SUCCESS.
- 🟢 [Deploy Production WSS Chain #52669965134](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52669965134) — SUCCESS. Native backend, service-binding origin, HTTP ingress, public WSS ingress, and Binance catalogue sync completed. Production code fix is deployed.
- 🟡 [cTrader Live Benchmark #52669965128](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52669965128) — policy job SUCCESS; authenticated live depth benchmark SKIPPED. This is not a live cTrader pass.

## Fresh production read-back (Cloudflare D1 / Worker configuration)

- 🟢 Binance Spot catalogue: `sync_state=ready`, `item_count=1389`, latest sync timestamp `1798601345705`.
- 🟢 Binance source/terms/zero-cost predicates and `ALL_TRADING_SPOT` allowlist are present in the deployed Worker settings.
- 🔴 Binance live ingest: `spot_market_data_control.enabled=0`; Global control `websocket_server_control.enabled=0`. The remaining activation gate is owner-authenticated, deliberate ON. No real event has been proven through Worker → physical APK.
- 🔴 cTrader: D1 catalogue is `blocked`, `item_count=0`; cTrader control is OFF. Production Worker has no cTrader OAuth secret bindings, account ID, or allowed symbols, and cTrader source/terms/zero-cost predicates remain false. No authenticated depth event exists.
- 🟢 Safe state preserved: Global, Binance Spot, and cTrader controls were read-only inspected and remain OFF; no production feed was enabled or mutated.

## Stage status

| Stage / gate | Status | Verified boundary |
|---|---|---|
| Stage 1 | 🔴 OPEN | Binance live WSS → APK, cTrader authenticated depth, Gate 10, and physical Android E2E remain open. |
| S1-a Binance catalogue | 🟢 READY / WSS OPEN | Production catalogue has 1,389 instruments; ingest remains OFF. |
| S1-b Binance WSS → Worker → APK | 🔴 BLOCKED | Owner-authenticated ON and same-event physical-device proof are absent. |
| S1-c cTrader authenticated live depth | 🔴 BLOCKED | OAuth code fix is deployed; provider credentials, account/symbol config, approvals, and real depth event are absent. |
| S1-d Scanner Pair + Gate 10 | 🟡 PARTIAL | Catalogue / Level-1 foundation exists; full depth scanner acceptance and Gate 10 remain 0/10. |
| S1-e Android physical E2E | 🔴 BLOCKED | APK CI build passed; no same-event real-provider physical-device proof. |
| S1-f Global OFF / lifecycle | 🟡 PARTIAL | Global/Spot/cTrader OFF confirmed; pair switch, app-exit/reopen and persisted-OFF physical E2E remain open. |
| S1-g CI / deployment | 🟢 CI + DEPLOY GREEN / STAGE OPEN | All seven exact-SHA workflows passed; provider-live and Android physical acceptance remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 not accepted. |
| Stage 3 | ⚪ LOCKED | Stage 2 not opened. |
| Stage 4 | ⚪ LOCKED | Stage 3 not opened. |
| Stage 5 | ⚪ LOCKED | Stage 4 not opened. |
| Stage 6 | ⚪ LOCKED | Release only after preceding stages are accepted. |

## Parallel blocker disposition

**Binance:** the public catalogue is ready and approval predicates are configured. The D1 Global/Spot controls are still OFF. The owner route requires a Firebase ID token whose subject matches the configured owner UID. No such token is available to this execution; authentication must not be bypassed and D1 must not be written directly. The deployed system is ready for the authorized owner to run the one-pair live probe, but that probe has not been run.

**cTrader:** the OAuth refresh Content-Type defect is fixed, regression-tested, and deployed. Production still lacks the server-side OAuth client ID/secret/refresh token, account ID, allowed symbols, and source/terms/zero-cost approvals. The current free availability of the API does not prove a permanent zero-cost guarantee. These values/approvals must come from an authorized provider administrator and be stored server-side. No secrets belong in chat or the APK.

**Next engineering work:** preserve the green deployment; continue code-side diagnostics and test coverage independently for both adapters; then perform owner-authorized provider probes and physical Android same-event verification. Do not mark either provider green based on skipped benchmark jobs.

---

# CURRENT CHECKPOINT — 30 DEC 2026

**Branch:** `work/cloudflare-native-backend`  
**Exact repository HEAD:** `fde76cdc439a60a162ac7d9874df8fd65b72657f`  
**Execution cycle:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Deadline:** before 5 January 2027.  
**Scope:** Stage 1–6 only. No new stage, no PR, no synthetic market data represented as live.  
**Production feed state:** Global OFF · Binance Spot OFF · cTrader OFF.

## Latest exact-HEAD CI

- 🟢 **Android APK Build** — [run #52667785252](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52667785252), SUCCESS on `fde76cdc439a60a162ac7d9874df8fd65b72657f`. This is a CI build, not physical-device E2E or proof of a release asset.
- 🟢 **Production WSS Smoke** — [run #52667785150](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52667785150), SUCCESS on `fde76cdc439a60a162ac7d9874df8fd65b72657f`; fail-closed smoke only, not authenticated provider-live proof.
- 🟢 **Full Git History Secret Audit** — [run #52667785132](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52667785132), SUCCESS on `fde76cdc439a60a162ac7d9874df8fd65b72657f`.
- 🟢 **cek-selesai** — [run #52667785155](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52667785155), SUCCESS on `fde76cdc439a60a162ac7d9874df8fd65b72657f`.
- 🟡 **Automated Tests** — [run #52667785126](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52667785126), still IN_PROGRESS at the latest read; no success claim.

## Latest production evidence

- 🟢 **Binance catalogue** — production D1 `provider_catalog_sync_state` reports `sync_state=ready`, `item_count=1389`; public catalogue read-back is fresh.
- 🟢 **Binance approval predicates** — Cloudflare Worker config confirms source approval, provider terms, zero-cost verification all `true`; allowlist `ALL_TRADING_SPOT` is valid.
- 🔴 **Binance live WSS** — D1 `spot_market_data_control.enabled=0`; production `/ready` reports `market_data_disabled`, `ingestEnabled=false`. The owner-authenticated GET/POST has not been run with an owner token, and no real Worker-to-APK event is proven.
- 🔴 **cTrader live depth** — production readiness reports `credentialsConfigured=false`, `accountIdValid=false`, `symbolsConfigured=false`; source/terms/zero-cost approvals are false. The cTrader server-side provider config and secret material are absent; no authenticated depth event is proven.
- 🟡 **Scanner Pair + Gate 10** — catalogue and Level-1 foundation exist; full live depth scanner is not proven; Gate 10 remains 0/10.
- 🔴 **Android physical E2E** — no proof of a matching real provider event through Worker into the physical APK.

## Parallel blocker disposition

### A. Binance Spot — 🟡 configuration / 🔴 live activation

1. The source, terms, zero-cost and allowlist predicates required by `ownerSpotUpstreamControl.canEnable` are valid in production.
2. The remaining global gate is persisted OFF. The route requires a Firebase-authenticated principal whose subject matches `WEBSOCKET_OWNER_UID`.
3. No owner Firebase ID token is available to this execution. Do not bypass authentication or write D1 directly. No upstream stream starts until the owner explicitly selects a single pair after activation.
4. Acceptance remains: owner-authorized gate activation → one selected pair → real Binance event verified Worker-to-APK → confirmed OFF.

### B. cTrader Open API — 🔴 provider configuration

1. Read-only parser, OAuth refresh, quote-ID delta reducer and Durable Object lifecycle code/tests are present.
2. Missing server-side fields: `CTRADER_CLIENT_ID`, `CTRADER_CLIENT_SECRET`, `CTRADER_REFRESH_TOKEN`, `CTRADER_ACCOUNT_ID`, `CTRADER_ALLOWED_SYMBOLS`, `CTRADER_SOURCE_APPROVED`, `CTRADER_PROVIDER_TERMS_VERIFIED`, `CTRADER_ZERO_COST_BILLING_VERIFIED`.
3. These must be supplied/approved by an authorized provider administrator in the server-side configuration store. Do not fabricate credentials or approvals and do not paste secrets into chat or APK.
4. Keep cTrader `sequenceAvailable=false` and `snapshotComplete=false` for delta-only events. Never fabricate sequence or initial-book completeness.

## Stage status

| Stage / gate | Status | Verified boundary |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Binance live Worker → APK, cTrader authenticated depth, Gate 10 and physical Android E2E remain open. |
| S1-a — Binance catalogue + feed foundation | 🟡 PARTIAL | Catalogue sync/read-back and approval predicates green; live WSS remains open. |
| S1-b — Binance WSS → Worker → APK | 🔴 BLOCKED | Global Spot gate OFF; owner-authorized activation and same-event proof absent. |
| S1-c — cTrader authenticated live depth | 🔴 BLOCKED | Provider credentials and approval fields absent/false; no live depth event. |
| S1-d — Scanner Pair + Gate 10 | 🟡 PARTIAL | Level-1 available; DOM/depth and Gate 10 0/10 remain open. |
| S1-e — Android physical E2E | 🔴 BLOCKED | APK CI build green; physical real-provider event/candle proof absent. |
| S1-f — Global OFF and WSS lifecycle | 🟡 PARTIAL | Controls verified OFF; pair-switch, app-exit/reopen and persisted-OFF physical E2E incomplete. |
| S1-g — CI / deployment | 🟡 PARTIAL | Four exact-HEAD workflows green; Automated Tests still running; provider-live gates remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 has not closed. |
| Stage 3 | ⚪ LOCKED | Stage 2 has not opened. |
| Stage 4 | ⚪ LOCKED | Stage 3 has not opened. |
| Stage 5 | ⚪ LOCKED | Stage 4 has not opened. |
| Stage 6 | ⚪ LOCKED | Stage 5 has not opened. |

**Execution rule:** continue independent Binance and cTrader workstreams in parallel; keep all production feeds OFF until authorized provider activation; never promote a stage from CI-only evidence.


---

# LIVE CHECKPOINT — 30 DEC 2026 09:40 WIB

**Verified branch HEAD:** `39de9dc92b9ef7f39a6eb9f25131ae80346d3f91`  
**Execution mode:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Evidence boundary:** CI success is not provider-live success. No feed-control state is changed by this checkpoint.

## Current exact-HEAD evidence

- 🟢 Automated Tests #52663882521 — success on exact HEAD.
- 🟢 Production WSS Smoke #52663882588 — success on exact HEAD; this is a fail-closed smoke, not a live provider event.
- 🟢 Android APK Build #52663882552 — success on exact HEAD; no physical-device provider E2E is implied.
- 🟢 Full Git History Secret Audit #52663882582 — success.
- 🟢 `cek-selesai` #52663882609 — success.
- 🟡 Deploy Production WSS Chain #52663882594 — CI gate passed; deployment reached the step “Sync real Binance Spot catalogue through GitHub OIDC” and was still in progress at this checkpoint. No D1 read-back or final deploy success is claimed.

## Blocker status

| Stage / gate | Status | Current verified boundary |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Provider-live and physical Android evidence remain incomplete. |
| S1-a — Binance catalogue / WSS | 🟡 IN PROGRESS | CI is green; deployment is at the catalogue-sync step. No successful D1 catalogue read-back has been verified at this checkpoint. |
| S1-b — Binance → Worker → APK | 🔴 BLOCKED | No physical-device proof of matching provider event identity and timestamp. |
| S1-c — cTrader live depth | 🔴 BLOCKED | Adapter and parser tests exist, but authenticated provider configuration and real depth event evidence are absent. |
| S1-d — Scanner Pair + Gate 10 | 🟡 PARTIAL | Level-1 path only; full depth and Gate 10 evidence remain incomplete. |
| S1-e — Android real-provider E2E | 🔴 BLOCKED | APK build success is not physical-device E2E. |
| S1-f — Global OFF / lifecycle | 🟡 PARTIAL | Fail-closed smoke passed; complete device lifecycle proof remains open. |
| S1-g — CI / deployment | 🟡 IN PROGRESS | Exact-HEAD CI passed; deployment has not yet been confirmed complete. |
| Stage 2–6 | ⚪ LOCKED | Stage 1 must close first. |

## cTrader integrity boundary

The read-only adapter parses provider quote deltas and applies them by quote ID. It deliberately reports `sequenceAvailable=false`; it does not promote the first observed delta to a complete initial book. Adapter tests are not evidence of an authenticated provider connection. Keep the cTrader gate 🔴 until an authorized provider administrator has configured the server-side integration and a real provider event can be independently verified. Never invent provider credentials, sequence numbers, or snapshot completeness.

## Next verification boundary

1. Confirm the current deployment workflow's terminal result and, only if its sync step succeeds, verify the D1 catalogue count, success timestamp, and public read-back.
2. Keep all feed controls OFF unless an authorized adult owner independently approves and performs any provider activation outside this assistant workflow.
3. Keep cTrader blocked until provider-side authorization/configuration and real-event evidence exist.
4. Do not close Stage 1 from CI-only evidence.

---

# CURRENT CHECKPOINT — 30 DEC 2026 (DZT-LURUS-1-6)

**Branch:** `work/cloudflare-native-backend`  
**Latest implementation commit:** `32998a1bde0e709b0eaec169bc990fc223314ec9`  
**Prior exact-code commit under deployment:** `02bbb128baf94af8449b693ba363f5cce406cdb6`  
**Work cycle:** MULTI-WORK · PARALLEL-WORK · X10THINK · result-driven  
**Deadline:** before 5 January 2027.  
**Data safety:** Global, Binance Spot and cTrader production controls are verified OFF. No provider feed was activated by this work.  
**Scope:** Stage 1–6 only. No new stage, no PR, no synthetic market data represented as live.

## Stage status

| Stage | Status | Evidence / gate |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 BLOCKED | Binance production catalogue is empty and no real Worker-to-device event is proven; cTrader provider credentials/approvals are absent; Gate 10 and Android E2E remain open. |
| Stage 2 | ⚪ LOCKED | Stage 1 has not closed. |
| Stage 3 | ⚪ LOCKED | Stage 2 has not opened. |
| Stage 4 | ⚪ LOCKED | Stage 3 has not opened. |
| Stage 5 | ⚪ LOCKED | Stage 4 has not opened. |
| Stage 6 | ⚪ LOCKED | Stage 5 has not opened. |

## Priority blockers — parallel workstreams

### A. Binance Spot — 🔴 BLOCKED

Production D1 read-only verification on 30 Dec 2026:
- `provider_catalog_sync_state`: `sync_state=pending`, `item_count=0`, `last_success_at_ms=NULL`.
- Last recorded catalog attempt: HTTP 403 from `data-api.binance.vision`; HTTP 451 from `api.binance.com`, `api-gcp.binance.com`, and `api1`–`api4.binance.com`.
- `instruments=0`, `spot_provider_mappings=0`, `spot_instrument_shards=0`.
- Binance source approval, terms and zero-cost verification are true; Spot and Global controls remain OFF.
- The production deploy workflow contains a GitHub Actions OIDC catalog-ingest step, which fetches the public exchangeInfo payload from the GitHub runner and submits it to the Worker. Run [#52581009228](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52581009228) is waiting for exact-commit CI [#52581009352](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52581009352). Catalog sync and D1 read-back have NOT yet been verified.
- The real Binance public WSS/depth benchmark was skipped on commit `02bbb128` because its change set only touched adapter tests and the benchmark gate did not include those test paths.
- Fix committed as `32998a1b`: adapter and upstream test-file changes now select the real live benchmark. Regression tests cover both paths. Local RED→GREEN check: 2 expected failures before the gate change, 2 passes after. Exact-HEAD CI [#52582217518](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52582217518) is pending; the live benchmark has not yet run.

### B. cTrader Open API — 🔴 BLOCKED

Production Worker configuration read-back:
- The only Worker secret binding currently present is `WEBSOCKET_OWNER_UID`.
- Missing cTrader server-side values include `CTRADER_CLIENT_ID`, `CTRADER_CLIENT_SECRET`, `CTRADER_ACCESS_TOKEN`, `CTRADER_REFRESH_TOKEN`, `CTRADER_ACCOUNT_ID`, and allowed-symbol configuration.
- `CTRADER_SOURCE_APPROVED=false`, `CTRADER_PROVIDER_TERMS_VERIFIED=false`, `CTRADER_ZERO_COST_BILLING_VERIFIED=false`.
- D1 cTrader catalog state is `blocked`, `item_count=0`; `ctrader_provider_mappings=0`; cTrader control is OFF.
- Adapter, OAuth refresh flow, Durable Object lifecycle and partial-depth UI exist. cTrader adapter tests passed in CI [#52581009352](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52581009352).
- The documented `ProtoOADepthEvent` contract exposes quote additions/deletions, not a provider sequence number or guaranteed complete initial snapshot. Keep `sequenceAvailable=false` and `snapshotComplete=false`; never fabricate sequence or book completeness.
- No authenticated provider depth event has been captured. This blocker requires the authorized provider administrator's configuration and approval; credentials must be entered only through the approved secret store, never pasted into chat.

## Stage 1 work items

| Item | Status | Acceptance boundary |
|---|---|---|
| S1-a — Binance Spot catalogue/WSS | 🔴 BLOCKED | OIDC catalog sync and non-empty D1 read-back pending; live public WSS/depth benchmark pending on commit `32998a1b`; no authenticated Worker event yet. |
| S1-b — Binance → Worker → APK | 🔴 BLOCKED | No same provider event identity and timestamp proven on a physical Android device. |
| S1-c — cTrader Spot + depth | 🔴 BLOCKED | Required provider credentials, approvals and real authenticated depth event missing; book integrity must remain partial. |
| S1-d — Scanner Pair + Gate 10 | 🟡 PARTIAL | Public Binance Level-1 REST scanner check passed on CI `02bbb128`; canonical D1 catalog IDs/full depth incomplete; Gate 10 remains 0/10. |
| S1-e — Android real-candle E2E | 🔴 BLOCKED | APK build [#52581009252](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52581009252) succeeded, but physical-device real-provider E2E is not proven. New APK run [#52582217587](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52582217587) is in progress. |
| S1-f — Global OFF and lifecycle | 🟡 PARTIAL | Production D1 confirms Global, Binance Spot and cTrader controls OFF; pair-switch, app-exit/reopen and persisted-OFF device proof missing. |
| S1-g — CI/deployment/closure | 🟡 IN PROGRESS | WSS Smoke [#52581009330](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52581009330) passed its fail-closed smoke boundary; exact-commit CI [#52581009352](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52581009352) and deployment [#52581009228](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52581009228) remain in progress. New exact-HEAD CI [#52582217518](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52582217518) is pending. |

## Immediate execution order

1. Finish exact-commit CI `02bbb128`; allow the gated production deployment to proceed only after CI success; verify OIDC catalog sync, non-zero D1 instrument/mapping counts, fresh success timestamp and public catalog read-back. Keep feeds OFF.
2. Finish CI on `32998a1b`; confirm the live Binance WSS benchmark actually executes. Record connection, event counts, depth snapshot sync status, sequence gaps, close confirmation and report artifact. A skipped benchmark is not a pass.
3. If direct Binance WSS is reachable from the benchmark runner, continue with the owner-authorized Worker ticket path and prove a real event end-to-end before any feed is enabled. Do not change production controls automatically.
4. Keep cTrader blocked until an authorized provider administrator supplies the required configuration and documented source/terms/zero-cost approvals through the secret store. Then run the authenticated live-depth probe with the required explicit owner control.
5. Prove physical Android same-event identity/time, candle update and ON/OFF lifecycle before closing S1-b/S1-e/S1-f.
6. Keep Gate 10 at 0/10 until all ten criteria have evidence. Stage 1 remains OPEN; Stages 2–6 remain LOCKED.

## Verification boundary

- Read-only Cloudflare production D1 and Worker settings were queried; no D1 rows, Worker secrets, approval flags or feed controls were changed.
- Production controls verified OFF: Global, Binance Spot and cTrader.
- A successful adapter unit test, readiness smoke, APK build or synthetic Worker test does not prove a real authenticated provider event or physical-device E2E.
- No paid service, paid market-data feed, VPS or billing upgrade was activated.

---

# LATEST CHECKPOINT — 29 DEC 2026 (latest verified evidence)
**Code commit:** `71e78cbf38e88126ee992c1dc85eedcb7ec170bd`  
**Branch:** `work/cloudflare-native-backend`  
**Work cycle:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Scope of latest commits:** test assertions only; no production feed was activated and no production market-data code was changed by the assertion corrections.

## CI / deployment at checkpoint

- 🟡 Automated Tests #52567874270 — queued/pending for exact code commit `71e78cbf`; it must pass before deployment.
- 🟡 Deploy Production WSS Chain #52567874299 — pending the matching exact-commit CI gate.
- 🟡 Android APK Build #52567874282 — queued/in progress; no verified release asset or physical-device E2E yet.
- 🟢 Production WSS Smoke #52567874301 — passed; confirms fail-closed readiness, not a live provider event.
- 🟢 Full Git History Secret Audit #52567874312 — passed.
- 🟢 `cek-selesai` #52567874306 — passed.
- Earlier exact-commit run #52566866282 showed Binance catalogue test assertion mismatches. The follow-up commits `e1629ca8`, `c99306f9`, and `71e78cbf` corrected the distinction between initial `pending` state and failure-state preservation of a last-known-good catalogue. Final verification is still the pending run above.

## Production evidence (read-only; no feed activation)

- 🟢 HTTP `/ready`: 200, service ready; `websocketServerEnabled=false`.
- 🔴 Binance Spot catalogue: D1 `pending`, `item_count=0`, no successful sync timestamp. Last recorded attempt: 29 Dec 2026 12:00 UTC / 19:00 WIB; error `binance_exchange_info_unavailable`; seven documented REST hosts recorded `network_error`.
- 🔴 Public catalogue endpoint: HTTP 503 `spot_catalogue_not_ready`; Binance WSS remains fail-closed. No real Binance WSS event has been proven through Worker to Android.
- 🟢 Binance source, provider-terms and zero-cost approval flags are true; Spot ingest remains OFF. The new GitHub Actions OIDC catalogue-ingest path is committed but is not production-verified until the pending deploy and D1 read-back pass.
- 🔴 cTrader: `bindingConfigured=true`, but eight required provider configuration/approval values are missing: client ID, client secret, refresh token, account ID, allowed symbols, source approval, provider-terms verification, and zero-cost billing verification. No authenticated provider event has been observed.
- 🟡 cTrader code path: parser, read-only live adapter, lifecycle hub and adapter tests exist; adapter test step passed in #52566866282. The official [cTrader Open API Messages](https://help.ctrader.com/open-api/messages/) documents `ProtoOADepthEvent` with `newQuotes` and `deletedQuotes`, but no provider sequence field. Adapter therefore reports `sequenceAvailable=false` and `snapshotComplete=false`; never promote this to complete-book integrity or fabricate a sequence.
- 🟡 Scanner Pair: real public Binance Level-1 REST scanner path exists; it does not populate canonical D1 catalogue IDs or unlock WSS/depth. Full DOM/depth is unproven; Gate 10 remains 0/10.
- 🟢 Global, Spot and cTrader controls remain OFF. No synthetic data or credential bypass was used.

## Stage status

| Stage / gate | Status | Evidence |
|---|---|---|
| Stage 1 overall | 🔴 OPEN | Binance catalogue/WSS, cTrader live depth, Gate 10 and Android E2E remain unproven. |
| S1-a Binance Spot WSS | 🔴 BLOCKED | D1 catalogue is empty and no authenticated live WSS event exists. |
| S1-b Binance → Worker → APK | 🔴 BLOCKED | No same-event identity/timestamp proven on a physical Android device. |
| S1-c cTrader WSS depth | 🔴 BLOCKED | Eight provider gates missing; provider sequence and authoritative initial snapshot are not documented. |
| S1-d Scanner Pair + Gate 10 | 🟡 PARTIAL | Level-1 REST path only; full depth/DOM unproven; Gate 10 0/10. |
| S1-e Android E2E | 🔴 BLOCKED | APK CI build is not physical-device E2E and no current release asset is verified. |
| S1-f Global OFF / lifecycle | 🟡 PARTIAL | Safe OFF defaults and fail-closed readiness pass; full pair-switch/app-exit lifecycle E2E remains unproven. |
| S1-g CI / deployment | 🟡 IN PROGRESS | Smoke, secret audit and `cek-selesai` passed; exact-commit Automated Tests and deployment are pending. |
| Stage 2–6 | ⚪ LOCKED | Stage 1 must close first; no stages are skipped or renamed. |

## Immediate execution order

1. Complete Automated Tests on exact commit `71e78cbf`; fix only any remaining red assertion/root cause and rerun.
2. After exact-commit CI passes, allow Deploy Production WSS Chain to deploy the OIDC-protected Binance catalogue-ingest route; verify D1 nonempty catalogue, fresh timestamp, public read-back and that Spot/Global controls remain OFF.
3. Keep cTrader blocked until the provider owner configures the required server-side values and approvals through the authorized secret/configuration path; do not paste credentials into chat or bypass OAuth/account authorization.
4. Only after Binance catalogue sync passes, prove a real Binance WSS event end-to-end and then run physical Android E2E. Do not ask for APK installation until the current commit's release asset is verified.

---

# BINANCE EGRESS + cTRADER PROTOCOL DIAGNOSTIC — 29 DEC 2026 15:21 UTC
**Production code SHA tested:** `58c619b19f6402ad11492dc36234e42a47ef2bd4`  
**Documentation branch HEAD before this update:** `2fbbfc3ff531c358af128acdf1d7b5abefc0718a`

- 🔎 A temporary, isolated Cloudflare Worker was deployed with the same `compatibility_date=2026-12-11` and `fetch_redirect_error` flag as production, used for one outbound probe, then deleted.
- 🔴 The probe reached the two primary Binance REST hosts but received **HTTP 403** from `data-api.binance.vision` and **HTTP 451** from `api.binance.com`; neither returned an exchangeInfo payload. This is direct evidence that the compatibility flag alone does not restore the production catalog fetch path. The other five fallback hosts were not conclusively verified by a successful probe in this diagnostic.
- 🟡 A temporary one-minute Cron schedule was attempted to force an immediate scheduled sync, but D1's `last_attempt_at_ms` did not advance during the 75-second window. The original `0 */6 * * *` schedule was restored and read back successfully. No permanent cron change remains.
- 🔴 D1 remains `pending`, `item_count=0`; instruments, Spot mappings and shards remain zero; public catalogue endpoint still returns 503.
- 🟡 App-side public scanner code already fetches the real public Binance exchangeInfo/bookTicker from the Android client for Level-1 REST scanning. It does not create canonical D1 IDs and therefore does not unlock selected-pair WSS or canonical candle paths.
- 🔴 Owner-only D1 bootstrap accepts a browser-fetched snapshot but requires a Firebase owner ID token. The current APK opens without an auth session by design; `AuthProvider` does not auto-sign-in. Do not add a login screen or remove owner protection as a shortcut.
- 🔴 cTrader official Open API documents `ProtoOADepthEvent` as `newQuotes` + `deletedQuotes`; it does not document a provider sequence field. The adapter correctly keeps `sequenceAvailable=false` and does not claim a complete snapshot. Official references: https://help.ctrader.com/open-api/messages/ and https://help.ctrader.com/open-api/symbol-data/.
- 🟢 All temporary diagnostic Workers were deleted; the production feeds remain OFF.

**Next valid engineering paths:** test the remaining Binance fallback hosts from Cloudflare runtime or identify a zero-cost, trusted way for the no-login app's real browser snapshot to reach the protected owner bootstrap without weakening owner control. cTrader remains blocked on provider-side configuration/approval and a depth-integrity contract; do not fabricate sequence numbers or account credentials.

---

# LATEST VERIFIED CHECKPOINT — 29 DEC 2026 15:10 UTC
**Branch:** `work/cloudflare-native-backend` · **HEAD:** `58c619b19f6402ad11492dc36234e42a47ef2bd4`  
**Work cycle:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6

## Exact-HEAD CI and deployment

- 🟢 Automated Tests #52546855591 — success on exact HEAD `58c619b19f6402ad11492dc36234e42a47ef2bd4`.
- 🟢 Android APK Build #52546855624 — CI build/artifact success only; not final Stage 6 and not physical-device E2E.
- 🟢 Production WSS Smoke #52546855571 — fail-closed production smoke passed; no authenticated live WSS event was attempted.
- 🟢 Full Git History Secret Audit #52546855637.
- 🟢 `cek-selesai` #52546855674.
- 🟢 Deploy Production WSS Chain #52546855640 — native backend, origin, HTTP ingress and public WSS ingress deployed; post-deploy verification succeeded.

## Production read-back

- 🟢 HTTP `/ready`: 200, service `ready`; public WSS `/ready`: 200.
- 🟢 Public catalogue route is now exposed through HTTP ingress/origin; it returns **503 `spot_catalogue_not_ready`** because D1 is still pending. This is fail-closed, not a catalogue pass.
- 🔴 Binance D1 catalogue: `pending`, `item_count=0`; `instruments=0`, `spot_provider_mappings=0`, `spot_instrument_shards=0`.
- 🟡 The `fetch_redirect_error` compatibility flag is deployed. Treat it as a compatibility hardening change, **not a confirmed root-cause fix**: D1's last recorded attempt predates this deployment and records seven REST hosts as `network_error`, without a useful underlying cause code. No post-deploy scheduled attempt has yet been recorded. Cron remains `0 */6 * * *`; next scheduled slot after this checkpoint is 18:00 UTC (01:00 WIB, 30 Dec).
- 🔴 Binance WSS: route remains fail-closed with 503; authenticated live event not attempted.
- 🔴 cTrader: readiness reports credentials/account/symbols and source/terms/zero-cost approvals missing (8 gates); no real depth event. The adapter explicitly reports provider sequence unavailable; do not synthesize a sequence or claim complete depth integrity.
- 🟡 Scanner Pair: public Level-1 REST path is implemented/tested, but catalogue is empty in production and full DOM/depth coverage is not proven; Gate 10 remains 0/10.
- 🟢 Global/Spot/cTrader remain OFF. No synthetic catalogue, direct D1 seeding, personal credentials, or feed activation was used.

## Stage status

| Stage / gate | Status | Evidence |
|---|---|---|
| Stage 1 overall | 🔴 OPEN | Binance live WSS, cTrader depth, Gate 10 and Android E2E remain unproven. |
| S1-a Binance Spot | 🟡 PARTIAL | Deployment passed; catalogue D1 remains pending/0; no authenticated live WSS event. |
| S1-b Binance → Worker → APK | 🔴 BLOCKED | No same-event physical-device E2E. |
| S1-c cTrader depth | 🔴 BLOCKED | Eight provider configuration/approval gates absent; sequence integrity unavailable. |
| S1-d Scanner Pair + Gate 10 | 🟡 PARTIAL | Level-1 REST path only; Gate 10 is 0/10; full DOM/depth not proven. |
| S1-e Android E2E | 🔴 BLOCKED | APK CI artifact exists; no physical-device live-provider E2E. |
| S1-f Global OFF / lifecycle | 🟡 PARTIAL | Safe OFF defaults and fail-closed behavior verified; device lifecycle E2E missing. |
| S1-g CI / deployment | 🟢 CI + deploy verified | Exact-HEAD CI, APK build, secret audit, smoke, `cek-selesai`, deployment and post-deploy checks passed; this does not close Stage 1. |
| Stage 2–6 | ⚪ LOCKED | Stage 1 must close first. |

## Immediate next work

1. Read the first post-deploy scheduled sync result after 18:00 UTC and inspect the full persisted failure detail; only then choose a new fetch-path fix.
2. Keep Binance/Global/cTrader OFF until real provider events and integrity checks pass.
3. Do not ask for an APK install yet; current build is CI evidence, not the release/device-test build.
4. cTrader cannot be marked ready without provider-side owner configuration and verified approval/terms/zero-cost gates. Do not place secrets in chat or create synthetic broker data.

---
# LATEST POST-DEPLOY VERIFICATION — 29 DEC 2026

**Code SHA verified:** `fbd6c135041e2e384daa23649ece1a6806431f70`  
**Documentation SHA before this update:** `6b670a04b4e8a8d3f82e9591a58fb815414f8cd9`  
**Work cycle:** MULTI-WORK · PARALLEL-WORK · X10THINK

<badge color="success">🟢 CI + production deployment verified</badge>

- 🟢 Automated Tests #52543956287 — 75/75 steps passed on exact code SHA `fbd6c135`.
- 🟢 Android APK Build #52543956358 — CI build and artifact succeeded; this is not final Stage 6 and not device E2E.
- 🟢 Production WSS Smoke #52543956401 — readiness/fail-closed smoke passed; no live WSS event was tested.
- 🟢 Full Git History Secret Audit #52543956311.
- 🟢 cek-selesai #52543956384.
- 🟢 Deploy Production WSS Chain #52543956375 — native backend, origin, HTTP ingress, and public WSS ingress deployed; post-deploy verification job passed.
- The deploy workflow kept Global/Spot/cTrader feeds OFF. No authenticated WSS upgrade or provider live event was attempted.

## Post-deploy live probes

- 🟢 HTTP `/ready`: 200; service ready.
- 🟢 Public WSS ingress `/ready`: 200.
- 🟢 `GET /v1/public/spot/instruments` is now exposed through HTTP ingress and origin. It returns **503 `spot_catalogue_not_ready`** because D1 catalogue state is still `pending`; this replaces the earlier 404 `route_not_exposed`.
- 🟢 Spot fail-closed status is explicit: `reason=market_data_disabled`, `ingestEnabled=false`, `websocketServerEnabled=false`.
- 🔴 cTrader remains blocked: `credentialsConfigured=false`, `accountIdValid=false`, `symbolsConfigured=false`, and eight configuration/approval keys remain absent.
- 🟢 Global, Spot, and cTrader controls remain OFF. No provider feed was activated.

## Stage status — still not closed

| Stage / gate | Status | Evidence |
|---|---|---|
| Stage 1 overall | 🔴 **OPEN** | Live Binance WSS, cTrader depth, Gate 10, and Android E2E remain unproven. |
| S1-a Binance Spot | 🟡 | Public REST scanner passes CI; public catalogue route is deployed but D1 is pending/0; no live WSS event. |
| S1-b Binance → Worker → APK | 🔴 | No same-event physical-device E2E. WSS ticket remains protected; no auth bypass added. |
| S1-c cTrader depth | 🔴 | Eight config/approval gates absent; no real depth event. |
| S1-d Scanner Pair + Gate 10 | 🟡 | Public Level-1 REST path verified; full depth/DOM not proven; Gate 10 remains 0/10. |
| S1-e Android E2E | 🔴 | APK CI build passed, but no real provider event on a physical Android device. |
| S1-f lifecycle / Global OFF | 🟡 | OFF defaults and fail-closed behavior verified; full pair-switch/app-exit/persisted-OFF device E2E missing. |
| S1-g CI / deployment | 🟡 | Exact-SHA CI, APK build, secret audit, smoke, cek-selesai, deployment, and post-deploy verification passed; Stage 1 closure still waits on provider and device gates. |
| Stage 2–6 | ⚪ **LOCKED** | Stage 1 must close first. |

## Remaining blockers

1. **Binance D1 catalogue:** state `pending`, `item_count=0`; live route is now exposed but fails closed. The previous scheduled sync recorded `network_error` across seven REST hosts. Re-read the next scheduled run's richer error detail before changing the fetch path.
2. **Binance WSS:** no real provider event or same-event Android proof. Keep Spot/Global OFF until provider event integrity and lifecycle gates are demonstrated.
3. **cTrader:** no complete server-side provider configuration or real depth event. Do not fabricate credentials, approvals, or zero-cost evidence; do not paste secrets into chat.
4. **Gate 10:** remains 0/10 until each criterion has production evidence.
5. **Android:** CI APK artifact is not a final release. No installation/test request until the correct Stage 6 APK is ready.

Checkpoint timestamp: `2026-12-29T14:51:38.401Z`. This post-deploy section supersedes earlier pending-deployment notes below; historical entries remain for traceability.

---

# CURRENT EXECUTION CHECKPOINT — 29 DEC 2026

**Work cycle: MULTI-WORK · PARALLEL-WORK · X10THINK**

- Kerjakan blocker independen secara paralel; jangan menunggu satu jalur jika jalur lain aman dikerjakan.
- Jangan mengulang item 🟢 yang sudah terbukti; fokus pada item 🔴 dan 🟡.
- Setiap perubahan kode harus melewati tes pada SHA yang sama sebelum deployment.
- Deployment hanya setelah exact-HEAD CI lulus. Feed tetap OFF sampai ada bukti provider dan E2E nyata.
- Tidak ada data sintetis yang boleh ditampilkan sebagai data pasar live. Stage 1–6 tetap; tidak menambah stage.

**Legenda:** 🟢 terverifikasi · 🟡 parsial · 🔴 blocked · ⚪ terkunci

## Status Stage

| Tahap / gate | Status | Kondisi terverifikasi |
|---|---|---|
| Stage 1 — penutupan | 🔴 **OPEN** | Belum memenuhi live WSS, D1 catalogue, cTrader depth, Gate 10, dan Android E2E. |
| S1-a Binance Spot | 🟡 | Public REST catalogue/all-pair scanner lulus live CI; production public catalogue route belum terpasang melalui ingress/origin pada deployment terakhir; D1 catalogue masih pending/0; belum ada WSS event nyata. |
| S1-b Binance → Worker → APK | 🔴 | Belum ada bukti event provider yang sama sampai ke APK fisik. |
| S1-c cTrader depth | 🔴 | Delapan gate konfigurasi/approval belum terpenuhi; belum ada event depth provider nyata. |
| S1-d Scanner Pair + Gate 10 | 🟡 | Jalur public REST Level-1 teruji; full DOM/depth belum terbukti; Gate 10 tetap 0/10. |
| S1-e Android E2E | 🔴 | APK CI berhasil dibangun, tetapi belum ada E2E perangkat fisik dengan event pasar nyata. |
| S1-f lifecycle / Global OFF | 🟡 | Safe defaults OFF dan fail-closed terbukti; pair-switch, app-exit, reconnect, dan persisted OFF belum lulus E2E perangkat. |
| S1-g CI / deployment | 🟡 | Smoke, secret audit, cek-selesai, dan APK build lulus; Automated Tests exact SHA masih berjalan dan deployment menunggu hasilnya. |
| Stage 2–6 | ⚪ **LOCKED** | Tidak dibuka sebelum Stage 1 ditutup. |

## Exact code checkpoint

- Repository: `deszztagd377-pixel/dezzta-chart`
- Branch: `work/cloudflare-native-backend`
- Code SHA yang sedang diverifikasi: `fbd6c135041e2e384daa23649ece1a6806431f70`
- Perubahan penting yang terkandung di SHA ini:
  - Public read-only Spot catalogue endpoint pada native backend.
  - Frontend public catalogue read tanpa Firebase login; pesan Scanner Pair diperbaiki agar tidak menyuruh mencari tab Login yang memang tidak ada.
  - HTTP ingress dan service-binding origin sama-sama mengizinkan `GET/OPTIONS /v1/public/spot/instruments`.
  - Authorization tidak diteruskan ke endpoint katalog publik; query credential ditolak.
  - Tes E2E ingress → origin → native backend untuk katalog publik tanpa kredensial.

## CI dan deployment

- 🟢 [Android APK Build #52543956358](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52543956358) — build dan artifact CI berhasil. Ini **bukan** APK final Stage 6 dan belum menjadi bukti E2E perangkat.
- 🟢 [Production WSS Smoke #52543956401](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52543956401) — readiness/fail-closed berhasil; bukan bukti live provider event atau WebSocket upgrade.
- 🟢 [Full Git History Secret Audit #52543956311](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52543956311).
- 🟢 [cek-selesai #52543956384](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52543956384).
- 🟡 [Automated Tests #52543956287](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52543956287) — masih berjalan; 61 langkah selesai, saat checkpoint ini sedang membangun backend container image; belum ada failure tercatat.
- 🟡 [Deploy Production WSS Chain #52543956375](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52543956375) — menunggu Automated Tests pada SHA yang sama.
- 🟢 Deployment sebelumnya pada [#52541598275](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52541598275) berhasil untuk native backend, origin, HTTP ingress, dan public WSS ingress. Namun deployment itu mendahului perubahan allowlist HTTP ingress/origin di SHA sekarang.

## Production read-back setelah deployment sebelumnya

- 🟢 `/ready` HTTP 200.
- 🟢 Spot gate terbaca `ready_off`; operational mode `OFF`.
- 🔴 Public catalogue route melalui ingress masih menjawab `404 route_not_exposed` pada deployment sebelumnya. SHA `fbd6c135` menambahkan allowlist pada HTTP ingress **dan** origin; tunggu deployment exact SHA lalu probe ulang.
- 🔴 D1 Binance Spot catalogue: `pending`, `item_count=0`; row count instruments, Spot mappings, dan shards masih 0. Error terakhir `binance_exchange_info_unavailable`; tujuh host REST tercatat `network_error`. Error detail lama tidak memuat cause code; scheduled run berikutnya perlu dibaca ulang.
- 🔴 cTrader route tetap fail-closed dengan `ctrader_feed_not_configured`; belum ada konfigurasi credentials/account/symbols dan approval yang lengkap.
- 🟢 Global, Spot, dan cTrader controls tetap OFF. Tidak ada feed yang diaktifkan. Smoke test tidak melakukan authenticated WSS upgrade.

## Blocker yang masih terbuka

1. **Binance:** setelah deployment SHA sekarang, pastikan route katalog publik tidak lagi 404. D1 catalogue tetap harus siap dan cocok jumlahnya sebelum WSS; public REST test bukan bukti depth/WSS live.
2. **cTrader:** adapter dan kontrak kode dapat diuji, tetapi live depth belum terbukti. Jangan membuat credential, event, approval terms, atau zero-cost status palsu.
3. **Gate 10:** tetap 0/10 sampai setiap kriteria memiliki bukti.
4. **Android:** APK CI build bukan E2E. Belum ada bukti event provider yang sama dari Worker sampai perangkat fisik.
5. **Lifecycle:** pertahankan satu pair aktif, stop pair lama sebelum pair baru, app exit menutup upstream, dan OFF tetap OFF sampai ON disengaja.

Checkpoint diperbarui pada `2026-12-29T14:50:03.959Z`. Bagian historis di bawah tetap dipertahankan sebagai catatan; checkpoint ini adalah status terkini untuk SHA kode yang disebutkan.


---

# DEZZTA CHART — current checkpoint (29 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Latest code HEAD:** `4aeca000fe031ee592a02270f40d5024c4587014`  
**Deadline:** before **5 January 2027**.  
**Full colour-coded record:** [docs/PROJECT_BLOCKER_STATUS_2026-12-29.md](docs/PROJECT_BLOCKER_STATUS_2026-12-29.md)

## Stage status

| Stage / task | Status | Evidence boundary |
|---|---|---|
| Stage 1 | 🔴 OPEN / IN PROGRESS | Real Binance WSS, cTrader depth, Gate 10 and physical Android E2E are not accepted. |
| Stage 2 | ⚪ LOCKED | Wait for Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 4 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 5 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 6 | ⚪ LOCKED | Release only after Stages 1–5 are accepted. |
| S1-a Binance catalogue + WSS | 🔴 BLOCKED | Production D1 catalogue is empty; no authenticated live WSS event is proven. |
| S1-b Binance → Worker → APK | 🔴 BLOCKED | No same-event physical-device evidence. |
| S1-c cTrader real depth | 🔴 BLOCKED | Eight provider configuration gates are missing; no authenticated depth event is proven. |
| S1-d Scanner Pair + Gate 10 | 🟡 PARTIAL | Real public Level-1 REST scanner code exists; canonical full-depth mapping and Gate 10 remain unaccepted (0/10). |
| S1-e Android real-data E2E | 🔴 BLOCKED | APK build is green; physical-device E2E is not yet evidenced. |
| S1-f Global OFF/lifecycle | 🟡 PARTIAL | Persisted Global/Spot/cTrader OFF states are verified; full authenticated ON/OFF, pair-switch and app-exit E2E is not. |
| S1-g CI and Stage 1 closure | 🟡 PARTIAL | All five exact-HEAD CI workflows passed; provider runtime and device acceptance remain open. |

## Latest execution — 29 December 2026, 14:17 UTC

- 🟢 Code committed: `5bb8dd9125245158ec267a885ba2bb80d2855a5d` adds `GET /v1/public/spot/instruments`, a read-only public catalogue route. It returns only canonical Binance Spot instrument metadata, checks D1 catalogue state and exact item-count parity, and fails closed when the catalogue is pending or mismatched.
- 🟢 Code committed: `2f421f904d3efba11bbda60d0424efe4394c68c8` changes `fetchSpotInstruments` to support the public read-only route without a Firebase token; `App.tsx` startup and Scanner Pair catalogue loading now use that route without an end-user login. Owner-only sync and streaming/control paths are not silently made public.
- 🟢 Cleanup commit: `4aeca000fe031ee592a02270f40d5024c4587014` removes imports made obsolete by the new public catalogue bootstrap.
- 🟡 Tests added for anonymous public catalogue read and fail-closed D1 parity, plus frontend anonymous catalogue transport. **Not yet executed**: GitHub Actions returned zero workflow runs for these API-created commits; no local repository runtime is mounted in this session. Do not mark the change verified until exact-HEAD CI runs.
- 🔴 Live probe of `https://dezzta-chart-http-ingress.deszztagd377.workers.dev/v1/public/spot/instruments` returned `route_not_exposed`; production deployment still serves the previous Worker version. The code is committed but not deployed.
- 🔴 Fresh deployed `/ready`: service ready, Global/Spot/cTrader remain OFF; Binance blocked by deliberate market-data OFF; cTrader remains unconfigured with eight missing provider gates. No provider event or Android E2E was established.

## Current code change and CI

- 🟢 Commit `d5186dbe812e78d9ee9aa69f57c3b4db20e7aa2a`: startup Binance catalogue bootstrap failures now appear in an in-app alert; message length is capped and token/secret patterns are redacted. No feed control is changed.
- 🟢 Test-first proof: test-only commit `8871930d0e3f7f5bd27d48b5b4cc4feb7e7b8377` failed as expected because the helper module did not yet exist; the frontend test step passed on the implementation commit.
- 🟢 [Production WSS Smoke #52532145518](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52532145518) — readiness/fail-closed only, not live provider ingress.
- 🟢 [Full Git History Secret Audit #52532145427](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52532145427).
- 🟢 [cek-selesai #52532145508](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52532145508).
- 🟡 [Automated Tests #52532145445](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52532145445) — pending.
- 🟡 [Android APK Build #52532145830](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52532145830) — frontend tests and web build passed; Gradle APK assembly is in progress.

Last fully green five-workflow checkpoint before this code change: `7b20238f9343ed027211190a80a0cfe4c77c85b1` (Automated Tests, Android APK Build, Production WSS Smoke, Secret Audit and cek-selesai all passed).
## Live production blocker read-back

Fresh public `/ready` and read-only production D1 queries:

- 🟢 Worker service is ready; Firebase verifier, owner control, D1 and Durable Object topology are configured.
- 🟢 Binance source, terms and zero-cost flags currently read `true`.
- 🔴 Binance Spot is OFF because `spot_market_data_control.enabled=0`; `/ready` reports `reason=market_data_disabled`. This is the deliberate fail-closed control state, not a missing Binance approval flag.
- 🔴 Binance catalogue is still `pending`, `item_count=0`; production counts are `instruments=0`, `spot_provider_mappings=0`, `spot_instrument_shards=0`. The scheduled Worker recorded network errors for seven REST hosts. The official public exchangeInfo endpoint was reachable from the research fetch, while the owner-authenticated Android bootstrap has not yet been observed writing D1.
- 🔴 cTrader is OFF; credentials and account are not configured, allowed symbols are missing, and source/terms/zero-cost approvals remain false. Exact missing keys: `CTRADER_CLIENT_ID`, `CTRADER_CLIENT_SECRET`, `CTRADER_REFRESH_TOKEN`, `CTRADER_ACCOUNT_ID`, `CTRADER_ALLOWED_SYMBOLS`, `CTRADER_SOURCE_APPROVED`, `CTRADER_PROVIDER_TERMS_VERIFIED`, `CTRADER_ZERO_COST_BILLING_VERIFIED`.
- 🟢 Global WebSocket, Spot and cTrader D1 controls all read OFF. No production feed was activated or mutated.

## Next execution gates

1. **Binance:** deploy and exact-HEAD test the new public read-only catalogue route, then inspect the scheduled Worker catalogue sync and D1 parity. Do not turn Spot/Global ON automatically. The public catalogue route does not yet provide anonymous WSS tickets; a real provider event and same-event Android evidence remain blocked.
2. **cTrader:** continue adapter/code verification in parallel. An eligible, authorized provider/app administrator must provision the required application/account authorization and place credentials directly into Cloudflare secret storage; no credentials or tokens are to be pasted into chat. Do not set approval flags true without documented provider-rights and zero-cost evidence.
3. **Scanner/Gate 10 + Android lifecycle:** catalogue browsing no longer needs an end-user Firebase session in source code, but live Scanner stream still uses the protected ticket path. Keep Gate 10 at 0/10 until each criterion has evidence; physical-device lifecycle tests remain 🔵 owner-device work.

All feeds remain OFF. The six existing stages and the Rp0 constraint remain unchanged.
Historical checkpoint entries below are retained as historical records; this section and the linked 29 December dossier are the current authority.

---

- Branch: `work/cloudflare-native-backend`
- Last verified project commit before this checkpoint: `6e16a44d05ef1f105d13bed59b0e1288fcfca402`
- Prompt persistence: `AGENTS.md` updated with the full verbatim `DZT-LURUS-1-6` prompt; commit `8d703124a7328468874983a531aeb3b777b83c4e`.
- Open PRs: none returned by GitHub search at checkpoint time. No PR created.
- `STATUS.md` did not previously exist; `status.json` remains the authoritative Stage 1 gate list. Production D1 Studio read-back confirms 20 tables and 12 applied migrations (the D1 list API's `num_tables: 0` metadata is stale/inconsistent), but live row counts are 0 for instruments, generic provider mappings, entitlements, Binance Spot mappings, and cTrader mappings.
- CI: Production WSS Smoke #646 passed public readiness and policy/validator checks; authenticated ingress and Global OFF steps were skipped because this was a push event. Secret Audit #2437 and cek-selesai #269 passed. Automated Tests #7307 and Android APK #1995 were pending with no jobs returned at last check; re-fetch before claiming outcomes.
- Production controls read-back: global WebSocket, Binance Spot, cTrader, and OHLCV are all OFF; Spot and Global controls are revision 1, cTrader revision 0. Deployed Worker has D1 + all four Durable Object bindings and Binance approval variables, but no cTrader credential bindings; only the owner UID secret is present. No feed was activated or changed.
- WSS boundary: push-mode workflow is readiness-only; authenticated Binance live event, cTrader depth event, and authenticated persisted Global OFF are dispatch-only and require owner credentials/configuration. No live event has been proven by this checkpoint.
- cTrader config in `cloudflare/native-backend/wrangler.jsonc`: source approval, terms verification, and zero-cost billing verification are all `false`; production D1 control is OFF, cTrader catalog is blocked, and the deployed Worker secret inventory contains only `WEBSOCKET_OWNER_UID` (no cTrader credential bindings). Do not enable until owner-approved source/terms/zero-cost evidence and credentials exist.
- Next: (1) owner runs authenticated WSS dispatch using secrets/vars already configured in GitHub Actions; (2) continue Gate 10 / D1 catalogue investigation on independent code path; (3) continue cTrader integration review in parallel without fabricating credentials or market events; (4) Android E2E remains owner-device evidence.
- Streaming invariant: one active pair; stop old pair before new pair; app exit closes upstream and sets OFF; persisted manual OFF remains OFF until deliberate ON.


# USER-SCOPED FEED CONTROL IMPLEMENTATION — 30 DEC 2026

Decision: User-Scoped Control + Isolated WebSocket Subscription.

- Added D1 account_market_feed_controls keyed by Firebase subject and provider; absent rows default OFF.
- Binance Spot ON/OFF writes only the authenticated account state. OFF targets that account's sockets across registered instrument shards; shared upstream is preserved while other accounts remain subscribed.
- cTrader ON/OFF writes only the authenticated account state and routes its WebSocket session to a subject-keyed Durable Object, isolating account lifecycle and pair switching.
- Provider-wide approval/master gates remain separate safety prerequisites; account controls cannot override them. cTrader remains unavailable until server-side provider configuration and approvals are complete.
- Single-use ticket issuance and consumption enforce current account ON state. Firebase authentication remains mandatory.
- Verification pending: exact-HEAD CI, remote migration application, production behavior, and two-account runtime/device isolation. No production feed was activated by this code change.


# USER-SCOPED FEED CONTROL — VERIFICATION REPAIR

The first implementation commit is under exact-HEAD CI. Follow-up work updates cTrader lifecycle regressions to assert the provider master gate remains unchanged, adds two-account ON/OFF isolation coverage, and ensures D1 migration 0014 is applied remotely before deploying code that requires its table. Production deployment remains blocked until the exact commit's CI passes; no feed was enabled.


# ACCOUNT FEED ADMIN OVERRIDE — 30 DEC 2026

- Provider master controls are now reserved for an administrator-only emergency override at POST /v1/admin/market-feeds/global.
- Migration 0014 opens provider availability for per-account opt-in while creating no enabled account rows. No feed is started automatically.
- Admin OFF marks all account controls OFF, closes registered Spot shards and per-account cTrader hubs; admin ON reopens provider availability but does not re-enable any user account.


# EXACT-HEAD DEPLOYMENT GUARD — 30 DEC 2026

- Deployment workflow now triggers when account-control UI/client code changes, not only Worker files.
- Push deployments verify the selected SHA is still the branch HEAD before CI wait and again before publishing, preventing stale intermediate commits from deploying after a newer account-control client commit.
- Spot panel lifecycle messaging now names the account feed rather than a global Spot switch.


# ADMIN GLOBAL OFF COVERAGE — 30 DEC 2026

Administrator Global OFF now includes the quote/WebSocket and OHLCV master controls in addition to Binance Spot and cTrader. Daily user/app-exit OFF remains account-scoped for Spot and cTrader. Global OFF requires the configured owner UID, resets all account control rows to OFF, and confirms shutdown across provider hubs.


# RESULT-DRIVEN PARALLEL REPAIR — 30 DEC 2026

**Code checkpoint:** `af138b0ef2ff4708c391cc168fb6f759d89e1bc3` before this documentation and runtime/backup correction batch.  
**Branch:** `work/cloudflare-native-backend`  
**Execution cycle:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Deadline:** before 5 January 2027. Stage 1–6 only.

## Stage board

| Stage | Status | Acceptance boundary |
|---|---|---|
| Stage 1 | 🔴 OPEN | Account-scoped feed control is being repaired and reverified; Binance real Worker→APK event, cTrader authenticated depth, Scanner/Gate 10, and physical Android lifecycle proof remain mandatory. |
| Stage 2 | ⚪ LOCKED | Opens only after Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Opens only after Stage 2 acceptance. |
| Stage 4 | ⚪ LOCKED | Opens only after Stage 3 acceptance. |
| Stage 5 | ⚪ LOCKED | Opens only after Stage 4 acceptance. |
| Stage 6 | ⚪ LOCKED | Release acceptance only after preceding stages. |

## Parallel repair lanes

- 🟢 Retained green evidence on prior exact SHA: Android APK Build, Production WSS Smoke, Full Git History Secret Audit and cek-selesai. These are not live-provider or physical-device proofs.
- 🔴 Automated Tests on prior SHA failed from stale D1 mocks/schema fixtures, legacy global-control assertions, runtime migration expectations, SettingsPanel field mismatch and D1 backup control policy.
- 🔴 Production deployment correctly stopped at the exact-HEAD CI gate. No deployment was published from the failed run.
- 🟡 Binance: account-scoped ON/OFF remains separate from provider master; account OFF disconnects only the subject from registered shards. Registry overflow now fails closed instead of silently omitting shards.
- 🟡 cTrader: per-account Durable Object remains isolated; runtime tests now check provider availability separately from account opt-in. Credentials and provider approvals remain gated.
- 🟡 Android/UI: Settings shutdown is labeled Account OFF and lists only Binance Spot and cTrader.
- 🟡 Backup/security: Global WebSocket and OHLCV must be OFF; provider availability may remain ON only when every persisted account feed row is OFF.

No feed was enabled. No provider credentials were added. No physical-device E2E or Stage 1 closure is claimed.


# FIREBASE APK CONFIGURATION — 30 DEC 2026

- 🟢 Located the existing production/preview/development Firebase client configuration in the connected Vercel project.
- 🟢 Verified the Firebase project ID and Web API key exactly match the existing Cloudflare native backend bindings. Auth domain and application ID are present and format-valid.
- 🟢 Android APK workflow now uses this public Firebase client configuration directly for build-time Vite injection; it no longer depends on missing GitHub repository variables.
- 🔒 Only public Firebase client configuration is used. No Firebase Admin/service-account credential or private signing key is copied into the workflow.
- 🟡 APK sign-in still requires exact-HEAD build verification and physical-device authentication test. This does not prove the account-scoped ON/OFF E2E yet.


# FIREBASE RUNTIME CONFIG — 30 DEC 2026

- 🟡 Android APK no longer embeds Firebase client values in GitHub workflow or depends on missing GitHub repository variables.
- 🟡 Native backend exposes a public read-only Firebase client-config endpoint; it returns browser-safe client metadata only, never Admin SDK or service-account credentials.
- 🟡 Android AuthProvider initializes Firebase lazily from the HTTPS runtime endpoint when build-time config is absent. Account controls remain unavailable until the Firebase app ID is provisioned as a Worker secret.
- 🔒 Two exact Gitleaks fingerprints from commit `ac45fe974353ddf7f310842fbc4041119999cda7` are ignored because that commit briefly contained a public Firebase web API key in the workflow. The current workflow no longer contains Firebase key material. No Admin SDK/service-account key was committed.
- 🔴 Full-history Secret Audit must be rerun on the corrected exact HEAD; do not mark it green until it passes.


# CI FAILURE REPAIR — 30 DEC 2026

- 🟢 Full Git History Secret Audit passed on `2cfaace` after the exact historical public Firebase-key fingerprints were ignored; current Android workflow contains no Firebase key.
- 🟢 Production WSS Smoke and `cek-selesai` passed on `2cfaace`.
- 🔴 APK build reached frontend tests: 859 passed, 1 failed. The single failure was an outdated DOM assertion expecting an empty error string after runtime Firebase config returned unavailable; the assertion now expects the explicit fail-closed message.
- 🟡 Automated Tests were queued behind an older run. CI now cancels stale same-branch test runs so the latest exact HEAD receives the available runner.
- 🔴 No APK artifact or production deployment is claimed from `2cfaace`; rerun exact-HEAD gates after this repair.


## Parallel blocker investigation — cTrader owner prerequisites — 30 Dec 2026

- 🟢 Official cTrader documentation confirms Open API registration is performed through the Open API portal; each application is submitted for Spotware review and must be approved before production integration. A production redirect URI must be configured after approval.
- 🟢 The documented authentication contract is OAuth 2.0: an authorized cTID owner grants account access; the application exchanges the short-lived authorization code for access/refresh tokens; backend application authentication uses the app Client ID/Client Secret and account authorization uses the granted access token. Application secrets and tokens must remain server-side.
- 🟢 Current published cTrader Open API Terms state that the API is offered free of charge. The same terms reserve the right to change pricing without prior notice. This is current API-cost evidence, not a permanent guarantee and not proof of zero-cost broker/data redistribution rights.
- 🟡 Terms provide a limited license to develop, test and support the application and let customers use the API integration. They also impose fair-use and user-data obligations. The retrieved terms do not independently establish a blanket right to redistribute raw broker market-depth data to unrelated users; that specific source/redistribution approval remains unresolved.
- 🔴 cTrader live depth remains blocked until the authorized application owner completes app approval, broker-linked cTID/account authorization, exact symbol mapping, server-side secret provisioning, and explicit confirmation of any market-data redistribution rights and Rp0 policy. No credentials were requested or exposed; no cTrader feed was activated.

Official sources:
- https://help.ctrader.com/open-api/api-application/
- https://help.ctrader.com/open-api/account-authentication/
- https://help.ctrader.com/open-api/
- https://help.ctrader.com/open-api/terms-of-use/

## Parallel execution boundary

- 🟢 Read-only workflow evidence confirms the exact-HEAD WSS smoke ran readiness/policy checks; authenticated ingress and Global OFF cleanup steps were skipped. The deploy chain likewise skipped owner-input live probes and the D1 migration step, while deployment/catalogue post-checks passed.
- 🟢 Exact-HEAD Automated Tests passed the Binance public WSS/depth benchmark step, adapter tests, account-isolation tests and Gate 10 policy tests. These are not a substitute for authenticated Worker→APK proof or Gate 10 owner-token runtime acceptance.
- 🔴 No owner-authorized token/account input is available in the current session to run the authenticated Binance/cTrader probes. No feed was enabled, and no secret or global control was changed.


## Parallel production re-probe — readiness + D1 account isolation — 30 Dec 2026

- 🟢 Public WSS ingress /ready: HTTP 200, native backend ready, D1 schema native-v2, migration ledger 15/15, Durable Object WSS contract present.
- 🟢 HTTP ingress /ready: same readiness contract; websocketServerEnabled=false and ohlcv.serverEnabled=false remain persisted OFF.
- 🟢 Binance Spot provider readiness: status=ready, ingestEnabled=true, source approval, terms and zero-cost policy flags all true. This is provider availability only; it does not enable any account subscription or global WSS.
- 🔴 cTrader provider readiness: status=blocked, reason credentials_or_provider_gates_missing. Live response lists missing CTRADER_CLIENT_ID, CTRADER_CLIENT_SECRET, CTRADER_REFRESH_TOKEN, CTRADER_ACCOUNT_ID, CTRADER_ALLOWED_SYMBOLS, CTRADER_SOURCE_APPROVED, CTRADER_PROVIDER_TERMS_VERIFIED, and CTRADER_ZERO_COST_BILLING_VERIFIED.
- 🟢 Direct production D1 read-only query confirms account_market_feed_controls exists and currently contains 0 rows; migration 15 is latest. Query metadata confirms 0 rows written and changed_db=false.
- 🟡 Binance real provider benchmark already passes in exact-HEAD CI, but no owner-authorized per-user ticket was issued in this probe; Worker→APK identity continuity remains unproven. No account or global feed control was mutated.

**Control interpretation:** Binance provider availability ingestEnabled=true is not the account's ON state. The server-wide WebSocket switch remains OFF. Account-scoped feed control remains separate and empty. cTrader enabled=true is likewise only a provider availability setting; its authenticated live runtime is blocked by the listed missing configuration.


# AUTHORITATIVE PARALLEL EXECUTION CHECKPOINT — 30 DEC 2026 · 22:xx WIB

**Branch:** `work/cloudflare-native-backend`  
**Exact HEAD:** `b02bfa590b456312ffaff8a2412fffaf7ff21811`  
**Execution mode:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Architecture:** Per-User Isolated Feed Control / User-Scoped ON/OFF Control + Isolated WebSocket Subscription.  
**Deadline:** before 5 January 2027.

## Stage colors — authoritative

| Stage | Status | Rule |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Real Binance Worker→APK event, authenticated cTrader depth, Gate 10 acceptance and physical lifecycle E2E remain unproven. |
| Stage 2 | ⚪ LOCKED | Opens only after Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Opens only after Stage 2 acceptance. |
| Stage 4 | ⚪ LOCKED | Opens only after Stage 3 acceptance. |
| Stage 5 | ⚪ LOCKED | Opens only after Stage 4 acceptance. |
| Stage 6 — Release | ⚪ LOCKED | Opens only after Stage 1–5 acceptance and release checks. |

**Blue rule:** no stage is 🔵. Stage 1 cannot become blue while Binance Worker→APK, cTrader live depth, Gate 10, or other technical gates remain open. 🔵 is reserved for the state where every technical acceptance is green and only APK installation plus physical-phone E2E remains.

## Parallel work completed in this execution

- 🟢 Branch code now treats `CTRADER_ALLOWED_SYMBOLS` as optional. With no explicit allowlist, the authenticated provider account's symbol catalogue is authoritative.
- 🟢 The cTrader Market Hub still rejects malformed symbol names and uses the provider catalogue for actual symbol-ID resolution; an explicit non-empty allowlist continues to restrict symbols.
- 🟢 Root cause of the latest failed CI assertions was traced: the parser discarded empty comma-separated entries, and the Worker test still expected an empty allowlist to be mandatory.
- 🟢 Parser corrected to preserve malformed empty entries for rejection; test expectations updated for the authenticated-provider-catalogue mode.
- 🟢 `cek-selesai` #52725332164, Production WSS Smoke #52725332169 (readiness/policy only), and Full Git History Secret Audit #52725332179 passed on exact HEAD `b02bfa5`.
- 🟡 Automated Tests #52725332157 and Android APK Build #52725332176 were pending at checkpoint time; Deploy Production WSS #52725332174 was waiting at the exact-HEAD CI gate. Do not claim either workflow or deployment passed until its run reports success.

## Live production evidence boundary

- 🟢 Both public WSS and HTTP ingress `/ready` returned HTTP 200. D1 schema is `native-v2`, migration ledger 15/15, and global WebSocket/OHLCV remain OFF.
- 🟢 Binance Spot provider availability and source/terms/Rp0 readiness flags are true. This is not a user subscription and does not prove Worker→APK delivery.
- 🔴 Production cTrader readiness was still reporting the pre-deployment eight-item missing list at the time of the read-only probe. The new branch code removes only `CTRADER_ALLOWED_SYMBOLS` from mandatory configuration; it does not fabricate Client ID, Client Secret, refresh token, account ID, source approval, terms approval, or zero-cost evidence.
- 🔴 cTrader authenticated depth event and runtime integrity remain unproven. No credentials were added, no feed was activated, and no Global OFF mutation was performed.
- 🔴 Binance same-event identity/timestamp from the deployed Worker through the physical APK remains unproven.
- 🟡 Scanner/adapter code tests are distinct from formal Gate 10 runtime acceptance; Gate 10 remains 0/10 formally accepted.
- 🔴 Android physical-device E2E remains unperformed. APK build status alone does not satisfy it.

## Current blocker board

| Workstream | Status | Acceptance still required |
|---|---|---|
| Binance catalogue + public feed | 🟢 Provider/catalogue ready | Authenticated account-scoped Worker event with same event identity/timestamp observed on APK. |
| cTrader configuration simplification | 🟢 Branch change + test correction committed | Exact-HEAD CI and production deployment/readiness read-back. |
| cTrader authenticated depth | 🔴 BLOCKED | Authorized app/account credentials, source/redistribution approval, terms and Rp0 evidence, then real depth event through Worker. |
| Scanner Pair + Gate 10 | 🟡 CODE/POLICY TESTS | Gate 10 formal runtime evidence remains 0/10; no synthetic acceptance. |
| User-scoped feed control | 🟡 CODE/D1 CONTRACT | Two-account runtime proof, pair switch and account-specific OFF/app-exit lifecycle. |
| Android APK + physical E2E | 🔴 DEVICE BLOCKED | Exact-HEAD APK build, installation, real market event/candle rendering, ON/OFF and exit/reopen checks on user's phone. |
| CI/deployment | 🟡 IN PROGRESS | Automated Tests and APK build on exact HEAD, then exact-SHA production deploy and post-deploy probes. |

## Safety invariants

- Account A OFF must not change Account B's feed-control state or isolated subscription.
- Provider availability is separate from each account's explicit ON/OFF.
- App exit uses account-scoped OFF; it never invokes administrator Global OFF.
- No automatic ON, no mass always-on streaming, no synthetic feed represented as real.
- cTrader account authorization and provider credentials stay server-side; never paste secrets into chat.
- Rp0 remains mandatory; no paid resource or billing-risk action was taken.

**Decision:** Stage 1 remains 🔴 OPEN; Stages 2–6 remain ⚪ LOCKED. No blue status and no stage closure is claimed.


# FOLLOW-UP PARALLEL EXECUTION CHECKPOINT — 30 DEC 2026

**Exact code HEAD:** `61b63ee2ea7526d0acf22d8dde1fba086034677d`  
**Architecture remains:** Per-User Isolated Feed Control / User-Scoped ON/OFF + Isolated WebSocket Subscription.  
**Stage status:** Stage 1 🔴 OPEN; Stages 2–6 ⚪ LOCKED. No stage is 🔵.

## cTrader implementation progress

- 🟢 `CTRADER_ALLOWED_SYMBOLS` is no longer mandatory. Empty/unset means the authenticated provider account's symbol catalogue is authoritative.
- 🟢 Explicit allowlists now fail closed if they contain blank, invalid, or duplicate normalized symbols. Tests cover catalogue mode and malformed allowlists.
- 🟢 OAuth refresh-token rotation is now centralized in the shared provider Durable Object `ctrader:market-data:global:v1`. Per-user isolated hubs request a short-lived access token from that central DO; only the access token crosses the internal DO boundary. The rotated refresh token stays in central DO storage. This prevents independent per-user DOs from racing the same one-time rotating refresh token.
- 🟡 A test-first commit `259927d` produced the expected red cTrader suite before the central OAuth broker implementation was added. The implementation is now in `61b63ee`; exact-HEAD Automated Tests are pending and must pass before deployment is accepted.

## Exact-HEAD workflow status — 61b63ee

- 🟢 [Full Git History Secret Audit #52726318406](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52726318406)
- 🟢 [Production WSS Smoke #52726318385](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52726318385) — readiness/policy smoke only; authenticated provider event checks were not run.
- 🟢 [cek-selesai #52726318360](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52726318360)
- 🟡 [Automated Tests #52726318352](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52726318352) — pending.
- 🟡 [Android APK Build #52726318304](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52726318304) — queued/pending.
- 🟡 [Deploy Production WSS Chain #52726318305](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52726318305) — waiting for successful CI on this exact SHA.

## Production and stage boundary

The most recent live production `/ready` read was before deployment of these changes. It still showed the old eight-item cTrader missing list, including `CTRADER_ALLOWED_SYMBOLS`. Do not treat that old response as evidence of the new branch configuration. After exact-HEAD CI and deployment pass, re-read both public WSS and HTTP ingress readiness. Even after deployment, cTrader remains blocked until the real app credentials/account authorization and source/terms/Rp0 approvals are provisioned by an authorized owner.

- 🔴 Binance same-event Worker→physical APK proof remains absent.
- 🔴 cTrader authenticated real depth event remains absent.
- 🟡 Scanner code/policy tests are not formal Gate 10 runtime acceptance; Gate 10 remains 0/10.
- 🔴 Physical Android real-candle and account-scoped lifecycle E2E remains absent.
- 🟡 User-scoped ON/OFF code and D1 contract are present; two-account production/device proof remains open.

**Color rule:** Stage 1 remains 🔴, not 🔵. Blue is permitted only after all technical gates are green and APK installation plus physical-phone E2E is the sole remaining task. No feeds were enabled and no Global OFF control was changed.


# AUTHORITATIVE EXECUTION CHECKPOINT — 30 DEC 2026 · 17:54–18:xx WIB

**Branch:** `work/cloudflare-native-backend`  
**Verified code HEAD deployed to production:** `a3356cac7d46bb9964971c43929d37813e8c2fef`  
**Latest docs HEAD before this checkpoint:** `e37cedc8e34195b85ed2789c273578f3c4b71c14`  
**Execution cycle:** MULTI-WORK · PARALLEL-WORK · X10THINK · DZT-LURUS-1-6  
**Architecture:** Per-User Isolated Feed Control / User-Scoped ON/OFF Control + Isolated WebSocket Subscription.  
**Deadline:** Stage 1–6 before 5 January 2027; Stage 1 target today before 22:00 WIB.

## Stage board — no false blue

| Stage | Status | Acceptance boundary |
|---|---|---|
| Stage 1 — Market-data foundation | 🔴 OPEN | Authenticated Binance Worker→APK event, cTrader live depth, Gate 10 runtime acceptance and physical device E2E remain open. |
| Stage 2 | ⚪ LOCKED | Opens after Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Opens after Stage 2 acceptance. |
| Stage 4 | ⚪ LOCKED | Opens after Stage 3 acceptance. |
| Stage 5 | ⚪ LOCKED | Opens after Stage 4 acceptance. |
| Stage 6 — Release | ⚪ LOCKED | Opens after Stage 1–5 acceptance and release checks. |

🔵 **Not eligible.** Blue is reserved for the condition where every technical acceptance is green and the only remaining action is APK installation plus physical-phone E2E.

## Exact-HEAD CI — e37cedc8e34195b85ed2789c273578f3c4b71c14

- 🟢 [Automated Tests #52733707237](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52733707237) — SUCCESS. Binance Spot adapter/sequence, cTrader adapter, scanner REST, isolated HTTP/WSS contracts, Durable Object suites, Gate 10 policy suites and Android host preflight completed successfully.
- 🟢 [Android APK Build #52733707279](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52733707279) — SUCCESS. APK assembled, package identity/signature/checksum verified, provenance generated and immutable preview published.
- 🟢 [Production WSS Smoke #52733707282](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52733707282) — SUCCESS for deployed readiness and fail-closed policy. Authenticated Binance live event, cTrader depth event and Global OFF steps were **SKIPPED**, not passed.
- 🟢 [Full Git History Secret Audit #52733707275](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52733707275) — SUCCESS.
- 🟢 [cek-selesai #52733707361](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52733707361) — SUCCESS.

## Latest installable APK — exact docs HEAD

- Download: https://github.com/deszztagd377-pixel/dezzta-chart/releases/download/android-preview-e37cedc8e341/dezzta-chart.apk
- SHA-256: `6229a2520c41af157d5e5706f73bc85e68c9886b3cc1557178b2dfb24e1b44ae`
- APK artifact was downloaded from the exact workflow run and the extracted APK SHA-256 independently matched the publisher's checksum.
- 🟡 Build/release is green. 🔴 Physical phone E2E remains open: real event/candle rendering, account A/B isolation, pair switch, per-user OFF, app exit and reopen have not been observed on the user's phone.

## Parallel blocker board — root cause and next acceptance

| Workstream | Status | Evidence / remaining action |
|---|---|---|
| Binance catalogue + Scanner Pair REST | 🟢 VERIFIED | Production catalogue/mappings=1,389. Latest all-pair public REST scan accepted 1,314/1,314 eligible symbols, 3,779 bookTicker rows, zero missing, two REST requests. This is not WSS proof. |
| Binance authenticated WSS → APK | 🔴 BLOCKED | Strict live probe needs an authorized Firebase ID token, selected symbol and canonical instrument ID, plus explicit account-scoped ON. CI default mode intentionally does not run it; no matching event has been observed on the APK. |
| cTrader authenticated market depth | 🔴 BLOCKED | Production configuration lacks client ID, client secret, refresh token and account ID; source approval, provider terms and Rp0 verification are false; provider mappings=0. Symbol allowlist is no longer mandatory. No real depth delta observed. Credentials/approvals must come from an already-authorized provider owner and remain server-side; do not fabricate or paste secrets into chat. |
| Gate 10 | 🟡 POLICY/CODE CI GREEN · 🔴 RUNTIME OPEN | Formal runtime acceptance remains 0/10. Production owner/other/revoked/expired identity tokens, isolated restore/key custody and recovery/alert drills are not evidenced. Unit/policy CI does not count as runtime acceptance. |
| User-scoped ON/OFF + isolated subscriptions | 🟢 CODE/CONTRACT CI GREEN · 🔴 DEVICE A/B E2E OPEN | Authenticated Firebase principal scopes account control and provider subscription. Normal app ON/OFF does not require user-entered secrets or owner IDs. Production account control table currently has zero rows; no account feed was activated. |
| Android APK + physical E2E | 🟡 APK BUILD GREEN · 🔴 DEVICE E2E OPEN | Exact-head APK link/hash above. Install and real-device test remain. |
| Production code/deployment | 🟢 VERIFIED | Production code remains deployed at `a3356cac`; docs-only checkpoint does not change production code. Global WebSocket/OHLCV remain OFF. |

## Execution guardrails

- Work independent tracks in parallel; do not wait serially when there is no shared dependency.
- Preserve the user-scoped architecture; app OFF must affect only the authenticated account, never other users or administrator Global OFF.
- Do not activate production feeds, invoke Global OFF, run D1 export/restore, or claim runtime acceptance without the required owner authorization.
- Rp0 remains mandatory. No paid plan, VPS, Logpush or billing-risk service is enabled.
- 🔴 Stage 1 remains open; Stages 2–6 remain locked. No blue status or Stage 1 closure is claimed.


---

# LATEST EXECUTION CHECKPOINT — 1 JAN 2027 — MPOFAE SESSION HARDENING + D1 DEPLOY BLOCKER

**Branch:** `work/cloudflare-native-backend`  
**Code HEAD tested:** `7b899ef82fbc10f8b6046bcc618220e2cd41dccc`  
**Architecture / roster unchanged:** MPOFAE; Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, Hibachi. cTrader remains retired. ZERO COST remains mandatory.

## Actual work and exact-HEAD evidence
1. Read root `AGENTS.md` through its final code `DZT-LURUS-1-6`; audited `STATUS.md`, `status.json`, commit and open PR state (no open PR).
2. Audited all four existing provider adapters and their session wiring. They were already implemented; no duplicate adapters were created.
3. Exact-HEAD Automated Tests #53084816192: SUCCESS. Lighter parser (4 tests), Strike L3 parser (5), Alcor MBO parser (6), Hibachi parser (8), and four-provider session tests (7) passed. Worker/DO tests include single-use ticket, per-user OFF, account isolation and provider rights gates.
4. Added global Strike L3 connection cap of 8 (below documented 10/IP ceiling) and propagated DO capacity rejection as HTTP 429 through the Worker. The dedicated DO cap test and Worker 429 propagation test passed in the exact-HEAD CI run.
5. CI verified the complete 17-migration D1 chain and default-off/unapproved-provider state in its isolated test database.
6. Android APK Build #53084816195: SUCCESS, including package/signature/checksum/provenance and immutable preview publication. Physical-device E2E remains unverified.
7. Full Git History Secret Audit #53084816200: SUCCESS. cek-selesai --ci #53084816186: SUCCESS (status consistency only, not Stage 1 closure).

## Production deployment result — BLOCKED
- Deploy chain #53084816199 passed exact-commit CI gate, Cloudflare credential presence/account-ID normalization, provider-feeds-OFF guard and all four Worker dry-runs.
- Remote D1 migration failed with Cloudflare API error **7403**: account invalid or not authorized to access D1 service. Production verification and all Worker deployment stages were skipped.
- Read-only production D1 verification: migration ledger ends at **0015**; `mpofae_market_data_control`, `provider_instrument_mappings`, and `mpofae_websocket_tickets` are absent; `websocket_server_control.enabled=0` (OFF).
- Most likely unresolved owner-side credential issue: the GitHub Actions Cloudflare API token lacks the required D1 Write/account access. Error 7403 is not specific enough to prove the exact token scope; do not claim certainty.

## Stage status
- S1-c remains RED: parser/session CI is green, but provider live WSS and redistribution rights are not proven.
- S1-e remains YELLOW: APK build/preview is green; physical Android E2E is outstanding.
- S1-g remains YELLOW: exact-HEAD CI/security/status checks pass; production deployment is blocked at D1 migration.
- S1-b remains BLOCKED; S1-d/S1-f remain YELLOW; Stage 1 remains OPEN/RED. Stages 2–6 remain locked.

## Next action
Owner must correct the existing GitHub Actions Cloudflare API token's D1 account permission (D1 Write) or replace it with a least-privilege token that includes D1 Write, updating the repository secret without exposing the token. Then rerun the normal deployment pipeline; do not mutate production D1 manually or bypass the pipeline. Once migration/deployment is confirmed, continue with live provider rights/WSS gates and Android physical E2E.


---

# LATEST EXECUTION CHECKPOINT — 1 JAN 2027 — GLOBAL OFF SMOKE FIX + PRODUCTION REDEPLOY

**Branch:** `work/cloudflare-native-backend`  
**Exact code HEAD:** `b8ad08b3010104840f15afbcd7bc113e0e1602da`  
**Architecture and fixed roster unchanged:** MPOFAE — Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, Hibachi. cTrader remains retired. No provider was removed or replaced. ZERO COST remains mandatory.

## Work completed with evidence

1. Audited the actual branch HEAD, repository state, provider adapter files, Worker routes, MPOFAE session implementation, CI workflows, D1 migrations, and production controls.
2. Confirmed the four adapter modules remain present and imported by `mpofae-provider-session.mjs`: `lighter-market-adapter.mjs`, `strike-l3-adapter.mjs`, `alcor-mbo-adapter.mjs`, and `hibachi-market-adapter.mjs`. The Worker/DO session path retains provider-specific snapshots, subscriptions, sequence handling, reconnect/stale detection, and stop lifecycle.
3. Confirmed official provider protocol contracts:
   - Lighter: public order-book snapshots and incremental updates with `begin_nonce` continuity.
   - Strike Finance: public L3 market feed and REST snapshot; no API key required; documented limit is 10 concurrent WSS connections per source IP. DEZZTA caps this provider at 8.
   - Alcor: public read-only API and order-book events with per-market sequence and resynchronization behavior. Current adapter scope remains the Telos order-book venue.
   - Hibachi: public market WebSocket and immediate order-book snapshot/update flow; V1 does not expose a sequence counter, so DEZZTA reports sequence unavailable rather than inventing one.
4. Found the production WSS smoke failure on parent HEAD `4040fffe`: the provider-level Spot availability state was READY while server-wide Global OFF was persisted. The handshake correctly returned HTTP 503 before ticket validation, but the smoke script incorrectly expected HTTP 401 for a fake ticket. Corrected `public-wss-live-smoke.mjs` so the expected fake-ticket result depends on provider readiness AND the server-wide WebSocket gate. This preserves fail-closed behavior; it does not weaken or bypass Global OFF.
5. Committed the correction as `b8ad08b3010104840f15afbcd7bc113e0e1602da`.
6. Exact-HEAD Automated Tests #53095019406: SUCCESS, including MPOFAE parser/session, Worker/DO, local workerd, frontend, backend, container, dependency and policy suites.
7. Exact-HEAD Android APK Build #53095019443: SUCCESS, including package identity, signature, checksum and provenance. Preview release: https://github.com/deszztagd377-pixel/dezzta-chart/releases/tag/android-preview-b8ad08b30101
8. Exact-HEAD Full Git History Secret Audit #53095019457: SUCCESS. cek-selesai #53095019428: SUCCESS.
9. Exact-HEAD Deploy Production WSS Chain #53095019501: SUCCESS. All four Worker deployment steps, D1 migration/preflight and Binance catalogue synchronization passed. Post-deploy verification passed HTTP ingress health/CORS, Binance catalogue readback, WSS readiness, and fail-closed gate checks.
10. Production WSS smoke evidence: `/health=200`, `/ready=200`, public Binance catalogue=1,389 unique instruments, unauthenticated Global OFF route=401, Spot WSS handshake=503 with `spot_market_data_disabled_or_zero_cost_gate_missing`, and retired cTrader WSS route=410 `provider_retired`. No authenticated live WSS upgrade was attempted because owner-authorized live-probe inputs were not configured.
11. Read-only production D1 verification after deployment: 17/17 migrations through `0017_mpofae_provider_controls.sql`; `websocket_server_control.enabled=0`; `mpofae_market_data_control.enabled=0`; `ohlcv_server_control.enabled=0`; enabled account-feed rows=0; valid unconsumed MPOFAE tickets=0. Legacy `spot_market_data_control.enabled=1` remains a provider master gate only; the server-wide Global OFF check rejects new WSS handshakes. The D1 verification queries reported zero writes.
12. All four new-provider catalog records remain present but have `sync_state=blocked`, `item_count=0`, `last_error_code=rights_verification_required`; active provider instrument mappings=0. This is a production activation/rights gate, not adapter removal.

## Provider rights — do not conflate access with redistribution

- Lighter, Strike Finance and Alcor expose documented public market-data interfaces, but public/no-auth access does not itself grant DEZZTA permission to relay or redistribute the data in a public APK.
- Hibachi's official Terms of Service (dated 2024-10-10) include restrictions on automated extraction and on sharing/distributing/allowing third parties to use the Services (Sections 5 and 7.1). Because its market-data API is documented as public, the precise scope for a separate read-only analytics app needs written clarification from Hibachi before public relay/display is enabled.
- Keep all four adapters installed and their code/tests intact. Do not set provider rights-approval flags to true without a documented basis. Do not bypass provider access controls or terms.

## Stage status

- S1-a: YELLOW — public Binance catalogue/readiness verified; authenticated same-event APK proof outstanding.
- S1-b: BLOCKED — no authenticated real Binance event observed end-to-end on a physical APK.
- S1-c: RED — four provider adapters and MPOFAE session/Worker integration tests pass; production upstream WSS events and provider rights for redistribution are not yet proven.
- S1-d: YELLOW — Binance catalogue is 1,389 instruments; Gate 10 runtime acceptance remains 0/10.
- S1-e: YELLOW — APK build and preview release pass; physical Android E2E remains untested.
- S1-f: YELLOW — production Global OFF and account feed controls are verified OFF; physical pair-switch/app-exit/reopen/account-isolation E2E remains untested.
- S1-g: YELLOW — exact-HEAD CI, APK, secret audit, cek-selesai, production deployment and post-deploy fail-closed smoke all pass.

**Stage 1 remains OPEN/RED. Stages 2–6 remain locked.** CI/deployment success does not substitute for provider WSS event proof, authenticated Binance→Worker→APK same-event proof, Gate 10 runtime acceptance, provider redistribution approval, or physical-device E2E.

## Next engineering work

1. Add bounded, read-only upstream WSS live-event probes for each of Lighter, Strike L3, Alcor and Hibachi; record handshake, subscription acknowledgement, actual event, timestamp, venue, sequence behavior and resynchronization result separately.
2. Keep the production provider-rights gates closed until each provider's terms or written response supports the intended public analytics display/relay.
3. Verify provider catalogue/instrument mappings and the 25-indicator source matrix without merging books across venues.
4. Continue authenticated Binance→Worker→Android same-event proof and physical ON/OFF lifecycle tests; do not enable any production feed without owner-authorized opt-in.


---

# LIVE PROVIDER WSS EVIDENCE UPDATE — 1 JAN 2027 — FOUR ADAPTERS RECEIVING REAL EVENTS

**Code commit tested by diagnostic:** `495f3fe259da930a3ce9fb258cb8cc9905b6eb73`  
**Diagnostic workflow:** https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53096631452  
**Artifact:** `mpofae-provider-live-smoke` (read-only upstream probes, 18-second bounded window)

## Actual upstream results

| Provider | Market / venue | REST snapshot | WSS actual events | Parser errors | Sequence |
|---|---|---:|---:|---:|---|
| Lighter | BTC perpetual, provider-native symbol `BTC` | WSS snapshot | 370 | 0 | Available; begin_nonce continuity |
| Strike Finance | BTC-USD perpetual | 56 bid / 52 ask | 194 MBO | 0 | Available; sequence increments |
| Alcor Exchange | TLOS-USDT, Telos DEX | 5 individual orders | 10 MBO | 0 | Available; per-market sequence |
| Hibachi | ETH/USDT-P perpetual | WSS snapshot | 58 | 0 | Not provided by V1; explicitly unavailable |

These are actual public upstream frames parsed by the adapter modules, not synthetic fixtures. The probe made no authenticated requests, performed no D1 writes and did not activate any production feed.

## Corrections made from live evidence

1. Lighter public read-only WSS handshake initially failed. Official Lighter documentation provides `?readonly=true` for read-only market-data access. The adapter now uses `wss://mainnet.zklighter.elliot.ai/stream?readonly=true`; live handshake and snapshot succeeded.
2. Lighter `order_book.last_updated_at` is in microseconds, while the outer frame `timestamp` is publication milliseconds. The adapter now converts sequencer microseconds to milliseconds with integer arithmetic and retains `providerPublishedAtMs` separately. It no longer treats the two clocks as interchangeable.
3. Lighter market ID 1 is provider-native symbol `BTC` and market type `perp`. The live probe and provider mapping use provider-native `BTC`; canonical instrument identity remains separate in MPOFAE.
4. Hibachi V1 order-book sides are nested under `data.bid` and `data.ask`. The adapter now parses the documented nested envelope and retains a compatibility fallback for older recorded fixtures. The next live probe produced 58 parsed events and zero parser errors.

## Exact proof boundary

- GREEN: direct upstream handshake, subscription and actual provider-frame parsing for all four adapters in this bounded probe.
- GREEN: Strike and Alcor REST snapshots parsed; Lighter and Hibachi WSS snapshots parsed.
- YELLOW: these probes do not prove the production Worker/DO relay, user-scoped ticket, Android rendering, same-event identity across all hops, app lifecycle, or physical-device E2E.
- RED: production catalog/mapping rows for these four providers remain behind `rights_verification_required`; no production MPOFAE feed was activated. All four adapter modules remain installed.
- Hibachi V1 provides no sequence counter and its order-book snapshot currently has no provider event timestamp; the MPOFAE session attaches `receivedAtMs` separately, while source `providerTimestampMs` remains null. Do not invent a source timestamp or sequence.

## Latest exact-HEAD CI state

On HEAD `495f3fe`, Secret Audit #53096631446 and `cek-selesai` #53096631458 are SUCCESS; the upstream WSS diagnostic #53096631452 is SUCCESS. Automated Tests #53096631394 and Android APK Build #53096631471 were pending runner capacity at the time of this checkpoint. Deploy Production WSS Chain #53096631485 is waiting for successful CI on this exact commit. Parent HEAD `b8ad08b` previously passed all CI/APK/deployment checks and the production fail-closed smoke.

**Stage 1 remains OPEN/RED. Stages 2–6 remain locked.** The next proof is provider event relay through production Worker/DO under approved rights, followed by authenticated same-event delivery and physical Android E2E.


---

# CURRENT CHECKPOINT — 1 JAN 2027 07:02 UTC — 6e6d23bae40e

**Branch:** `work/cloudflare-native-backend`  
**Code HEAD:** `6e6d23bae40ea4ab3e7f9d53370e8d6e560d15b6`  
**Architecture:** MPOFAE — Complementary Multi-Provider Coverage.  
**Fixed roster:** Binance, Lighter, Strike Finance, biquote, Alcor Exchange, Hibachi. cTrader is retired and is retained only as legacy shutdown compatibility.

## Verified engineering work — 10 measured items

1. Corrected the frontend store retention test: the implementation retains 32 recent events per provider/venue source, while the stale assertion expected 100. The bounded memory policy was preserved; only the test expectation was corrected.
2. Verified source-attributed event storage by canonical instrument, provider, venue and market type; order books remain venue-isolated.
3. Verified bounded retention and payload controls: maximum four instruments, six sources per instrument, 32 recent events per source, and 16 KiB per stored event payload.
4. Wired Scanner Pair to publish MPOFAE `market_data` and `book_reset` events into the venue-isolated store and render provider/venue event state.
5. Verified Lighter, Strike, Alcor and Hibachi adapters are integrated through `MpoFaeProviderSession`; parser, session and sequence-guard test suites passed exact-commit CI.
6. Verified the selected-pair stream control path: explicit provider ON, ticket issuance, WSS connection, confirmed close and account feed OFF cleanup. This is code/test evidence, not physical-device lifecycle proof.
7. Automated Tests #53103226641 passed all 76 steps, including frontend unit tests, type-check, frontend build, Cloudflare Durable Object runtime, workerd ASGI/WebSocket contracts, backend tests, dependency audit and container build/security checks.
8. Android APK Build #53103226655 passed: frontend tests, web build, Capacitor wrapper, Gradle assemble, package identity, signature, checksum and exact-source provenance.
9. Full Git History Secret Audit #53103226636 and `cek-selesai` #53103226709 both passed.
10. Production WSS deploy and verification #53103226661 passed. Native backend, WSS origin, HTTP ingress and public WSS ingress deployed; health, Capacitor CORS preflight, Binance catalogue readback and WSS readiness checks passed.

## APK preview

- Release: [android-preview-6e6d23bae40e](https://github.com/deszztagd377-pixel/dezzta-chart/releases/tag/android-preview-6e6d23bae40e)
- APK: [dezzta-chart.apk](https://github.com/deszztagd377-pixel/dezzta-chart/releases/download/android-preview-6e6d23bae40e/dezzta-chart.apk)
- SHA-256: `fc0445fe0337c83142cba29c3e6c91916d00fac90d67242b93207d61a83bb16f`
- This is a frontend-only debug preview, not a final production release and not proof of live exchange data rendering. Physical Android E2E remains outstanding.

## Production deployment and D1 state

- Exact-commit CI and deployment chain are GREEN.
- All four Workers were redeployed from this code commit; each current deployment version receives 100% traffic.
- Post-deployment verification passed HTTP ingress health, Capacitor preflight, public Binance Spot catalogue readback and WSS readiness.
- D1 migration ledger is at `0017_mpofae_provider_controls.sql`; no pending migration remained.
- Post-deploy read-only D1 check: `websocket_server_control=0`, `mpofae_market_data_control=0`; enabled account feed rows=0, active provider instrument mappings=0, valid unconsumed MPOFAE tickets=0.
- `spot_market_data_control=1` is the provider master flag; the server-wide OFF override remains 0 and prevents feed activation.
- No paid plan, billing, payment method, VPS or paid provider was added or activated.

## Provider readiness and live-event evidence

- Binance Spot catalogue: ready, 1,389 instruments.
- Lighter, Strike Finance, Alcor Exchange and Hibachi production catalogue states remain BLOCKED — RIGHTS VERIFICATION; each has zero production instruments and no active mappings.
- biquote remains BLOCKED pending display/attribution rights and zero-cost review.
- Direct upstream WSS smoke #53101774183 observed actual Lighter and Hibachi events. Alcor had an event in an earlier diagnostic window but did not produce an event in subsequent short windows despite handshake/subscription acknowledgement; treat as intermittent. Strike was not probed because closed-beta access and terms are not verified.
- Direct upstream adapter events are not Worker/DO→APK same-event proof.
- cTrader routes return retired/410 behavior. The legacy Durable Object binding/tables remain only to close old sessions during Global OFF; do not treat them as an active provider.

## 25-indicator coverage

All 25 indicators are mapped in `docs/MPOFAE_INDICATOR_PROVIDER_MATRIX.md`, but none is verified as fully active. Indicator 10 (Liquidation Maps) is YELLOW at source-field identification only, with no live event test. Indicator 11 (MBO Data) is YELLOW at parser-level only. Indicator 12 (TRADERMAP PRO) is BLOCKED pending an owner-approved specification. The remaining 22 indicators are NOT IMPLEMENTED. No quote volume is treated as executed volume, no venue books are merged, and no liquidation estimate is labelled as an actual liquidation event.

## Stage 1 gate status

- **S1-a:** YELLOW — Binance public catalogue/WSS evidence exists; authenticated same-event Android proof is missing.
- **S1-b:** BLOCKED — no authenticated Binance Worker→physical APK same-event evidence.
- **S1-c:** RED — adapter/session tests and direct upstream events exist, but provider rights/mappings block production and no Worker→APK proof exists.
- **S1-d:** YELLOW — Scanner Pair and catalogue are present; Gate 10 remains 0/10.
- **S1-e:** YELLOW — APK build is green; physical Android E2E remains outstanding.
- **S1-f:** YELLOW — lifecycle code/tests and Global OFF readback are green; physical-device lifecycle proof is outstanding.
- **S1-g:** YELLOW — exact CI, secret audit, closure check, production deploy and post-deploy verification are green; Stage 1 closure still depends on the remaining gates above.

**Stage 1 overall remains RED / OPEN. Do not advance to Stage 2 until the required Stage 1 gates are proven.**


## 2 Jan continuation read-back — PR drift and exact-head validation

- Current target branch tip at this read-back: `ba9e04b03d736b14bc491e4a5682b81375556a48` (documentation reconciliation commit); latest code/test HEAD remains `5f1f15a8e81230ffa14fd0d98e0b133f11d08139`.
- PR #570 head: `4b678d736af7d0fb3e7681b24830915d1ebf05d0`; base: `work/cloudflare-native-backend`. Fresh GitHub compare: **diverged; PR is 130 commits ahead and 55 commits behind** the target. This supersedes older 52-behind notes. GitHub reports `mergeable=false`; no merge is authorised by this checkpoint.
- Exact code HEAD `5f1f15a`: Automated Tests run [#53232723722](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53232723722) = **CANCELLED**; Android APK Build [#53232723709](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53232723709) = **CANCELLED**. Both runs exposed no jobs to rerun. Full Git History Secret Audit [#53232723718](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53232723718) = SUCCESS; `cek-selesai` [#53232723719](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53232723719) = SUCCESS.
- The 2 Jan MPOFAE bounded snapshot/replay change and GLPE regression are present in code HEAD `5f1f15a`; these CI cancellations do not establish pass or fail of the changed code.
- This note records repository state only. No production provider feed was activated; no same-event Worker/Android or physical-device E2E is claimed. Stage 1 remains RED/OPEN.


## 2 Jan continuation — Strike L3 uint64 and lifecycle hardening

- Root cause: the Strike L3 snapshot path used `response.json()`, and the old parser accepted already-parsed JSON objects. JSON numeric uint64 values above JavaScript's safe integer limit could therefore be rounded before `ProviderSequenceGuard` saw them.
- Changed the Strike L3 parser to preserve raw numeric tokens for `last_sequence`, `sequence`, and `trade_id`; validate the documented 22-character base64url order IDs, per-order lifecycle quantity semantics, fill metadata, and bounded frame/snapshot sizes.
- Changed only the Strike snapshot fetch path to read raw text and send a non-secret custom User-Agent; other provider snapshot paths continue using JSON parsing.
- Added a session regression that feeds raw JSON uint64 values above `Number.MAX_SAFE_INTEGER` through REST snapshot → sequence guard → WSS event output, and asserts the User-Agent.
- Code commit and exact-head CI results are pending. This is parser/session correctness hardening, not a live production WSS proof, not a production rights approval, and not Android same-event E2E. Stage 1 remains RED/OPEN.


## 2 Jan 2027 — exact-head verification, live upstream data and production deployment

This section supersedes the earlier pre-deploy notes in this file. The code/test head is `34901527b7874713570754a27030cbafa585a0de`; the current branch tip is this evidence-only documentation commit.

### Strike L3 parser/session hardening

- Root cause fixed: the prior L3 snapshot path used `response.json()`, which could round uint64 `last_sequence`, `sequence`, or `trade_id` values above JavaScript's safe integer range before sequence validation.
- The parser now preserves raw uint64 JSON tokens, validates documented 22-character base64url order IDs, lifecycle quantity semantics, fill metadata and bounded payload size. Strike REST snapshot fetching now reads raw text and sends a non-secret User-Agent; other provider paths retain their existing parsing.
- Regression test covers a raw REST snapshot sequence of `9007199254740993` followed by WSS sequence `9007199254740994` and trade ID `9007199254740995`, verifying exact values survive the session path.
- Code commit: [34901527](https://github.com/deszztagd377-pixel/dezzta-chart/commit/34901527b7874713570754a27030cbafa585a0de).

### Exact-head automated verification

- Automated Tests [#53235624980](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53235624980): SUCCESS. Adapter parser tests, Cloudflare Durable Object runtime suites and backend tests all passed. The logs explicitly show the uint64 parser regression and the snapshot-to-WSS session regression passed.
- Upstream WSS diagnostic [#53235624979](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53235624979): SUCCESS. Read-only 18-second diagnostic; all four providers produced actual events, zero parser errors, no authentication, no D1 writes and no provider-feed activation:
  - Lighter: 877 events (1 book snapshot, 347 depth deltas, 529 trades).
  - Strike Finance L3: 3,986 MBO events; REST L3 snapshot separately verified at 119 individual orders, 53 bid levels, 55 ask levels and 22-character order IDs.
  - Alcor: 20 MBO events; REST snapshot sequence 2,739,853 with 5 individual orders.
  - Hibachi: 59 events (1 book snapshot, 56 depth deltas, 2 trades); its missing sequence/timestamp semantics are not synthesized.
- Strike public REST checks, unauthenticated:
  - L2 depth `/price/v2/depth?symbol=BTC-USD&limit=1000`: live snapshot with `lastUpdateId`, exchange/publication timestamps, 53 bid levels and 55 ask levels.
  - L3 `/v2/l3/snapshot?symbol=BTC-USD`: 119 individual orders, 53 bid levels, 55 ask levels; sampled order IDs all matched the documented 22-character base64url form.
  - Trades `/price/v2/trades?symbol=BTC-USD&limit=5`: five actual trade records with exchange trade ID, per-market sequence, price, quantity, `isBuyerMaker` and `order_type`.
  - Provider-maintained contracts: [market data](https://github.com/strike-finance/strike-finance-skills/tree/main/skills/strike-market-data), [order book/L3](https://github.com/strike-finance/strike-finance-skills/tree/main/skills/strike-orderbook), [trades](https://github.com/strike-finance/strike-finance-skills/tree/main/skills/strike-trades).
- Android debug APK [#53235624981](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53235624981): SUCCESS; package `com.dezzta.chart`; SHA-256 `9060431bfd003d14b04982f51049c4e7186b7086abc783369b019d10a5e6c53b`; [preview release](https://github.com/deszztagd377-pixel/dezzta-chart/releases/tag/android-preview-34901527b787). Physical-device installation/E2E is not claimed.
- Full Git History Secret Audit [#53235624992](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53235624992): SUCCESS. `cek-selesai` [#53235624960](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53235624960): SUCCESS and explicitly confirms Stage 1 is not closed (S1-a yellow, S1-b blocked, S1-c through S1-g yellow).

### Production deployment and post-deploy verification

- Production WSS chain deployment [#53235624995](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53235624995): SUCCESS on code head `3490152`.
- No D1 migrations were pending; production ledger verified at 17/17 (latest ID 17). Public Binance Spot catalogue readback: 1,389 real instruments, fresh and duplicate-free. Preflight verified server-wide WebSocket OFF and OHLCV OFF.
- Native backend Worker deployed (version `ee656460-7814-4470-a6b6-9601008dba4f`); service-binding origin (version `ce8da340-ac83-47a2-ae4b-3d0dbbfa49ac`); HTTP ingress (version `0d7f465e-a78f-4833-b760-317fc3e60236`); public WSS ingress (version `50138e49-6a56-4b0b-8d0b-e08a07959d3c`).
- Post-deploy verification passed: HTTP health 200, Capacitor CORS preflight 204, public catalogue 200 with 1,389 instruments, public WSS health 200 and readiness 200.
- Safety boundary: no authenticated live feed was attempted because owner-authorized smoke inputs were not configured; account feed expected ON=false, spot route remained fail-closed with HTTP 503, and no WebSocket upgrade was attempted. cTrader route returned 410 `provider_retired`. This is production infrastructure/readiness verification, not same-event Worker/DO→APK proof.

### Remaining engineering gates

- Strike L2 REST and trade REST are verified; Strike L2 depth/trade WSS is not yet runtime-verified or wired into the current MPOFAE session. The official contract uses `pu` continuity for depth, per-market `seq` for trades and REST `fromSeq` gap refill. The current session sequence guard is provider-level, while Strike L3 requires consecutive sequence and L2 depth requires previous-sequence matching. The source store key is currently provider + venue + market type, so adding L2 and L3 without a stream/book-granularity identity would risk one snapshot overwriting the other. Implement per-stream sequence guards and book identity before dual-feed integration; do not copy the parser alone and call it integrated.
- Stage 1 remains RED/OPEN: no authenticated same-event Binance → Worker/DO → physical Android proof; Gate 10 runtime acceptance remains 0/10; no physical pair-switch/app-exit/reopen/manual-OFF E2E; no physical APK installation.
- Strike public API access is unauthenticated and is not blocked by trading-account credentials. Raw-feed redistribution/resale rights remain a separate ToS question; no blanket redistribution permission is claimed.
- PR #570 remains OPEN and NOT MERGEABLE. Fresh compare at code head `3490152`: diverged, PR 130 commits ahead / 57 behind. Its branch contains an internal Strike approval-gate change and an additional D1 migration 0018; do not merge it wholesale or reinstate the stale closed-beta block. The compare count will move as target-branch commits advance.


## 2 Jan continuation cycle — GLPE UI + Strike trade feed

**Current code HEAD:** `fefd337dafeffe6701205a7be4503f3980d2c03b` (branch `work/cloudflare-native-backend`).

### Implemented — not yet GREEN
- `src/components/GlpeAnalysisPanel.tsx` and `GlpeAnalysisPanel.css`: read-only GLPE panel mounted from `MarketDetailPanel`; three explicit modes, local venue selector for Precision Entry, decision/reason, source evidence and all 25 indicator capability rows. Missing local sources remain WAIT; selection does not activate a feed.
- `cloudflare/native-backend/strike-market-adapter.mjs`: ported the separately reviewed public Strike price-channel parser and tests into the target branch. Trade events preserve uint64 identity/sequence and expose `takerSide` derived from the provider's documented maker flag.
- `cloudflare/native-backend/mpofae-provider-session.mjs`: isolated Strike trade WebSocket beside the existing L3/MBO socket. L3 remains the book source; the second socket forwards executed trades only, avoiding collision between L2 and L3 snapshots in the existing per-venue book store. OFF closes and confirms both upstream sockets.
- `cloudflare/native-backend/mpofae-provider-session.node-test.mjs`: regression coverage for trade normalization, provider/venue attribution, stable trade identity and dual-socket shutdown.

### Commits
- GLPE component: `6a636ab`, `8b4b195`, `076febe`.
- Strike adapter/session: `b15c1ba`, `767692e`, `2a38a0a`, `fefd337`.

### Exact-head CI — fefd337
- Automated Tests #53241332365: PENDING at checkpoint.
- Android APK Build #53241332436: PENDING at checkpoint.
- Full Git History Secret Audit #53241332334: PENDING at checkpoint.
- cek-selesai #53241332329: IN PROGRESS at checkpoint.
- Earlier APK Build #53240143841 succeeded on source-equivalent docs commit `16ed980`, but predates this cycle's UI/backend changes and is not exact-head evidence.

### Limits / blockers
- Strike L2 depth deltas are parsed by the adapter but are not forwarded by the second socket; Strike L3 remains the active book feed. No duplicate/competing book snapshots are merged.
- Indonesia local adapters are not yet feeding the GLPE local scopes. INDONESIA and PRECISION modes correctly remain WAIT without local evidence.
- The GLPE panel currently receives a Binance Spot instrument from the existing Market Detail route; FX, metals and index CFD UI target selection is not yet wired.
- No provider rights/redistribution approval, production feed activation, Worker→APK same-event proof, Gate 10 runtime acceptance or Android physical-device E2E is claimed.
- Stage 1 remains OPEN/RED overall.


## 2 Jan continuation cycle — Strike trade sequence recovery

**Code head:** `2d682ef175ecfe2ebe29b7490befd0ce470fa7a6`.

- Verified the current official Strike market WebSocket contract: public mainnet `wss://api.strikefinance.org/ws/price`; trade event includes exchange-wide `t`, per-symbol `seq`, price/quantity, time, maker-side flag and `order_type`. The earlier suspicion that the host or those fields were wrong is withdrawn.
- Verified the live public REST `/price/v2/trades?symbol=BTC-USD&limit=5` response shape: `id`, `seq`, `price`, `qty`, `quoteQty`, `time`, `isBuyerMaker`, `order_type`. The response is newest-first, so backfill code sorts by BigInt sequence before replay.
- Added `createStrikeTradesUrl` and `parseStrikeRestTrades` with uint64-safe trade ID/sequence handling and documented maker-side normalization.
- Strike trade session now tracks per-symbol `seq`; forwards only consecutive prints; buffers later prints during a gap; fetches REST from the missing `fromSeq`; replays ordered REST trades then buffered WSS trades. If REST cannot repair the gap or limits are exceeded, it fails closed, marks provider status error and stops reconnecting the incomplete trade channel.
- Added adapter parser tests and session regression test for a missing sequence (100 → 103) that must recover 101 and 102 before forwarding 103.
- Source references: [official Strike WebSocket contract](https://docs.strikefinance.org/api/market/websocket), [public REST trades endpoint](https://api.strikefinance.org/price/v2/trades?symbol=BTC-USD&limit=5).

### Verification checkpoint
- Automated Tests #53241713424: PENDING.
- Android APK Build #53241713419: PENDING.
- Full Git History Secret Audit #53241713459: IN PROGRESS.
- cek-selesai #53241713413: IN PROGRESS.
- Upstream WSS diagnostic #53241690084: IN PROGRESS on source-equivalent code head `2d87aec`; no result claimed yet.
- The L2 depth channel is still not forwarded into MPOFAE; Strike L3 remains the order-book feed. Trade backfill is implemented but not GREEN until exact-head tests pass.
- No production feed activation, redistribution approval, same-event Worker→APK proof, or physical-device E2E is claimed. Stage 1 remains OPEN/RED.


## 2 Jan continuation cycle — CI root-cause correction

- Failed run `53241030206` isolated the frontend type-check failure to `String.replaceAll` in `GlpeAnalysisPanel.tsx`; project target library is ES2020. No other TypeScript error was reported in that step.
- Corrected to `reason.replace(/_/g, " ")` without raising the compiler target or changing project-wide compatibility. Commit: `4bddc01d68b2b15155358272f576818ec9a8de8a`.
- Exact-head rerun on `4bddc01`: Automated Tests #53241814700 PENDING; Android APK #53241814924 PENDING; Full Git History Secret Audit #53241814720 IN PROGRESS; cek-selesai #53241814750 IN PROGRESS.
- Earlier WSS diagnostic #53241690084 succeeded on source-equivalent code head `2d87aec`; secret audit #53241713459 and cek-selesai #53241713413 succeeded on `2d682ef`. Neither replaces exact-head tests.
- Stage 1 remains OPEN/RED overall until exact-head tests, deployment, same-event Worker→APK proof, Gate 10, and physical-device E2E pass.


## 2 Jan continuation cycle — OFF/backfill lifecycle hardening

**Latest code HEAD:** `32493337b9c6ca44b6167aca2dea7279d48f6aa8`.

- Strike trade backfill now has an 8-second abort bound. It checks session state, socket identity and abort state after awaited REST responses and before replay.
- OFF aborts the in-flight controller, closes the L3 socket and trade socket, and must not emit a buffered/backfilled event after stop.
- Unrecoverable trade-sequence gaps fail closed; the trade channel is not reconnected into an incomplete sequence.
- Added a regression test that leaves REST backfill unresolved, issues OFF, then resolves the REST request and asserts only the pre-OFF baseline trade was emitted.
- Commits: `4bddc01` (ES2020 typecheck fix), `b21a7ae` (abort/backfill timeout), `693033a` (do not replay after gap failure), `3249333` (OFF regression test).
- CI for exact head `3249333`: deploy chain #53241933700 QUEUED; cek-selesai #53241933748 QUEUED; secret audit #53241933705 PENDING; APK build #53241933712 PENDING; exact-head Automated Tests run not yet visible at checkpoint.
- Earlier exact-head typecheck failure: #53241030206 failed because `replaceAll` is outside ES2020 library. Fixed in `4bddc01`; the rerun on this later head is still pending.
- Stage 1 remains OPEN/RED. No claim of production deploy, same-event Android delivery or physical-device E2E.


## 2 Jan continuation cycle — GLPE market-type isolation

- Found an instrument-integrity defect: `evaluateGlpe` matched only `canonicalInstrumentId`, allowing a Spot target to consider Perpetual source rows if they shared a canonical ID.
- Fixed matching to require both canonical instrument ID **and exact `marketType`**. This preserves Spot/Perpetual/CFD separation; a Spot target now returns WAIT if it lacks the required independent Spot sources rather than borrowing Perpetual data.
- Added regression test with one Spot and one Perpetual source: only the Spot source remains; independent-source threshold is not met; result is WAIT.
- Commits: `cdf8faf`, `19839ee`.
- Exact-head CI on `19839ee`: Automated Tests #53242042568 PENDING; Android APK #53242042572 PENDING; cek-selesai #53242042578 IN PROGRESS; Full Git History Secret Audit #53242042585 IN PROGRESS.
- Deploy chain #53241933700 failed only because its exact-commit prerequisite run #53241933785 was CANCELLED by a subsequent push; deploy and public WSS verification jobs were skipped. This is not a reported source test failure.
- Stage 1 remains OPEN/RED. Global GLPE for the currently mounted Binance Spot target will correctly remain WAIT until matching Spot sources exist; the UI still needs instrument selection across FX, Metals and Indices CFD.


## 2 Jan continuation cycle — GLPE regression assertion correction

- Reviewed the new market-type isolation test against the actual `GlpeEvaluation` return contract. Invalidators belong to `components.F.invalidators`, not `decision.invalidators`.
- Corrected the test assertion accordingly; no production logic change. Commit: `a17e0a24ec3df7227421cfa295630f8a8c89039f`.
- Exact-head CI: Automated Tests #53242121991 PENDING; Android APK #53242122007 PENDING; Full Git History Secret Audit #53242122038 IN PROGRESS; cek-selesai #53242122020 QUEUED.
- Earlier audit and `cek-selesai` on source code commit `19839ee` both succeeded; current head reruns them after the test-only correction.
- Stage 1 remains OPEN/RED.


## 2 Jan continuation — GLPE and Strike regression correction

**Latest code HEAD:** `fc98b9304484595f5a8abea0cd01724597e14b8b`.

### Cycle 1 — GLPE source-type regression
- Exact `marketType` equality remains mandatory for directional and venue inputs.
- BIQUOTE INDICATIVE is now admitted only as an auxiliary FX spread input in Precision mode when its venue is selected. It is not included in global/local consensus, directional votes, or independent venue count.
- The Lighter snapshot-ring regression test now evaluates a Perpetual target because the retained source is Perpetual; the Spot/Perpetual isolation test remains in place.
- Commits: `58c6dd2`, `7fd66ab`.

### Cycle 2 — Strike sequence test correction
- Previous exact-head run #53242121991 exposed an obsolete assertion: first Strike trade is explicitly emitted as `trade_sequence_baseline`, not `trade_id_deduplicated`. The production sequence-baseline behavior is intentional; the test expectation was stale.
- Corrected the test expectation in `fc98b93`; no production code behavior changed in this correction.
- Earlier frontend tests failed on the two GLPE regressions and are corrected by the changes above.

### Exact-head verification
- `cek-selesai` #53243111628: SUCCESS.
- Full Git History Secret Audit #53243111614: IN PROGRESS.
- Automated Tests #53243111680: PENDING.
- Android APK Build #53243111759: PENDING.
- Production WSS chain #53243111622: waiting for exact-commit CI.
- Previous source-equivalent run #53242877407 still had the stale Strike assertion failure at checkpoint; its result is not treated as evidence for `fc98b93`.
- Previous APK build #53242861553 failed at frontend unit tests, not Gradle packaging. Exact-head APK rebuild is pending.

### Remaining integration gaps
- GLPE Android panel is currently Crypto Spot-only; it does not yet expose instrument selection for FX, Metals, or Indices CFD.
- Binance Spot stream is published to candle/trade/depth stores but is not yet passed as an additional source into `useGlpeAnalysis`; current GLPE panel therefore cannot use that stream as a Binance Spot source.
- Strike L2 depth messages are parsed by the adapter but the provider session currently forwards only trades from that socket; Strike L3 remains the MBO book source.
- Stage 1 remains OPEN/RED. No physical-device E2E or same-event Worker→APK proof claimed.


## 2 Jan 2027 — Binance Spot → GLPE event bridge (verification pending)

**Code HEAD:** `2f8e8e618fbf768243db842619e499ac5dd97c49` (`work/cloudflare-native-backend`).

- Root cause: `glpeSourceFromBinanceSpotEvents()` already existed, but `SpotMarketDataPanel` did not publish its live trade/bookTicker events to a shared store and `useGlpeAnalysis` did not subscribe to that adapter output. Binance Spot could therefore be visible in the market panel without being an actual GLPE source.
- Added `src/services/binanceSpotGlpeEventStore.ts`: bounded 64-event per-instrument ring, canonical UUID isolation, fixed Binance venue and symbol checks, provider/type/timestamp validation, immutable snapshots, subscription notifications, and clear-to-stale behavior.
- Added `src/services/binanceSpotGlpeEventStore.test.ts`: canonical isolation, venue/provider/symbol/type rejection, immutable publication, bounded ring, listener notification and OFF clear tests.
- Wired `SpotMarketDataPanel` to publish only live `trade` and `book_ticker` events. It clears the bridge on account OFF, stream OFF, pair/component lifecycle cleanup, background transition, transport error and disconnect; it does not synthesize events or start a feed.
- Wired `useGlpeAnalysis` to adapt the stored events with the existing Binance Spot GLPE adapter. Scope follows the selected mode: GLOBAL → `global`; INDONESIA → `indonesia_local`; PRECISION → Binance is local only when Binance is the selected venue, otherwise it remains global.
- Commits: `05afa6f` store, `10609e1` tests, `f63beae` GLPE hook, `192fc5b` Spot panel lifecycle, `2f8e8e6` test syntax correction.
- Verification on exact code HEAD `2f8e8e6`: Full Git History Secret Audit [#53244247228](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53244247228) SUCCESS; `cek-selesai` [#53244247179](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53244247179) SUCCESS; Automated Tests [#53244247142](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53244247142) PENDING; Android APK Build [#53244247177](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53244247177) PENDING; Production WSS chain [#53244247286](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53244247286) waiting for exact-commit CI.
- Previous source HEAD `fc98b93` has Automated Tests [#53243111680](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53243111680) SUCCESS and Android APK Build [#53243111759](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53243111759) SUCCESS; these do not verify the new bridge code.
- This is app-side adapter-to-GLPE integration, not proof of Worker-to-APK same-event delivery, provider redistribution rights, production activation, Android E2E or physical-device E2E. Provider approval flags remain closed; zero-cost policy unchanged. Stage 1 remains OPEN/RED.

## 2 Jan 2027 — Binance Spot GLPE event-store subscriber safety (cycle 2)

**Code HEAD:** `d0333a3b5aa24acfa627004cd10db23d4227de35`.

- Root cause: the bounded cache evicted the oldest instrument entry without checking whether an active React `useSyncExternalStore` subscriber was attached. A subsequent publish for that instrument could update a replacement entry while the existing subscriber remained attached to the evicted object.
- Fix in `src/services/binanceSpotGlpeEventStore.ts`: cache eviction now selects only entries with zero listeners. If all four slots have active subscribers, publication for a fifth instrument fails closed instead of silently detaching a live GLPE subscriber.
- Regression test in `src/services/binanceSpotGlpeEventStore.test.ts`: active subscription remains notified after cache reaches four instruments; fifth instrument is rejected without mutating the subscribed instrument.
- Commits: `ea5862e` lifecycle fix; `0d157ac` regression test; `d0333a3` test-source newline correction.
- Verification context: on previous code HEAD `2f8e8e6`, Android APK Build #53244247177 SUCCESS; frontend unit tests, type-check, frontend build and secret scanning steps of Automated Tests #53244247142 SUCCESS, while backend tests were still running and the overall workflow remained IN_PROGRESS. The new lifecycle fix at `d0333a3` has fresh exact-HEAD CI queued/in progress: Automated Tests #53245154059, Android APK Build #53245153975, Full Git History Secret Audit #53245153992, `cek-selesai` #53245153981 and Production WSS gate #53245153978. Intermediate run #53245139984/#53245139986/#53245139987 on `0d157ac` was cancelled by the following correction commit; it is not a failure and not a pass.
- Adapter inspection reconfirmed Lighter, Strike L3/trades, Alcor MBO and Hibachi V1 have distinct provider parsers and session wiring. Strike L2 depth parser exists, but the current Strike market socket intentionally subscribes only to trades while L3 remains the individual-order book. Do not merge aggregated L2 into the L3 MBO book: they are separate data products and require separate source attribution/state if L2 is integrated later.
- PR #570 remains OPEN/unmerged; no merge was attempted. Provider roster, Rp0 policy and provider rights gates unchanged. Stage 1 remains OPEN/RED; no production WSS or physical Android E2E proof is inferred from parser tests or APK packaging.

## 2 Jan 2027 — Cache bound also enforced at subscription time

**Code HEAD:** `ba575a120c006b160ea66e913d6c8d9fd91dd427`.

- Follow-up review found that the first lifecycle fix bounded cache eviction during publish, but `subscribe()` could still create entries beyond the four-instrument limit. This left a second path around the intended memory bound.
- Added shared `makeRoom()` enforcement for both `subscribe()` and `publish()`. It evicts only entries with zero listeners; if all four entries are active, a new subscription becomes a no-op and new publication returns false (fail closed).
- Expanded regression coverage so all four slots have active listeners; a fifth instrument cannot displace an active entry, and the original subscriber continues receiving updates.
- Commits: `2fd482d` shared capacity enforcement; `ba575a1` capacity regression test.
- Exact-head CI for `ba575a1` subsequently completed with all five workflows SUCCESS: Automated Tests [#53245264295](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53245264295), Android APK Build [#53245264262](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53245264262), Full Git History Secret Audit [#53245264214](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53245264214), `cek-selesai` [#53245264237](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53245264237), and Production WSS chain [#53245264225](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53245264225). This result verifies `ba575a1`, not later BIQUOTE changes.
- Stage 1 remains OPEN/RED. Rights verification, live provider event integration, Worker→APK same-event evidence and physical Android E2E remain separate acceptance gates.

## 2 Jan 2027 — BIQUOTE FX indicative quote → GLPE integration

**Code HEAD:** `6e4de868c5c1ba7ac04aa2c84d00aa866857eed7` (`work/cloudflare-native-backend`).

- Root cause 1: `GlpeAnalysisPanel` always passed `instrument?.canonicalInstrumentId` to `useGlpeAnalysis`; for a BIQUOTE-only FX target the Spot instrument is null, so the GLPE hook received a null identity and returned no analysis even though a BIQUOTE target existed. Fixed to subscribe using `target?.canonicalInstrumentId`.
- Root cause 2: BIQUOTE quote panel owned its instrument and quote state locally; neither was propagated to `MarketDetailPanel`/GLPE. Added selected-instrument and quote callbacks, App-level state, and passed the FX target/quote into the detail/GLPE panel.
- The BIQUOTE panel now remains mounted while navigating from Markets to Pair Detail (hidden visually on Pair Detail), so an explicitly enabled FX quote can continue feeding GLPE. The existing `canBiquoteStream` eligibility gate is retained. When the feed panel becomes inactive, pair state is set OFF and the existing account OFF confirmation path runs.
- GLPE now builds an FX target from the backend-authorized BIQUOTE canonical instrument and includes an indicative source only if both canonical instrument ID and venue match. The actual API returns the registry venue (`fx`), not a synthetic compound venue label; the GLPE target and engine regression fixture now use that exact identity.
- BIQUOTE remains quote-only: the source contributes only eligible bid/ask spread evidence, is labeled INDICATIVE ONLY in the spread panel, and is never counted as trades, depth, directional votes, or an independent venue. Indonesia directional confirmation remains WAIT until genuine local directional sources exist.
- Added normalized spread evidence rendering and FX-aware capability summary. Files changed: `src/App.tsx`, `src/components/BiquoteQuotePanel.tsx`, `src/components/MarketDetailPanel.tsx`, `src/components/GlpeAnalysisPanel.tsx`, `src/components/GlpeAnalysisPanel.css`, `src/App.layout.test.ts`, `src/components/MarketDetailPanel.test.tsx`, new `src/components/GlpeAnalysisPanel.test.tsx`, and `src/glpe/glpeEngine.test.ts`.
- Commits in this cycle: `cc0c5e5`, `08a95ca`, `090c686`, `276c90b`, `43fbba1`, `b6a001c`, `22b9c5d`, `793ae4d`, `0845471`, `e1fb6a3`, `aef8988`, `63b11a0`, `a8a1122`, `6e4de86`.
- Intermediate exact-head CI on `e1fb6a3` found a malformed conditional and stale test expectation after venue normalization; Automated Tests and APK pre-package frontend tests failed. Root cause was isolated from logs, syntax was corrected in `63b11a0`, and the engine test assertion was aligned with the actual API venue in `6e4de86`. Production WSS gate for `63b11a0` did not deploy because exact-commit tests were cancelled by the follow-up commit; it is not a production deployment failure.
- Exact-head evidence for `6e4de86`: Full Git History Secret Audit [#53247190076](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247190076) SUCCESS; `cek-selesai` [#53247190067](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247190067) SUCCESS; Automated Tests [#53247190075](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247190075) IN_PROGRESS in backend tests; Android APK Build [#53247190115](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247190115) SUCCESS. No exact-head production deployment is claimed.
- Previous code HEAD `ba575a1` has exact-head Automated Tests, Android APK Build, Production WSS chain, secret audit and `cek-selesai` all SUCCESS: #53245264295, #53245264262, #53245264225, #53245264214 and #53245264237 respectively.
- Provider rights gate remains unchanged; BIQUOTE access/quote data remains subject to server-side source approval and rights checks. No synthetic values, new provider, billing or paid service added. Stage 1 remains OPEN/RED; same-event Worker→APK proof and physical-device E2E are still absent.

## 2 Jan 2027 — BIQUOTE scope correction and FX-only capability proof

**Latest source-code HEAD:** `f007b001c0abcc2421600daae7c675ed9a2de4c9`; **branch tip:** `65703f765f7c732a526712e87710da9b044c066d` (documentation after code).

- Root cause: GLPE capability registry and provider matrix claimed BIQUOTE indicative inputs for precious metals and index CFD, but backend authorization in `backend/app/providers/biquote_quote_access.py` explicitly requires `asset_class=fx` and `instrument_type=fx_pair`. This was a false capability claim.
- Corrected `src/glpe/glpeIndicatorCapabilities.ts`: indicator 25 maps BIQUOTE only for FX; precious metals (including XAUUSD) and index CFD now have empty provider mappings. All 25 indicator rows remain visible for all four asset classes.
- Updated `src/glpe/glpeIndicatorCapabilities.test.ts`: asserts FX maps BIQUOTE, while precious_metal and index_cfd do not. Added explicit test that indicator 25 has no native input mapping for XAUUSD/metals or index CFD.
- Updated `docs/MPOFAE_INDICATOR_PROVIDER_MATRIX.md`: BiQuote scope is FX pairs only; XAUUSD and index CFD remain unavailable until a fixed-roster provider has a validated mapping and live quote contract.
- Commits: `480f47b` capability correction; `f007b00` regression tests; `65703f7` provider matrix documentation correction.
- Exact branch-head CI on documentation tip `65703f7`: Full Git History Secret Audit [#53247547671](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247547671) SUCCESS; `cek-selesai` [#53247547807](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247547807) SUCCESS; Automated Tests [#53247547613](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247547613) PENDING; Android APK Build [#53247547711](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247547711) IN_PROGRESS. The APK job has completed dependency install and is running frontend unit tests before packaging.
- Intermediate APK run #53247509179 on code commit `480f47b` failed before packaging because its frontend test run used the previous test file and expected BIQUOTE mappings for metals/index; the correction test was committed immediately after as `f007b00`. This is a test/code synchronization failure on the intermediate commit, not an APK packaging failure. Exact current branch-head rerun #53247547711 is in progress.
- Earlier BIQUOTE FX UI integration code head `6e4de86` has Android APK Build [#53247190115](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247190115) SUCCESS; Automated Tests [#53247190075](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247190075) remains IN_PROGRESS on backend tests. That result predates the latest capability correction.
- XAUUSD remains mandatory in the product scope but is not marked available through BIQUOTE. No provider was added, no provider was removed, and no synthetic market data or paid service was introduced. Stage 1 remains OPEN/RED.

## 2 Jan 2027 — BIQUOTE OFF failure visibility and isolated warning state

**Code HEAD:** `be36dff7069c3c741ae1fa5304328dcce2851523`.

- Root cause: the hidden BIQUOTE panel could report an account OFF failure only in its local error state. When navigating away from Markets, the panel is hidden, so a failed server-side OFF confirmation could be invisible to the user.
- Added `onAccountOffStatusChange` from `BiquoteQuotePanel` to App. On successful OFF confirmation it clears the BIQUOTE-specific warning; on failure it surfaces the error in the app shell.
- Follow-up review prevented BIQUOTE success from clearing an unrelated warning produced by the global market-feed shutdown handler. App now uses a separate `biquoteOffWarning` state and renders its own alert.
- Files: `src/components/BiquoteQuotePanel.tsx`, `src/App.tsx`, `src/App.layout.test.ts`. Commits: `fc4fe03`, `8d050e9`, `1aaf7b9`, `be36dff`.
- Exact-head CI for `be36dff`: Full Git History Secret Audit [#53248021120](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53248021120) SUCCESS; `cek-selesai` [#53248021189](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53248021189) SUCCESS; Automated Tests [#53248021158](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53248021158) PENDING; Android APK Build [#53248021113](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53248021113) PENDING.
- Exact earlier UI integration code head `6e4de86`: Automated Tests [#53247190075](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247190075) SUCCESS and Android APK Build [#53247190115](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247190115) SUCCESS. Capability-correction branch tip `65703f7`: Android APK Build [#53247547711](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53247547711) SUCCESS; Automated Tests were cancelled by subsequent code changes before completing.
- Intermediate Production WSS gate runs for `8d050e9` and `1aaf7b9` did not deploy because their exact-commit test runs were cancelled by subsequent commits; these are exact-commit CI gate failures, not backend deployment failures. No production deployment is claimed for the current frontend-only changes.
- Stage 1 remains OPEN/RED. The new OFF warning is code-level behavior; account OFF failure injection, Worker→APK same-event proof and physical-device E2E remain unverified.


## 2 Jan 2027 — exact-head CI reconciliation after BIQUOTE OFF warning isolation

**Latest code/test HEAD:** `be36dff7069c3c741ae1fa5304328dcce2851523`  
**Branch tip before this status reconciliation:** `09fc299eb902ba1c7831aca992900043419bbc6d`.

- Automated Tests [#53248021158](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53248021158) — SUCCESS on exact code HEAD `be36dff`.
- Android APK Build [#53248021113](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53248021113) — SUCCESS on exact code HEAD `be36dff`; this is build/package evidence only, not physical-device E2E.
- Full Git History Secret Audit [#53248021120](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53248021120) — SUCCESS on exact code HEAD `be36dff`.
- `cek-selesai` [#53248021189](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53248021189) — SUCCESS on exact code HEAD `be36dff`.
- Production WSS run [#53248016418](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53248016418) was tied to older commit `1aaf7b9`, not `be36dff`. Its exact-commit gate failed because the Automated Tests run for `1aaf7b9` was cancelled by subsequent commits. Deployment and authenticated live probes were skipped. This is fail-closed behavior, not proof of a production deployment failure on current code and not evidence that secrets are missing.
- No production deployment or Worker→APK same-event proof is claimed. An exact-head production dispatch has not been performed.
- Stage 1 remains OPEN/RED. S1-e remains YELLOW because physical-device E2E is absent; S1-f remains YELLOW because live OFF failure injection and physical-device lifecycle evidence are absent; S1-g remains YELLOW because exact-head production deployment and the other acceptance gates are incomplete.


---

# OWNER DEADLINE DIRECTIVE & EXACT-HEAD CHECKPOINT — 2 JANUARY 2027

**Mandatory deadlines (owner instruction):** Stage 1–3 by **5 January 2027**; Stage 4–6 by **7 January 2027**. Original Stage 1–6 acceptance criteria remain unchanged. No stage skipping, scope reduction, synthetic data, false GREEN, or cTrader reactivation.

**Architecture invariants:** MPOFAE + universal GLPE; fixed provider roster Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, Hibachi; cTrader retired; 25 indicators retained; GLOBAL / INDONESIA / PRECISION MODE ENTRY FOR INDONESIA; Indonesia crypto sources Indodax, FLOQ, Pluang and Binance; zero-cost Rp0; rights uncertainty remains BLOCKED.

## Repository state read-back
- Branch: `work/cloudflare-native-backend`
- Application code/test HEAD remains `be36dff7069c3c741ae1fa5304328dcce2851523`; the later commits only update project instructions/status documentation.
- CI was verified on documentation parent HEAD `8b9e4e45789d5414dae8b86e0b8df72932d88453`: Automated Tests #53249194916 — SUCCESS; Android APK Build #53249194904 — SUCCESS; Full Git History Secret Audit #53249194921 — SUCCESS; cek-selesai #53249194918 — SUCCESS.
- Documentation commits after that CI checkpoint: `59479496f55e52ca7941b72cac187044e788256e` and `55b7f293ef496e0bc72e297d856008247225d89a`. No exact-head CI run has yet been observed for these documentation-only commits.
- The successful CI runs do not prove production provider-to-APK same-event delivery or physical-device E2E.
- PR #570 remains OPEN and GitHub reports `mergeable=false`; its branch is divergent from the current target. Do not merge or force-update it until drift, conflicts, complete diff and exact-head checks are reconciled.

## Stage 1 gate status
- S1-a: YELLOW — Binance catalogue/public readiness evidence exists; authenticated live same-event proof is not established.
- S1-b: BLOCKED — authenticated Binance → Worker → APK same-event proof on a physical device is absent.
- S1-c: YELLOW — direct upstream WSS diagnostic evidence exists for Lighter, Strike, Alcor and Hibachi; production Worker-to-APK integration and rights remain separate gates.
- S1-d: YELLOW — Scanner Pair implementation evidence exists; Gate 10 runtime acceptance remains 0/10 in the latest recorded checkpoint.
- S1-e: YELLOW — APK build evidence exists; physical-device live feed/rendering E2E remains outstanding.
- S1-f: YELLOW — backend shutdown/lifecycle tests exist; physical pair-switch, exit/reopen, reconnect and persisted manual-OFF E2E remain outstanding.
- S1-g: YELLOW — exact-head CI checks passed; Stage 1 closure remains RED/OPEN because prerequisite gates remain unaccepted.

## Current GLPE boundary
- The capability registry preserves all 25 indicator identities across Crypto, FX, precious metals and index CFD.
- Source-input availability is distinct from calculation implementation. The current registry does not mean all 25 indicator algorithms are implemented.
- BiQuote is currently mapped only to indicative FX pair quotes; it is not executed trade volume, depth, MBO, metals or index-CFD coverage.
- XAUUSD remains mandatory for instrument-universe validation; no unverified provider coverage is inferred.

## Next engineering priority
Continue closing the lowest-numbered unaccepted Stage 1 gates with real evidence, while preserving OFF-by-default controls and separating owner/device-only acceptance from work executable in CI. Reconcile PR #570 drift before any merge. No production feed activation, redistribution approval, Android physical E2E or stage closure is claimed by this checkpoint.


## 2 Jan 2027 — owner master specification synchronized

- Appended an owner-authorized addendum to `AGENTS.md` in commit `01c48fd88a8bfac58d9180e62ae6d79170b5d204`; previous repository rules were preserved rather than overwritten.
- The addendum resolves instruction drift: cTrader remains retired; the six-provider roster, MPOFAE + universal GLPE, 25 indicators, three modes, Rp0 constraint, user-scoped streaming lifecycle and the 5 Jan / 7 Jan stage deadlines are explicit.
- Binance status wording is now directed toward precise operational descriptions rather than repeatedly repeating the same label; evidence and actual dependencies must still be reported honestly.
- No application source code, production Worker, provider feed control, D1 data, or Android artifact was changed by this documentation synchronization.
- Branch tip after the instruction commit: `01c48fd88a8bfac58d9180e62ae6d79170b5d204`; application code/test HEAD remains `a5f8f99d7bc7e2bd832ca758f618886bf8e544f3` until a source-code commit is made.
- GitHub Actions query for the new documentation commit returned no run records at the time of this checkpoint. The preceding docs commit `190315c7b60bda0eb49ba0858b52a5bdcbba9ed0` still had Automated Tests pending and Android APK Build in progress; those results must not be transferred to the new commit.
- Stage 1 remains OPEN/RED. This instruction synchronization does not satisfy any Stage acceptance gate.


## 2 Jan 2027 — Alcor and BiQuote source-integrity corrections

- Alcor public diagnostic now discovers active markets across the documented Telos/WAX/XPR order-book APIs and preserves `venue=alcor:<chain>`. It chooses by provider-reported 24-hour trade count only; raw quote-volume values are not compared across different quote currencies.
- Alcor's order-book sequence is per market. Chain resync invalidates the local book and requires a new snapshot. `order_truncated` has no order ID and is not a resting-book order mutation; it is retained as a venue event. Order-level trade/open/cancel/reduced events fail closed when the required order ID is absent.
- Official Alcor documentation describes public read-only endpoints without an API key and rate limiting by IP/HTTP 429, but does not provide an explicit raw-data redistribution licence or a clear permanent zero-cost guarantee. Alcor remains `BLOCKED — RIGHTS VERIFICATION` for in-app redistribution.
- BiQuote's Terms allow display/storage inside a product but prohibit raw-feed redistribution and bulk download. Third-party source rights remain a separate caveat. BiQuote remains an indicative L1 source only; it cannot provide executed volume, MBO or depth.
- Current BiQuote backend authorization is still FX-only. XAUUSD appears in the catalogue as OTC/Commodity with source `arwenprime.com`, but the last quote at this checkpoint is stale because the market is closed. Do not use stale quotes as live or map XAUUSD into `fx_pair`.
