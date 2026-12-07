# Batch 236 — Production Switch, Ingress-Origin, and Zero-Cost Red-Team Closeout

Date: 7 December 2026
Branch: `work/batch182-websocket-server-master-switch`
PR #20: OPEN / DRAFT; no merge
Parent: Batch 235
Scope: new source-level audit of the production switch, provider lifecycle, Cloudflare ingress boundary, and current Free-plan constraints. No deployment, resource creation, billing mutation, provider activation, or APK release.

## Executive decision

This batch performs a distinct source-level production audit rather than repeating the already-green local ASGI fixture or earlier CI run.

**Selected production architecture:** retain the existing FastAPI backend as the behavioral/security authority and use the already-authored Cloudflare JavaScript ingress only when a qualifying HTTPS origin is configured and publicly reachable. Do not promote the isolated Python ASGI fixture into production: its dependency, identity, state and lifecycle parity are still unproven.

**Critical origin distinction:** the ingress source accepts only a syntactically valid HTTPS origin. A literal `http://` origin is rejected. The user's earlier statement that an HTTP(S) origin URL had been sent is not enough to infer its exact value or whether it is configured. The retrieved checkpoint does not contain that literal URL. The live inventory recorded in Batch 234 showed the production ingress Worker absent and no configured production origin. Therefore the precise URL must not be described as absent from every past conversation; the verified blocker is that no deployed ingress + configured HTTPS origin + public WSS acceptance is evidenced.

No production WSS acceptance is awarded by this batch.

## 1. Five-lane scope and evidence

### Lane 01 — Scope, definitions, dependencies

Inspected current PR #20 source on `work/batch182-websocket-server-master-switch`:

- `backend/app/config.py`
- `backend/app/main.py`
- `backend/app/shared_guard.py`
- `backend/app/websocket_server_control.py`
- `backend/app/provider.py`
- `backend/tests/test_websocket_provider_lifecycle.py`
- `backend/tests/test_shared_guard.py`
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `src/components/WebSocketServerControl.tsx`
- `src/services/websocketServerControl.ts`

The source has two independent controls:
1. **WebSocket Server Master:** global gateway admission and source-provider lifecycle.
2. **Second-timeframe switch + allowlist:** separate permission for second-based intervals.

The seconds switch defaults to `false`, and its allowlist defaults empty. Configuration rejects inconsistent enable/allowlist combinations. The server master uses shared Redis state in production; startup requires the Redis-backed control methods and fails startup if that shared control is not available. The Redis state is initialized with `HSETNX` and production default `enabled=false`, so an existing owner state is not overwritten on restart.

Non-production tests deliberately use a process-local control initialized ON to exercise provider lifecycle. This is a test/development fixture behavior, not evidence that production starts ON. Production acceptance remains OFF by default.

### Lane 02 — Architecture, security, cost and operations

#### Server Master and provider lifecycle

Verified source behavior:

- Provider lifecycle transitions are serialized by an `asyncio.Lock`.
- Source-role backend starts the provider only when the shared desired state is ON.
- Gateway replicas do not create a second provider session.
- Shared-state read failure is fail-closed: local WebSocket clients are drained and provider reconciliation receives OFF.
- Owner OFF wakes the local control loop; remote replicas reconcile on a 10-second polling bound.
- Local sockets are closed before waiting for a potentially slow provider shutdown.
- An unconfirmed upstream stop retains the provider source handle and the degraded state; restart is not allowed until stop confirmation is obtained.
- New ticket issuance and WebSocket handshake paths independently read the global switch and reject when OFF.
- The UI deliberately reports `ON diminta` / `OFF diminta`, not “provider stopped” or “all replicas applied”. The UI footnote distinguishes desired state from actual convergence.

The 10-second value is a polling interval, not a guarantee that every remote replica and upstream SDK has stopped within exactly 10 seconds. SDK stop latency and a currently running lifecycle operation can extend convergence. This is correctly treated as bounded eventual reconciliation, not instantaneous shutdown.

#### Cloudflare ingress security boundary

Source inspection confirms an explicit route/method allowlist:

| Route | Allowed method |
|---|---|
| `/health` | GET |
| `/v1/auth/websocket-ticket` | POST |
| `/v1/owner/websocket/server` | GET, POST |
| `/ws/market-data` | GET + WebSocket Upgrade |

