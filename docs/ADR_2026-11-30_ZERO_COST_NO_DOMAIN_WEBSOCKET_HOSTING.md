# ADR — Zero-cost, no-domain WebSocket hosting feasibility
**Date:** 30 November 2026  
**Repository branch:** `work/batch134-websocket-evidence-reconciliation`  
**Decision status:** Research decision; implementation and production acceptance remain open  
**Constraint:** no domain purchase, no paid plan, no paid overage, one Android device, no owner PC/laptop  
**Deadline:** 24 December 2026 (24 calendar days remaining at this review)

## 1. Decision summary

Do not purchase a domain. The existing named Cloudflare Tunnel deployment recipe is not usable as written because it requires an active Cloudflare DNS zone, a named Tunnel and an owner-controlled Linux/Docker host. The connected Cloudflare account currently has zero active zones and zero named Tunnels; no owner backend host is connected.

The best no-domain Cloudflare route to investigate is a Worker published on the account's existing `workers.dev` subdomain. Cloudflare explicitly provides this hostname without onboarding a custom domain. It is public, but Cloudflare positions it for personal/hobby workloads rather than business-critical service. The current application proof Worker is synthetic-only, has `workers_dev=false`, and is not production market-data ingress. Do not deploy it as production.

A major new feasibility finding: Cloudflare Python Workers are GA and Cloudflare documents FastAPI support through its ASGI adapter. This could allow the backend API to run on Workers without a separate Linux host. However, the official FastAPI integration page does not explicitly certify FastAPI WebSocket-route compatibility, and the existing backend depends on environment-specific services (Firebase Admin, Redis, local SQLite and provider libraries). A minimal FastAPI-ASGI WebSocket runtime proof and a dependency-portability audit are mandatory before selecting this architecture.

## 2. Current verified account/repository facts

- Cloudflare account inventory: one Worker named `dezzta-chart-runner-relay`; zero active DNS zones; zero named Tunnels; zero deployed Durable Object namespaces in the connected account inventory.
- The relay Worker is a GitHub runner preflight relay. It is not the market-data API and does not proxy the chart's FastAPI WebSocket.
- Existing Cloudflare config: `cloudflare/wrangler.jsonc` names `dezzta-chart-synthetic-proof`, points to `proof/worker.mjs`, sets `workers_dev=false` and `preview_urls=false`, and declares a synthetic Durable Object binding/migration.
- The proof Worker explicitly identifies itself as synthetic-only and is not connected to production FastAPI, Firebase, a market-data provider or the chart UI.
- Existing Tunnel Compose file: `cloudflare/tunnel/compose.yaml`. It runs FastAPI plus cloudflared, uses a local token file, and persists SQLite in a named Docker volume. The runbook requires an existing domain/zone and a Linux/Docker host.
- Backend production configuration requires `APP_ENV=production`, `REDIS_URL` using TLS (`rediss://`) with ACL username/password, and `FIREBASE_PROJECT_ID`. Databento credentials/live/historical access and durable ACK are disabled by default.
- Vercel account has two Hobby projects: frontend `dezzta-chart` and FastAPI `dezzta-chart-ws-poc`. Both currently have SSO Protection enabled; the backend project protects all deployments. The read-only environment-variable listing returned zero visible and zero hidden production variables for both projects. Their latest deployments for commit `e70fafdd2acb461075cf5e7aeed1e260beec7933` are CANCELED (ignored build step); no deployment was started in this review.
- PR #18 remains open/unmerged. Latest head at review start: `e70fafdd2acb461075cf5e7aeed1e260beec7933`. The last terminal full CI success remains exact SHA `7a040ff90eb43f0f9bb6f4512d963bcb50eb5cac`, run [#46351807715](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46351807715), 43/43 steps. That run does not validate later documentation commits or production hosting.

## 3. No-domain hosting options

### Option A — Cloudflare Workers on workers.dev (preferred investigation path)

Advantages:
- A `workers.dev` subdomain is supplied by Cloudflare; no domain purchase or DNS zone is required.
- Cloudflare Workers support WebSocket server endpoints.
- Durable Objects provide a coordination point and persistent SQLite-backed state for sessions/replay.
- Cloudflare Python Workers are GA; Cloudflare documents FastAPI via `workers.asgi`.
- Keeps Cloudflare as the selected platform and removes the requirement for a customer-managed always-on Linux host if the required application components can be ported to Workers bindings.

