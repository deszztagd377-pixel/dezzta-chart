# MPOFAE — Provider / Venue / 25-Indicator Coverage Matrix

Review date: 2 January 2027. This is a technical source map, not a claim that an indicator is active or a provider has redistribution approval. Complementary Multi-Provider Coverage is mandatory: venue books stay separate; cross-provider correlation never merges queues.

## Fixed provider scope

| Provider | Market / venue scope | Data contract | Limitation / gate |
|---|---|---|---|
| Binance | Spot in current native Worker path; perpetual requires a separate adapter | L2 depth snapshots/updates; executed aggregate trades | Spot side can be derived from buyer-maker flag. Spot has no liquidation stream. |
| Lighter | Venue markets; crypto and cross-asset perpetuals where catalogue confirms | L2 snapshot/delta; trades; trade type can identify liquidation/deleverage | Perpetual is not underlying FX/metal spot. Market ID and market kind must come from live catalogue. |
| Strike Finance | Strike venue perpetual contracts only; exact symbols and contract metadata require live catalogue validation | Public L3 individual visible orders, opaque public order IDs, FIFO, per-symbol sequence, open/cancel/partial/full-fill, liquidation-tagged fills | Official L3 docs state public access with no API wallet/JWT/session logon; no closed-beta requirement appears in current L3 docs. Current ToS §13 broadly restricts copying/distribution of Platform content/IP without prior written consent, but does not expressly classify raw factual market events or derived analytics. Do not treat public access as an explicit raw-feed redistribution licence; distinguish internal ingestion/derived analytics from rebroadcasting raw L3. Legal scope requires a narrow interpretation/confirmation, not a blanket closed-beta block. |
| BiQuote | Public catalogue includes FX, XAUUSD/XAGUSD and index symbols such as US500; production D1 catalogue/mappings currently pending | Indicative L1 bid/ask, spread, provider timestamp/reference price | Cloudflare Worker catalog/ticket/SignalR quote-hub path exists. Current APK panel passes `assetClass=fx` only; D1 can store additional asset classes but no BiQuote XAUUSD/US500 mappings or entitlements are bootstrapped. Production gate: source approval false (`upstream_rights_unverified`), terms verified true for in-product display, zero-cost verified true. XAUUSD/US500 last quotes stale/market-closed on 2 Jan 2027, not live. Not MBO/L3, executed trade prints or depth. |
| Alcor Exchange | Telos, WAX and XPR DEX spot order-book venues | Individual order snapshots; order lifecycle/trade events; per-market sequence; chain-specific venue identity | Adapter/session now supports `alcor:<chain>`. Diagnostic resolves symbol from live catalogue; 8 WAX MBO events observed. `order_truncated` has no order ID and is a venue event, not MBO mutation. Redistribution rights remain BLOCKED — RIGHTS VERIFICATION. |
| Hibachi | Production V1 market inventory; crypto and FX-like perpetual symbols where catalogue confirms | L2 orderbook; executed trades; quotes/klines topics | V1 production; V2 staging-only. V1 book has no sequence; documented trade event has no trade ID/sequence. Rights unverified. |

Cross-asset rule: Lighter/Hibachi FX-like perpetuals are not OTC FX spot. BiQuote lists XAUUSD and index symbols, but the current APK panel is FX-only and production D1 has no BiQuote mappings/entitlements for metals or indices. Source approval is false pending upstream rights verification. XAUUSD's last quote was stale/market-closed; catalogue presence is not a live feed. BiQuote is indicative L1 only, not executed volume/depth/MBO; raw-feed redistribution is prohibited by its current ToU. Alcor's Telos/WAX/XPR books remain venue-isolated. This roster has no global consolidated FX MBO.

## GLPE engine implementation checkpoint — 1 January 2027

Status: **YELLOW — engine foundation implemented; not production-complete.** This is an implementation checkpoint, not a new project stage.

