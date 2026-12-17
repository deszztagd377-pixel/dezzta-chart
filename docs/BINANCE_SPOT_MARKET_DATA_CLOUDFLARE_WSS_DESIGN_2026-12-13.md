# Binance Spot → Cloudflare → DEZZTA CHART WebSocket Design
Date: 2026-12-13
Branch: work/cloudflare-native-backend
Scope: read-only educational market data; no order placement, account trading, or trade-signal generation.

## 1. Decision and boundaries

Use Binance Spot public market-data streams as the upstream source. The Android application must never connect directly to Binance and must never hold Binance API credentials. Cloudflare owns the upstream connection, normalization, validation, fan-out, and lifecycle. The existing authenticated client WebSocket remains the downstream transport.

This document is an integration design, not evidence that Binance is connected. Do not enable OHLCV ingestion or change source/terms approval flags until provider terms and source approval have been independently reviewed and recorded. Keep Server Master OFF and public WSS activation deferred to Stage 6.

## 2. Target topology

```text
Binance Spot public market-data
  ├─ REST depth snapshot (bootstrap / resync only)
  └─ WSS combined streams
       ├─ <symbol>@trade
       ├─ <symbol>@kline_<interval>
       └─ <symbol>@depth@100ms (only for explicitly enabled depth mode)
                |
                v
Cloudflare upstream adapter (new, server-only)
  ├─ connection supervisor / heartbeat / 24h rotation
  ├─ symbol + stream subscription planner
  ├─ schema and decimal validation
  ├─ sequence-aware local order-book builder
  ├─ kline / trade normalizers
  ├─ bounded queues, backpressure and coalescing
  └─ freshness / gap / reconnect health state
                |
        internal authenticated ingest
                |
                v
Existing Cloudflare native backend
  ├─ provider mapping + canonical Spot instrument identity
  ├─ approval and entitlement gates
  ├─ Durable Objects (per bounded shard / series)
  ├─ D1 metadata, tickets, leases and durable state as already designed
  └─ existing downstream WebSocket auth / replay / ACK protocol
                |
                v
DEZZTA CHART Android (read-only educational UI)
  ├─ candle / volume
  ├─ trades and taker-side classification
  ├─ bid/ask depth and spread
  └─ explicit data-quality / stale / partial-depth labels
```

The upstream adapter must be a separate provider component. Do not put Binance network calls inside the Android client or mix provider-specific payloads into the public downstream protocol.

## 3. Stream-to-feature mapping

| Educational view | Binance Spot source | Normalized output |
|---|---|---|
| Candle chart | `<symbol>@kline_<interval>` | OHLC, base volume, quote volume, trade count, taker-buy volumes, event/open/close timestamps, candle-closed flag |
| Time & sales | `<symbol>@trade` | trade ID, price, quantity, trade time, buyer-is-maker flag |
| Best bid/ask | `<symbol>@bookTicker` | best bid/ask prices and quantities, update ID |
| Order-book ladder / footprint context | `<symbol>@depth@100ms` plus REST depth snapshot | locally reconstructed bid/ask levels, update ID, snapshot depth limit, quality state |

Important semantics:
- `buyerIsMaker=true` means the buyer was maker; the seller was the taker. Do not label this as aggressive buying.
- `buyerIsMaker=false` means the buyer was taker.
- A depth update is an aggregate price-level quantity update, not a complete record of individual resting orders or queue position. Do not claim exact order queue identity or hidden liquidity.
- Public depth is limited to the snapshot and subsequent changes observed by this client. Levels outside the initial snapshot are not complete until changed by later events.
- Binance Spot symbols must map to canonical Spot instruments. Never reuse a derivatives/contract identity or set `seriesType=contract` for Spot data.

## 4. Order-book synchronization contract

For each symbol:
1. Open and buffer the diff-depth stream before requesting a REST depth snapshot.
2. Fetch the Spot depth snapshot and read `lastUpdateId`.
3. If snapshot `lastUpdateId` is behind the first buffered event's `U`, fetch a fresh snapshot.
4. Discard buffered events whose `u` is not newer than the snapshot.
5. Require the first applicable event to bridge the snapshot update ID.
6. For each subsequent event, ignore already-applied updates; if `U > localUpdateId + 1`, declare a sequence gap, mark the book invalid, and restart snapshot synchronization.
7. Apply bid/ask price-level quantities exactly as decimal strings; quantity zero removes that price level.
8. Publish only after synchronization succeeds. While resynchronizing, publish `degraded` or `unavailable`, never a silently stale book.