Hard gates:
- The official FastAPI-on-Workers page demonstrates HTTP routes, not a FastAPI WebSocket route. Verify the actual ASGI WebSocket handshake, receive/send, disconnect, reconnect and lifecycle in a dedicated local workerd/CI proof before porting application logic.
- Audit every backend dependency for Pyodide/Python Workers compatibility. Do not assume `firebase_admin`, Redis TCP clients, local filesystem SQLite, Databento SDK or arbitrary native extensions work unchanged.
- Replace local persistent-file assumptions with Cloudflare-native storage bindings. A plausible split is D1 for relational registry/entitlement data and Durable Objects SQLite for per-series coordination, replay and receipts; this needs schema, transaction and quota review.
- Firebase token signature/issuer/audience/expiry validation can be investigated using supported HTTPS/JWKS flows. Revocation/disabled-user semantics must be proven against Firebase's supported API; do not silently weaken the current `check_revoked=True` requirement.
- No live provider has yet passed the zero-cost usage-rights and technical-compatibility gate.
- The existing account Worker config must not be changed or deployed until the new worker has exact-SHA tests, an explicit resource/quota model and rollback evidence.

### Option B — Vercel Hobby FastAPI WebSocket (fallback candidate, not selected)

Vercel announced WebSocket support GA on 20 October 2026. Its current Python guidance documents FastAPI/ASGI WebSockets on Fluid compute. On Hobby, a Function request/connection is limited to 300 seconds; connections close at the configured maximum duration, so clients must reconnect and restore state from durable external storage.

This is technically more viable than older Vercel limits pages suggest; the October 2026 GA announcement supersedes the stale February 2026 limits text that said WebSockets were unsupported. However:
- The existing Vercel FastAPI project currently has SSO Protection enabled for all deployments and no environment variables visible/hidden in the read-only listing.
- The latest deployment for the current source commit is CANCELED.
- The account has a recent history of deployment-limit pressure; do not spend deployment quota on speculative tests.
- Vercel Functions are not a persistent local-filesystem host. The backend must use external durable storage.
- The 300-second maximum means reconnect/replay is a required normal lifecycle, not an edge case.

Use only if Cloudflare Python ASGI WebSocket proof or dependency compatibility is not acceptable and the owner explicitly chooses this fallback. Do not disable SSO or deploy without explicit approval.

### Option C — Cloudflare Quick Tunnel (test-only)

A Quick Tunnel creates a temporary `trycloudflare.com` URL without a domain or Cloudflare account. It requires `cloudflared` and a local HTTP service. The URL stops working when the process stops. Cloudflare explicitly labels Quick Tunnels for development/testing, not production. It is not a stable solution for this owner because no PC/always-on host is available.

### Option D — Render Free (not suitable for production acceptance)

Render Free supports WebSockets, but the provider explicitly says Free instances are not for production. Free web services spin down after 15 minutes without inbound HTTP/WebSocket messages, can restart at any time, and have ephemeral local filesystems; they cannot attach persistent disks. Free Postgres expires after 30 days and has no backups. This cannot satisfy the current durable SQLite/persistent-volume/backup acceptance model.

### Redis free-tier note

Upstash currently lists a Free Redis allowance of 256 MB, 10 GB monthly bandwidth and 500,000 commands/month, described as suitable for prototypes/hobby projects. It is a possible bounded development dependency, not proof of production durability or SLA. Do not add a payment card, enable Pay-as-You-Go, or configure auto-upgrade. First calculate actual command use from ticket, guard and lease code; if quota headroom cannot be demonstrated, do not select it.

## 4. Cloudflare Free quota model

The current Cloudflare documentation lists:
- Workers Free: 100,000 requests/day, 10 ms CPU per invocation and 128 MB memory.
- Durable Objects Free: 100,000 requests/day (including WebSocket messages, RPC sessions and alarms), 13,000 GB-s/day, 5 million SQL rows read/day, 100,000 SQL rows written/day and 5 GB SQLite storage.
- Free-plan quota exhaustion stops the relevant operations until reset; it does not create unlimited free capacity.

