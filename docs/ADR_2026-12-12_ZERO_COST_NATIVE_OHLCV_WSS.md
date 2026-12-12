# ADR — Zero-cost native OHLCV WebSocket target

Date: 2026-12-12
Status: accepted as the target architecture; implementation and production acceptance are pending.
Scope: `/ws/market-data` only. This ADR does not change or enable `/ws/biquote-quotes`.

## Decision summary

The OHLCV data plane must be a separate Cloudflare-native service, not a route alias to the existing BIQUOTE quote hub and not a fake OHLCV generator.

Target topology:

```text
Browser / Android
  -> public ingress Worker (same-origin HTTPS/WSS)
  -> OHLCV Worker (Firebase identity, one-time ticket, entitlement, admission)
  -> OHLCV Durable Object(s) (hibernatable downstream sockets, ordered live fan-out,
     durable cursor/replay, ACK receipt/fencing, reconnect recovery)
  -> D1 (canonical instrument catalogue, provider mapping, entitlement, owner control)
  <- authenticated provider-ingest boundary
  <- independently approved real provider adapter
```

The existing public ingress/origin pair is a transport boundary only. It currently forwards to a FastAPI binding/URL and fails closed when no target is configured. The native BIQUOTE Worker is not an OHLCV origin and must never be wired to `VITE_MARKET_DATA_API_BASE_URL`.

## Source-of-truth observations

- FastAPI exposes `/ws/market-data` and requires Server Master enabled, a shared production gateway, an authenticated one-time ticket bound to the exact series, active canonical mapping and entitlement, bounded snapshot/replay, live fan-out, periodic authorization checks, and optional durable ACK.
- The existing wire contract sends `market_data.status`, `market_data.ohlcv.snapshot`, replay-started/replay-complete/resnapshot-required events, live OHLCV events, `market_data.ack`, `market_data.acknowledged`, `market_data.ack_rejected`, ping/pong, and ticket renewal messages.
- The OHLCV series identity is exact: provider, dataset, publisherId, instrumentId, seriesType, rawSymbol, timeframe, bucketPolicy, calendarId, calendarVersion, and canonicalInstrumentId. Price and volume values are decimal strings; event timestamps are nanoseconds.
- Production FastAPI WSS is intentionally not ready without a Redis-stream gateway worker. The current Cloudflare origin Worker has no configured FastAPI target. The isolated Python ASGI proof is explicitly a local fixture only.
- The existing Cloudflare native Worker implements BIQUOTE indicative quote tickets and `/ws/biquote-quotes`; its schema and hub are not an OHLCV store.
- The Databento adapter in the repository explicitly states that the pinned SDK calls have not been verified against the real SDK/session. No real provider session acceptance is present in CI.

## Storage and cursor decision

D1 is the control plane, not a high-frequency bar-write path. It owns canonical instrument identity, provider mapping validity, entitlement, short-lived single-use ticket hashes, owner control state, and source approval metadata.

Durable Objects SQLite owns the OHLCV data plane for each deterministic partition. It must persist the append log and snapshot index, maintain a monotonically increasing cursor, retain a bounded replay window, and recover authorized WebSocket attachments after hibernation/restart. The partition key must be deterministic from the exact canonical series identity and must not contain raw user IDs or credentials.

Before implementation, the protocol compatibility choice must be explicit:
- Preserve the current global-outbox cursor semantics exactly, including `cursorScope=global-outbox-filtered-by-exact-series`; or
- introduce a negotiated protocol version with a per-series cursor scope.

Do not silently change cursor scope under protocol version 1. The frontend and Android client must be tested against the selected contract.

## Authentication and authorization

- Verify Firebase ID tokens server-side (signature, issuer, audience, expiry, disabled account and refresh-token revocation).
- Issue short-lived, single-use tickets stored only as hashes; bind each ticket to the verified subject, exact series identity, exact allowed Origin and expiry.
- Re-check active entitlement on a bounded cadence and close the socket on revocation or identity service failure.
- Owner-only Server Master mutations must be authenticated and revisioned. Default OFF.
- Provider-ingest credentials must be separate from browser credentials. Ingest must be authenticated, replay-protected, size-limited, schema-validated and idempotent by provider event identity.

