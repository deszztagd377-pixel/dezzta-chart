# MPOFAE Provider WSS Contracts

Review date: 2027-01-01

This document records the current protocol contracts used by the DEZZTA CHART provider adapters. The Worker-side ticketed proxy and per-user control channel are implemented in the branch, but production WSS events and Android E2E remain unverified.

## Evidence levels

| Provider | Adapter/parser | REST/schema evidence | WSS handshake/event | Worker integration | Redistribution rights |
|---|---|---|---|---|---|
| Binance | Existing implementation | Existing | Existing smoke path; APK E2E still separate | Existing | Existing approval flags; re-check provider terms |
| biquote | Existing SignalR implementation | Existing | Existing | Existing | Attribution and redistribution approval gate |
| Lighter | Implemented; unit-tested | Public snapshot path available | 🟢 WSS OPEN; 1,380 actual events (222 trades, 1 snapshot, 1,157 depth deltas), 0 parser errors in run #53115117384 | Worker proxy code integrated; production deployment pending | BLOCKED — RIGHTS VERIFICATION |
| Strike Finance | Public L3 MBO adapter + session implemented; separate L2/trade parser retained | 🟢 L3 REST snapshot OK: 67 bid levels, 62 ask levels, 141 individual orders | 🟢 WSS OPEN; ACK id 1; 2,761 actual MBO lifecycle events; 0 parser errors in run #53115117384 | MPOFAE session wired; production deployment pending | Production relay not approved — internal rights/terms gate remains closed |
| Alcor Exchange | Implemented; unit-tested | REST snapshot endpoint returned successfully; 5 individual orders verified via orders[] | 🟢 WSS OPEN; 18 actual MBO events; 0 parser errors in run #53115117384 | Worker proxy code integrated; production deployment pending | BLOCKED — RIGHTS VERIFICATION |
| Hibachi | Implemented; unit-tested | Public inventory/snapshot path available | 🟢 WSS OPEN; 200 actual events (1 snapshot, 195 depth deltas, 4 trades), 0 parser errors in run #53115117384 | Worker proxy code integrated; production deployment pending | BLOCKED — RIGHTS VERIFICATION |

Public endpoints and anonymous access do not grant commercial redistribution rights. The four additional providers remain fail-closed until terms explicitly permit the intended in-app use and redistribution.

## Global connection capacity

- MPOFAE control plane: maximum 20 active user sessions globally (one active control session per authenticated subject).
- Strike Finance L3: maximum 8 concurrent L3 sessions globally, retaining two slots of headroom under the provider-documented limit of 10 connections per IP.
- Binance Spot hub: maximum 20 downstream WebSocket clients total and 5 per symbol.
- These are independent capacity limits. A 20-user app ceiling does not mean 20 simultaneous Strike L3 connections are allowed; only 8 sessions can select Strike concurrently under the current conservative provider cap.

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
- The L2 depth/trade socket is separate from the public L3 service. L3 is documented in the provider-maintained integration contract at https://github.com/strike-finance/strike-finance-skills/tree/main/skills/strike-orderbook; it provides individual order IDs, FIFO snapshot queues, and sequenced lifecycle events. Current MPOFAE session wiring uses this L3 service.
- Official references: https://docs.strikefinance.org/api/market/websocket and https://github.com/strike-finance/strike-finance-skills/tree/main/skills/strike-orderbook

## Strike Finance L3 MBO

- Provider-maintained integration contract: https://github.com/strike-finance/strike-finance-skills/tree/main/skills/strike-orderbook
- Public REST snapshot: `GET https://api.strikefinance.org/v2/l3/snapshot?symbol=BTC-USD`.
- Public WebSocket: `wss://api.strikefinance.org/ws/l3`; subscribe with uppercase `SUBSCRIBE` and `params: ["btc-usd@l3"]`. This is a separate service from the L2/trade price socket; it does not use the `/price` prefix.
- Wait for `{"id":1,"result":null}` before fetching the snapshot. Buffer order events, seed from `last_sequence`, discard buffered events at or below the snapshot sequence, then require every subsequent `sequence === last + 1`.
- Snapshot levels contain FIFO `orders[]` with opaque `order_id` and individual size. Preserve FIFO order and order identity; do not aggregate away the order lifecycle.
- Lifecycle actions: `open` appends to the tail of the price-level queue; `cancel` removes without a trade; `partial_fill` updates remaining size while retaining queue position; `full_fill` removes; `clear` invalidates the complete book and requires reconnect + fresh snapshot. A replace is cancel + open with a new ID; there is no modify action.
- Fill events carry `trade_id`, `taker_order_id`, and `order_type` (`fill` or `liquidation`). ADL does not appear in L3. Order IDs are opaque venue identifiers, not institutional identities.
- Every L3 update advances a per-symbol sequence by exactly one. On gap, clear, socket close, or server close code 1012/1013, discard the local book and reconnect/re-snapshot. The server sends control ping frames; the WebSocket runtime must answer pong frames.
- L2 depth and executed trades are separately available on `wss://api.strikefinance.org/ws/price`; the current MPOFAE session uses the L3 socket for Strike's MBO dataset. The L2/trade parser is not claimed as a second live session yet.
- Public unauthenticated access and live WSS proof do not grant third-party redistribution rights. Production flags remain false until the intended application use and zero-cost terms are verified.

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

- MBO/L3: Strike Finance Perpetuals and Alcor Exchange Telos DEX, each with independent venue and sequence domains.
- L2 plus trades: Lighter, Strike Finance and Hibachi, subject to the actual market and topic available. Strike L2/trade parser exists separately; current Strike MPOFAE session is L3.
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
