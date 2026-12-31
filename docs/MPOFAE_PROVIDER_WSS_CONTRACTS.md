# MPOFAE Provider WSS Contracts

Review date: 2026-12-31

This document records the current protocol contracts used by the DEZZTA CHART provider adapters. The Worker-side ticketed proxy and per-user control channel are implemented in the branch, but production WSS events and Android E2E remain unverified.

## Evidence levels

| Provider | Adapter/parser | REST/schema evidence | WSS handshake/event | Worker integration | Redistribution rights |
|---|---|---|---|---|---|
| Binance | Existing implementation | Existing | Existing smoke path; APK E2E still separate | Existing | Existing approval flags; re-check provider terms |
| biquote | Existing SignalR implementation | Existing | Existing | Existing | Attribution and redistribution approval gate |
| Lighter | Implemented; unit-tested | Prior read-only catalog/snapshot checks | NOT TESTED in this repository checkpoint | Worker proxy code integrated; production deployment pending | BLOCKED — RIGHTS VERIFICATION |
| Strike Finance | Implemented; unit-tested | Prior public L3 snapshot check | NOT TESTED in this repository checkpoint | Worker proxy code integrated; production deployment pending | BLOCKED — RIGHTS VERIFICATION |
| Alcor Exchange | Implemented; unit-tested | Prior Telos order-book snapshot check | NOT TESTED in this repository checkpoint | Worker proxy code integrated; production deployment pending | BLOCKED — RIGHTS VERIFICATION |
| Hibachi | Implemented; unit-tested | Prior public market inventory check | NOT TESTED in this repository checkpoint | Worker proxy code integrated; production deployment pending | BLOCKED — RIGHTS VERIFICATION |

Public endpoints and anonymous access do not grant commercial redistribution rights. The four additional providers remain fail-closed until terms explicitly permit the intended in-app use and redistribution.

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

- Current Telos book snapshot: `GET https://api.alcor.exchange/telos/book/markets/{market_id}/book`.
- Market book WebSocket: `wss://api.alcor.exchange/telos/book/ws`.
- Subscribe to `market:{market_id}`. Wait for the subscription acknowledgement and snapshot before accepting incremental events.
- Snapshot and events contain individual order information. Preserve order IDs, side, price, remaining quantity, expiry, block and sequence.
- The market event sequence is per market and must be contiguous. A `resync` notification indicates a chain reorganization; invalidate the local book and fetch a new snapshot. Do not continue applying the previous sequence.
- Expired orders must not be treated as executable resting liquidity.
- This adapter currently describes the Telos DEX venue. It must not be relabelled as a centralized-exchange book or merged with another venue's book.
- Official reference: https://docs.alcor.exchange/

## Hibachi

- Production V1 market WebSocket: `wss://data-api.hibachi.xyz/ws/market`.
- V1 supports `orderbook` and `trades` subscriptions. The order book sends a `Snapshot` followed by `Update` messages.
- Apply each update's price range semantics exactly. A null side clears that side; zero quantity removes a level; levels outside the update range are removed.
- V1 does not supply an order-book sequence number. The adapter therefore reports sequence integrity as unavailable. On reconnect, require a new snapshot; do not invent sequence continuity.
- Trade timestamps are provider seconds and are normalized to milliseconds. Aggressor side is derived only from the provider's `takerSide` field.
- V2 remains staging-only in this integration; do not switch production traffic to V2 without separate verification.
- Official reference: https://docs.hibachi.xyz/

## Indicator input boundaries

- MBO/L3: Strike Finance and Alcor Exchange only, each with its own venue identity and sequence domain.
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
6. Provider terms explicitly permit the intended redistribution and attribution.
7. Worker deployment is verified.
8. Android E2E proves ON/OFF and stale-feed behavior.

Until all relevant gates pass, the provider status is not GREEN and the corresponding indicators remain UNAVAILABLE or LIMITED.