Other routes are not exposed. Query parameters are restricted per route; the owner-control route accepts none. Credential-like query keys are rejected. The owner bearer identity is forwarded through the HTTPS Authorization header, not a query string. Non-WebSocket routes reject unexpected Upgrade headers; the market-data route requires WebSocket Upgrade. Redirects are manual and upstream failures are normalized to a bounded 502 response.

The configured origin validator rejects:
- non-HTTPS protocols (including plain `http://`);
- username/password embedded in the URL;
- path other than empty or `/`;
- query or fragment;
- localhost, private IPv4 ranges, loopback, local-only names, literal IP addresses and `.workers.dev` hostnames;
- ingress loops.

A syntactically valid URL is not proof that the host is reachable, is the correct FastAPI service, or has valid TLS. Those require live acceptance tests.

#### Python Worker portability

Batch 235's decision remains unchanged: keep the Python Worker ASGI proof isolated. Official Cloudflare support for Python Workers, ASGI and TCP sockets does not prove compatibility of the exact redis-py, Firebase Admin, cryptography, provider SDK, background lifecycle or durable storage assumptions. The production FastAPI backend still uses SQLite stores, thread handoffs and Redis-backed shared guards; the Python Worker filesystem is ephemeral and Python `threading`/`multiprocessing` are not functional there.

#### Zero-cost quota envelope

Current official Cloudflare Workers limits reviewed for this batch:

- Free requests: 100,000 per account per day.
- Free CPU time: 10 ms per invocation.
- Memory: 128 MB.
- Simultaneous outgoing connections: 6 per request.
- WebSocket message size limit: 32 MiB.

Planning arithmetic:
- (100{,}000 / 86{,}400 = 1.1574) requests/second as a uniform daily average.
- A 50% headroom reserve gives a planning ceiling of 50,000 requests/day, or (0.5787) requests/second averaged over 24 hours.

This is a conservative planning envelope, not an observed traffic rate or concurrency guarantee. WebSocket message events must not be naively counted as independent HTTP requests without checking the applicable runtime accounting. Other Workers on the same account consume the same account-level request budget. Free limits are ceilings, not a promise of unlimited operation.

No deployment is justified by this quota calculation. No paid fallback or automatic upgrade is allowed. Account-wide zero-cost remains unverified because Batch 234's read-only billing permission gap and usage-model discrepancy remain unresolved; no billing setting was changed.

Official references:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/runtime-apis/websockets/
- https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/
- https://developers.cloudflare.com/workers/languages/python/stdlib/
- https://developers.cloudflare.com/hyperdrive/examples/python-workers/
- https://redis.io/docs/latest/develop/clients/redis-py/async/
- https://github.com/firebase/firebase-admin-python/blob/main/setup.py

### Lane 03 — Causality and five-mode premortem

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Origin URL is supplied but ingress still returns 503 | URL is plain HTTP, contains a path/query, private host, or is not set as `PRODUCTION_ORIGIN_URL` | `production_origin_unavailable` or origin validator rejects it | All public WSS and owner control ingress | Validate URL syntax and scheme offline; then prove DNS/TLS/reachability against the actual service before deployment | Keep ingress undeployed and Server Master OFF; retain the exact URL as an unverified candidate rather than rewriting it |
| HTTPS origin exists but points to wrong service | DNS resolves but target is frontend/SSO page or wrong backend | Unexpected HTML, 404, 401/403 mismatch, no backend health contract | Tickets, owner switch and WebSocket handshake | Verify backend health payload, route contract and TLS before WSS test | Repoint only after identifying the correct backend; no production traffic until then |
| Remote OFF appears delayed | Remote replica polls shared Redis and provider SDK stop is asynchronous | Local source stopped but remote socket remains until polling/stop settles | Existing sessions and upstream feed quota | Drain sockets before provider stop; shared desired state; serialized lifecycle; measure actual convergence | Fail closed on read errors, retain source handle if stop unconfirmed, block restart |
| Redis runtime or ACL differs from CI fixture | Redis command ACL, TLS, auth, pool and runtime socket semantics differ | `NOPERM`, TLS verification, timeout or pool exhaustion | Tickets, leases, owner switch and ACK/replay | Exact target-runtime Redis TLS/AUTH/Lua/ACL and concurrent-client proof | Keep FastAPI/Redis production path as authority; no Worker port |
| Free quota is exceeded by account-wide traffic | Planning uses project traffic but ignores other Workers or reconnect storms | Error 1027, elevated request use, retry storms | All account Workers and public ingress | Keep seconds OFF, bounded reconnect/backoff, per-client/global limits, reserve headroom and no automatic paid fallback | Stop optional ingress and preserve production OFF; do not upgrade |