The existing synthetic DO model uses 10-second ACKs and 20-second heartbeats. If each ACK writes a receipt row plus a lease row and each heartbeat writes one lease row:
- ACKs/day = 86,400 / 10 = 8,640.
- ACK row writes/day = 8,640 × 2 = 17,280.
- Heartbeats/day = 86,400 / 20 = 4,320.
- Heartbeat lease writes/day = 4,320.
- Total = 21,600 SQL row writes/day per continuously active consumer-series.
- Simplified SQL-write ceiling = 100,000 / 21,600 = 4.62 active consumer-series, before event inserts, compaction, alarms, ticket traffic and other account workloads.

This is a conservative arithmetic model, not measured capacity. Durable Object WebSocket messages also count as requests, so request headroom must be modelled separately. The design must preserve durable ACK/replay semantics; do not remove receipts merely to fit quotas. Measure and optimize ACK batching/lease renewal before any production traffic.

## 5. Five parallel work packages

| Work package | Deliverable | Acceptance test |
|---|---|---|
| A — Cloudflare runtime | Minimal FastAPI ASGI WebSocket proof on workers.dev-compatible Worker config | HTTP health, WSS 101, auth gate, echo/typed message, close, reconnect and exact CI run |
| B — Backend portability | Dependency/runtime compatibility matrix for all imported modules | No unsupported native/TCP/local-filesystem dependency on the production path; adapters tested |
| C — Identity/security | Firebase token verification, revocation and entitlement design for Workers | Real Firebase project E2E; invalid, expired, revoked, disabled and unentitled sessions denied |
| D — Durability/quota | D1/DO storage mapping, migration, receipts, replay, compaction and quota model | Restart/eviction/replay/restore tests; measured request, SQL read/write and GB-s headroom |
| E — Android/operations | Existing frontend client reconnect contract, WebView lifecycle matrix, APK and incident plan | Physical Android test, process recreation/network handover, alert/restore evidence and APK provenance |

No indicator implementation is included.

## 6. Stage 1 and Gate 10 boundary

Stage 1 remains **30/40 provisional**. Open owner-evidence criteria remain **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**. Gate 10 remains **0/10 and closed**. Stages 2–6 remain unauthorized until Stage 1 reaches 40/40 and the owner explicitly authorizes Gate 10 validation. This ADR awards no acceptance points.

The Cloudflare Python Workers path may remove the domain and owner-host prerequisites, but it does not automatically satisfy Firebase revocation, Redis replacement, persistent state, encrypted backup/key custody, public WSS, physical Android lifecycle, monitoring, incident recovery or provider-rights requirements.

## 7. Execution order against 24 December

- **30 Nov–3 Dec:** implement and test the minimal Cloudflare Python/FastAPI WebSocket proof; inventory backend imports and classify each dependency.
- **4–8 Dec:** select the storage/identity adapters only after proof; implement migration and unit/integration tests.
- **9–13 Dec:** integrate browser client and real Firebase project; validate WSS, ticket, entitlement, reconnect, replay and quota instrumentation.
- **14–17 Dec:** backup/restore, key custody, monitoring, alert, persistent-state and incident drills.
- **18 Dec:** evidence reconciliation; Stage 1 40/40 only if all ten owner-evidence criteria are actually satisfied; then owner-authorized Gate 10 validation.
- **19–23 Dec:** Stages 2–5 in prescribed sequence, with independent test/review/documentation work parallelized.
- **24 Dec:** Stage 6 APK build, signing, install and device acceptance.

**Schedule assessment:** high risk. The 24-day target is not guaranteed. The critical path is the Cloudflare ASGI WebSocket proof → portable identity/storage adapters → owner Firebase and provider acceptance → ten Stage 1 evidence gates. Parallel repository work cannot manufacture a free data license or owner-side credentials. No status color may be promoted without its acceptance evidence.

## 8. Official references reviewed

- Cloudflare Workers `workers.dev`: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- Cloudflare WebSocket API: https://developers.cloudflare.com/workers/runtime-apis/websockets/
- Cloudflare Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Python Workers GA: https://blog.cloudflare.com/python-workers-ga/
- Cloudflare FastAPI on Python Workers: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Cloudflare Quick Tunnels: https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/
- Vercel WebSocket GA: https://vercel.com/changelog/websocket-support-is-now-generally-available
- Vercel Python ASGI/FastAPI guidance: https://vercel.com/i/wsgi-vs-asgi
- Vercel Hobby plan: https://vercel.com/docs/plans/hobby
- Render Free limitations: https://render.com/docs/free
- Upstash Redis pricing: https://upstash.com/pricing/redis
- Firebase Spark/Blaze plans: https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- GitHub Actions public-repository runner policy: https://docs.github.com/en/actions/concepts/billing-and-usage