## Real-data rule

No synthetic candles, demo feed, fixture bars, browser-generated values, or fabricated provider payloads may enter a production OHLCV path. Tests may use clearly labelled fixtures only in isolated test environments.

A source may be enabled only after its current terms explicitly permit the required real-time or delayed dataset, redistribution to the intended users, persistence/replay, and use at zero monetary cost. The repository currently does not establish such permission for a zero-cost production source. Databento must remain disabled until both commercial/redistribution rights and a real SDK connection are verified; do not assume a trial or free tier is permanent or suitable.

If no provider satisfies those conditions, the honest production state is `source_not_approved` and WSS stays OFF. A technically healthy empty socket is not market-data readiness.

## Zero-cost operating envelope

- Use only documented free-tier resources and hard quota guards. No paid plan, paid overage, domain purchase, paid tunnel, paid database, or provider subscription.
- Keep Workers/DO/D1 writes bounded; avoid per-tick D1 writes. Use DO SQLite for append/replay and D1 for low-frequency control-plane state.
- Admission must fail closed before quota exhaustion. Define per-account, per-series, global socket, message-size, event-rate, replay-depth and storage-retention caps from measured Free-tier headroom.
- Free tier has no production SLA. Recovery and graceful degradation must not assume unlimited duration, storage, requests or CPU.
- Keep BIQUOTE source approval OFF and its Server Master OFF. OHLCV Server Master is a separate control plane and must also default OFF.

## Required implementation work

1. Create an independent OHLCV Worker and Durable Object class; do not import the BIQUOTE quote hub.
2. Implement exact-series validation, Firebase auth, one-time ticket issue/consume, D1 entitlement checks, and owner control.
3. Implement provider-ingest authentication, idempotent durable append, bar validation, sequence/cursor allocation, snapshot, bounded replay, live fan-out, hibernation recovery, and durable ACK/fencing.
4. Implement an approved real provider adapter and prove the provider's current zero-cost redistribution/persistence rights. Do not seed fake catalogue or market data.
5. Add Worker/DO runtime tests and adversarial tests for duplicate events, out-of-order events, malformed decimal/timestamp values, replay gaps, cursor regression, DO restart, hibernation, slow consumers, queue overflow, ticket replay, origin mismatch, entitlement revocation, Server Master OFF and quota exhaustion.
6. Port/adapter the existing frontend and Android protocol only after the contract is frozen. Test ticket refresh, reconnect, replay handoff, ACK idempotency, lifecycle pause/resume, network change and server drain.
7. Deploy only to free resources after configuration is complete; prove public WSS handshake, real provider data, browser and Android behavior, OFF/drain, rollback and quota headroom.

## Acceptance gates (all mandatory)

| Gate | Pass condition |
|---|---|
| Contract | Existing client and server protocol match; no silent cursor-scope change |
| Identity | Real Firebase token, disabled user, revoked token, wrong Origin and ticket replay all behave correctly |
| Catalogue | Real canonical instrument, active provider mapping and entitlement; no fabricated seed |
| Provider | Real session, documented zero-cost rights, verified SDK/API and real OHLCV event |
| Durability | Snapshot/replay/live handoff, cursor monotonicity, ACK receipt, restart/hibernation recovery |
| Fan-out | Multiple real clients, exact-series isolation, slow-consumer handling and bounded resource use |
| Operations | Server Master OFF rejects admission and confirms full socket/source drain; ON starts only after all readiness checks |
| Clients | Public HTTPS/WSS, browser and Android lifecycle acceptance on the same release |
| Cost | Free quotas measured with headroom; no paid resource or accidental upgrade |
| Release | Rollback, monitoring, retention and incident procedure tested |

## Current status

Engineering CI/container acceptance has passed on commit `f508a4121ebc60b45c56565dbbb8a3733520be8f`. This is not public WSS or real provider acceptance. PR head is `9690cddcffb634d32868fe301650b034ff1c60b1`; its pull-request CI is still running at the time this ADR is written.

Production WSS is **not 100% accepted**. No production route, secret, provider, paid resource, or Server Master state is changed by this ADR. The only honest final state today is engineering target defined, production activation blocked on implementation and the real-source rights/credentials gates above.