### Lane 04 — Red-team attack and corrections

1. **A green local fixture is not production WSS.** Corrected: no public WSS acceptance is awarded.
2. **A 10-second watchdog is not an exact stop SLA.** Corrected: it is the remote polling interval; SDK shutdown and in-flight lifecycle operations add latency.
3. **HTTPS URL syntax is not reachability.** Corrected: require DNS, TLS certificate/hostname, expected FastAPI health contract, route/auth parity and WebSocket 101 from the actual public endpoint.
4. **A Workers Free quota is not an account-wide zero-cost certificate.** Corrected: other Workers share limits; billing-read permission gap remains open; no deployment is authorized.
5. **Python Worker TCP support is not proof of redis-py/Firebase/provider parity.** Corrected: exact package versions and runtime contracts remain separate gates.
6. **Desired state is not applied state.** Corrected: UI labels remain “diminta”; provider stop must be independently acknowledged and remote replica convergence measured.
7. **An HTTP URL cannot be assumed acceptable to this ingress.** Corrected: source enforces HTTPS. Preserve the exact user-supplied candidate if recovered, but do not silently rewrite HTTP to HTTPS or claim the source accepts it.

### Lane 05 — Execution order and strict Definition of Done

| Step | Work | Definition of Done | Concrete proof |
|---:|---|---|---|
| 1 | Origin candidate reconciliation | Exact user-supplied URL is identified from conversation/project evidence and classified as candidate/configured/reachable | Exact literal URL plus source of truth; no URL is invented |
| 2 | HTTPS origin validation | URL passes source validator and resolves to intended backend | Unit test plus DNS/TLS/hostname and backend health result |
| 3 | Origin service contract | Target exposes expected health, ticket, owner and WebSocket routes without SSO interstitial | Direct HTTPS requests and expected status/body assertions |
| 4 | Ingress route contract | Only allowlisted routes/methods/headers/query keys pass | Existing Node contract suite; retain all negative cases |
| 5 | Redis and identity parity | Auth verification, revocation, owner UID, Redis TLS/AUTH/ACL/Lua and shared-state behavior match backend | Exact dependency/runtime tests; positive and negative identity matrix |
| 6 | Production quota/cost gate | Free plan and account headroom are proven with read-only evidence; no paid fallback | Account-level plan/usage evidence and bounded workload model |
| 7 | Public WSS acceptance | Public TLS/WSS 101, owner-authenticated ticket, permitted real data, replay/reconnect, OFF drain and ON recovery work | End-to-end evidence from actual public endpoint and source provider |
| 8 | Android acceptance | App handles background/foreground, network handoff, process restart and stale-data clearing | Repeatable Android device run; no APK final release |
| 9 | Stage 1 closeout | All 40 Stage 1 criteria accepted with evidence | 40/40 evidence ledger, then Gate 10 validation separately |

**Plan B trigger:** if the origin is not HTTPS, not publicly reachable, is protected by an interstitial, points to a non-backend service, or requires a paid host, do not deploy ingress. Keep production Server Master OFF and retain FastAPI as the behavioral authority. Do not port the whole backend to Python Workers to bypass a missing origin.

## 2. Batch 236 status

