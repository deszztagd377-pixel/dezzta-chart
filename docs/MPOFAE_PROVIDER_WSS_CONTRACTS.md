# MPOFAE Provider WSS Contracts

Review date: 2027-01-02

This document records the current protocol contracts used by the DEZZTA CHART provider adapters. The Worker-side ticketed proxy and per-user control channel are implemented in the branch, but production WSS events and Android E2E remain unverified.

## Evidence levels

| Provider | Adapter/parser | REST/schema evidence | Upstream WSS evidence | Worker/production state | Rights / limitation |
|---|---|---|---|---|---|
| Binance | Existing implementation | Public Spot catalogue readback: 1,389 instruments | Existing public smoke path; authenticated same-event APK E2E not attempted | Four Workers deployed; public health/readiness pass; Spot WSS route fails closed while global server gate is OFF | Production approval flags ready; raw live event → APK proof remains outstanding |
| BiQuote | Existing SignalR implementation | Public symbol/quote API and current Terms reviewed | SignalR contract documented; Cloudflare BiquoteQuoteHub integrated | Worker catalogue/ticket/SignalR routes deployed; D1 catalogue pending (0 mappings); APK panel FX-only; source approval gate false | In-product quote display/storage permitted by current ToU; raw-feed redistribution/bulk download prohibited; upstream source terms may apply |
| Lighter | Implemented; unit-tested | Public market catalog/snapshot contracts | Diagnostic #53257530257: 464 real events, zero parse errors; book sequence available, trade sequence absent in observed events | Adapter/session code deployed; provider catalogue remains fail-closed | BLOCKED — RIGHTS VERIFICATION |
| Strike Finance | Implemented; unit-tested | Public L3 snapshot verified | Diagnostic #53257530257: 756 real MBO events, zero parse errors | Adapter/session code deployed; provider catalogue remains fail-closed | BLOCKED — RIGHTS VERIFICATION |
| Alcor Exchange | Chain-scoped Telos/WAX/XPR adapter; unit-tested | Live market catalogue and chain-specific MBO snapshot verified | Diagnostic #53257530257: 8 real WAX MBO events, zero parse errors | Adapter/session code deployed; provider catalogue remains fail-closed | BLOCKED — RIGHTS VERIFICATION |
| Hibachi | Implemented; unit-tested | Public V1 market inventory/snapshot contract | Diagnostic #53257530257: 58 events, zero parse errors; no sequence field; connection closed with 1006 after events | Adapter/session code deployed; provider catalogue remains fail-closed | UNVERIFIED — RIGHTS / SEQUENCE LIMITATIONS |

Public access is not equivalent to redistribution permission. Lighter, Strike, Alcor and Hibachi remain fail-closed in the production catalogue until the intended in-app use and any redistribution rights are verified. BiQuote's current ToU permits in-product display/storage within its limits, but forbids raw-feed redistribution and preserves upstream-source restrictions.

## BiQuote

- Public REST base: `https://biquote.io/api`; SignalR tick hub: `/hubs/tick`. Current API documentation describes no signup/API key requirement, 15,000 REST requests/minute/IP and SignalR streaming without the REST request meter.
- Data contract: indicative L1 bid/ask, spread, provider timestamp and reference price. It is not MBO/L3, market depth or executed trade prints. FX/CFD `volume` is not traded volume; do not use it for footprint, CVD or aggressor-flow calculations.
- Current Terms of Use permit displaying and storing quotes/OHLC inside a product, including commercial products, but prohibit raw-feed redistribution, bulk download and repackaging as a competing data service. Attribution is appreciated. Third-party source terms can impose additional limits.
- The active Cloudflare Worker path exposes authenticated catalogue, ticket and SignalR quote-hub routes. The current APK panel passes `assetClass=fx` only; production D1 catalogue remains pending with zero mappings. The D1 instruments table is extensible to additional asset classes, but XAUUSD/US500 canonical mappings and UI coverage are not bootstrapped. The separate legacy Python registry remains FX-only and is not the active APK route.
- Production gate values: `BIQUOTE_SOURCE_APPROVED=false` (`upstream_rights_unverified`), `BIQUOTE_PROVIDER_TERMS_VERIFIED=true` for in-product display only, and `BIQUOTE_ZERO_COST_BILLING_VERIFIED=true` for current public API terms. All three must pass before any feed activation.
- The public catalogue lists XAUUSD and US500, but on 2 Jan 2027 their `allowStale=true` responses were marked `marketState=closed` and stale, with last observations from 31 Dec 2026. `allowStale=false` returned no fresh quote. Do not treat those last prices as live. XAUUSD is OTC/Commodity and the observed source was `arwenprime.com`; upstream source rights, D1 mappings/entitlements and non-FX UI coverage remain unresolved.
- Official references: https://api.biquote.io/docs/ and https://api.biquote.io/terms.html.