## 9. Actions taken in this review

- Read-only GitHub, Vercel and Cloudflare account inspection.
- Read-only source/configuration review of the Cloudflare proof Worker, Tunnel Compose/runbook, FastAPI settings, Redis configuration, Firebase identity adapter, Android APK workflow, Stage 1 matrix and PR #18.
- External documentation research as linked above.
- No DNS, Tunnel, Worker, Durable Object namespace, secret, Vercel protection setting, billing setting, production deployment or APK publication was changed.
- No production WebSocket or Stage 1 acceptance point is claimed.

## 10. Upstream Python ASGI WebSocket adapter source audit — 30 November 2026

This section records a source-level compatibility finding discovered after the initial hosting decision. It changes the implementation risk assessment; it does not award production acceptance.

### 10.1 What the official sources establish

- Cloudflare's FastAPI guide documents the Python Workers ASGI integration: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/. The upstream runtime also has a WebSocket adapter and tests a basic FastAPI echo route plus lower-level frame/disconnect/close behavior. That is evidence of basic WebSocket support, not proof that this application's authorization handshake, lifespan dependencies, replay/ACK semantics or Durable Object hibernation requirements are satisfied.
- The current upstream `cloudflare/workers-py` ASGI implementation contains a separate `process_websocket()` / `websocket()` path: https://github.com/cloudflare/workers-py/blob/main/packages/runtime-sdk/src/asgi.py
- The inspected upstream `workers/asgi.py` creates a `WebSocketPair` and calls `server.accept()` before invoking the ASGI application. Its ASGI `websocket.accept` is consequently a no-op; `websocket.close` closes the accepted socket. It supports text and binary receive frames, outbound text/binary frames, disconnect delivery and application close codes. Upstream tests cover a FastAPI text echo plus lower-level text/binary/empty-frame/disconnect/close/crash cases. The adapter does not provide pre-upgrade HTTP denial or ASGI subprotocol negotiation. Those are not used by the current DEZZTA v1 handshake (the FastAPI route itself accepts first, then validates its one-time ticket), so they are compatibility boundaries rather than immediate blockers. The material app-specific gap is that the generated WebSocket `entrypoint` path calls `websocket()` directly and bypasses `start_application()`; the current `backend/app/main.py` lifespan starts the shared Redis guard and optional publisher/replica/operations workers. The adapter also uses ordinary `server.accept()`, not Durable Object `acceptWebSocket()` hibernation.
- The inspected ASGI WebSocket path uses a regular accepted WebSocket pair; it does not itself demonstrate Durable Object Hibernation API integration. Cloudflare recommends Durable Objects and the Hibernation API for reliable long-lived coordinated WebSocket sessions: https://developers.cloudflare.com/workers/best-practices/

### 10.2 Engineering consequence

**Do not port the existing FastAPI `/ws/market-data` route unchanged by simply wrapping the current app in the generic Python Workers ASGI entrypoint.** Basic text/binary messaging and close codes are supported upstream, and the current v1 route already accepts the socket before validating its one-time ticket. The unresolved production blocker is lifecycle: the generic WebSocket entrypoint bypasses the app lifespan, while this backend starts the shared Redis guard and optional publisher/replica/operations workers there. Redis TCP compatibility, exact dependency/runtime pins, hibernation, and end-to-end replay/ACK semantics also require a separate proof.

The current project also does not pin a `workers-py` runtime version. The upstream `main` source inspection is a compatibility warning, not proof about every published package version. The exact version must be pinned before any runtime proof is considered reproducible.

### 10.3 Required proof before choosing a Python ASGI WSS path

A dedicated isolated proof must test, on the exact pinned runtime and local workerd version:

1. HTTP and WebSocket route dispatch to the same FastAPI app, including startup/shutdown lifespan behavior.
2. Pre-accept authorization denial, expired/replayed/wrong-series ticket behavior, and exact client-visible close semantics.
3. ASGI subprotocol negotiation requirements (or a documented protocol design that does not require subprotocols).
4. Text and binary frames, empty frames, ping/pong, malformed control messages, client/server close, disconnect delivery, cancellation and cleanup.
5. Concurrent clients, reconnect, process/runtime update, abrupt disconnect and long-duration soak.
6. Durable Object hibernation compatibility or a measured, bounded non-hibernating runtime cost model.
7. Firebase revocation checks, canonical entitlement checks, persistent ticket/receipt state and quota behavior.

