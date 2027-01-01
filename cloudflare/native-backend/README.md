# Current architecture and status — 1 January 2027

> **This section is authoritative for the current branch.** Older sections below contain historical BIQUOTE/cTrader deployment notes and must not be treated as current MPOFAE provider status.

- Code checkpoint: `6e6d23bae40ea4ab3e7f9d53370e8d6e560d15b6` (documentation reconciliation commit follows).
- Fixed provider roster: Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, Hibachi. cTrader is retired.
- MPOFAE provider-session route is present in `worker.mjs`: authenticated ticket issuance at `/v1/auth/mpofae-websocket-ticket` and downstream WSS at `/ws/mpofae-market-data`.
- Lighter, Strike, Alcor and Hibachi adapters are connected to `MpoFaeProviderSession`. Strike's current official L3 docs describe public unauthenticated access and no closed-beta restriction; its ToS §13 leaves raw-feed redistribution versus derived analytics insufficiently specific, so do not conflate public access, raw rebroadcast rights, and derived analytical use. Strike zero-cost/catalogue/mapping/runtime gates remain separate. Lighter, Alcor and Hibachi retain their own source-rights/zero-cost gates. No production provider feed is approved by this implementation status.
- Binance Spot is the implemented Binance market-data scope. Binance perpetual is not integrated. BiQuote provides indicative L1 quotes only; it does not provide executed trade prints or MBO in this contract.
- cTrader classes/bindings and legacy shutdown hooks may remain for migration compatibility, but cTrader is not an active provider, readiness requirement, or roster member.
- The 25-indicator matrix is in `docs/MPOFAE_INDICATOR_PROVIDER_MATRIX.md`. Most indicators are not implemented; parser presence is not indicator availability.
- Stage 1 remains OPEN/RED. Successful CI, APK build, deployment, health checks, or upstream smoke do not prove Worker-to-Android same-event delivery or physical-device E2E.

Current production activation requires all applicable source-rights, zero-cost, catalogue, mapping, account-control, WSS integrity, and Android acceptance gates. Keep feeds OFF until those gates are independently verified.

---

# Cloudflare-native backend

This is a deployed, isolated backend target. It does not replace the existing
production ingress/origin Workers and does not yet redirect browser or Android
traffic. The Vercel frontend preview is a separate deployment and is not proof
of a working WSS data path.

## Implemented runtime

- `GET /health`: process health only; it does not claim data-plane readiness.
- `GET /ready`: requires D1 schema, Durable Object binding, Firebase verifier
  configuration, owner UID and an exact CORS allowlist.
- `GET /v1/biquote/instruments`: Firebase-authenticated canonical catalogue,
  filtered by active provider mapping and user entitlement.
- `POST /v1/auth/websocket-ticket`: Firebase ID-token signature, issuer,
  audience, expiry, disabled-user and revocation checks; short-lived,
  single-use, SHA-256-stored tickets bound to entitlement and request Origin.
- `GET|POST /v1/owner/websocket/server`: shared Server Master state in D1.
  Default state is OFF. ON is rejected until BIQUOTE source approval is enabled.
- `/ws/biquote-quotes`: routes authorized downstream sockets to one global
  Durable Object hub. The hub multiplexes multiple canonical instruments over
  one BIQUOTE SignalR upstream connection.
- `QuoteSubscriptionRegistry` is integrated into `BiquoteQuoteHub`. It tracks
  authenticated consumer leases, canonical identities and raw provider symbols;
  deduplicates shared wire subscriptions; prevents cross-venue symbol aliasing;
  and fans a provider tick only to consumers mapped to that raw symbol.
- Provider Subscribe/Unsubscribe calls wait for SignalR invocation ACKs and
  reconcile the provider's `GetSubscriptions` state before local wire state
  is treated as confirmed.
- Durable Object restart recovery rebuilds demand from accepted WebSocket
  attachments. Provider disconnect or uncertain subscription state fails
  closed and forces downstream reconnect rather than presenting stale live
  data as current.
- Last-consumer release sends Unsubscribe; an empty hub stops its upstream.
  Server Master OFF closes downstream sockets and stops the upstream.
- Only indicative bid/ask/mid data is exposed. Raw provider symbols, volume,
  last price and fabricated OHLCV are not exposed.

## Capacity and acceptance limits

The runtime now has multi-symbol multiplexing logic; the older statement that
the registry was not integrated is obsolete. This does **not** establish a
validated maximum number of simultaneous symbols, consumers, or tick fan-out
rate. The implementation currently uses one global Durable Object instance
and one global provider lease. No 150+ symbol capacity claim is made.

The checked-in Node regression tests cover registry invariants, multi-symbol
subscribe sequencing, shared-symbol fan-out, ACK/reconciliation behavior,
restart demand reconstruction, final-consumer unsubscribe and Server Master
socket shutdown. Cloudflare Vitest runtime tests exercise the actual Worker /
Durable Object routing and fail-closed defaults. These tests are not a live
BIQUOTE provider acceptance test.