## Lighter

- Public market-data WebSocket: `wss://mainnet.zklighter.elliot.ai/stream`.
- Subscribe to `order_book/{market_id}` and `trade/{market_id}` on the same socket.
- Resolve `market_id` from the provider's current market catalog. Do not infer it from a symbol. The verified BTC perpetual catalog entry used by the current adapter test is market ID `1`; market IDs can change and must be refreshed from the catalog.
- The order-book snapshot seeds the local book. Incremental updates require `begin_nonce` continuity against the last accepted `nonce`. A mismatch means discard the local book and resynchronize.
- `is_maker_ask` is used to derive taker aggressor side only when the provider supplies it. Missing side must remain unknown.
- The feed represents the Lighter venue and the selected Lighter market type. A perpetual contract is not the underlying spot or OTC FX market.
- Official reference: https://docs.lighter.xyz/developers/reference/websocket

## Strike Finance

- Public L3 snapshot: `GET https://api.strikefinance.org/v2/l3/snapshot?symbol={symbol}`.
- Public L3 WebSocket: `wss://api.strikefinance.org/ws/l3`.
- Subscribe with the documented channel form, for example `btc-usd@l3`.
- The REST snapshot supplies the initial order book. Apply buffered WSS updates only after the snapshot sequence is known.
- Sequence must advance by exactly one. A gap, duplicate, out-of-order update, or `clear` invalidates the local book and requires a fresh snapshot.
- Documented order actions are `open`, `cancel`, `partial_fill`, `full_fill`, and `clear`. There is no standalone `modify` action in the current contract; a replacement must be represented by the provider's actual cancel/open lifecycle.
- L3 order IDs identify venue orders, not institutions. A cancellation is not proof of spoofing.
- Published provider limits include 10 REST requests/second per IP, 10 concurrent L3 WebSocket connections per IP, and up to 10 subscriptions per connection. The eventual backend must multiplex subscriptions and enforce conservative connection limits.
- Official reference: https://github.com/strike-finance/strike-finance-skills/blob/main/skills/strike-orderbook/SKILL.md

## Alcor Exchange

- Supported order-book chain venues: Telos, WAX and XPR. Preserve the venue as `alcor:<chain>`; do not merge books across chains.
- Chain-scoped REST base: `https://api.alcor.exchange/{chain}/book`; market catalogue: `GET /markets`; order-book snapshot: `GET /markets/{market_id}/book`.
- Chain-scoped market WebSocket: `wss://api.alcor.exchange/{chain}/book/ws`. Subscribe to `market:{market_id}`; wait for subscription acknowledgement and snapshot before applying incremental events.
- Resolve market ID and symbol from the live chain catalogue. The symbol is `base.symbol-quote.symbol`; never infer it from a hardcoded market ID. The 2 Jan live catalogue disproved the old diagnostic mapping: Telos market ID 2 is BNB-USDC, not TLOS-USDT. The current diagnostic selected WAX market ID 7, POL-USDT.
- Snapshot and events contain individual order information. Preserve order IDs, side, price, remaining quantity, expiry, block and per-market sequence.
- The event sequence is per market and must be contiguous. A `resync` notification indicates a chain reorganization; invalidate the local book and fetch a new snapshot.
- `order_truncated` carries owner/side/price/filled quantity/returned remainder but no order ID. It is a venue event, not an individual resting-order mutation. The parser must not invent an order ID. Trade, order-open, order-cancel and order-reduced events require the provider order ID.
- Expired orders must not be treated as executable resting liquidity.
- The API is public/read-only and does not require an API key, but the documentation only describes IP-based rate limiting/HTTP 429 and does not grant raw-data redistribution rights or guarantee permanent zero cost. Rights status remains `BLOCKED — RIGHTS VERIFICATION`.
- Official references: https://docs.alcor.exchange/api/order-book and https://docs.alcor.exchange/developers-api/order-book/tables-and-events.

## Hibachi