| Workstream | Status | Evidence boundary |
|---|---|---|
| Current PR #20 branch/PR metadata reconciliation | GREEN | PR #20 remains OPEN/DRAFT; exact current head inspected |
| Separate Server Master vs seconds-timeframe controls | GREEN | Source/config/tests inspected; separate state and independent defaults |
| Production shared control-store requirement | GREEN | Production startup requires Redis shared control methods; fail-closed path inspected |
| Production Server Master default OFF | GREEN | Redis HSETNX initialization receives production default false; does not overwrite existing state |
| Provider lifecycle serialization and stop retry | GREEN — source/test scope | Source and dedicated lifecycle tests inspected; no live provider session |
| Remote OFF socket drain ordering | GREEN — source/test scope | Drain occurs before awaited provider stop; polling is 10 seconds, not a hard stop SLA |
| Cloudflare ingress route/method/query/header allowlist | GREEN — source/test scope | Worker source and Node contract suite inspected; no live deployment |
| HTTPS-only origin validator | GREEN — source scope | Plain HTTP, private/local hosts, credentials, paths, query and fragments rejected |
| Exact origin URL identity and reachability | YELLOW | Exact literal URL not surfaced in this checkpoint; no live backend origin acceptance |
| Public production WSS | BLOCKED | Ingress Worker absent in last live inventory; no public TLS/WSS proof |
| Redis/Python Worker compatibility | YELLOW | TCP exists; exact redis-py runtime integration still untested |
| Firebase Admin/Python Worker parity | YELLOW | Exact runtime and revocation/disabled-user parity unproven |
| Durable shared state in Python Worker | YELLOW — BLOCKING | Ephemeral Worker filesystem is not shared durable authority |
| Provider runtime, non-synthetic feed and permanent rights | YELLOW | Provider inactive; runtime/license/permanent-zero-cost not proven |
| Account-wide ZERO COST | UNVERIFIED | Billing-read permission gap and usage-model discrepancy remain from Batch 234 |
| Stage 1 | YELLOW — 30/40 provisional | No additional criteria awarded in this batch |
| Gate 10 | LOCKED — 0/10 | Not started |
| Stages 2–6 | LOCKED | No stage skipping |
| Scanner Pair | DEFERRED | Educational Scanner Pair remains scheduled only after WebSocket Production 100% |
| Final APK | LOCKED | Stage 6 only |

## 3. Change and validation boundary

This batch is a new documentation/source-review record only. No production code was changed because the audited lifecycle and ingress controls already have dedicated source tests; changing stable green code without a demonstrated defect would add regression risk. No tests were rerun because this batch did not change executable files. The last established code CI remains the prior exact-code-head evidence recorded in Batch 234; it is not relabelled as CI on this documentation commit.

No Cloudflare resource creation/deployment, Workers Paid activation, billing mutation, Vercel deployment, provider activation, market-data subscription, PR merge, Stage 2 work, Scanner Pair implementation, or APK build/release occurred.

**No claim of WebSocket Production 100% is made.** The production WSS gate remains blocked by origin deployment/reachability and the remaining identity/state/provider/quota acceptance evidence.


## 4. Read-only Cloudflare account refresh — 7 December 2026

After the source review, a fresh read-only Cloudflare API inventory was performed. No writes were issued.

| Check | Current observed result | Interpretation |
|---|---|---|
| Worker scripts | Exactly 2 listed: `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe` | Inventory result |
| `dezzta-chart-production-ingress` | Not present in the returned script list | Production ingress is still not deployed |
| Account Workers setting | `default_usage_model: standard` | ZERO COST warning; not an invoice by itself |
| Runner relay usage model | `standard` | ZERO COST warning |
| WSS lifetime probe usage model | `standard` | ZERO COST warning |
| Worker routes | Both returned `routes: null` | No custom route shown for either listed script |
| Account mutation | None | Read-only check only |

This live refresh strengthens the reason not to deploy: the account setting and both Worker records still report `standard`, while the previously supplied screenshot showed Workers Free and no payment method. The signals are inconsistent and must not be translated into either “you are definitely being charged” or “everything is definitely free.” Billing read permission was not expanded and no account setting was changed.

**Decision:** do not create/deploy `dezzta-chart-production-ingress`, do not add a production route, and do not change the usage model. Keep the product's production WebSocket Server Master OFF. The Free-plan arithmetic in Section 2 is only a ceiling model; it does not override this live account-level warning.

The separate GET request to one per-script usage-model endpoint returned HTTP 415 with a Cloudflare API content-type error. No inference was drawn from that failed endpoint; the list response and account-settings endpoint were the successful read-only evidence used above.


## 5. Pricing interpretation correction — critical ZERO COST guard

The current official Cloudflare pricing page states:

- Workers Paid has a minimum account charge of **USD 5/month**.
- The Standard usage model is available to Workers Paid users.
- Standard includes 10 million requests/month, then charges USD 0.30 per additional million; CPU overage is separately charged.
- A WebSocket connection is billed as the initial Upgrade request; messages routed through the Worker do not count as requests.
- Workers Free instead has 100,000 requests/day and 10 ms CPU per invocation.

This changes the risk interpretation of the live account response. The account default and both listed Worker records currently report `standard`. If those fields represent the active usage configuration, the account is not safely classifiable as permanently zero-cost. This is a **billing-risk signal**, not proof that an invoice has been issued: the screenshot from 5 December showed Free active and no payment method, while billing endpoints remain unreadable through the current connection.