Upstream's basic echo and frame tests are useful adapter evidence, but they do not satisfy these application-specific acceptance conditions.

A proof that only returns HTTP 200 or completes a single echo exchange is not enough for production acceptance.

### 10.4 Preferred architecture decision after this finding

Keep Cloudflare as the platform, but split the responsibilities rather than assuming the existing Python process can be transplanted unchanged:

- **Native JavaScript Worker + SQLite-backed Durable Object:** candidate for public `workers.dev` WSS ingress, connection lifecycle, hibernation, canonical event persistence, replay and durable consumer receipts.
- **Identity and entitlement:** must be implemented or adapted with supported Firebase token verification/revocation semantics and durable entitlement storage. Do not weaken the current `check_revoked=True` requirement.
- **FastAPI:** retain as a source of business logic only where its dependencies are compatible; otherwise port only the necessary HTTP/control-plane logic after a dependency audit. Do not assume Firebase Admin, Redis TCP, file-backed SQLite or native Python wheels run unchanged in Pyodide.
- **Redis:** do not make external Redis a hidden prerequisite for the Worker design. If a free Redis tier is evaluated, prove TLS/network compatibility, command budget, persistence and no-card/no-auto-upgrade terms first.
- **Provider:** live data remains disabled until a provider's zero-cost rights, expiry, attribution, rate limits and runtime compatibility are documented. Synthetic data must remain labelled synthetic.

This is an architecture direction for a proof, not authorization to deploy or a claim that the port is complete.

### 10.5 Zero-cost capacity correction

The current Cloudflare Durable Objects Free pricing page specifies 100,000 requests/day, 13,000 GB-s/day, 5 million SQLite row reads/day, 100,000 SQLite row writes/day and 5 GB total SQLite storage. Incoming WebSocket messages use a 20:1 request-billing ratio; SQL row writes are still counted separately. Free quota exhaustion stops the relevant operations until the daily reset. Source: https://developers.cloudflare.com/durable-objects/platform/pricing/

For the current synthetic cadence model, assuming one ACK every 10 seconds, two SQL writes per ACK (receipt + lease), one heartbeat every 20 seconds and one SQL lease write per heartbeat:

- ACKs/day = 86,400 / 10 = 8,640.
- ACK SQL writes/day = 8,640 × 2 = 17,280.
- Heartbeat SQL writes/day = 86,400 / 20 = 4,320.
- Modelled SQL writes/day = 21,600 per continuously active consumer-series, before event inserts, ticket state, alarms, cleanup, compaction and other traffic.
- The simple SQL-write ceiling is floor(100,000 / 21,600) = 4 continuously active consumer-series. This is a theoretical quota ceiling, not a safe capacity target. A production budget must reserve headroom and be based on measured rows written per operation.
- Hibernation reduces idle duration charges, but it does not eliminate SQL writes or message request accounting.

Therefore no multi-user capacity or “TradingView-like” stability claim is made from the Free quota alone. Use bounded admission, backpressure, explicit quota telemetry and fail-closed behavior; never configure paid overages.

### 10.6 Five workstreams audited in this continuation

| Workstream | Source evidence reviewed | Current conclusion |
|---|---|---|
| WebSocket protocol and client lifecycle | FastAPI route, ticket flow, snapshot/replay/ACK loop, page visibility/offline lifecycle | Repository design exists; production runtime and device E2E remain open |
| Backend identity and entitlement | Firebase Admin verifier, `check_revoked=True`, canonical instrument entitlement store | Source implementation exists; owner Firebase project E2E and portable Worker identity adapter remain open |
| Cloudflare ingress/runtime | Account inventory, Wrangler synthetic proof, workers.dev docs, upstream Python ASGI implementation | No public app WSS deployment; Python ASGI adapter requires dedicated compatibility proof |
| Storage, Redis and quotas | Production settings, Redis TLS/ACL configuration, DO pricing and quota arithmetic | CI fixtures are not owner-host evidence; DO free write budget is a key constraint |
| Android/release and operations | Capacitor APK workflow, client lifecycle hooks, CI status and artifact policy | Build workflow exists; current-head APK and physical-device acceptance are not verified |

### 10.7 Actions and boundaries