- Code: `src/glpe/glpeEngine.ts`, `src/glpe/useGlpeAnalysis.ts`, and `src/glpe/glpeEngine.test.ts` (15 tests).
- Modes: `GLOBAL_MODE`, `INDONESIA_MODE`, `PRECISION_MODE_ENTRY_FOR_INDONESIA`.
- Components: A Global Market Intelligence; B Global Signal Confirmation; C Local/Instrument Confirmation; D Spread/Market Normalization; E Market/Venue Quality; F Precision Entry Analysis.
- Outputs: BUY BIAS / SELL BIAS / WAIT, source evidence, source quality, invalidators, conflicts, venue-attributed spreads and heuristic confidence. Confidence is not a probability and is not a trade guarantee.
- Inputs: MPOFAE provider snapshots for Lighter, Strike, Alcor and Hibachi; Binance Spot trades plus L1 bookTicker; BiQuote indicative bid/ask quotes for authorized FX-pair targets.
- Binance trade IDs are deduplicated and the expected symbol is checked against the canonical instrument mapping. BiQuote contributes indicative spread/reference data only; it is not treated as executed volume or MBO.
- Stale trade/quote observations are excluded; crossed books invalidate spread/imbalance use. Each provider/venue remains an independent source. Cross-provider correlation does not merge order books.
- The freshness hook re-evaluates while feeds are idle so a stopped stream can become stale without requiring another event.

### Live diagnostic evidence

