# MPOFAE Provider WSS Contracts

Review date: 2027-01-01

This document records the current protocol contracts used by the DEZZTA CHART provider adapters. The Worker-side ticketed proxy and per-user control channel are implemented in the branch, but production WSS events and Android E2E remain unverified.

## Evidence levels

| Provider | Adapter/parser | REST/schema evidence | WSS handshake/event | Worker integration | Redistribution rights |
|---|---|---|---|---|---|
| Binance | Existing implementation | Existing | Existing smoke path; APK E2E still separate | Existing | Existing approval flags; re-check provider terms |
| biquote | Existing SignalR implementation | Existing | Existing | Existing | Attribution and redistribution approval gate |
| Lighter | Implemented; unit-tested | Prior read-only catalog/snapshot checks | NOT TESTED in this repository checkpoint | Worker proxy code integrated; production deployment pending | BLOCKED — RIGHTS VERIFICATION |
| Strike Finance | Official L2 + trades adapter implemented; tests added (CI pending) | Official depth snapshot contract documented | Bounded public WSS probe pending | MPOFAE session wired; deployment pending | Production relay not approved — rights review pending |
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

- Official public market WebSocket: `wss://api.strikefinance.org/ws/price`; no authentication is required for documented market streams.
- Subscribe to `depth` and `trade` with JSON requests containing `method: "subscribe"`, `channel`, `symbol` and a request `id`.
- Depth snapshot: `GET https://api.strikefinance.org/price/v2/depth?symbol={symbol}&limit=1000`. Seed the local aggregated L2 book from `lastUpdateId`, `bids` and `asks`.
- Depth updates provide `U`, `u` and `pu`. Continuity is validated by requiring `pu` to equal the last accepted update ID; do not require `u = lastUpdateId + 1`. IDs are uint64 and must be parsed without JavaScript Number precision loss.
- Apply `b` and `a` price-level changes. A quantity of `0` removes that level; a null side means no change for that side. After a disconnect or sequence mismatch, discard the local book and fetch a new snapshot.
- Trade events provide execution ID `t`, per-symbol sequence `seq`, price `p`, quantity `q`, matching-engine time `T` and maker-side flag `m`. `m=true` means sell aggressor; `m=false` means buy aggressor. Deduplicate by stable trade identity/sequence. `t` is exchange-wide and may skip for a single symbol; use `seq` for per-symbol continuity and require each next `seq` to equal the previous `seq + 1`.
- `order_type=liquidation` identifies an actual on-book liquidation trade. `order_type=adl` is off-book auto-deleveraging and must not be counted as a market-price trade or ordinary volume. On a `seq` gap, the official docs require REST refill from `GET /price/v2/trades?symbol={symbol}&fromSeq={lastSeq+1}`; until that response contract is validated and backfill is implemented, the adapter marks trade integrity stale rather than silently claiming continuity.
- The published market API documents aggregated L2 and executed trades, not individual order IDs or order lifecycle events. Strike therefore does not provide a verified MBO/L3 contract; MBO indicators must not use Strike data.
- Official reference: https://docs.strikefinance.org/api/market/websocket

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

- MBO/L3: Alcor Exchange Telos DEX only in the currently documented provider contracts; retain its venue and sequence domain.
- L2 plus trades: Lighter, Strike Finance and Hibachi, subject to the actual market and topic available.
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