- Production V1 market WebSocket: `wss://data-api.hibachi.xyz/ws/market`.
- V1 supports `orderbook` and `trades` subscriptions. The order book sends a `Snapshot` followed by `Update` messages.
- Apply each update's price range semantics exactly. A null side clears that side; zero quantity removes a level; levels outside the update range are removed.
- V1 does not supply an order-book sequence number. The adapter therefore reports sequence integrity as unavailable. On reconnect, require a new snapshot; do not invent sequence continuity.
- Trade timestamps are provider seconds and are normalized to milliseconds. Aggressor side is derived only from the provider's `takerSide` field.
- V2 remains staging-only in this integration; do not switch production traffic to V2 without separate verification.
- Official reference: https://docs.hibachi.xyz/

## Indicator input boundaries

- MBO/L3: Strike Finance and Alcor Exchange only, each with its own venue identity and sequence domain. Alcor venue identity includes the chain (Telos/WAX/XPR).
- L2 plus trades: Lighter and Hibachi, subject to the actual market and topic available.
- L1 indicative quotes: biquote. Do not derive executed volume, footprint, CVD, or aggressor flow from indicative quotes.
- Binance Spot: existing venue-specific L2 and trade stream. Spot and perpetual markets remain distinct.
- Liquidation Maps require actual liquidation events. An inferred price/volume level must be labelled an estimate, never an actual liquidation.
- Fake-order/spoofing filters are heuristics. Order IDs, cancellations, or short-lived walls alone do not prove intent or institutional identity.
- Multi-provider confirmation correlates independent venue observations; it never merges their order books into a synthetic queue.

## Release gates

1. Adapter unit tests pass.
2. Provider REST snapshot and market catalog are verified.
3. WSS handshake succeeds.
4. A real WSS event is received and validated.
5. Snapshot/delta sequence and reconnect behavior pass.
6. Provider terms explicitly permit the intended in-app display and any redistribution actually performed. A provider that prohibits raw-feed redistribution may still be usable only within its permitted in-product display model.
7. Worker deployment is verified.
8. Android E2E proves ON/OFF and stale-feed behavior.

Until all relevant gates pass, the provider status is not GREEN and the corresponding indicators remain UNAVAILABLE or LIMITED.


## Provider rights review — 2 January 2027

This is a source-evidence review for the production approval gate, not a legal opinion. Public REST/WSS access, no API key, or a successful diagnostic does not grant permission to redistribute data through DEZZTA CHART.

| Provider | Official source evidence | Compliance conclusion |
|---|---|---|
| Lighter | [Terms of Service, updated 21 Dec 2026](https://lighter.xyz/terms), §5 describes API-use restrictions but contains no express market-data redistribution grant in the reviewed text. | `BLOCKED — RIGHTS VERIFICATION`. No express downstream-feed permission found; obtain written confirmation for the intended in-app display and any derived analytics. |
| Strike Finance | [Terms of Service, updated Oct 2026](https://www.strikefinance.org/terms), §13 restricts copying, reproducing, distributing or creating derivative works of platform IP without prior written consent. Public L3/API documentation does not itself grant redistribution rights. | `BLOCKED — RIGHTS VERIFICATION`. Written permission or a clearly applicable data licence is required before downstream feed activation. |
| Alcor Exchange | [Official API reference](https://docs.alcor.exchange/api) describes a public, read-only, no-key API; [order-book reference](https://docs.alcor.exchange/api/order-book) documents public REST/WSS and IP-based rate limiting. The reviewed API documentation does not grant data redistribution rights. | `BLOCKED — RIGHTS VERIFICATION`. Public access is verified; downstream redistribution and permanent zero-cost terms are not. |
| Hibachi | [Terms of Service](https://hibachi.xyz/terms), §1 includes APIs within the Services; §7.1 prohibits reselling, sharing or distributing the Services or permitting third-party use. [V1 Market WebSocket docs](https://hibachi-docs.redocly.app/wsapi/market) confirm no auth header is needed for the market feed, but do not grant redistribution rights. | `BLOCKED — RIGHTS VERIFICATION`. The broad third-party sharing restriction requires explicit written permission before DEZZTA exposes feed-derived data to its users. |

Operational consequence: keep all four provider approval/terms/zero-cost flags false; keep production catalogue mappings empty; do not issue tickets or activate sessions for these providers. Retain their adapters and tests. Reassess only after written provider permission and a separate zero-cost/rate-limit review are recorded. The Lighter Terms contain no express redistribution permission in the reviewed text; absence of a prohibition is not affirmative authorization. Hibachi's no-auth market endpoint is an access fact, not a licence.