A real provider acceptance run still requires a permitted provider session and
must verify: SignalR handshake; multiple-symbol Subscribe ACK; provider
GetSubscriptions parity; actual ReceiveTick delivery for distinct symbols;
same-symbol fan-out; reconnect/recovery; final-consumer Unsubscribe; Server
Master OFF drain; and sustained-load behavior. Provider limits for concurrent
symbols, subscription rates and reconnect behavior must be confirmed from
authoritative provider terms/support before choosing a production capacity
target.

## D1 state

The D1 database is provisioned in APAC and its schema has been applied and
read back. Tables separate canonical instrument identity, provider symbol
mappings, entitlements, one-time WebSocket tickets, shared Server Master state,
and provider hub lease fencing. The production catalogue, mappings and
entitlements remain empty until an owner-approved BIQUOTE bootstrap is
performed. Do not seed fixtures or sample quotes into production D1.

## Deliberate fail-closed defaults

- `BIQUOTE_SOURCE_APPROVED=true` in Wrangler configuration, based on the BIQUOTE Terms of Use supplied for this project (last updated 30 September 2026). DEZZTA CHART uses BIQUOTE internally; it does not sell, redistribute, sublicense, bulk-export, or expose the raw feed through a public API. Provider data rights remain limited to the rights BIQUOTE itself holds.
- Server Master starts OFF.
- No synthetic quote fallback.
- No production frontend or Android endpoint cutover.
- No secrets are committed to GitHub.
- No provider activation or paid capacity has been provisioned.

## Separate OHLCV WebSocket deployment path

The chart's OHLCV stream is a separate service contract from the BIQUOTE quote
hub:

- The frontend OHLCV client connects to `/ws/market-data` and uses
  `VITE_MARKET_DATA_API_BASE_URL`.
- The deployed Cloudflare-native Worker exposes both `/ws/market-data` and
  `/ws/biquote-quotes`; OHLCV uses `OhlcvHub` and D1 control/ticket/mapping
  tables. Keep the two frontend client contracts separate.
- The deployed origin Worker `dezzta-chart-wss-origin` has a production
  Service Binding named `FASTAPI_BACKEND` targeting
  `dezzta-chart-native-backend`. It forwards REST and WebSocket requests and
  rejects failed WebSocket handshakes.
- The deployed public ingress Worker `dezzta-chart-public-wss` has a
  production Service Binding named `PRODUCTION_ORIGIN` targeting the origin.
  Its `workers.dev` endpoint is disabled and no public route/custom domain is
  currently enabled. The chain is deployed but intentionally not publicly
  reachable.
- The OHLCV data plane supports authenticated ticket issuance, owner control,
  `/v1/ohlcv` snapshot reads, `/ws/market-data`, and a private
  `/internal/ohlcv/ingest` endpoint. That endpoint is an ingest interface, not
  a provider adapter. No real upstream provider has been approved or connected,
  so live OHLCV delivery is not yet end-to-end verified.

Do not point the OHLCV client at the BIQUOTE-only route. Do not enable public
ingress until Firebase secrets, exact CORS origins, an approved real data
source, provider rights, ingest authentication, and populated production
catalogue/entitlements are verified.

## Pre-Stage-6 completion gate (BIQUOTE Server Master remains OFF)

The following are part of the 99% engineering/configuration completion and must
be finished before the APK reaches Stage 6. They do not require enabling the
BIQUOTE provider or turning Server Master ON:

1. BIQUOTE source approval is already enabled in Wrangler from the supplied Terms of Use. Keep the D1 Server Master OFF during pre-Stage-6 work; source approval is not the same as activating the live provider connection.
2. Configure the public Firebase client settings in the Vercel Preview and
   Android build environments: `VITE_FIREBASE_API_KEY`,
   `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, and
   `VITE_FIREBASE_APP_ID`. These are client identifiers, not provider secrets.
3. Configure the matching Worker secrets `FIREBASE_PROJECT_ID`,
   `FIREBASE_WEB_API_KEY`, and `WEBSOCKET_OWNER_UID` through Cloudflare
   secret storage. Configure `OHLCV_INGEST_SECRET` separately only after a
   real provider adapter and its approved credentials are ready. Never put
   server values in Vite variables or Git.
4. Set `CORS_ALLOWED_ORIGINS` to the exact stable Vercel app origin(s); verify
   preflight, REST catalogue, ticket issuance, and browser WSS origin handling.
5. Configure the two frontend endpoints independently in Vercel and
   Android: `VITE_MARKET_DATA_API_BASE_URL` must target the public OHLCV
   ingress (`/ws/market-data`), and `VITE_BIQUOTE_API_BASE_URL` must target
   the BIQUOTE ingress (`/ws/biquote-quotes`). They may share a public origin
   only after both routes are explicitly published and tested. Do not use an
   internal Worker hostname or the retired FastAPI target for OHLCV. Verify
   authenticated ticket issuance and WebSocket handshakes for each route.
6. Bootstrap only an owner-approved, real BIQUOTE catalogue, provider symbol
   mappings and explicit entitlements into production D1 while Server Master
   remains OFF. Validate canonical identity uniqueness, venue mapping,
   validity windows and entitlement isolation. Never seed fixtures or sample
   quotes into production.
7. Complete all local/runtime regression tests, frontend tests, Android build,
   security scans, and preview integration checks. Record evidence against
   each acceptance item; do not infer readiness from a green build alone.

## Stage-6 activation window (the remaining operational 1%)

Only after the pre-Stage-6 gate is complete and the owner is present:

1. Keep the terms-based BIQUOTE source approval enabled and turn Server Master ON only for a controlled
   verification window.
2. Verify real SignalR handshake, multi-symbol Subscribe ACK,
   `GetSubscriptions` parity, real `ReceiveTick` delivery for distinct
   symbols, same-symbol fan-out, reconnect/recovery, final-consumer
   Unsubscribe, and sustained-load behavior.
3. Turn Server Master OFF; verify downstream sockets close, provider upstream
   stops, and the provider lease is removed. Keep BIQUOTE disabled afterwards
   until the approved release cutover.
4. Promote the frontend only after the Stage 6 evidence is complete.

A successful Worker deployment, Vercel Preview deployment, CI run, or
`/health` response is not production WSS acceptance.


## Binance Spot adapter foundation (read-only; not connected)

The branch now contains `binance-spot-adapter.mjs`, a pure parser for Spot
trade, kline, book-ticker and diff-depth messages, plus deterministic
snapshot/diff order-book primitives. It requires an explicit symbol allow-list,
preserves decimal strings, derives taker side from the buyer-is-maker flag,
keeps provider arrival order, and returns a resynchronization state on a
sequence gap. Its fixture tests are wired into the main CI workflow.

This component is not yet wired to a network socket, private ingest route,
Durable Object, D1 mapping, or Android client. It does not establish a live
Binance connection. Existing OHLCV contract identity remains derivatives-
oriented (`seriesType=contract`); do not map Binance Spot into that contract.
A separate canonical Spot identity and provider-approval/terms gate are still
required before any ingest path can be enabled.

## Separate Binance Spot identity and OFF-by-default control

`spot-instrument-contract.mjs` defines a separate `binance_spot / SPOT / spot`
identity with an explicit symbol allow-list and canonical instrument UUID. Parsed
trade, kline, book-ticker and depth events can be bound only to the matching
canonical Spot instrument. It cannot be normalized as the existing OHLCV `seriesType=contract` identity.
Migration `0007_spot_market_data_foundation.sql` adds a dedicated Spot mapping
table and a singleton control initialized to OFF; it seeds no instruments and
does not create an ingest route. Both Binance approval variables in Wrangler
remain explicitly false pending provider-terms and source review.

This is a data-model foundation only. No public provider socket, private ingest,
Durable Object consumer, or Android subscription is enabled by these files.

The Spot foundation has dedicated CI coverage for the identity allow-list, migration
SQL constraints, SQLite foreign-key integrity, schema mirror parity, and the
approval/control defaults remaining OFF. The SQLite migration test executes
against an in-memory database; it does not contact Binance or Cloudflare.

## Binance Spot live data path — code implemented, production OFF

The Spot upstream and downstream now share the single `SPOT_HUB` Durable Object instance. The owner-only `/v1/owner/spot/upstream` route starts, stops and reports the read-only upstream. The helper uses Binance's public market-data-only WSS and REST hosts; it does not use API keys, signed requests, user-data streams, account endpoints or order endpoints.

The upstream currently subscribes to one selected high-frequency symbol using `aggTrade`, `depth@100ms` and `kline_1m`. It buffers diff-depth events, obtains a REST snapshot, requires the first update to bridge the snapshot ID, and restarts synchronization on sequence gaps. Best bid/ask is derived from the synchronized depth book. Recent events are kept in a bounded in-memory ring instead of writing every market tick to Durable Object SQL.

The Free-tier-oriented hard limits are one high-frequency symbol and 1,200 upstream messages/minute. The upstream stops when the message cap is exceeded. The same Durable Object owns the upstream and downstream sockets to avoid a second continuously active 128 MB Durable Object. This is a quota-planning design, not proof of account-level zero cost.

`benchmark-binance-spot-live.mjs` measures real public Binance WSS trade/bookTicker/depth events and REST depth snapshot synchronization from the GitHub Actions runner. It does **not** measure the Cloudflare-to-Android end-to-end path. The CI run must complete on the exact latest commit and the artifact must be inspected before claiming a live benchmark pass.

Production remains fail-closed: source approval, provider-terms verification, zero-cost billing verification and D1 Spot control are all OFF. Migration `0008` remains unapplied to production, no deployment was performed, and no Android physical-device live test has been claimed. Keep the public ingress and Spot activation disabled until the account's Free plan and usage budget are independently verified and Stage 6 is authorized.