- Read-only source inspection and official documentation research only.
- No production Worker, DO namespace, DNS, Tunnel, secret, billing, Vercel protection or deployment was changed.
- No Android APK build was dispatched; the available GitHub connector does not expose a workflow-dispatch action.
- No new CI run is claimed for the current PR head.
- Stage 1 remains 30/40 provisional; criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 remain open. Gate 10 remains 0/10 and closed.
- Stages 2–6 remain gated; no indicator implementation is authorized.


---

## 8. Evidence refresh — 1 December 2026

This addendum supersedes only the account-inventory and hosting-feasibility observations above where newer evidence is available. It does not change the original decision not to deploy an unaccepted production endpoint.

### 8.1 Read-only Cloudflare account inventory

The connected Cloudflare API was queried read-only on 1 December 2026. Results:

| Resource | Current result |
|---|---:|
| Account Workers subdomain | `deszztagd377.workers.dev` |
| Worker scripts | 2 |
| Existing scripts | `dezzta-chart-runner-relay`, `dezzta-chart-wss-lifetime-probe` |
| Durable Object namespaces | 0 |
| Named Tunnels | 0 |
| DNS zones | 0 |
| Existing worker.dev routes | Enabled for both existing scripts |
| Existing worker preview routes | Disabled for both existing scripts |

Neither existing Worker is the DEZZTA application WebSocket ingress. The runner relay is a CI dispatch relay; the lifetime probe is synthetic-only. No resource was created, changed, or deployed during this inventory.

The account does have a usable workers.dev subdomain. This corrects any interpretation that the account lacks a public Cloudflare hostname. It does **not** establish a production-grade hostname: Cloudflare explicitly recommends a Worker route or custom domain for production and describes workers.dev as intended for personal/hobby workloads, not business-critical services.

### 8.2 Python Workers / FastAPI correction

Current Cloudflare documentation confirms:
- FastAPI is supported on Python Workers through Cloudflare's ASGI adapter.
- Python Workers execute through Pyodide and expose Cloudflare bindings.
- The FastAPI guide demonstrates HTTP routes and does not document a FastAPI WebSocket route, receive/send lifecycle, or disconnect semantics.

Therefore, FastAPI package availability is not proof that the existing FastAPI WebSocket endpoint can be ported unchanged. A dedicated runtime acceptance test must establish an actual ASGI WebSocket scope, handshake, receive, send, disconnect, reconnect and bounded lifetime before this option can be selected.

### 8.3 Architecture decision refined

The preferred engineering target remains a Cloudflare-native ingress with a Durable Object coordination layer, because the app needs authenticated long-lived sessions, per-series coordination, durable replay and ACK receipts. A public Worker URL is a hosting prerequisite, not proof of application behavior.

The next implementation must be a separate, non-production candidate with:
1. Explicit production route contract: `/health`, `/v1/auth/websocket-ticket`, `/ws/market-data`.
2. A real Cloudflare WebSocket handshake and bidirectional frames in pinned local workerd.
3. A Durable Object SQLite schema and transactional event/receipt tests.
4. Firebase identity and revocation semantics preserved; no fixed synthetic subject and no auth bypass.
5. Entitlement checks bound to canonical instrument/series identity.
6. Reconnect, replay, ACK, sequence continuity, retention and restart/eviction recovery.
7. Free-tier request, row read/write, storage and duration budget tests.

The candidate must not be published as production on workers.dev merely to obtain a public URL. Cloudflare's documented workers.dev positioning makes it unsuitable as the final business-critical service endpoint. Do not create a custom domain, named Tunnel, Durable Object namespace, Worker deployment, or paid resource without a separately reviewed zero-cost acceptance case.

### 8.4 Exact remaining proof boundary

| Claim | Acceptance evidence required |
|---|---|
| Cloudflare WSS transport | Real public WSS handshake and bidirectional frames on the selected endpoint |
| Authentication | Real Firebase-issued token, signature/issuer/audience/expiry and revocation behavior |
| Authorization | Real owner entitlement and canonical series binding |
| Durability | Durable event and consumer receipt survive DO eviction/restart and replay correctly |
| Client | Actual Android client connects, reconnects and resumes with fresh token/ticket |
| Operations | Free-tier budget, quotas, monitoring and recovery procedures are demonstrated |

Local Miniflare/workerd tests remain valuable but do not satisfy the public endpoint, real Firebase owner identity, or Android-device acceptance rows.

### 8.5 Updated schedule assessment

