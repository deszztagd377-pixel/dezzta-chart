# CURRENT ENGINEERING CHECKPOINT — 2 JAN 2027 — CODE HEAD c43e251

**Branch:** `work/cloudflare-native-backend`  
**Current code/test HEAD:** `c43e251d48cf76d59c7bd2ee224ac767fbdd2560`  
**Latest branch tip:** subsequent commits only reconcile status documentation; application code/test HEAD remains `c43e251`.  
**Latest production deployment:** GitHub Actions #53287587325 on code HEAD `24a2d78`. This deployment predates PR #574 and PR #575; neither merged PR is claimed as production-deployed.  
**Architecture:** MPOFAE provider-specific market data + GLPE Global-to-Local Precision Entry.  
**Fixed roster:** Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, Hibachi. cTrader remains retired.

## Exact-head engineering results

- **PR #574 — merged** at `20891c33197284e1521ea1d5818db13b7d416eb4`. Added source-specific calibration identity, provider metadata mappers and regression tests. Exact-head Automated Tests #53321797380, Android APK Build #53321797392, Full Git History Secret Audit #53321797442 and `cek-selesai` #53321797360 succeeded. The PR established calibration primitives; it did not wire provider metadata into the live APK data path.
- **PR #575 — merged** at `c43e251d48cf76d59c7bd2ee224ac767fbdd2560`. GLPE now applies the calibration registry to the freshest available L1 quote or L2 best-book snapshot instead of bypassing calibration for L2-derived spread. Added exact-decimal best bid/ask extraction and a regression test. Exact-head Automated Tests #53323945290, Android APK Build #53323945311, Full Git History Secret Audit #53323945310 and `cek-selesai` #53323945297 succeeded.
- **PR #576 — OPEN / DRAFT** at latest head `82e1f8aac4d7269cdf6307fdd7bd162ce2b9d0e2` (D1 migration count checks updated to 18; preflight fixture timestamp restored after review; Binance bookTicker is explicitly classified L1 (not L2); calibration metadata export/persistence/readback is fail-closed by default with `BINANCE_SPOT_CALIBRATION_METADATA_APPROVED=false`). It adds a Binance Spot metadata ingestion path (PRICE_FILTER, LOT_SIZE, MARKET_LOT_SIZE, NOTIONAL), D1 migration 0018, readback, client parsing and GLPE runtime registry wiring. CI is running. It is deliberately not merged or deployed: public API access does not establish redistribution rights. The default gate prevents the new metadata from being sent, persisted or returned; enabling it requires explicit approval in both GitHub and Worker configuration after written permission for the intended DEZZTA use is established.

## Calibration truth boundary

- Source-specific calibration primitives and L2 snapshot calibration are merged in repository code.
- The live APK path is not yet fully calibrated for all providers. The selected Binance Spot instrument still needs verified exchangeInfo filters to reach the runtime registry; PR #576 contains that implementation but remains draft.
- Lighter, Strike Finance, Alcor, Hibachi and BiQuote do not yet have complete live provider-specific calibration profiles connected to every runtime feed. Missing metadata must remain UNVERIFIED; no tick size, contract multiplier, lot size or broker equivalence may be inferred.
- No cross-venue order books are merged. Venue attribution and instrument identity remain mandatory.

## Stage and release status

- **Stage 1: 🔴 OPEN / RED.** S1-a YELLOW; S1-b BLOCKED; S1-c YELLOW; S1-d YELLOW; S1-e YELLOW; S1-f YELLOW; S1-g YELLOW. Gate 10 remains 0/10 formally accepted.
- Binance → Worker → APK same-event proof is not established. Authenticated per-user ON/OFF persistence and physical Android device E2E are not established.
- Android APK build success is CI evidence only; it is not physical-device acceptance.
- No production deployment is claimed for the new calibration code. No feed has been activated by these PRs.
- Owner deadline remains **5 January 2027 for Stage 1–3** and **7 January 2027 for Stage 4–6**. No acceptance criteria or scope have been reduced.

**Historical checkpoints below are preserved as historical evidence and are superseded by this checkpoint where their branch heads or statuses differ.**

## 2 Jan 2027 — exact-head engineering, compliance gate and production verification