Exact upstream read-only diagnostic: [workflow #53164301632](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53164301632), commit `f88d00a`. Lighter: 543 events; Strike: 2,321 MBO events; Alcor: 18 MBO events; Hibachi: 60 events; zero parse errors. Sequence was available for Lighter, Strike and Alcor, but unavailable for Hibachi. The diagnostic used no authentication, made no database writes and did not activate provider feeds. This is upstream evidence only, not Worker-to-Android proof.

### Remaining GLPE limitations

- The 25 indicators below remain individually NOT IMPLEMENTED unless a row is explicitly updated with its own implementation and verification evidence. A GLPE directional-bias engine does not mean all 25 indicators are implemented.
- Full provider-specific L2/MBO book reconstruction after incremental deltas is incomplete. The current engine refuses stale snapshot-only books after a mutation instead of reusing them.
- Indodax, FLOQ and Pluang adapters are not yet implemented. Binance Spot is the only current Indonesia-listed source with an existing adapter.
- GLPE UI mode selector and chart integration are not complete.
- No authenticated same-event proof from Worker/Durable Object to Android, and no physical-device E2E, is claimed.
- Production Worker configuration still has `*_PROVIDER_TERMS_VERIFIED=false` for Lighter, Strike, Alcor and Hibachi. Public WSS access does not grant raw-feed redistribution rights; provider rights/zero-cost gates remain separate.

## 25 indicators

| # | Indicator | Required inputs | Provider / venue mapping | Algorithm outline | Limitations, validation and status |
|---:|---|---|---|---|---|
| 1 | Cancelled Order Institutional Filter | L3 add/modify/cancel/fill, age, size, distance | Strike L3; Alcor Telos L3 | Score cancel/add ratio, order lifetime, queue position and proximity to trades | Order ID does not identify an institution; cancel is not proof of spoofing. NOT IMPLEMENTED. |
| 2 | Fake Order Institutional Filter | L3 lifecycle and trade/queue response | Strike; Alcor | Compare displayed size with persistence, fills, cancels and price response | Heuristic only; never assert intent or identity. NOT IMPLEMENTED. |
| 3 | Footprint Bid/Ask + Delta | Executed price, quantity, timestamp, aggressor side | Binance Spot; Lighter; Hibachi V1; Alcor trades when side code is valid | Aggregate executed quantity by price and side per candle | biquote excluded; Strike fill semantics need validation. NOT IMPLEMENTED. |
| 4 | Cumulative Volume Delta | Trade prints and aggressor side | Binance Spot; Lighter; Hibachi V1; Alcor trades | Running buy-aggressor quantity minus sell-aggressor quantity | Unknown side remains unknown; deduplicate prints. NOT IMPLEMENTED. |
| 5 | Volume Profile | Executed price and quantity | Binance Spot; Lighter; Hibachi V1; Alcor | Sum executed quantity per price bucket | Quote/tick volume is not executed volume. NOT IMPLEMENTED. |
| 6 | Movable-Range Volume Profile | Trade prints plus selected time/price range | Binance Spot; Lighter; Hibachi V1; Alcor | Recompute price-bucket volume over selected visible range | Requires deterministic boundaries and replayable history. NOT IMPLEMENTED. |
| 7 | Order Book Liquidity Heatmap | L2 snapshot/deltas; L3 may be aggregated within one venue | Binance Spot; Lighter; Hibachi V1; Strike; Alcor | Maintain per-venue depth over time and render persistence/intensity | Never merge books. Hibachi V1 lacks sequence; reconnect requires fresh snapshot and integrity warning. NOT IMPLEMENTED. |
| 8 | Order Book Imbalance | Synchronized bid/ask depth | Binance Spot; Lighter; Hibachi V1; Strike; Alcor | Compare bid depth vs ask depth across configurable bands | Stale/sequence-invalid books unavailable. biquote L1 is not depth. NOT IMPLEMENTED. |
| 9 | Absorption Detection | Aggressive trades plus same-venue book replenishment/price response | Binance Spot; Lighter; Hibachi V1; Strike; Alcor | Detect high aggressive volume with limited price progress and opposing liquidity replenishment | Same-venue synchronization required. NOT IMPLEMENTED. |
| 10 | Liquidation Maps | Explicit liquidation/deleverage events, price, quantity, timestamp | Lighter where trade type explicitly marks liquidation/deleverage | Bucket actual liquidation events by price/time | Binance Spot has none. Estimates must be labelled estimates. YELLOW — source field identified; no live event test. |
| 11 | MBO Data | Individual order IDs, side, price, quantity, lifecycle/sequence | Strike L3; Alcor Telos L3 | Maintain order-level state and reconstruct lifecycle | Venue-specific. Parser tests only; no live WSS or production integration. YELLOW — parser-level. |
| 12 | TRADERMAP PRO | Owner-approved feature definition and data contract | Unassigned | Algorithm cannot be defined before product spec | BLOCKED — SPECIFICATION REQUIRED. |
| 13 | Fake Order Book Heatmaps Filter | Time-series L2/L3 depth, order age, cancels, trade response | Strike; Alcor; lower-resolution heuristics on Binance/Lighter/Hibachi | Detect short-lived walls, pull/replace behavior and low execution follow-through | L2 cannot identify individual orders; heuristic only. NOT IMPLEMENTED. |
| 14 | Stacked Imbalance | Footprint volume at adjacent price levels | Binance Spot; Lighter; Hibachi V1; Alcor if side valid | Find consecutive levels where one aggressor side exceeds threshold | Requires trade prints and side normalization. NOT IMPLEMENTED. |
| 15 | Exhaustion Detection | Trades, price progress and local book response | Binance Spot; Lighter; Hibachi V1; Alcor | Detect declining aggressive volume/price progress near extremes | Low-volume candle alone is not exhaustion. NOT IMPLEMENTED. |
| 16 | Liquidity Walls | L2/L3 depth, price, persistence | Binance Spot; Lighter; Hibachi V1; Strike; Alcor | Detect unusually large depth vs local baseline and measure persistence/consumption | Wall size does not identify institution; filter stale/expired levels. NOT IMPLEMENTED. |
| 17 | Pulling & Stacking | Incremental L2 or L3 lifecycle with sequence integrity | Binance Spot; Lighter; Strike; Alcor; Hibachi V1 with reduced integrity | Measure net additions/removals by side and price over time | Lighter begin_nonce; Strike/Alcor sequence recovery; Hibachi V1 cannot detect sequence gaps. NOT IMPLEMENTED. |
| 18 | Large Trade / Whale Activity | Executed size, price, timestamp, aggressor side | Binance Spot; Lighter; Hibachi V1; Alcor | Compare trade size with rolling venue distribution | Large trade does not identify whale/institution. NOT IMPLEMENTED. |
| 19 | Aggressive Buy/Sell Flow | Executed prints with documented taker side | Binance Spot; Lighter; Hibachi V1; Alcor side code | Sum aggressive buy/sell quantity and rate over rolling windows | Strike maker-side events cannot be guessed as taker side. NOT IMPLEMENTED. |
| 20 | Trapped Traders Detection | Trade flow, price excursion, failed continuation, sweep context | Binance Spot; Lighter; Hibachi V1; Alcor | Infer aggressive positioning followed by failed continuation and reversal | Inference, not exchange fact; confidence/window required. NOT IMPLEMENTED. |
| 21 | Delta Divergence | Price series and synchronized CVD/delta | Binance Spot; Lighter; Hibachi V1; Alcor | Compare price swing direction/magnitude with delta swing | Requires complete trade history/session boundaries. NOT IMPLEMENTED. |
| 22 | Absorption Strength | Aggressive volume, same-venue depth replenishment, price response | Binance Spot; Lighter; Hibachi V1; Strike; Alcor | Quantify absorbed volume vs price displacement/replenishment | Same-venue synchronization; lower confidence without sequence. NOT IMPLEMENTED. |
| 23 | Liquidity Sweep Detection | Trades crossing levels plus depth depletion/recovery | Binance Spot; Lighter; Hibachi V1; Strike; Alcor | Detect rapid consumption across levels then reclaim/rejection | Sequence integrity and venue-specific book state required. NOT IMPLEMENTED. |
| 24 | Order Flow Momentum | Aggressor flow, delta acceleration, price response | Binance Spot; Lighter; Hibachi V1; Alcor | Rolling net aggressive volume, acceleration and price response | Normalize per instrument/venue; missing side means unavailable. NOT IMPLEMENTED. |
| 25 | Multi-Provider Confirmation | Canonical mapping, source identity, timestamps, quality, comparable scope | All six providers only where market scope is comparable | Correlate observations while retaining provider/venue identity | Spot != perpetual; no cross-venue book merge. biquote L1 only. NOT IMPLEMENTED. |

## Mandatory validation gates

1. Parser/unit tests are not WSS handshake/event proof. Each provider still needs live handshake, subscription acknowledgement, actual market event, snapshot, sequence/gap handling, reconnect/resnapshot and stale-feed tests.
2. Cost, public endpoint access, and redistribution are separate questions. Strike's current L3 documentation describes public unauthenticated market-data access and does not state a closed-beta restriction. Its current Terms of Service (October 2026), §13, restrict copying/distribution of Platform content and IP without prior written consent but do not specifically explain treatment of raw market-data facts or derived third-party analytics. Do not infer either blanket permission or blanket prohibition for every data use. DEZZTA's intended analytical/derived outputs must be distinguished from rebroadcasting or reselling Strike's raw L3 stream. Zero-cost and production runtime gates remain independently required.
3. Missing inputs produce UNAVAILABLE, never fabricated values.
4. Existing CI/production WSS smoke does not prove new-provider WSS events, MPOFAE Worker/Durable Object integration or Android event delivery.


## Rights / terms register

| Provider | Official terms / evidence | Current rights gate |
|---|---|---|
| Lighter | https://lighter.xyz/terms and https://docs.lighter.xyz/api/websocket | Public market-data access does not itself prove third-party redistribution rights. BLOCKED — RIGHTS VERIFICATION. |
| Strike Finance | https://www.strikefinance.org/terms (last updated October 2026); https://docs.strikefinance.org/api/l3/websocket; https://docs.strikefinance.org/api/l3 | Public REST/WSS L3 market-data endpoints are documented as unauthenticated; current L3 documentation does not state a closed-beta prerequisite. Strike remains an approved technical integration target for DEZZTA's read-only market-data ingestion, internal processing and derived analytics; do not require trading credentials or stop technical work on the stale closed-beta rationale. ToS §13 broadly restricts copying/distribution of Platform content and IP without prior written consent but does not specifically classify raw factual market events versus derived analytics. Do not claim blanket raw-feed rebroadcast/resale rights; keep that activity distinct from API access and internal/derived analytics. |
| Alcor Exchange | https://docs.alcor.exchange/api/order-book | Public read-only API documentation does not establish app redistribution rights. BLOCKED — RIGHTS VERIFICATION. |
| Hibachi | https://hibachi.xyz/terms and https://hibachi-docs.redocly.app/wsapi/market | Public V1 market WebSocket access does not itself prove third-party redistribution rights. BLOCKED — RIGHTS VERIFICATION. |
| biquote | Existing provider source inventory and attribution requirements | L1 only; retain attribution and the approved direct-to-client display topology. No trade prints or MBO. |
| Binance | https://www.binance.com/en/terms | Public market-data endpoints are not a blanket grant of redistribution rights; keep the existing product/data-use review. |



## 2 Jan 2027 — exact target-branch evidence (code head 3490152)

### Read-only upstream WSS diagnostic

[Run #53235624979](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53235624979) completed SUCCESS in an 18-second window. All four provider subscriptions produced actual events; parser errors = 0; no authentication, D1 writes, or provider-feed activation.

| Provider | Actual upstream events | Evidence / limits |
|---|---:|---|
| Lighter | 877 | 1 book snapshot, 347 depth deltas, 529 trades. |
| Strike Finance L3 | 3,986 | MBO order events. Separate REST L3 snapshot below. |
| Alcor Exchange | 20 | MBO events; REST snapshot sequence 2,739,853 with 5 individual orders. |
| Hibachi | 59 | 1 book snapshot, 56 depth deltas, 2 trades; sequence/timestamp not invented where absent. |

### Strike public REST evidence — no trading credentials

Direct live reads on 2 Jan 2027:

- **L2 depth:** `GET https://api.strikefinance.org/price/v2/depth?symbol=BTC-USD&limit=1000`. Returned `lastUpdateId`, exchange/publication timestamps, 53 bid levels and 55 ask levels. This proves public REST snapshot access only.
- **L3/MBO:** `GET https://api.strikefinance.org/v2/l3/snapshot?symbol=BTC-USD`. Returned 119 individual orders across 53 bid and 55 ask levels; sampled IDs all matched the documented 22-character base64url form. The L3 payload is order-by-order, not an L2 aggregate.
- **Trades:** `GET https://api.strikefinance.org/price/v2/trades?symbol=BTC-USD&limit=5`. Returned five actual prints with exchange trade ID, per-market `seq`, price, quantity, `isBuyerMaker`, and `order_type`.
- Provider-maintained schemas: [Strike market data](https://github.com/strike-finance/strike-finance-skills/tree/main/skills/strike-market-data), [Strike order book/L3](https://github.com/strike-finance/strike-finance-skills/tree/main/skills/strike-orderbook), [Strike trades](https://github.com/strike-finance/strike-finance-skills/tree/main/skills/strike-trades). These contracts state public endpoints do not require trading authentication.

### Strike L2/L3 session integration constraint

Do not merge the L2 and L3 feeds into one book. Strike L3 uses a per-symbol consecutive sequence; Strike L2 depth diffs chain through `pu == lastUpdateId`/previous update ID; trades use per-market `seq` (+1 per trade) and REST `fromSeq` gap refill. The current `ProviderSequenceGuard` has one mode per provider session, and `MpoFaeMarketDataStore.sourceKey` currently keys by provider + venue + market type only. A dual-feed implementation therefore needs per-stream sequence guards and explicit book-stream/granularity identity so L2 snapshots cannot overwrite L3 snapshots. The L2/trade parser present on the divergent PR branch is not yet wired into the target branch's session; do not call it integrated.

### Parser/session hardening and exact CI

- Code commit: [34901527](https://github.com/deszztagd377-pixel/dezzta-chart/commit/34901527b7874713570754a27030cbafa585a0de).
- Automated Tests [#53235624980](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53235624980): SUCCESS. Strike L3 parser tests and MPOFAE session regression preserve uint64 values above `Number.MAX_SAFE_INTEGER`; parser validates order IDs and lifecycle quantities.
- The Strike L3 session now parses raw REST response text before numeric coercion and sends a non-secret User-Agent. Other provider parsing paths are unchanged.

### Production Worker deployment (not provider-feed activation)

[Deployment and post-deploy verification #53235624995](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/53235624995): SUCCESS. D1 migration ledger 17/17; no pending migrations; public Binance catalogue 1,389 fresh and duplicate-free; Global WebSocket OFF; OHLCV OFF. HTTP health 200, Capacitor CORS preflight 204, public catalogue readback 200, public WSS health/readiness 200. Authenticated live probe was not attempted without owner-authorized smoke inputs; spot account feed expected ON=false and route failed closed with 503; cTrader returned 410 retired. This does not prove provider WSS through Worker/DO into Android.


## Machine-readable capability registry — 2 January 2027

- Runtime registry: `src/glpe/glpeIndicatorCapabilities.ts`.
- Tests: `src/glpe/glpeIndicatorCapabilities.test.ts`.
- Hook integration: `src/glpe/useGlpeAnalysis.ts` exposes all 25 rows with an explicit `assetClass`, `availableProviders`, and `hasNativeInputs` view for the selected target asset class. Unsupported indicators remain visible with an empty provider list.
- The registry records the fixed 25 indicator identities, required inputs, provider/source mapping, calculation status and limitations. `nativeProviders` describes source-input capability only; `calculationStatus` describes whether the indicator algorithm itself is implemented/verified. These are deliberately separate.
- The current capability registry maps BiQuote indicative L1 only to FX pairs, matching the backend authorization contract (`asset_class=fx`, `instrument_type=fx_pair`). Precious metals (including XAUUSD) and index CFDs currently have no verified provider mapping in this registry. BiQuote does not provide executed trades, traded volume, MBO or depth, and one provider alone is not independent multi-provider confirmation.
- Crypto mappings are limited to the actual source contracts: Binance/Lighter/Hibachi/Alcor trades where side semantics qualify; Binance/Lighter/Hibachi/Strike/Alcor book inputs where their depth contracts qualify; Strike/Alcor L3 order lifecycle; Lighter explicit liquidation/deleverage flags.
- The registry is not proof of live production availability, redistribution rights, Worker-to-Android delivery, or completion of any indicator algorithm. All 25 indicator calculations remain individually gated; TRADERMAP PRO remains unavailable pending an owner-approved feature definition.


### Asset-class completeness correction — 2 January 2027

The asset-class lookup returns all 25 fixed indicators for Crypto, FX, precious metals and index CFD. It no longer filters unsupported indicators out of the result. Each returned row carries `assetClass`, `availableProviders`, and `hasNativeInputs`; these describe source inputs only. The separate `calculationStatus` still determines whether the indicator algorithm is implemented/verified. This prevents an unsupported indicator from disappearing and prevents a source mapping from being mistaken for an implemented calculation. Exact-head CI for code commit `37c64ae` is pending at checkpoint; see `STATUS.md`.

### BIQUOTE FX scope correction — 2 January 2027

The server-side `list_authorized_biquote_instruments()` and `resolve_biquote_quote_access()` implementation in `backend/app/providers/biquote_quote_access.py` restricts BIQUOTE quote access to active canonical instruments whose `asset_class` is `fx` and `instrument_type` is `fx_pair`. The authorized catalog returns the registry venue (for example `fx`). Accordingly, the GLPE capability registry now maps BIQUOTE only to FX, and not to precious metals, XAUUSD, energy, indices or equities. No substitute provider has been added. XAUUSD and index-CFD coverage remain unavailable until a fixed-roster provider has a validated catalog/mapping and live quote contract for those exact instrument classes.

### BIQUOTE → GLPE app integration — 2 January 2027

BIQUOTE panel selection and authenticated quote events are now passed into the Pair Detail GLPE target. The hook subscribes using the BIQUOTE canonical instrument ID (not the nullable Spot instrument ID), and accepts the quote only when canonical ID and registry venue both match. Indicative bid/ask is shown as normalized spread evidence only; it does not count as executed trades, depth, directional vote or independent source. Exact-head CI is recorded in `STATUS.md` and remains subject to the latest run results.


## BiQuote production gate — 2 Jan 2027

- Cloudflare Worker exposes authenticated catalogue, ticket and SignalR quote-hub paths. The current APK is configured to use the public WSS ingress; unauthenticated catalogue requests are rejected with 401.
- Production settings are `BIQUOTE_SOURCE_APPROVED=false`, `BIQUOTE_SOURCE_APPROVAL_REASON=upstream_rights_unverified`, `BIQUOTE_PROVIDER_TERMS_VERIFIED=true`, `BIQUOTE_ZERO_COST_BILLING_VERIFIED=true`. All three gates must pass before any BiQuote data can be exposed or streamed.
- Production D1 catalogue state is `pending/catalogue_not_bootstrapped`, item_count 0. Current UI panel is FX-only. XAUUSD/US500 catalogue entries are not live quotes; last observations were stale/market-closed.
- The legacy Python registry still restricts BiQuote to FX pairs, but the active Android route is the Cloudflare Worker/D1 path. Extend the active UI and bootstrap canonical D1 mappings/entitlements before claiming metals or indices support.