**Hard stop:** no production ingress deployment, no new Worker, no traffic migration, no usage-model change, and no paid activation. A zero-cost certification cannot be issued while the live account metadata conflicts with the Free screenshot and the subscription/usage ledger cannot be read. Do not infer that “no payment method” means no possible charge, and do not infer that the `standard` field alone proves an amount due.

Official pricing evidence: https://developers.cloudflare.com/workers/platform/pricing/ (Workers Paid minimum, usage-model eligibility, request pricing and WebSocket billing semantics).


## 6. ERRATA — Cloudflare Free plan vs Workers usage_model (7 December 2026)

This section supersedes the billing-risk interpretation in Sections 2, 4 and 5 wherever those sections treat the string `standard` as evidence that the account is Paid or as sufficient reason to block otherwise permitted Free-plan engineering.

### Fresh read-only evidence

The following GET requests were re-run against the connected Cloudflare account:

- `GET /accounts/{account_id}/workers/account-settings` returned `default_usage_model: "standard"`.
- `GET /accounts/{account_id}/workers/scripts` returned exactly two scripts: `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`; both list `usage_model: "standard"`; both have `routes: null`.
- Individual `GET /workers/scripts/{script_name}/settings` calls independently returned `usage_model: "standard"` for both scripts.
- `GET /accounts/{account_id}` returned account `type: "standard"`. This is the Cloudflare account classification field; it is not named `plan`, `subscription`, or `Workers Paid`, and must not be conflated with either the Workers usage model or the dashboard's Workers Free plan.
- The user's supplied Dashboard screenshot shows Workers Free active and no payment method on file. This is visual evidence of the dashboard state at the time of the screenshot, not a live billing ledger.
- `GET /accounts/{account_id}/subscriptions` and `GET /accounts/{account_id}/billing/history` both returned HTTP 403 because this connection lacks `billing:read` / Billing Read scope. `GET /accounts/{account_id}/billable-usage/info` also returned HTTP 403. Therefore subscription and invoice status cannot be independently certified through this connection.

No Cloudflare write operation was issued.

### Correct interpretation

The Cloudflare API schema documents `usage_model` as a Worker invocation usage-model field with allowed values `standard`, `bundled`, and `unbound`; the Worker settings schema also declares `standard` as its default. The account Workers settings endpoint exposes `default_usage_model`, not an account plan or subscription status. The general account endpoint's `type: "standard"` is a separate account classification field.

The pricing documentation says Workers Paid users have access to the Standard usage model. That statement does **not** establish the reverse implication that any API response containing `usage_model: "standard"` proves a Paid subscription. The API fields inspected here do not return the Workers plan name, an active subscription record, a payment method, or an invoice. The account's Dashboard screenshot is therefore not contradicted by these API responses.

### Corrected status and decision

- Dashboard Workers Free: GREEN — based on the supplied screenshot.
- No payment method shown: GREEN — based on the supplied screenshot at capture time.
- API `default_usage_model: standard` and two Worker `usage_model: standard` values: OBSERVED METADATA; NOT evidence by themselves of Workers Paid, a charge, or an invoice.
- Active Paid subscription / invoice / billable amount: UNVERIFIED through API because Billing Read is unavailable; no claim of an existing charge is made.
- Automatic upgrade or automatic charge caused solely by exceeding Free limits: NOT established by the evidence reviewed; do not claim that `standard` proves such behavior.
- Zero-cost policy: unchanged. Do not activate Paid, change usage models, add a payment method, create/deploy Workers, or make billing changes.

**Resolution of this audit false-positive:** remove `usage_model: standard` as a standalone Paid-plan/billing-risk trigger. Keep the field as configuration metadata only. The unresolved item is limited to subscription/invoice verification, not proof that the account is Paid. No production WebSocket deployment is authorized by this correction; the independent WSS, origin, provider and lifecycle gates remain unchanged.

### Official references

- Cloudflare Workers API — script settings and the allowed `usage_model` enum: https://developers.cloudflare.com/api/resources/workers/
- Cloudflare Workers account settings API — `default_usage_model` response field: https://developers.cloudflare.com/api/resources/workers/subresources/account_settings/methods/get/
- Cloudflare Workers pricing — distinction between Workers plans and usage models: https://developers.cloudflare.com/workers/platform/pricing/