Do not use JavaScript floating-point arithmetic for price/quantity identity or aggregation. Preserve decimal strings or use a tested fixed-point representation based on instrument tick/step precision.

## 5. Connection and resource strategy

- Use one supervised upstream connection per bounded subscription shard, not one upstream connection per Android user.
- Use combined streams where appropriate; normalize each event by its stream and symbol.
- Keep baseline OHLCV/trade subscriptions separate from high-volume depth subscriptions.
- Depth mode defaults OFF. A user opt-in enables only a bounded selected-symbol set; leaving the screen or turning it OFF removes those subscriptions and releases local state.
- Do not subscribe every symbol to 100ms depth. Scanner-wide discovery should start from low-cost ticker/24h statistics and request detailed depth only for a small, explicit shortlist.
- Enforce hard caps for symbols, streams, message bytes, queue length, CPU time, reconnect rate, and per-day estimated storage/SQL work. On limit: stop optional depth first, then shed nonessential streams, and fail closed rather than retrying aggressively.
- Stagger reconnects with exponential backoff and jitter. Respect Binance ping/pong behavior, 24-hour connection lifetime, shutdown notifications, and published request/connection limits.
- Rotate upstream connections gracefully before the 24-hour limit: open replacement, subscribe, synchronize, verify freshness, then retire old connection.
- Use a single-flight reconnect lock per shard to prevent reconnect storms.

## 6. Cloudflare integration boundary

The adapter posts normalized events only to a private internal ingest route protected by a dedicated high-entropy secret, constant-time authorization comparison, request-size limits, schema validation, and provider/source allow-list. Never expose this secret to Android, browser bundles, logs, or D1 plaintext.

The existing OHLCV ingest path already fails closed unless `OHLCV_SOURCE_APPROVED` and `OHLCV_PROVIDER_TERMS_VERIFIED` are true. Preserve that behavior. A separate depth/trade ingest contract should have independent approval and validation rather than bypassing the OHLCV gate.

Use Durable Objects for bounded per-symbol/shard state and downstream fan-out. Do not broadcast every upstream event to every connected client. Filter by authorized canonical series and active subscriptions. Add per-client backpressure handling; disconnect slow consumers rather than allowing unbounded memory growth.

D1 stores metadata, canonical provider mappings, entitlement/ticket state and bounded durable checkpoints where required. Do not persist every raw depth tick by default. Keep raw market events ephemeral unless a separately approved educational retention design proves the storage budget and provider terms.

## 7. Health and observability contract

Every published stream carries:
- provider = `binance_spot`
- dataset and canonical instrument identity
- provider event time and server receive time
- source update/trade ID where applicable
- stream/shard generation ID
- freshness age and last successful upstream event
- quality = `ready | degraded | unavailable`
- gap/resync/reconnect counters
- depth snapshot limit and `partial_depth=true` for book views

Never report `ready` solely because the downstream WebSocket is authenticated. A stream is `ready` only after a valid provider event has been received and, for depth, the local book has passed snapshot/sequence synchronization.

## 8. Approval and rollout gates

1. **Design gate:** accept this provider/data contract and canonical Spot identity mapping.
2. **Terms gate:** review current Binance public API terms, attribution, caching, redistribution and app-distribution conditions; record the exact terms/version and review date. No assumption that public access automatically grants every redistribution right.
3. **Adapter unit tests:** fixture-based parsing for trade, kline, bookTicker, depth; malformed payloads; decimal precision; timestamp conversion; unknown symbols; duplicate and out-of-order events.
4. **Depth correctness tests:** snapshot bootstrap, stale snapshot retry, overlapping event, duplicate event, exact next update, missing update gap, zero-quantity deletion, reconnect/resync, bounded snapshot levels.
5. **Integration tests:** adapter → private ingest → DO → authenticated downstream subscriber; prove no event reaches an unauthorized series.
6. **Load/cost tests:** estimate upstream stream count, inbound event rate, DO CPU, D1 writes, egress and memory for the intended symbol set. Test caps and shedding. The existing 60,000 estimated SQL writes/day guard is local to its DO and is not a whole-account Cloudflare quota guarantee.
7. **Live provider verification:** controlled read-only test with real Binance public events, timestamp/freshness evidence, sequence continuity and reconnect proof. Keep production public hostname disabled during Stage 1.
8. **Android acceptance:** real-device lifecycle, background/foreground, network handover, stale-data UI and explicit depth toggle.
9. **Stage 6 activation:** only after all preceding gates and owner approval; never activate public WSS merely to test the adapter.

