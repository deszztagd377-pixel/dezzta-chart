# ADR — BIQUOTE multiplexed Durable Object hub

- Status: Accepted for implementation planning; runtime implementation remains incomplete.
- Date: 12 December 2026
- Roadmap: Stage 2 — Market Data Infrastructure (no new project stage).
- Scope: Cloudflare-native BIQUOTE quote transport only. This does not authorize provider activation, production deployment, D1 seeding, or ingress cutover.

## Context

The current Worker routes each canonical instrument to a separately named Durable Object. Each object stores one `rawSymbol` and one `quoteIdentity`, opens an upstream SignalR connection, and sends a one-element `Subscribe` array. The D1 `active_quote_hubs` table also permits one global lease, tied to one canonical instrument. This combination is not a multi-instrument design.

The standalone `QuoteSubscriptionRegistry` correctly models consumer reference counts and canonical fanout for a raw provider symbol, but it is not connected to the Durable Object lifecycle. It cannot be treated as runtime acceptance.

## Interim runtime hardening — 12 December 2026

Until the full multiplexed runtime is implemented, the current single-symbol DO now binds the active upstream connection to an immutable `(canonicalInstrumentId, venue, rawSymbol)` key. It rejects a different identity both while an upstream startup is pending and after the upstream is active. Tick validation, snapshot persistence and downstream fanout use the pinned active-upstream identity rather than mutable state from the latest authentication attempt. Regression tests cover conflicting raw symbols, conflicting canonical IDs, concurrent startup conflicts, and tick routing isolation.

This is deliberately fail-closed compatibility protection. It does not implement the multiplexed registry, multiple wire subscriptions, reference-counted provider I/O, or multi-symbol acceptance.

## Decision

Use one stable, provider-scoped Durable Object identity for the BIQUOTE INDICATIVE stream as the initial multiplexing boundary. All canonical instrument sockets route to this object. The object owns one upstream SignalR connection and a bounded set of raw-symbol demands.

Reasons:
- It matches the existing global single-upstream lease intent and avoids accidentally creating one provider connection per instrument.
- It permits one raw provider symbol to fan out to multiple canonical identities while preserving per-canonical authorization and entitlement checks.
- It keeps subscription reference counting and upstream acknowledgement handling in one serialized owner.
- A sharded design is deferred until measured load, provider connection rules, and per-connection subscription limits justify it. No shard count or 150+ capacity is assumed now.

## Required runtime model

1. Worker routes every valid quote socket to a stable DO name such as `biquote:indicative:global`; canonical ID remains in the socket request and authenticated attachment, not in the DO identity.
2. Each authenticated socket receives a unique consumer ID. Ticket consumption remains single-use and bound to subject, canonical ID, Origin, venue, and active entitlement.
3. Resolve the currently valid provider mapping before ticket consumption. Ticket consumption must atomically re-check that the exact mapping is still active.
4. The DO rebuilds in-memory demand indexes from authorized socket attachments after constructor/restart. Persisted quote snapshots remain keyed by canonical ID.
5. One raw symbol maps to one wire subscription. Multiple consumers and canonical identities may share it only when their venue identity is compatible.
6. Provider `Subscribe([symbols])` and `Unsubscribe([symbols])` operations require matching SignalR completion acknowledgements before wire state is committed. Pending operations must be serialized; concurrent consumers await the same pending transition.
7. A tick is routed to every active canonical identity mapped to that raw symbol. Each downstream event carries only that canonical identity's authorized quote envelope.
8. Last-consumer release triggers unsubscribe. Unsubscribe failure leaves the upstream state marked uncertain and blocks silent re-subscribe until reconciliation with provider `GetSubscriptions()`.
9. Server Master OFF rejects new auth, closes downstream sockets, drains the upstream connection, and releases the fenced hub lease.
10. On restart or upstream reconnect, re-check Server Master and source approval, reclaim a fenced lease, handshake, resubscribe the complete demanded symbol set, reconcile `GetSubscriptions()`, and mark streams stale until fresh ticks arrive. No shutdown hook is assumed.

## D1 lease direction

Introduce a dedicated hub lease table keyed by stable `hub_key`, with owner token and update timestamp. The lease represents the provider-scoped DO, not a canonical instrument. Keep the existing lease until a forward migration, readiness checks, rollback path, and stale-owner tests are implemented. Do not mutate production D1 as part of this ADR.

## Capacity and acceptance gates

- Establish provider's contractual limits for symbols per connection, concurrent connections, request rate, and reconnect behavior; public documentation currently does not publish numeric ceilings.
- Load-test increasing symbol counts and downstream consumers in isolated workerd/DO runtime, recording CPU, memory, storage, acknowledgement latency, tick fanout latency, and reconnect recovery.
- Test duplicate demand, same-symbol multi-canonical fanout, venue ambiguity rejection, subscribe/unsubscribe acknowledgement errors/timeouts, partial batches, stale lease fencing, restart, reconnect, backfill, and Server Master OFF.
- 150+ simultaneous instruments is accepted only after the measured test passes with headroom and provider terms/support confirm it is permitted.
- Production validation with real BIQUOTE data requires explicit owner approval of the provider terms and caveats. Until then, BIQUOTE remains OFF and synthetic tests must be labeled synthetic.

## Non-goals

- No Scanner implementation or completion score.
- No FastAPI adapter replacement before Cloudflare parity.
- No change to the standalone-first Android architecture.
- No production deployment, ingress cutover, D1 production catalogue seeding, or provider activation.
