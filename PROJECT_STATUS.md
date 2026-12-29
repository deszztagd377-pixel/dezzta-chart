# DEZZTA CHART — LIVE BLOCKER CHECKPOINT (29 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Verified source/test HEAD:** `cbe22775e7f26eff7c7a167412648033930a605b`  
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

All listed runs are terminal **SUCCESS** on the exact HEAD above:

- 🟢 [Automated Tests #52520420997](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52520420997)
- 🟢 [Android APK Build #52520421357](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52520421357)
- 🟡 [Production WSS Smoke #52520421023](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52520421023) — readiness/policy smoke passed; authenticated ingress and authenticated Global OFF were skipped on the push event.
- 🟢 [Full Git History Secret Audit #52520421028](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52520421028)
- 🟢 [cek-selesai #52520421187](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52520421187)
- 🟢 [Deploy Production WSS Chain #52520421008](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52520421008) — production Worker deployment completed successfully.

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

Provider catalogue state:
- 🔴 Binance Spot: `pending`, `item_count=0`, `binance_exchange_info_unavailable`.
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

Commit `cbe22775` adds an owner-authenticated browser bootstrap path:

1. The app reads the official public Binance Spot exchangeInfo endpoint from the browser.
2. It validates the snapshot and submits it to `/v1/owner/spot/catalog/sync` with the Firebase ID token from the signed-in app session.
3. The Worker validates the owner identity, exact source endpoint, snapshot age, symbol structure and allowlist before writing canonical instruments and provider mappings to D1.
4. The catalogue sync does **not** switch Spot or Global WebSocket ON.

The Worker unit test proves the backend accepts a fresh browser-fetched catalogue without Worker outbound egress and without enabling the feed. This does not yet prove the production Android app has executed that authenticated call. The deployed scheduled Worker path still recorded `network_error` across the seven Binance REST hosts; the browser bootstrap is the fallback intended to bypass that Worker egress failure.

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

---

## Latest unmerged branch checkpoint — 9 December 2026

Branch: `fix/zero-cost-default-provider-off`  
Open draft PR: [#54](https://github.com/deszztagd377-pixel/dezzta-chart/pull/54)  
Verified branch HEAD: `5e351b86ab20fb68ad371def47f2d7201bb2bb4c`  
Exact-head CI: [run #48281320400](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48281320400) — terminal **SUCCESS**; the `Test and Build` job and all executed steps completed successfully. Backend suite: **1,676 passed, 1 skipped, 14 warnings**; dedicated Redis TLS/ACL/hostname integration: **1 passed**; frontend: **36 test files passed**; frontend source/bundle secret scans and dependency audit completed. This proves repository tests and isolated local contracts only; it does not certify public production WSS or real market-data redistribution rights.

### Ten WebSocket acceptance records

1. **GREEN — Default provider isolation:** no automatic live/historical provider wiring from environment credentials.
2. **GREEN — Runtime dependency fence:** optional Databento SDK is absent from backend runtime requirements.
3. **GREEN — Production provider fence:** explicit production source factories are rejected before optional relay validation/initialization.
4. **GREEN — Owner control payload:** strict boolean input and rejection of unknown fields are enforced by the request model.
5. **GREEN — Server Master OFF socket drain:** regression test verifies an active local WebSocket closes with code 1012.
6. **GREEN — Server Master OFF upstream stop:** regression test verifies the active upstream source receives stop and reaches disconnected state.
7. **GREEN — Separate seconds switch:** the Server Master test verifies toggling the server switch does not rewrite the seconds-timeframe setting; seconds intervals remain disabled by default in production configuration.
8. **YELLOW — Public WSS origin:** Cloudflare inventory shows no DNS zones, no Cloudflare Tunnels, and no custom Worker domains. A Workers.dev account subdomain exists, but per-script public routing was not confirmed. External TLS and HTTP 101 are not proven.
9. **YELLOW — Real market-data source and rights:** no approved permanently free production source with end-user display/redistribution rights is connected. No real market frames are claimed.
10. **YELLOW — Production E2E:** provider-owner failover fencing, Firebase revocation, Android lifecycle, multi-client/multi-replica soak, and measured quota usage remain unaccepted.

### Cloudflare read-only inventory and cost boundary

- One connected Cloudflare account was visible to the read-only integration. No billing endpoint or billing setting was queried.
- Zone inventory: **0 zones**. Tunnel inventory: **0 tunnels**. Worker custom-domain inventory: **0 domains**.
- Workers.dev account subdomain: `deszztagd377`.
- Existing Worker scripts: `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`. The relay script exposes secret binding names `CRON_SECRET` and `GITHUB_TOKEN`; secret values were not read. The lifetime probe has no bindings.
- Both Worker settings report `usage_model: standard`. This is **not proof of a Free plan**. Cloudflare's current pricing documentation says the Standard usage model is available to Workers Paid users, and the documented usage-model enum is `standard`, `bundled`, or `unbound`—there is no `free` usage-model value. Changing the usage model affects billable usage. Therefore no usage-model mutation was attempted.
- Account plan and billing remain **UNVERIFIED** by instruction. The Standard setting is a cost-risk flag; do not claim the account is zero-cost until plan status is independently confirmed.
- Official references: [Workers pricing and usage models](https://developers.cloudflare.com/workers/platform/pricing/) and [Worker script settings API](https://developers.cloudflare.com/api/typescript/resources/workers/subresources/scripts/subresources/script_and_version_settings/).

### Change record and safety

- New regression-test commit: [`e94e920`](https://github.com/deszztagd377-pixel/dezzta-chart/commit/e94e9204524997a74cd65b715aace8865b443e30). It checks malformed Server Master payload rejection, active-socket closure with 1012, and independence from the seconds-timeframe switch.
- No Cloudflare settings, DNS, tunnel, Worker script, route, usage model, or billing setting was changed. No deployment, provider activation, PR merge, Workers Paid activation, or APK release occurred.
- This test batch earns no Stage 1 point. Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**; Stages 2–6 remain gated. Production WebSocket activation and final APK release remain Stage 6 only.
- Deadline target: **24 December 2026**, 15 calendar days from 9 December. This is a target, not a guarantee.

# CURRENT AUTHORITATIVE CHECKPOINT — 9 December 2026

Latest merged code change: [PR #53 — WebSocket Server Master admission-race closure](https://github.com/deszztagd377-pixel/dezzta-chart/pull/53), squash-merged into integration branch `work/batch263-provider-stop-confirmation`.

- Merge commit: `3bba480e8ea3403d624e68452427a00ceb73c39c`.
- Post-merge CI: [run #48200564840](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48200564840) — terminal **SUCCESS**; the sole job completed.
- The workflow job reported all 45 main steps and all cleanup steps (85–91) completed successfully.
- Relevant completed checks include Cloudflare ingress contract and isolated Worker tests (12–16), Durable Object isolation tests (17), frontend tests/build and bundle secret scans (18–24), isolated ASGI/WebSocket runtime and local workerd contract tests (25–28), FastAPI WebSocket POC (30), backend tests (34), bounded synthetic benchmarks (35–38), dependency audit (39), backend image build (40), shared-Redis/persistent-volume container smoke test (41), image scan and vulnerability-report handling (42–44), and secret/dependency enforcement (45).
- The fetched job summary did not expose backend test counts, benchmark values, or vulnerability finding counts; none are inferred.
- PR #53 implementation closes the Server Master admission race by rechecking shared server state after the socket enters the active-connection set and before authentication/subscription proceeds. OFF closes with 1012; unavailable control state closes fail-closed with 1013. The cleanup path removes the socket from the active set, cancels/awaits lease refresh where possible, and attempts shared connection-lease release.
- Source inspection confirmed the nested subscription cleanup also unsubscribes the stream and attempts ACK/provider-demand lease release. This source inspection is not a live production shutdown test.

## PR #53 verification record

See [PR #53 post-merge CI and admission-race evidence](docs/PR53_POST_MERGE_CI_AND_ADMISSION_RACE_EVIDENCE.md).

The CI run proves the configured tests and isolated local contracts passed. It does **not** prove a publicly reachable production WSS endpoint, a real approved provider feed, provider-native fencing, Firebase revocation E2E, Android lifecycle E2E, or a production multi-client soak.

## Prior completed work retained

- [PR #52](https://github.com/deszztagd377-pixel/dezzta-chart/pull/52) remains merged: configured `marketDataApiBaseUrl` is passed into `SettingsPanel`; its post-merge CI run #48199045912 completed successfully.
- [PR #51](https://github.com/deszztagd377-pixel/dezzta-chart/pull/51) remains merged: production Databento activation regression coverage and alert delivery hard-OFF Compose overrides; its exact-head CI run #48194078488 completed successfully.
- PRs #43, #44, #47, #48, #49, and #50 remain part of the preserved integration history. Previously green work is not being repeated.
- PR #41 remains OPEN / DRAFT / unmerged. Its broad change set still requires a complete independent review; it is not treated as an accepted integration.

## Acceptance boundary

- **GREEN:** PR #53 admission-race source change is merged; post-merge workflow run #48200564840 is terminal SUCCESS; all reported workflow main and cleanup steps completed successfully. The source cleanup paths were inspected.
- **YELLOW / NOT ACCEPTED:** Production WSS still requires a public hostname, valid TLS, external HTTP 101, reachable origin, approved real provider frames with verified zero-cost terms, Redis failover fencing, Firebase owner/revocation E2E, Android lifecycle E2E, multi-client/multi-replica soak, and measured quota usage.
- The persistent Redis provider claim is not a provider-native fencing token and cannot alone prove safety after Redis failover/data loss.
- No production origin host or managed domain has been verified in the project checkpoint. Local workerd/ASGI fixtures, synthetic Worker tests, synthetic benchmarks, and CI do not substitute for public WSS evidence.
- Account-wide Cloudflare/Vercel/provider billing remains **UNVERIFIED**. Code-level OFF guards are not proof of an account-wide $0 balance. No deployment, Workers Paid activation, paid service activation, billing mutation, provider activation, or APK release occurred in this work.
- Production WSS activation remains deferred until Stage 6 APK release, as required. Server Master ON/OFF and the separate seconds-timeframe ON/OFF remain distinct controls.

Stage control remains unchanged:
- Stage 1: **30/40 provisional (75%)**.
- Gate 10: **0/10 LOCKED**.
- Stages 2–6 remain gated.
- Final APK release remains Stage 6 only.

Deadline target: 24 December 2026; **15 calendar days remain** as of 9 December 2026. This remains a target, not a guarantee; external production prerequisites are not yet verified.

## Provider ownership lease release read-back — 9 December 2026

- Code and regression tests are recorded in [provider lease release read-back evidence](docs/PROVIDER_LEASE_RELEASE_READBACK_EVIDENCE.md).
- Final tested commit: `f1dd8e6ff7c40ec7d6a041844388fb196352ba5a`.
- CI run [#48212180477](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48212180477) reached terminal **SUCCESS**; all 52 steps completed.
- Backend pytest: **1,672 passed, 1 skipped, 14 warnings**.
- The release path now reads back the Redis token after an ambiguous release result and retires a stale local claim when the token is absent or belongs to another owner. The successor token is not modified.
- This change improves lease recovery but does not supply provider-native fencing or prove Redis failover safety.
- No Stage 1 point is awarded by this evidence alone. Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**.


## Redis lease regression close-out and failover design — 9 December 2026

- Stale-owner release regression expectation was aligned with the implementation on commit `58aa945b80520d842256044be93415dd61254af8`.
- Exact-head CI [#48213781631](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48213781631) reached terminal **SUCCESS**, 52/52 steps completed; backend pytest reported **1,672 passed, 1 skipped, 14 warnings**.
- Regression contract: after the Redis token is replaced, the old lease may retire only its local claim; the successor token remains unchanged and a second owner cannot acquire while that token remains present.
- New design analysis: [Provider-owner coordination across Redis failover](docs/PROVIDER_OWNER_COORDINATION_FAILOVER_DESIGN.md).
- The design compares Redis-only, Redis plus WAIT, Cloudflare Durable Object with SQLite, and strict single-provider-instance operation. It recommends evaluating a single SQLite-backed Durable Object as the next candidate because Redis documents that WAIT does not provide strong consistency across failover. This is **not yet implemented, deployed, or accepted as production readiness**.
- The existing production ingress Worker still has no Durable Object binding. The existing DO proof remains synthetic-only and is not connected to the production FastAPI/provider lifecycle.
- Documentation commit: `2660e1fb917a3c7b81082a399a947b2619b02ea5`.
- Documentation CI [#48223502214](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48223502214) reached terminal **SUCCESS**, 52/52 steps completed; backend pytest again reported **1,672 passed, 1 skipped, 14 warnings**.
- This documentation CI validates the existing workflow, not the proposed Durable Object design. No DO was created or deployed, no Worker binding was added, and no provider or billing setting was changed.

## Current branch and acceptance status

- Latest branch HEAD: `2660e1fb917a3c7b81082a399a947b2619b02ea5`.
- Latest exact-head CI: [#48223502214](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48223502214) — terminal **SUCCESS**, 52/52 steps.
- Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**. No Stage 1 point is awarded for documentation-only work.
- Production WSS remains **NOT ACCEPTED** until public hostname/TLS/origin, real approved provider frames, provider-owner coordination safe across failover, Firebase revocation E2E, Android lifecycle E2E, and measured multi-client soak/quota are verified.
- No production deployment, Workers Paid activation, paid-service activation, provider activation, Vercel deployment, billing mutation, or APK release occurred.


## Latest exact-head CI and checkpoint reconciliation — 9 December 2026

- Latest branch HEAD verified from the GitHub branch endpoint: `611931686f93dea2502eaa9b6e2c3e4e44f85ed4`.
- Exact-head workflow [#48224197520](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48224197520) reached terminal **SUCCESS**. The sole job completed **52/52 steps**, with no completed step having a non-success conclusion.
- This is a workflow result for the branch head; it does not independently prove public production WSS, provider fencing, real market-data frames, or external E2E acceptance.
- The PR associated with this branch is still **#41 OPEN / DRAFT / UNMERGED**, with 160 commits and 163 changed files. It is not to be merged solely because its branch CI is green; the broad integration diff requires a separate source-level review and explicit acceptance.
- The previous checkpoint's “Latest branch HEAD” and “Latest exact-head CI” entries referred to the preceding documentation commit and are superseded by this addendum.
- Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**. No Stage 1 point is awarded for this CI or documentation reconciliation.
- No production deployment, Cloudflare resource creation, Workers Paid activation, Vercel deployment, paid-provider activation, billing mutation, or APK release was performed. Account-wide billing remains **UNVERIFIED**.


## Production WSS heartbeat quota correction — 9 December 2026

- Source inspection of `backend/app/main.py` confirms the production provider-owner heartbeat is scheduled by `_websocket_provider_lease_heartbeat_interval_seconds(45_000)`.
- That helper caps the interval at `WEBSOCKET_PROVIDER_LEASE_HEARTBEAT_MAX_SECONDS=15.0`; `backend/tests/test_websocket_provider_lifecycle.py` explicitly asserts the 45,000 ms and 120,000 ms inputs both produce a 15-second cadence.
- Corrected the earlier provider-owner design estimate: **5,760 revalidations/day** (86,400 ÷ 15), not 1,920/day. If a future DO coordinator receives one request per heartbeat, that models 5.76% of the published 100,000 DO requests/day Free allowance, excluding all other traffic. This is a forecast only; DO is not integrated and no DO usage is being reported.
- Updated `docs/PROVIDER_OWNER_COORDINATION_FAILOVER_DESIGN.md` to state the actual source cadence and distinguish current backend behavior from a future DO request budget.
- This correction improves the quota model but does not complete provider-owner failover fencing and earns no Stage 1 acceptance point.
- Exact-head CI for the documentation correction is pending; do not mark this addendum green until its workflow reaches terminal success.
- Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**. Public hostname/TLS/origin and external HTTP 101, real approved provider frames, Redis failover-safe owner coordination, Firebase revocation E2E, Android lifecycle E2E, and multi-client soak/quota remain unaccepted.
- No Cloudflare deployment, Durable Object creation/binding, Workers Paid activation, Vercel deployment, paid provider activation, billing mutation, or APK release was performed.


## Batch 269 — Cloudflare origin-host validation hardening and exact-head acceptance — 9 December 2026

- Latest branch HEAD: `e20b5f30254927160938bd984e95a55cfb0304bb`.
- Code change: `cloudflare/production-ingress/worker.mjs` now lowercases and normalizes a single terminal DNS dot before applying private/local-host and `.workers.dev` origin restrictions. This closes the origin-validation bypass where names such as `localhost.`, `backend.local.`, `foo.localhost.`, and `worker.workers.dev.` could evade suffix checks.
- Regression coverage added for all four terminal-dot cases in `cloudflare/production-ingress/worker.node-test.mjs`.
- Exact-head CI [#48234506666](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48234506666): terminal **SUCCESS**, **52/52 steps**. The relevant completed steps include Cloudflare ingress proxy contract, local workerd runtime, isolated Python ASGI/WebSocket proof, local ASGI contract, FastAPI WebSocket POC, backend tests, backend dependency audit, container build/smoke/scan, and secret/dependency enforcement.
- This code/test change is accepted as a source-level security hardening item. It does not prove a public production WSS endpoint or award a Stage 1 acceptance point.

### Ten-point evidence register

1. **Origin host normalization — GREEN:** trailing-dot hostnames are normalized before origin restrictions.
2. **Private/local hostname rejection — GREEN:** regression cases cover `localhost.`, `backend.local.`, and `foo.localhost.`.
3. **Worker-host rejection — GREEN:** regression case covers `worker.workers.dev.`; the ingress continues to reject `.workers.dev` as an upstream origin to prevent Worker-origin loops.
4. **Cloudflare ingress contract — GREEN:** exact-head CI step 12 passed the Node contract tests.
5. **Workerd proxy transport — GREEN, synthetic origin:** existing local workerd fixture verifies HTTP 101, bidirectional text frames, upstream close propagation, and a fresh reconnect. This is not a public origin or live market-data feed.
6. **Python ASGI/WebSocket feasibility — GREEN, isolated proof only:** exact-head CI steps 25 and 28 passed the local FastAPI/ASGI WebSocket proof. It covers health, text/binary echo, concurrent sockets, close handling, and unknown-route rejection. The proof is explicitly local-only and is not wired to production backend services.
7. **Paid market-data provider guard — GREEN, source/test scope:** production Settings reject Databento credentials or live/historical activation; configuration tests cover those activation paths. No Databento provider was activated.
8. **Cloudflare deployment boundary — GREEN, fail-closed configuration:** production ingress still has `workers_dev=false`, `preview_urls=false`, no public route, and no Durable Object binding. No deployment or account mutation was performed.
9. **Quota model — YELLOW, forecast only:** Cloudflare documents Workers Free at 100,000 requests/day, 10 ms CPU per invocation, and 128 MB memory. A WebSocket handshake counts as one Worker request; messages routed through a standard Worker do not count as requests. Ten clients reconnecting every 15 seconds model 57,600 handshakes/day; every 10 seconds models 86,400/day; every 5 seconds models 172,800/day. These are stress scenarios, not observed usage. The source-level provider-owner heartbeat is capped at 15 seconds (5,760/day); it currently uses the backend Redis path, not a deployed Durable Object.
10. **Production WSS / Gate 10 — LOCKED:** no public hostname/TLS/origin, external public HTTP 101, real approved provider frames, provider-owner failover fencing, Firebase revocation E2E, Android lifecycle E2E, or measured production multi-client soak has been accepted.

### Cloudflare cost and deployment constraints

- Official Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Official Workers pricing and WebSocket request accounting: https://developers.cloudflare.com/workers/platform/pricing/
- Official `workers.dev` guidance: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- Cloudflare describes `workers.dev` as suitable for personal/hobby workloads and recommends a route or custom domain for production. The current repository has no verified custom domain or public production origin.
- SQLite-backed Durable Objects have Free-plan allowances, but no DO binding is present in production ingress and the proposed coordinator remains unimplemented. Do not treat its design quota model as deployed capacity.
- The production WSS acceptance boundary is unchanged: Stage 1 **30/40 provisional (75%)**; Gate 10 **0/10 LOCKED**. No point is awarded for this source hardening or CI alone.
- No Cloudflare deployment, Workers Paid activation, Durable Object creation/binding, Vercel deployment, paid-provider activation, billing mutation, or APK release occurred. Account-wide billing remains **UNVERIFIED**.
- PR #41 remains OPEN / DRAFT / UNMERGED; this branch is not merged to the integration base.


## Batch — Cloudflare origin IP canonicalization regression — 9 December 2026

- Source/test commit: `c354a4e8ed7375df38c97c23bb416ad5a99183ae`.
- Added seven origin-policy regression inputs covering non-decimal IPv4 spellings, link-local/CGNAT IPv4 literals, IPv6 loopback and IPv4-mapped IPv6 loopback.
- Exact-head CI [#48239787097](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48239787097) reached terminal **SUCCESS**, 52/52 steps.
- Purpose-level evidence: Cloudflare ingress contract 15/15; Wrangler contract 3/3; synthetic Worker source 43/43; local Miniflare ingress 6/6; local Durable Object runtime 28/28; backend pytest 1,672 passed, 1 skipped, 14 warnings; dedicated Redis TLS integration fixture 1 passed; backend container smoke, npm audit, pip-audit, Trivy HIGH/CRITICAL policy, and secret/dependency enforcement completed successfully.
- The seven cases lock down URL parser canonicalization; no production Worker logic changed in this batch.
- CI installed the existing backend dependency set, including the Databento SDK package; no Databento credentials or feed were activated. Production configuration still rejects Databento activation. Its dependency presence remains a separate cleanup/audit item.
- No Cloudflare deployment, DNS/Tunnel/DO resource creation, Workers Paid activation, paid provider activation, Vercel deployment, billing read/mutation, or APK release occurred. Account-wide billing remains **UNVERIFIED**.
- Production WSS remains **NOT ACCEPTED**: no verified public origin, external TLS/HTTP 101, approved real provider frames, provider failover fencing, Firebase revocation E2E, Android lifecycle E2E, or production multi-client soak.
- Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**. No Stage 1 point is awarded for this test-only change or CI success. Stages 2–6 remain gated; final APK remains Stage 6 only.
- Detailed 5-lane review, 3-option comparison, 5-mode premortem and 12-point evidence register: [Work Cycle — Cloudflare origin IP canonicalization coverage](docs/WORK_CYCLE_2026-12-09_ORIGIN_IP_CANONICALIZATION.md).
- Deadline target: 24 December 2026; 15 calendar days remain as of 9 December. This is a target, not a guarantee.


## Production provider ZERO COST source-path audit — 9 December 2026

- Source audit report: [Production market-data provider zero-cost gap and execution plan](docs/WORK_CYCLE_2026-12-09_PROVIDER_ZERO_COST_SOURCE_GAP.md).
- Inspected branch head before this audit: `48e78fa1e8b1295da1268464e57a7c11002f017f`.
- Verified source wiring: `ProviderManager` exposes a provider-neutral `LiveSource` protocol, but `backend/app/main.py` only creates default `DatabentoLiveSource` and `DatabentoHistoricalSource` factories.
- `backend/app/config.py` sets `provider_configured` from the Databento API key and rejects Databento credentials/live/historical activation in production under ZERO MONEY policy. No alternate production provider factory was found in the inspected wiring.
- Result: the current production backend has no approved live market-data source to start. A valid local WSS handshake or ASGI echo is not evidence of real market-data frames.
- The existing Server Master and second-timeframe controls remain distinct. The seconds preference is UI-level; backend activation still requires the explicit server-side flag plus a non-empty allowlist, both OFF/empty by default.
- No source adapter was added because no alternative source has passed asset coverage, official data-use rights, end-user display/redistribution conditions, and permanent zero-cost checks. Do not weaken the Databento production guard.
- Official Cloudflare Worker/DO quota links and CME data licensing portal evidence are recorded in the report. Quota calculations are forecasts, not account usage.
- No deployment, paid service activation, Workers Paid activation, billing mutation, provider activation, or APK release occurred. Account-wide billing remains **UNVERIFIED**.
- Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**. This audit awards no stage point. Public origin/TLS/HTTP 101, approved real provider frames, provider-owner failover fencing, Firebase revocation E2E, Android lifecycle E2E, and measured multi-client soak remain unaccepted.
- Documentation-only source-gap audit is not production readiness. Keep Server Master OFF and seconds timeframe OFF until the complete acceptance evidence exists.
- Target date remains 24 December 2026; 15 calendar days remained at the time of this audit. This is a target, not a guaranteed outcome.


## Provider runtime isolation recovery — 9 December 2026

- Latest branch HEAD before this status update: `d53b83fb87fc4343e2de968d4f56d6b143f0dc89`; evidence report: [Provider runtime isolation and CI recovery](docs/WORK_CYCLE_2026-12-09_PROVIDER_RUNTIME_ISOLATION_RECOVERY.md).
- The earlier run [#48248025081](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48248025081) failed at backend test collection because the SDK-dependent contract test imported the Databento package after it had been removed from runtime requirements.
- The follow-up commit `d53b83f...` replaced that test with offline adapter import/construction checks. Exact-head run [#48248958340](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48248958340) is terminal **SUCCESS**, 52/52 steps; backend pytest **1,672 passed, 1 skipped, 14 warnings**; frontend **373 passed across 36 files**; container smoke, dependency and secret enforcement completed.
- Runtime `backend/requirements.txt` no longer includes the Databento SDK. Default app construction does not auto-wire Databento live/historical sources from credentials or enable flags. Legacy adapter, normalization and configuration source remains; it is not accurate to say all Databento code has been deleted.
- This is **GREEN** for the source-level provider-isolation objective and exact-head CI. It is not production WSS acceptance and earns no Stage 1 point.
- Public WSS/TLS/HTTP 101, an approved real-time feed with verified permanent zero-cost terms and display/redistribution rights, failover-safe provider ownership, Firebase revocation E2E, Android lifecycle E2E, multi-client soak and measured quota remain **YELLOW / NOT VERIFIED**.
- No provider activation, Cloudflare/Vercel deployment, Workers Paid activation, billing mutation, PR merge or APK release occurred. Account-wide billing remains **UNVERIFIED**.
- Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**. Preserve this boundary; do not award points based on CI alone.
