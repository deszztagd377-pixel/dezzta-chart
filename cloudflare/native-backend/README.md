# Cloudflare-native backend

This is an isolated backend target. It does not replace the existing production
ingress/origin Workers and does not redirect browser or Android traffic.

## Implemented source

- `GET /health`: process health only; it does not claim data-plane readiness.
- `GET /ready`: requires D1 schema, Durable Object binding, Firebase verifier
  secrets, owner UID and an exact CORS allowlist.
- `GET /v1/biquote/instruments`: Firebase-authenticated canonical catalogue,
  filtered by active provider mapping and user entitlement.
- `POST /v1/auth/websocket-ticket`: Firebase ID-token signature, issuer,
  audience, expiry, disabled-user and revocation checks; short-lived,
  single-use, SHA-256-stored tickets bound to entitlement and request Origin.
- `GET|POST /v1/owner/websocket/server`: shared Server Master state in D1.
  Default state is OFF. ON is rejected until BIQUOTE source approval is enabled.
- `/ws/biquote-quotes`: routes by canonical instrument to a SQLite-backed
  Durable Object. The DO authenticates and consumes the ticket, validates
  BIQUOTE SignalR messages, persists only the latest quote snapshot, and fans
  out indicative bid/ask/mid values. It does not expose raw provider symbols,
  volume, last price or fabricated OHLCV.
- Only one upstream quote hub can hold the global D1 lease at a time. The
  provider connection is opened only while an authorized consumer is active;
  Pair OFF releases demand and Server Master OFF closes the active hub.

## Known capacity limitation — do not treat as multi-symbol production-ready

The current Cloudflare Durable Object implementation is one canonical
instrument per DO instance, and the D1 active-hub lease is a global singleton
for one canonical instrument. It subscribes upstream with a one-symbol array.
Consequently this implementation does **not** establish support for 150+
simultaneous live instruments. A 150+ catalogue and 150+ concurrent streams
are separate capacity requirements.

The existing FastAPI BIQUOTE adapter has a separate one-connection,
multi-symbol subscription manager. Do not replace that adapter with this
narrower Cloudflare implementation until the Cloudflare design has equivalent
multi-symbol reference counting, entitlement isolation, subscribe/unsubscribe
acknowledgements, reconnect recovery, lease cleanup and Server Master OFF
drain, all covered by actual Durable Object runtime tests.

A standalone `QuoteSubscriptionRegistry` module now establishes and tests the
canonical-to-provider-symbol demand index: duplicate consumer leases are
idempotent only for the same identity, shared raw symbols fan out only within
one venue, and the final consumer release identifies the exact wire symbol
eligible for unsubscribe. This is a tested foundation only; it is **not yet
integrated into `BiquoteQuoteHub`**, does not alter runtime routing, and does
not close the multi-symbol acceptance blocker. CI runs its Node regression
suite alongside the native Durable Object contract checks.

The runtime now also fails closed if a second authenticated consumer requests a different raw symbol or canonical identity while the current one-symbol upstream is active or starting. The active upstream's raw symbol, venue and canonical quote identity are pinned separately from the latest downstream authentication attempt, so a conflicting socket cannot retarget tick validation or snapshot fanout. This is a safety guard only: it deliberately rejects the second identity until the multiplexed registry and provider subscription lifecycle are integrated.

The current implementation remains one-canonical-instrument-per-DO. The selected
multiplexed runtime direction and its explicit acceptance gates are recorded in
[ADR — BIQUOTE multiplexed Durable Object hub](../../docs/ADR_BIQUOTE_MULTIPLEXED_HUB.md).
This ADR is an implementation decision only; it does not indicate runtime parity
or provider approval.

Provider limits for concurrent symbols, subscription rates, upstream
connections and reconnect behavior must be verified from authoritative
provider terms/support before selecting a hub shard size. No capacity number
is assumed. See
[the Stage 1 parallel engineering audit](STAGE1_PARALLEL_ENGINEERING_AUDIT_2026-12-11.md).

## D1 state

The D1 database is provisioned in APAC and its schema has been applied and
read back. Tables separate canonical instrument identity, provider symbol
mappings, entitlements, one-time WebSocket tickets, shared Server Master state,
and the single active quote-hub lease with an owner fencing token. Migration `0004_active_quote_hub_lease_fencing.sql` adds that token after `0003_ticket_origin.sql`; the bootstrap `schema.sql` includes the final shape. The catalogue and entitlement tables
remain empty until an approved real-provider bootstrap is performed.

## Deliberate fail-closed defaults

- `BIQUOTE_SOURCE_APPROVED=false` in Wrangler configuration.
- Server Master starts OFF.
- No synthetic quote fallback.
- No production frontend or Android endpoint cutover.
- No secrets are committed to GitHub.
- No paid infrastructure has been provisioned.

## Required owner configuration and acceptance

1. Configure Worker secrets `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`
   and `WEBSOCKET_OWNER_UID` through Cloudflare secret storage.
2. Set `CORS_ALLOWED_ORIGINS` to the exact Vercel origin(s); do not use a
   wildcard.
3. Keep BIQUOTE disabled until the owner has reviewed the provider terms and
   explicitly approved the intended in-product use.
4. Bootstrap the real BIQUOTE instrument catalogue and entitlement mappings;
   do not seed fixtures or sample quotes into production D1.
5. Deploy the Worker and SQLite Durable Object migration, then verify
   `/health`, `/ready`, authenticated catalogue, ticket consumption, actual
   upstream SignalR receipt, snapshot, reconnect and Server Master OFF drain.
6. Only after those checks pass, connect the frontend and Android to the
   Cloudflare Worker URL.

A successful Worker deployment or health response is not production
acceptance. Free-plan limits are enforced; the single active-hub lease and
manual Server Master OFF reduce usage but do not guarantee unlimited free
capacity.