The 24 December 2026 target is 23 calendar days away as of this evidence refresh. Completing all six stages by that date is not currently a schedule-backed commitment: the production hosting topology, Firebase owner-identity acceptance, durable production state, ten outstanding Stage 1 criteria, Gate 10, and Stages 2–6 remain sequential dependencies. The schedule must be re-estimated from measured work after the Cloudflare candidate has a complete local runtime proof. Do not shorten acceptance criteria to fit the date.


---

## 9. Zero-cost implementation audit — 12 December 2026

This addendum records a source-level portability audit. It does not authorize production deployment or change any production resource.

### 9.1 Zero-cost policy is absolute

- No paid Cloudflare plan, paid overage, paid database/cache, paid hosting, domain purchase, or paid provider subscription is allowed.
- All candidate services must remain within their published Free quotas. Configure hard spending limits where the platform supports them; never enable automatic paid upgrades.
- A Free tier is not an availability/SLA guarantee. Quota exhaustion, platform eviction, account restrictions, and provider terms must be included in the failure model.
- Real market data is accepted only when the source explicitly permits the intended use at zero cost. A synthetic fixture, demo feed, or undocumented free trial is not a production data source.

### 9.2 Actual backend portability findings

The current FastAPI application is not a thin HTTP/WebSocket handler. The inspected `backend/app/main.py` imports and wires filesystem-backed SQLite stores, Redis-backed ownership/ACK/replay services, Firebase Admin identity verification, cryptographic operations, provider supervisors and multiple background services. `backend/requirements.txt` currently includes `firebase-admin`, `redis`, `cryptography`, `websockets`, and `uvicorn[standard]` alongside FastAPI.

The isolated `cloudflare/python-asgi-proof` demonstrates a real local-workerd ASGI WebSocket handshake, bidirectional text/binary frames, disconnect and reconnect behavior. It intentionally imports none of the production services. It therefore proves the adapter's basic transport behavior only; it does not prove that the monolithic backend or its dependencies can run in Python Workers unchanged.

### 9.3 Selected zero-cost direction

Do not try to deploy the existing Docker/FastAPI/Redis/SQLite stack onto a platform that does not provide its required runtime semantics. Do not keep the origin Worker pointed at an empty target. The next engineering candidate is a Cloudflare-native, separately implemented OHLCV service using:

- Workers Free for HTTP/WSS ingress, subject to its 100,000 requests/day and 10 ms CPU/invocation limits;
- SQLite-backed Durable Objects for long-lived WebSocket ownership, hibernation, per-series coordination and durable per-object state, subject to Free-plan request, storage, SQL-write and duration quotas;
- D1 only for relational metadata that needs shared lookup, avoiding a hot write path where Durable Object SQLite is more appropriate;
- Web Crypto/JWKS-based Firebase token verification only after issuer, audience, signature, expiry and revocation semantics are demonstrated against the actual Firebase project;
- provider adapters that remain OFF until a real source has documented zero-cost rights and passes live acceptance.

This is a port of the production contract and state model, not a claim that Python dependencies are portable. The Cloudflare-native OHLCV candidate must implement the existing `/ws/market-data` contract and its authentication, entitlement, snapshot/replay/ACK, sequence, reconnect and OFF/drain semantics. It must not reuse the BIQUOTE `/ws/biquote-quotes` route or conflate the two data products.

### 9.4 Required proof before production ON

1. Exact-source local workerd tests for every HTTP route and the real OHLCV WebSocket contract, not an echo-only fixture.
2. Firebase-issued token verification and revocation/disabled-user tests using the owner's real project configuration; no fixed subject or bypass.
3. Durable Object eviction/restart, hibernation, multi-client fan-out, per-series isolation, replay, ACK, duplicate suppression and lease recovery tests.
4. A quota model derived from actual event/message/write cadence, plus load tests that stay within the Free limits with explicit headroom. No unverified concurrency claim.
5. A permitted zero-cost real provider with verified symbol mapping, reconnect behavior and actual frames. If none exists, live data acceptance remains blocked; do not substitute fabricated frames.
6. Public endpoint handshake, browser acceptance and Android lifecycle acceptance on the selected free hostname, plus OFF/drain verification and rollback.

Until all six gates pass, report the service as engineering-in-progress and keep provider approval and Server Master OFF. A local workerd pass, CI green, Worker deployment, or `/health` response is not a production WSS acceptance.