- Exact code/test HEAD `04cdc7788247b93e986b812edcedbcd1f3136c3d`: Automated Tests #53260494499 SUCCESS; Android APK Build + preview publish #53260494478 SUCCESS; Full Git History Secret Audit #53260494386 SUCCESS; `cek-selesai` #53260494368 SUCCESS.
- Preview release: [`android-preview-04cdc7788247`](https://github.com/deszztagd377-pixel/dezzta-chart/releases/tag/android-preview-04cdc7788247). SHA-256: `e3b5ecc9a2e91bf99b122c59f80794bc5eb8dc5df72fa1870e8be9bec078b0e8`. Debug/preview APK only; physical-device E2E and production signing are not proven.
- Production deployment and post-deploy verification #53260494423 SUCCESS. Cloudflare API confirms all four application Workers at 100%: native backend version `abc7bfd9-6cdc-4b30-ba99-6d70019ad0f4`, WSS origin `f3abfdeb-b511-4c9c-97cc-66116f9446e8`, HTTP ingress `4a89ccca-5387-4316-8b67-9291bc5d901d`, public WSS `1fc431e6-687e-4d3c-846a-db4c96bcc29c`. D1 migration ledger remains 17/17.
- Production probes: `/health` HTTP 200; `/ready` HTTP 200; Binance Spot catalogue 1,389 instruments, duplicate-free. Public Spot WSS route returned 503 fail-closed; cTrader route returned 410 `provider_retired`. No authenticated live WSS upgrade was attempted because owner-authorized smoke inputs were absent.
- Effective server-side feed state: `mpofae_market_data_control=0`, `websocket_server_control=0`, `ohlcv_server_control=0`, no enabled per-user account-feed rows, and cTrader control disabled. The legacy Spot control bit is 1, but it is insufficient to open the stream: server WSS gate is OFF and the public route fails closed. The authenticated owner Global OFF route returned 401 without an ID token; authenticated OFF persistence remains NOT TESTED.
- BiQuote production gates independently verified from Cloudflare Worker settings: `BIQUOTE_SOURCE_APPROVED=false`, `BIQUOTE_SOURCE_APPROVAL_REASON=upstream_rights_unverified`, `BIQUOTE_PROVIDER_TERMS_VERIFIED=true`, `BIQUOTE_ZERO_COST_BILLING_VERIFIED=true`. The Worker now requires all three approvals before catalog exposure, account feed enable, ticket issuance, upstream connection or global activation. Source approval remains false; BiQuote is not streaming.
- BiQuote Cloudflare route and `BiquoteQuoteHub` are implemented and protected by authentication. Current APK panel is wired to `assetClass=fx` only. Production D1 BiQuote catalogue remains `pending/catalogue_not_bootstrapped`, with zero mappings. D1's canonical instruments table can store additional asset classes, but XAUUSD/US500 mappings and UI coverage are not implemented. The separate legacy Python registry remains FX-only and is not the active APK route.
- Provider catalogue state: Binance Spot `ready` (1,389); Lighter, Strike, Alcor and Hibachi remain `rights_verification_required`; BiQuote remains pending; cTrader remains `provider_retired`.
- Direct upstream WSS diagnostic #53257530257 SUCCESS on provider/backend code head `64c00e7`: Lighter 464 events, Strike 756 MBO events, Alcor 8 MBO events, Hibachi 58 events; zero parse errors. This is direct provider→diagnostic evidence, not Worker→APK same-event evidence.
- Alcor adapter/session supports chain-scoped Telos, WAX and XPR venues. The diagnostic resolves market ID and symbol from the live catalogue. Old Telos market ID 2 mapping was corrected: live catalogue identifies it as BNB-USDC, not TLOS-USDT. Current smoke selected WAX market ID 7, POL-USDT. `order_truncated` has no order ID and is emitted as a venue event, not an MBO order mutation.
- Gate 10 runtime acceptance remains 0/10. S1-b same-event proof, authenticated owner OFF verification, per-user lifecycle E2E and physical Android E2E remain outstanding. Stage 1 remains OPEN/RED.

## 2 Jan 2027 — Alcor and BiQuote source-integrity corrections

- Alcor public diagnostic now discovers active markets across the documented Telos/WAX/XPR order-book APIs and preserves `venue=alcor:<chain>`. It chooses by provider-reported 24-hour trade count only; raw quote-volume values are not compared across different quote currencies.
- Alcor's order-book sequence is per market. Chain resync invalidates the local book and requires a new snapshot. `order_truncated` has no order ID and is not a resting-book order mutation; it is retained as a venue event. Order-level trade/open/cancel/reduced events fail closed when the required order ID is absent.
- Official Alcor documentation describes public read-only endpoints without an API key and rate limiting by IP/HTTP 429, but does not provide an explicit raw-data redistribution licence or a clear permanent zero-cost guarantee. Alcor remains `BLOCKED — RIGHTS VERIFICATION` for in-app redistribution.
- BiQuote's Terms allow display/storage inside a product but prohibit raw-feed redistribution and bulk download. Third-party source rights remain a separate caveat. BiQuote remains an indicative L1 source only; it cannot provide executed volume, MBO or depth.
- Current BiQuote backend authorization is still FX-only. XAUUSD appears in the catalogue as OTC/Commodity with source `arwenprime.com`, but the last quote at this checkpoint is stale because the market is closed. Do not use stale quotes as live or map XAUUSD into `fx_pair`.


## 2 Jan 2027 — live D1 and branch-head reconciliation

- Latest branch tip before this status update: `307d551641c750db1513f2d8337aa50574ff2ec5` (status-only correction). Latest application code/test HEAD remains `04cdc7788247b93e986b812edcedbcd1f3136c3d`; latest provider/backend code head is `e1e62ee6beabf554697e6aa5d9936976be2b3ab6`.
- Exact branch-tip CI completed: Automated Tests #53261988009 SUCCESS; Android APK Build #53261987949 SUCCESS; Full Git History Secret Audit #53261988018 SUCCESS; `cek-selesai` CI guard #53261987973 SUCCESS. The CI guard does not close Stage 1.
- Direct read-only Cloudflare D1 verification: migration ledger 17; canonical instruments 1,389; Binance Spot provider mappings 1,389; MPOFAE provider instrument mappings 0; entitlements 2,778.
- Live control read-back: MPOFAE global control OFF; global WebSocket OFF; OHLCV OFF; legacy Spot control bit ON; no rows in `account_market_feed_controls`. The legacy Spot bit alone does not open streaming: public Spot WSS remains fail-closed and no authenticated per-user account feed is enabled.
- Provider catalogue read-back: Binance Spot ready (1,389); BiQuote pending (0); Lighter, Strike Finance, Alcor Exchange and Hibachi rights-verification-required (0); cTrader retired.
- Stage 1 remains OPEN/RED. S1-a, S1-c, S1-d, S1-e, S1-f and S1-g remain YELLOW; S1-b remains BLOCKED. Gate 10 remains 0/10. Authenticated Binance Worker-to-APK same-event proof, provider rights/zero-cost approvals, authenticated ON/OFF persistence and physical-device lifecycle E2E remain outstanding.
- Next engineering focus: resolve owner-authorized smoke credentials and physical-device proof without enabling feeds by default; independently continue provider rights evidence and GLPE/indicator implementation work while preserving all fail-closed production controls.


## 2 Jan 2027 — official provider-rights review

- Lighter Terms of Service (updated 21 Dec 2026) §5 contains API-use restrictions but no express downstream market-data redistribution grant in the reviewed text: [official terms](https://lighter.xyz/terms).
- Strike Finance Terms of Service (Oct 2026) §13 restricts copying, reproducing, distributing or creating derivative works of platform IP without prior written consent: [official terms](https://www.strikefinance.org/terms). Public L3 access is not a redistribution licence.
- Alcor's official docs confirm public read-only/no-key API access and IP rate limiting, but the reviewed docs do not grant redistribution rights: [API reference](https://docs.alcor.exchange/api), [order-book reference](https://docs.alcor.exchange/api/order-book).
- Hibachi's Terms include APIs within the Services and §7.1 prohibits sharing/distributing the Services or permitting third-party use. Its market WSS requiring no auth is only an access fact, not permission to redistribute: [Terms](https://hibachi.xyz/terms), [Market WebSocket docs](https://hibachi-docs.redocly.app/wsapi/market).
- Result: Lighter, Strike, Alcor and Hibachi remain `BLOCKED — RIGHTS VERIFICATION` for DEZZTA downstream feed use. Approval flags remain false and production mappings remain empty pending written permission and separate zero-cost/rate-limit verification. Adapter code and tests are retained. This is an engineering compliance gate, not a legal opinion.


## 2 Jan 2027 — exact documentation/test HEAD CI and feed-control code-path review

- Exact commit: `f4e0bc749aed38348c749048d110cefefeb6a7fb` on `work/cloudflare-native-backend`.
- Automated Tests #53263352892 SUCCESS; Android APK Build #53263352813 SUCCESS; Full Git History Secret Audit #53263352776 SUCCESS; `cek-selesai` #53263352778 SUCCESS.
- Automated backend test log: **1,863 passed in 95.50s**. Container smoke verified backend health, Redis ACL/AOF persistence across restart, fail-closed Redis outage response and recovery, non-root runtime identity, mounted-volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection.
- Fresh Trivy container-image report: **no HIGH/CRITICAL OS or library vulnerabilities**. This is the report for the CI-built backend container, not a blanket security guarantee for the full APK or production environment.
- Source-level feed-control review: per-user controls are keyed by Firebase subject and provider. User OFF persists the subject/provider control before confirming provider-specific disconnect; MPOFAE OFF targets Lighter, Strike Finance, Alcor and Hibachi through the shared subject-scoped shutdown path. Admin Global OFF persists all enabled account controls OFF and invokes quote-hub and Binance Spot shard shutdown. This is code-path evidence, not authenticated runtime E2E.
- No production feed control was changed. No provider feed was activated. No source code or acceptance criteria were changed in this cycle.
- Stage 1 remains OPEN/RED. S1-f remains YELLOW pending authenticated ON/OFF persistence, provider disconnect confirmation in production, Android reopen/pair-switch/app-exit E2E and physical-device evidence. S1-b remains BLOCKED pending owner-authorized token inputs and same-event APK proof; Gate 10 remains 0/10.


## 2 Jan 2027 — live Cloudflare D1 read-only audit at branch HEAD c7a98c63931edba1db6c528a4152e24243f68b0b

- Repository branch tip: `c7a98c63931edba1db6c528a4152e24243f68b0b` (documentation-only commit after the latest application/provider code; no source-code change in this commit).
- Live production D1 `dezzta-chart-native` was queried read-only through the Cloudflare API. Schema inventory returned 26 tables; migration ledger is **17 applied**, latest `0017_mpofae_provider_controls.sql`.
- Live canonical instruments: **1,389**; Binance Spot mappings: **1,389**; MPOFAE provider instrument mappings: **0**.
- Live provider catalogue: Binance Spot `ready/1,389`; BiQuote `pending/0`; Lighter, Strike Finance, Alcor Exchange and Hibachi `blocked/0 — rights_verification_required`; cTrader `blocked/0 — provider_retired`.
- Live controls: MPOFAE global OFF; WebSocket server OFF; OHLCV OFF; Binance Spot provider-availability switch ON; enabled per-user account feed rows **0**. The Spot provider-availability bit does not bypass the global WebSocket or per-user gates. No production control was changed and no feed was activated.
- Exact-HEAD CI at audit time: secret-history audit #53264596352 SUCCESS; APK build #53264596336 SUCCESS; `cek-selesai` #53264596363 SUCCESS; automated tests #53264596335 still IN_PROGRESS (backend tests running). This record does not mark Stage 1 complete.
- PR #570 remains OPEN and `mergeable=false`; current comparison is diverged (130 commits ahead / 196 behind). Its 18th migration and Strike/Alcor changes are not present in production D1; do not merge or deploy until history is reconciled and exact-target CI is rerun.
- Stage 1 remains OPEN/RED. S1-a remains YELLOW (catalogue only; no authenticated real event); S1-b remains BLOCKED (no same-event Worker→APK proof); S1-c remains YELLOW with four provider rights gates closed; S1-d remains YELLOW (Gate 10 0/10); S1-e remains YELLOW (physical device NOT TESTED); S1-f remains YELLOW (source-level lifecycle only, runtime E2E NOT TESTED); S1-g remains YELLOW (exact-head automated tests still running at audit time).
- No production feeds were enabled, no database writes were performed, and no provider roster or acceptance criteria were changed.


## 2 Jan 2027 — exact branch-tip CI and APK verification (31d672f)

- Branch tip `31d672f2b82ccb330859ec53c157b979ab9f1f62` is documentation-only; application/test HEAD remains `04cdc7788247b93e986b812edcedbcd1f3136c3d`; provider/backend code HEAD remains `e1e62ee6beabf554697e6aa5d9936976be2b3ab6`.
- Automated Tests [#53265524522](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53265524522) — SUCCESS. Backend suite: **1,863 passed in 96.00s**. Frontend: **87 test files passed, 1 skipped**. Backend dependency audit: no known vulnerabilities. Fresh Trivy report: no HIGH/CRITICAL OS or library vulnerabilities.
- Android APK Build [#53265524525](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53265524525) — SUCCESS. Package identity, signature, checksum and exact-source provenance steps passed; preview release publishing passed. CI artifact `18452513441`, 14,980,676 bytes, expires 9 January 2027. Debug APK only; physical-device E2E remains NOT TESTED.
- Full Git History Secret Audit [#53265524518](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53265524518) — SUCCESS. `cek-selesai` [#53265524539](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53265524539) — SUCCESS.
- Binance live public WSS benchmark was skipped by the workflow's changed-path gate because this commit changed only `status.json`. No fresh Binance event or Worker→APK delivery is inferred from this CI run.
- Stage 1 remains OPEN/RED; Gate 10 remains 0/10. S1-b remains BLOCKED. S1-a/S1-c/S1-d/S1-e/S1-f/S1-g remain YELLOW. CI does not close authenticated same-event delivery, rights approval, owner ON/OFF, or physical Android E2E.
- PR #570 remains OPEN and not mergeable. GitHub comparison against current target is diverged (130 commits ahead / 198 behind). Do not merge as-is: its provider-session version omits the target branch's separate Strike executed-trade socket, trade sequence/backfill path, and dual-socket shutdown checks. Preserve the current target implementation; only port individually reviewed fixes if still needed.
- Production controls remain OFF; no provider feed was activated and no acceptance criteria or roster changed.


## 2 Jan 2027 — provider precision, route integrity, production deployment (ab354eac)

- Current branch: `work/cloudflare-native-backend`; exact HEAD: `ab354eac677ce9ddb4906f498f0ce3ac0626892a`.
- Strike REST backfill now preserves raw uint64 `id` and per-market `seq` values above JavaScript's safe integer range. Session OFF now aborts the backfill and returns before reading a late response body. Regression coverage added for precision, sequence recovery and OFF cancellation.
- Cloudflare route audit found `/v1/providers/health` and `/v1/public/auth/config` missing from both HTTP ingress and origin allowlists. Both are now exposed as GET/OPTIONS only with empty query allowlists. Cross-layer HTTP ingress → origin → native backend E2E tests pass; credential query parameters remain fail-closed.
- Automated Tests [#53271929756](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53271929756) — SUCCESS: **1,863 backend tests passed**, **883 frontend tests passed / 1 skipped**, container smoke passed, no HIGH/CRITICAL Trivy findings.
- Android APK Build [#53271929648](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53271929648) — SUCCESS. Preview [release](https://github.com/deszztagd377-pixel/dezzta-chart/releases/tag/android-preview-ab354eac677c); APK SHA-256 `c2c25996468d1bdf881e120e34ae28a581c22996536d30727dde292387907db5`. Physical-device E2E remains NOT TESTED.
- Full Git History Secret Audit [#53271929720](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53271929720) — SUCCESS. `cek-selesai` [#53271929655](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53271929655) — SUCCESS.
- Production deployment [#53271929719](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53271929719) — SUCCESS: native backend, service-binding origin, HTTP ingress and public WSS ingress deployed; production D1 and server-wide OFF verification passed.
- Live provider WSS diagnostic [#53270424914](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53270424914) on adapter code commit `ef0c364`: Lighter 527, Strike 1,310, Hibachi 58, Alcor 10 real upstream events; 0 parse errors. Later commits changed only lifecycle guard and HTTP routing/tests, not provider adapter paths. Rights gates remain closed.
- Live production HTTP checks: `/health` 200, `/ready` 200, `/v1/providers/health` 200. Provider health: Binance partial; BiQuote, Lighter, Strike Finance, Alcor and Hibachi blocked. cTrader remains retired. MPOFAE/WebSocket/OHLCV remain OFF; enabled per-user feed rows 0; 1,389 Binance Spot mappings; MPOFAE mappings 0.
- **New blocker:** `/v1/public/auth/config` is routed but returns HTTP 503 `firebase_client_config_not_configured`. `/ready` confirms the server-side Firebase verifier, not the client Firebase config. The Android build workflow does not supply `VITE_FIREBASE_*`; Firebase client configuration is still missing. The Firebase plugin is available for connection; no project/config was invented or changed.
- Stage 1 remains OPEN/RED; Gate 10 remains 0/10. S1-a/S1-c/S1-d/S1-e/S1-f/S1-g remain YELLOW; S1-b remains BLOCKED. No physical-device E2E, authenticated same-event Worker→APK proof, provider redistribution approval or feed activation is claimed.
- PR #570 remains OPEN and diverged **130 commits ahead / 204 behind**; do not merge as-is.


## 2 Jan 2027 — branch-tip, Firebase auth configuration and GLPE capability reconciliation

- Current branch tip: `ba57e309f4e9e9c6af8ace0ecb0faee6137ca28e` (commit `ba57e309f4e9`); application/provider source baseline remains the last verified source commit unless separately named below.
- Exact branch-tip workflows at read time: Full Git History Secret Audit #53282273564 SUCCESS; `cek-selesai` #53282273220 SUCCESS; Automated Tests #53282273155 PENDING; Android APK Build #53282273195 IN_PROGRESS. No exact-head test/APK completion is claimed until terminal results are read back.
- Cloudflare read-only settings inventory: deployed native backend has `FIREBASE_PROJECT_ID` and `FIREBASE_WEB_API_KEY`, but no `FIREBASE_APP_ID` binding. The Worker handler explicitly validates all three before returning `/v1/public/auth/config`; absent appId is the confirmed configuration cause for the recorded 503. No production binding, secret, feed switch or provider approval was changed.
- The repository's `.github/workflows/android-apk.yml` does pass `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_APP_ID` from GitHub repository variables to the build step. The current connector cannot read those variable values, so their population is not asserted. The older note claiming the workflow does not supply these variable names is superseded by this source read-back.
- Read-only Cloudflare architecture diagrams confirm the four deployed Workers are at 100% traffic and the configured HTTP/WSS service-binding chain is present. This proves deployed wiring/configuration, not authenticated same-event delivery to Android.
- `src/glpe/glpeIndicatorCapabilities.ts` contains all 25 fixed indicator identities and a test preserving their order. Current calculation statuses are 23 UNAVAILABLE and 2 UNVERIFIED; zero are NATIVE/DERIVED. The GLPE engine foundation and three modes exist, but the 25 order-flow indicator algorithms are not complete. This remains a downstream Stage 4 implementation gap, not a reason to skip the active Stage 1 gate.
- PR #570 remains OPEN and `mergeable=false`; comparison against the current target is DIVERGED, 130 commits ahead / 211 behind. Do not merge or deploy it as-is; preserve the target branch's separate Strike trade/backfill path and port only independently reviewed changes.
- Stage 1 remains OPEN/RED; Gate 10 is 0/10; same-event Worker→APK proof, authenticated owner lifecycle E2E, provider redistribution approvals and physical-device E2E remain unproven. All production feeds remain OFF. Fixed provider roster and acceptance criteria are unchanged.


## 2 JANUARI 2027 — EXACT-HEAD VERIFICATION CLOSED (CODE HEAD BA57E309)

- Branch tip dokumentasi sebelum checkpoint ini: `a93cc443ceb10bb433713f5cf1c511da23ac4997`; application/workflow code head: `ba57e309f4e9e9c6af8ace0ecb0faee6137ca28e`. Perubahan a93cc hanya menyinkronkan `STATUS.md` dan `status.json`.
- Automated Tests #53282641056: **SUCCESS** pada exact branch/documentation head a93cc. Backend suite: **1,863 passed in 81.83s**. Gate 10 identity policy regression: **7/7 passed**, termasuk canonical ingress default, exact token-secret mapping, dan label Gate 10 yang benar. Tidak ada failed steps.
- Android APK Build #53282641066: **SUCCESS**. Artifact `dezzta-chart-android-debug-apk`, ID `18458454430`, 14,980,733 bytes, expires 9 Jan 2027. Ini debug APK build artifact; belum ada physical-device E2E.
- Full Git History Secret Audit #53282641162: **SUCCESS**.
- `cek-selesai` #53282641061: **SUCCESS**.
- Fresh Trivy report: no HIGH/CRITICAL OS or library vulnerabilities.
- Gate 10 runtime acceptance tetap **0/10**: static regression tests tidak menjalankan authenticated owner/other/revoked/expired-token smoke. Token inputs tetap diperlukan.
- Production probe terakhir: `/health` 200, `/ready` 200, `/v1/providers/health` 200, `/v1/public/auth/config` 503 (`firebase_client_config_not_configured`). Read-only Cloudflare inventory menunjukkan `FIREBASE_PROJECT_ID` dan `FIREBASE_WEB_API_KEY` ada, tetapi `FIREBASE_APP_ID` binding tidak ada. Jangan mengklaim autentikasi APK pulih hanya karena build berhasil.
- Provider health: Binance Spot partial (1,389 mapping; WSS event dan Android E2E belum verified); BiQuote blocked (source approval false, mapping 0); Lighter, Strike, Alcor, Hibachi rights-verification-blocked (mapping 0); cTrader retired. MPOFAE/WebSocket/OHLCV production controls OFF; tidak ada feed diaktifkan.
- Stage 1 tetap RED/OPEN. S1-b BLOCKED; S1-d YELLOW/Gate 10 0/10; S1-e dan S1-f YELLOW karena physical-device E2E belum dilakukan. Tidak ada acceptance criterion yang ditutup oleh CI saja.


## 2 Jan 2027 — Firebase public client config deployment guard (24a2d78)

- Added `scripts/verify-firebase-public-config.mjs` to verify the production `/v1/public/auth/config` response against the checked-in Cloudflare Worker App ID. The verifier validates HTTPS, HTTP status, project ID, auth domain and App ID; it never prints or returns the API key.
- Added four regression tests covering valid configuration, HTTP 503, App ID mismatch and non-HTTPS rejection. Local execution: `node --test scripts/verify-firebase-public-config.node-test.mjs` — **4/4 passed**; `node --check scripts/verify-firebase-public-config.mjs` — passed.
- Wired the regression test into Automated Tests and the production endpoint verification into the post-deployment workflow. Both workflow files were read back from the branch and the new steps were confirmed present.
- Commit: [24a2d785d8c7bd4017664209c4d91d4a56084d82](https://github.com/deszztagd377-pixel/dezzta-chart/commit/24a2d785d8c7bd4017664209c4d91d4a56084d82), branch `work/cloudflare-native-backend`.
- No exact-head GitHub Actions run is visible yet for this commit; no CI result is claimed. The Cloudflare read-only version inventory still showed deployed native Worker version 65 from 08:32 UTC without a `FIREBASE_APP_ID` binding. The App ID source change is committed but production deployment/read-back remains unverified.
- No feed control, provider approval flag, D1 row, provider roster, or Stage acceptance criterion was changed. Production feeds remain OFF. S1-b remains BLOCKED pending deployed auth config, owner-authenticated same-event Worker→APK proof and physical-device E2E; Stage 1 remains OPEN/RED.



## 2 Jan 2027 — Firebase public client config deployed; exact-head CI/APK and production read-back

- Code/test commit `24a2d785d8c7bd4017664209c4d91d4a56084d82` adds the checked-in `FIREBASE_APP_ID` Worker variable, a production `/v1/public/auth/config` verifier, four regression tests, Automated Tests wiring and post-deployment verification.
- Automated Tests [#53287587330](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53287587330) — **SUCCESS**. Full Git History Secret Audit [#53287587319](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53287587319) — **SUCCESS**. Android APK Build [#53287587314](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53287587314) — **SUCCESS**. `cek-selesai` [#53287587306](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53287587306) — **SUCCESS**.
- Production deploy and post-deploy verification [#53287587325](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53287587325) — **SUCCESS**. Native backend, service-binding origin, HTTP ingress and public WSS ingress deployed; migration ledger and server-wide OFF preflight passed.
- Production Firebase client config verification passed: `/v1/public/auth/config` returned the expected public configuration, and the App ID matched Worker source. Cloudflare read-only Worker settings now show `FIREBASE_APP_ID`, `FIREBASE_PROJECT_ID` and `FIREBASE_WEB_API_KEY` bindings. This verifies public client configuration only; it does not prove Firebase user sign-in, entitlement/revocation runtime smoke, or authenticated market-data delivery.
- Post-deploy HTTP/CORS probes passed: health HTTP 200; Capacitor preflight HTTP 204. Public Binance Spot catalogue read-back returned **1,389 real instruments, duplicate-free**. WSS readiness HTTP 200.
- Fail-closed boundaries remained active: unauthenticated Spot WSS route returned HTTP 503; unauthenticated owner Global OFF route returned HTTP 401; cTrader route returned HTTP 410 `provider_retired`. Authenticated live Binance WSS was **not attempted** because owner-authorized smoke token inputs were not configured. No WebSocket upgrade or authenticated market event is claimed.
- Exact branch/documentation HEAD `9885ffea339b970670ac3b7d9b143f9a459c7c1c`: Automated Tests [#53287665704](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53287665704) — **SUCCESS**; backend suite **1,863 passed in 77.84s**; frontend **883 passed, 1 skipped** (the live Binance benchmark was skipped by changed-path policy because this head was documentation-only). Android APK Build [#53287665717](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53287665717) — **SUCCESS**; Full Git History Secret Audit [#53287665732](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53287665732) — **SUCCESS**; `cek-selesai` [#53287665734](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53287665734) — **SUCCESS**.
- APK preview: [android-preview-9885ffea339b](https://github.com/deszztagd377-pixel/dezzta-chart/releases/tag/android-preview-9885ffea339b). APK SHA-256: `e5da3a263a3c30b6125d603b7374e6956a23d212b045172364f673dc716e4687`. Debug/preview only; no physical-device E2E is claimed.
- Read-only production D1 audit: **17/17 migrations**; **1,389 active canonical instruments**; **1,389 Binance Spot mappings**; MPOFAE provider instrument mappings **0**. Provider catalogue: Binance Spot `ready/1,389`; BiQuote `pending/0`; Lighter, Strike Finance, Alcor Exchange and Hibachi `blocked/0 — rights_verification_required`; cTrader `provider_retired`.
- Effective feed state remains safe: MPOFAE global OFF; global WebSocket OFF; OHLCV OFF; no enabled per-user account-feed rows. The legacy Spot provider-availability bit is ON but does not bypass global WebSocket or per-user gates. No provider feed was activated and no production control was changed by this audit.
- Stage 1 remains **OPEN/RED**. S1-a is YELLOW (catalogue/readiness only; no authenticated real event); S1-b is BLOCKED (no same-event Worker→APK proof); S1-c is YELLOW (upstream provider events only; rights/mappings not approved); S1-d is YELLOW (Gate 10 0/10); S1-e is YELLOW (APK build passed, physical-device E2E not tested); S1-f is YELLOW (source lifecycle exists, authenticated ON/OFF and device lifecycle not tested); S1-g is YELLOW (CI/deploy pass but Stage 1 acceptance remains open).
- Gate 10 workflow availability issue: repository default branch is `main`, but `.github/workflows/gate10-health-alert.yml` and `.github/workflows/gate10-identity-smoke.yml` exist only on `work/cloudflare-native-backend` and are absent from `main`. GitHub documents that scheduled and `workflow_dispatch` workflows only trigger when their workflow file exists on the default branch ([schedule requirements](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), [manual dispatch requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)). No Gate 10 health-alert or identity-smoke run is recorded. Do not modify `main` or merge the divergent PR without owner authorization.
- PR #570 remains OPEN and not mergeable. Fresh compare against current branch: **130 commits ahead / 218 behind**, status `diverged`. Preserve target-branch Strike dual-socket trade/backfill and lifecycle behavior; do not merge the PR wholesale.
- No Stage gate, provider roster, acceptance criterion, feed control, or approval flag was changed in this checkpoint.


## 2 Jan 2027 — GLPE runtime reference validation fix

1. Audited exact branch HEAD and current GLPE engine, capability registry, hook, panel and tests before editing.
2. Added a regression test for a malformed global-reference bias value. Test-only commit `4539419c90df209913a13280886b3aaa898ff590` reproduced the defect in CI: frontend suite **1 failed, 889 passed, 1 skipped**; invalid `bias: "WAIT"` was incorrectly interpreted as **SELL BIAS**.
3. Fixed runtime validation in `src/glpe/glpeEngine.ts` so only exact `BUY BIAS` or `SELL BIAS` reference values are admitted. Fix commit: `7cf7e8fe99a9f5ff7f5bddc05a80c0c909bd49be`.
4. Exact-head Android APK Build #53295357161 passed, including frontend tests, web build, APK assembly, package/signature/checksum and provenance steps. Preview release was published; physical-device E2E remains untested.
5. Exact-head Full Git History Secret Audit #53295357167 and `cek-selesai` #53295357202 passed. Exact-head Automated Tests #53295357216 was still running at the time this section was written.
6. Read-only Cloudflare architecture inspection confirmed the deployed native backend, WSS origin and public WSS Worker versions were each at 100% on the prior production deployment. The native Worker retains a legacy cTrader Durable Object binding; it remains retired and was not activated. The deployed configuration graph is not proof of live event delivery.
7. Gate 10 workflow files remain absent from the repository default branch `main`; no changes to `main` were made. Gate 10 runtime acceptance remains 0/10.

**Stage status:** Stage 1 remains OPEN/RED. No authenticated real Binance WSS event, same-event Worker→APK proof, Gate 10 runtime acceptance or physical-device lifecycle E2E is claimed. Stages 2–6 are not marked complete or bypassed.


## 2 Jan 2027 — exact-head automated verification completed

- Automated Tests #53295357216 SUCCESS on application code/test HEAD `7cf7e8fe99a9f5ff7f5bddc05a80c0c909bd49be`: backend **1,863 passed**; frontend **890 passed, 1 skipped**; frontend test files **87 passed, 1 skipped**. The real Binance public WSS live benchmark was skipped by the workflow's change-selection policy, so this run does not prove a real WSS event.
- Android APK Build #53295357161 SUCCESS; frontend unit tests, typecheck, web build, APK assembly, package identity, signature, checksum and provenance steps passed.
- Full Git History Secret Audit #53295357167 SUCCESS.
- `cek-selesai` #53295357202 SUCCESS.
- The regression test that failed on test-only commit `4539419c` passes after runtime validation fix `7cf7e8fe`.
- The preview APK release is `android-preview-7cf7e8fe99a9`, SHA-256 `6b64d44133f2ae4c13d25e681bcae694be1bf326178505c5d805dd245196b6bb`.
- No production deployment of `7cf7e8fe`, authenticated real Binance WSS event, same-event Worker→APK delivery, Gate 10 runtime acceptance or physical-device E2E is claimed.

**Stage 1 remains OPEN/RED.** Passing CI and preview APK packaging do not close its outstanding live-feed, Gate 10, provider-rights and device acceptance gates.


## 2 Jan 2027 — second GLPE source-identity hardening

- Added regression coverage proving whitespace-only provider and venue identities must not be accepted as valid feed attribution.
- Updated `src/glpe/glpeEngine.ts`: blank provider/venue identities now force source quality to zero and state to `invalid`; they cannot count toward independent confirmation.
- Commit: `819f1e12be5407a1ff6f7365eb60de5dc86971b4`.
- Exact-head Automated Tests #53296627569 and Android APK Build #53296627632 were pending at the time of this checkpoint. This second fix is **not yet claimed verified**.
- The previous code head `7cf7e8fe` remains fully verified by Automated Tests #53295357216, Android APK Build #53295357161, Full Git History Secret Audit #53295357167 and `cek-selesai` #53295357202.

**Stage status:** Stage 1 remains OPEN/RED. No authenticated real Binance WSS event, same-event Worker→APK proof, Gate 10 runtime acceptance or physical-device lifecycle E2E is claimed.


## 2 Jan 2027 — exact branch-tip verification after GLPE source-identity hardening

- Application change commit: [819f1e12](https://github.com/deszztagd377-pixel/dezzta-chart/commit/819f1e12be5407a1ff6f7365eb60de5dc86971b4). Whitespace-only provider/venue identities now force invalid source state and quality score 0; regression test verifies they cannot count as independent confirmation.
- Branch tip at verification: [70673a46](https://github.com/deszztagd377-pixel/dezzta-chart/commit/70673a46f12fc6d6eacee0380dee68046ffa8163), documentation-only on top of application code HEAD 819f1e12.
- Automated Tests [#53296802078](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53296802078) — SUCCESS. Backend: 1,863 passed in 92.82s. Cloudflare runtime/DO contracts, provider parser tests, frontend tests, typecheck, build, backend tests, Redis/SQLite container smoke and dependency/security checks completed successfully. Binance live WSS benchmark was SKIPPED by the workflow change-selection policy; no new live WSS event is inferred.
- Android APK Build [#53296802104](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53296802104) — SUCCESS; APK assembly, package/signature/checksum/provenance checks and opt-in preview publishing passed. This remains a CI debug/preview artifact, not physical-device E2E evidence.
- Full Git History Secret Audit [#53296802086](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53296802086) — SUCCESS. `cek-selesai` [#53296802176](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53296802176) — SUCCESS.
- Earlier Automated Tests #53296627569 ended CANCELLED; it is not treated as a pass. The later exact branch-tip run #53296802078 is the passing evidence.
- PR #570 remains OPEN and mergeable=false; current comparison is DIVERGED (130 ahead / 218 behind). Do not merge wholesale; preserve target-branch implementation until individual diffs are reconciled and retested.
- Stage 1 remains OPEN/RED. Gate 10 runtime acceptance remains 0/10; authenticated same-event Worker→APK, provider rights/zero-cost approvals, authenticated user ON/OFF persistence, and physical-device lifecycle E2E remain outstanding. No production feed was activated by this verification.


## 2 Jan 2027 — live Cloudflare MCP read-only reconciliation

- Read-only Cloudflare API inspection at 2027-01-02 13:00 UTC confirmed the connected account contains the existing DEZZTA Worker set. The native backend deployment is at 100% on one version; the architecture read-back confirms its D1 binding and existing Durable Object bindings. No binding, deployment, secret, or Worker setting was changed by this inspection.
- Read-only production D1 query against `dezzta-chart-native`: **17 applied migrations**, **1,389 canonical instruments**, **0 MPOFAE provider instrument mappings**, **7 provider catalogue rows**, **0 enabled per-user feed controls**, and MPOFAE/global WebSocket/OHLCV controls all **OFF**. The query reported **0 rows written**.
- This confirms the documented state that Binance has canonical catalogue coverage while additional MPOFAE provider mappings and approved live feeds are not yet present in production D1. It does not prove provider-to-Worker or Worker-to-Android delivery.
- Existing legacy runner-relay and WSS-lifetime-probe Worker scripts were observed in the account inventory; neither was changed or used as a new execution path.
- No Stage status changed. Stage 1 remains OPEN/RED; S1-b remains BLOCKED; Gate 10 runtime acceptance remains 0/10; physical-device E2E remains NOT TESTED. No provider rights or production feed approval flags were changed.
- Evidence: Cloudflare read-only Workers API, native-backend architecture read-back, and D1 read-only query (0 rows written). Branch: `work/cloudflare-native-backend`. Documentation-only commit follows the AGENTS.md authoritative directive addendum.


## 2 Jan 2027 — Gate 10 workflow and PR divergence correction

- Verified against the repository default branch `main`: both `.github/workflows/gate10-health-alert.yml` and `.github/workflows/gate10-identity-smoke.yml` return GitHub 404 on `main`, while both files exist on `work/cloudflare-native-backend`. The current default-branch state therefore cannot dispatch these workflows by their current branch-only presence. No change was made to `main`; do not claim Gate 10 runtime closure from the workflow files or their unit tests.
- Fresh GitHub compare for PR #570 at 2027-01-02 13:00 UTC: `fix/mpofae-strike-market-contract-and-gate-diagnostics` is **130 commits ahead / 232 behind** `work/cloudflare-native-backend`, status **DIVERGED**. This supersedes the earlier 218-behind note. The PR remains OPEN and unmergeable; do not merge wholesale.
- Owner's 2 Jan master directive explicitly retires cTrader, while the legacy Stage 1 checklist still contains an S1-c cTrader WSS acceptance item. Do not reactivate cTrader or silently rewrite the acceptance criterion. Keep S1-c unclosed and record the conflict as requiring owner resolution; Stage 1 remains RED.
- The latest D1 read-only check still reports 17 migrations, 1,389 canonical instruments, zero MPOFAE provider mappings, zero enabled per-user feed controls, and all global feed controls OFF. No production state changed.


## 2 Jan 2027 13:16 UTC — independent live Cloudflare + GitHub reconciliation

- Branch tip read directly from GitHub: `ab7e3484be620ca67eb7578dd61151f5254c8fd9`. Exact branch-tip Actions runs on this documentation commit: Automated Tests #53300970251 SUCCESS; Android APK Build #53300970226 SUCCESS; Full Git History Secret Audit #53300970230 SUCCESS; cek-selesai #53300970256 SUCCESS. The live Binance WSS benchmark step was SKIPPED by change-selection policy; these CI results do not close S1-a/S1-b or physical-device E2E.
- Cloudflare Workers API read-back confirms the native backend, WSS origin, HTTP ingress and public WSS Workers each have one production version at 100%. This is deployment/configuration evidence, not proof of a live market event delivered to Android.
- Production D1 read-only audit: 26 tables; 17 applied migrations; 1,389 canonical instruments; 1,389 Binance Spot mappings; zero rows in `provider_instrument_mappings`; provider catalogue Binance Spot ready/1,389, BiQuote pending/0, Lighter/Strike/Alcor/Hibachi blocked/0, cTrader retired/0.
- Feed safety read-back: MPOFAE global OFF, global WebSocket OFF, OHLCV OFF, enabled per-user feed rows 0. D1 query metadata reports zero rows written; no control or provider approval was changed.
- PR #570 remains OPEN and diverged 130 commits ahead / 232 behind; no merge or force-push performed.
- Stage 1 remains OPEN/RED. Gate 10 remains 0/10. Binance authenticated live WSS and Worker→APK same-event proof remain outstanding; physical-device E2E remains NOT TESTED. S1-b remains BLOCKED. No stage status is promoted by this audit.


## 2 Jan 2027 — Universal Configuration & Calibration repair

- Branch: `work/cloudflare-native-backend`; application code HEAD: `96417661ea9993bb4e76f91ef0cfdf26992d87cf`.
- Root cause at `329c155`: the BiQuote symbol calibration mapper was imported by a regression test but not implemented; the canonical instrument contract and registry builder omitted optional contract size, tick value, lot size and explicit precision metadata. The exact failing CI run was #53313227641 (2 failed, 909 passed, 1 skipped).
- Fix commits: `4bf024fb76122030133fc6740c8f3c86a773f2a3` (canonical optional metadata), `841d962ebde4d6e5dfef7cbfc65b2a56806540fa` (BiQuote mapper + registry propagation), `96417661ea9993bb4e76f91ef0cfdf26992d87cf` (safe precision guards and decimal parsing).
- Exact-head Android APK Build #53313542633 SUCCESS: frontend tests, typecheck, web build, Android wrapper generation and APK assembly succeeded. CI artifact #18472725289: 14,983,095 bytes; artifact ZIP SHA-256 `cff9004a093016d8c39196fd1891a801d867d9bf0c779e0bfab0d0826b34cc37`; expires 9 Jan 2027. [Artifact](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53313542633/artifacts/18472725289).
- Full Git History Secret Audit #53313542567 SUCCESS; `cek-selesai` #53313542783 SUCCESS. Automated Tests #53313542727 was still IN_PROGRESS when this note was written; no full-suite pass is claimed until terminal success.
- BiQuote official catalogue schema documents name/description/type/exchange/source, not digits/tickSize/tickValue/contractSize. Mapper therefore consumes only explicit optional values; it does not manufacture specifications. BiQuote remains indicative L1, not depth, MBO or executed trade volume. No live provider mapping, source-rights approval, production feed activation, or Worker→APK delivery was changed.
- No Binance live benchmark was triggered by this GLPE-only change. Stage 1 remains OPEN/RED; S1-a remains YELLOW, S1-b BLOCKED, S1-c YELLOW, and S1-d/e/f/g remain YELLOW. No Stage was marked complete.


## 2 Jan 2027 — GLPE rolling calibration statistics and confidence mapping

- Work branch: `work/cloudflare-native-backend`. Code head: `e1f28fdd87e9901d1b548501316a4caf797cffde`.
- Test-first cycle: added `src/glpe/marketCalibrationStatistics.test.ts`; CI on the test-only commit `8ce88f4` failed for the expected missing-module reason (911 passed, 1 skipped, 1 failed suite). The implementation was then added in `src/glpe/marketCalibrationStatistics.ts`.
- Implemented trailing `rollingMedian` and `rollingMad`; incomplete or non-finite windows return `null` instead of bridging missing observations.
- Implemented `normalizeByRollingVolatility`: log returns are normalized against the preceding rolling median/MAD; warm-up and effectively-zero robust volatility return `null`, not an infinite score.
- Implemented `calibrateConfidence`: empirical probability bins are fitted only from labelled training observations and applied to a separate evaluation sample; under-populated bins emit `null`; Brier score, ECE and coverage are reported.
- Corrected the confidence test's expected status after CI showed the implementation returned `calibrated` rather than the test's incorrect `validated` expectation. The functions are now re-exported from `universalMarketCalibration.ts`, and the tests import through that public engine module.
- Exact code-head Android APK Build #53315826872: SUCCESS; Full Git History Secret Audit #53315826885: SUCCESS; `cek-selesai` #53315826882: SUCCESS. APK artifact #18472367509, 14,983,088 bytes, expires 9 Jan 2027. Exact-head Automated Tests #53315826869 were PENDING at this documentation checkpoint; no full-suite pass is claimed.
- Scope boundary: these statistics are now available through the universal calibration API, but they are not yet wired into live per-source GLPE scoring or a production-labelled historical dataset. `GlpeEvaluation.confidenceKind` remains `heuristic_not_probability`; walk-forward validation, empirical confidence acceptance and the 98% research target are NOT claimed complete.
- No provider feed, production mapping, rights/zero-cost approval, Worker-to-APK same-event path, or Android device lifecycle was activated or changed. No physical-device E2E is claimed.
- Stage status is unchanged: Stage 1 remains OPEN/RED; S1-g remains YELLOW. Stages 2–3 remain locked behind Stage 1 acceptance. The 5 Jan and 7 Jan owner deadlines are unchanged.