## 9. ZERO COST guardrails

- No Binance trading endpoints, API keys, signed requests, user-data streams, order placement or account permissions.
- No paid Cloudflare plan, Workers Paid, paid database, paid queue, paid observability, Vercel deployment, paid proxy or paid market-data provider.
- No deployment for design validation. Use local/unit/CI tests first.
- Before any live test, calculate expected event volume and account-level quota impact; do not treat a per-DO guard as protection against all account billing.
- If a required Cloudflare feature or Binance usage condition cannot be verified as permitted and zero-cost, keep the affected stream disabled.

## 10. Implementation sequence (parallelizable)

A. Provider contract: Spot identity, symbol mapping, decimal/timestamp schema and approval checklist.
B. Adapter: connection supervisor, combined stream planner, parsers and bounded queues.
C. Depth engine: snapshot/diff synchronization and deterministic replay tests.
D. Cloudflare ingest: private authenticated route, independent provider approval gate, DO fan-out and slow-consumer policy.
E. Assurance: Binance fixture suite, gap/reconnect chaos tests, quota model and end-to-end acceptance evidence.

No implementation is considered connected until the real-provider integration test demonstrates a Binance event flowing through the Cloudflare ingest and out through the authenticated DEZZTA CHART downstream WebSocket.

## 11. Implementation update — 2026-12-13 (supersedes the earlier shard sketch)

The first implementation pass exposed a Free-tier cost issue: a separate always-on upstream Durable Object plus a high-frequency downstream hub could consume two continuously active 128 MB Durable Object allocations. The implementation has therefore been consolidated into **one `SpotMarketHub` Durable Object instance**. It owns the outbound provider socket, depth synchronizer, bounded event cache and authenticated downstream sockets. The upstream adapter is a helper owned by that same object, not a second Durable Object binding.

The current live upstream subscription set is deliberately limited to one high-frequency symbol at a time:
- `<symbol>@aggTrade` — aggregated taker-side trade flow; includes aggregate ID and underlying first/last trade IDs.
- `<symbol>@depth@100ms` — diff-depth updates, synchronized against a REST snapshot and resynchronized on a sequence gap.
- `<symbol>@kline_1m` — candle context.
- Best bid/ask and spread are derived from the synchronized depth book; a separate bookTicker stream is not required in the production upstream subscription.

The separate live benchmark also subscribes to bookTicker as an independent public-feed cross-check. That benchmark measures the CI runner's direct public Binance connection and depth snapshot synchronization; it does not measure Cloudflare or Android delivery.

Hard Free-tier-oriented caps now enforced in code:
- one high-frequency symbol per upstream instance;
- 1,200 provider messages per rolling minute; exceeding the cap stops the upstream and clears its active configuration rather than retrying indefinitely;
- 256 pending application events, bounded frame size, bounded depth synchronization buffer and 14-minute upstream connection rotation;
- 30 in-memory recent events per canonical instrument; no per-tick Durable Object SQL write;
- one-second D1 control cache and 30-second mapping cache, with downstream entitlement revalidation on ticket/connection.

### Quota envelope (planning model, not account billing proof)

Cloudflare's published Durable Objects Free allocation is 13,000 GB-s/day and 100,000 requests/day. A single 128 MB DO continuously active for 24 hours is approximately `0.125 GB × 86,400 s = 10,800 GB-s/day`, leaving 2,200 GB-s/day before any other DO activity. The 1,200/minute inbound provider-message cap is 1,728,000 messages/day; at the documented 20:1 incoming-WebSocket-message billing ratio, this is approximately 86,400 request units/day, leaving about 13,600 for other DO requests. These margins are narrow and must be monitored. They are not proof that the user's account is on Workers Free or that other account usage is zero.

Cloudflare documentation also states that outbound Durable Object WebSockets do not hibernate and keep the object alive for up to 15 minutes per connection. The 14-minute rotation is intended to avoid relying on a single connection beyond that lifecycle window. The account's actual Workers plan, usage model, spending controls and current usage still require dashboard/API verification before setting `BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED=true`.

The old ten-symbol high-frequency fan-out sketch is not the approved Free-tier configuration. A future all-pairs scanner must use a separately measured lower-frequency market-wide feed and only promote a very small shortlist into high-frequency depth mode. Do not raise the symbol or message caps based on synthetic benchmark results.