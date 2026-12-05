# DEZZTA CHART — Batch 219
## Live-provider demand wiring re-audit and WebSocket production closure plan

Date: 2026-12-05
Branch: `work/batch144-fresh-trivy-container-gate`
Target PR: #19 (draft; unmerged)
Deadline: 2026-12-24 (19 calendar days from this audit date)

## 1. Decision

This is a source-level re-audit of the WebSocket critical path after Batch 218. It corrects an outdated blocker description: live-provider demand leasing is already wired into the application entry point. Do not reimplement it.

The bounded Scanner Pair foundation is certified at 50% in Batch 218 and remains frozen. The next workstream is WebSocket production closure. WebSocket is not 100% because a verified owner-controlled public WSS origin, a real licensed zero-cost market-data source, and account-wide billing evidence are still absent.

No deployment, plan change, billing mutation, credential change, or APK build was performed.

## 2. Lane 1 — Source boundaries and dependency map

### Verified existing implementation

- `backend/app/provider.py`
  - `ProviderManager.start()` starts the local ingestion consumer and does not eagerly open the live socket.
  - `ProviderManager.start_live()` is the explicit live-source activation path.
  - `ProviderManager.stop_live()` stops the upstream live session while leaving the ingestion consumer available.
- `backend/app/provider_demand.py`
  - `ProviderManagerDemandAdapter` binds the live provider manager to one configured upstream key.
  - `ProviderDemandCoordinator` serializes acquire/release and starts/stops the upstream on 0-to-1 and 1-to-0 lease transitions.
  - Duplicate acquire for the same subscriber/key is idempotent; failed final stop retains the lease for retry.
- `backend/app/main.py`
  - Constructs `live_provider_demand_key` for one shared `databento / configured-live-symbol-universe / ohlcv-1s` upstream.
  - Constructs `ProviderManagerDemandAdapter` and `live_provider_demand_coordinator`.
  - Starts the provider pipeline in application lifespan without opening a live socket.
  - Routes authorized Databento WebSocket subscriptions through the live coordinator.
  - Runs pending-release recovery and releases leases during orderly shutdown.
  - Stores the coordinator and key in application state for diagnostics.
- The live demand key deliberately excludes chart timeframe. Therefore multiple timeframe consumers share the same upstream 1-second feed; one consumer releasing its lease does not stop the source while another consumer still holds a lease.
- The WebSocket handler releases its demand lease in its finalization path.

### Exact source references

- `backend/app/main.py`: construction around lines 322–335; lifespan provider startup around 481; recovery loop around 662–684; shutdown release around 779–799; application state around 829–831; live route acquisition around 1853–1872; final lease release around 2385–2394.
- `backend/app/provider.py`: `start()`, `start_live()`, `stop_live()`, and bounded reconnect supervisor.
- `backend/app/provider_demand.py`: `ProviderManagerDemandAdapter` and `ProviderDemandCoordinator`.

### Existing test evidence

- `backend/tests/test_provider_demand.py`: `test_provider_manager_adapter_starts_and_stops_only_its_configured_upstream` verifies two owners cause one provider start, releasing the first owner does not stop it, releasing the last owner stops it once, and an ineligible provider cannot be acquired.
- `backend/tests/test_api.py`: `test_lifespan_keeps_live_source_idle_until_a_websocket_demand_lease` verifies app startup leaves the live source idle.
- `backend/tests/test_api.py`: `test_authenticated_websocket_receives_validated_live_ohlcv_update` verifies an authenticated live WebSocket subscription can trigger the fake live source, receive a validated OHLCV update, and stop the source after disconnect.
- These are deterministic fake-provider tests. They verify application lifecycle wiring, not a real exchange feed or public production origin.

## 3. Lane 2 — Technical, security, cost, and operational options

| Option | Pros | Cons | Risk / 25 | Difficulty | Best fit |
|---|---|---|---:|---|---|
| A. Keep current single-process coordinator and lease key; close remaining production evidence | No new service or billable dependency; implementation already exists; minimal change surface | Requires single provider process; no public origin or accepted live data source yet | 8 | Medium | Current individual-project topology |
| B. Add distributed Redis lease coordination | Coordinates multiple provider processes | Production config requires Redis; owner-hosted zero-cost Redis is not evidenced; adds TLS, persistence, TTL and operational burden | 15 | High | Only when multiple replicas are proven necessary and Redis is already funded/available at zero charge |
| C. Move lease coordination into Cloudflare Durable Objects | Centralized coordination near ingress | No provisioned Durable Objects namespace was found in the prior audit; usage-model and account billing discrepancy remains | 18 | High | Only after namespace, plan, quota and billing are independently proven |
| D. Keep live source disabled and ship transport as dormant infrastructure | Preserves strict zero-cost policy; no unlicensed data redistribution | No live exchange data until a compliant source is accepted | 6 | Low | Mandatory fallback while provider and billing evidence are unresolved |

**Winning strategy: A for existing application code, with D as the production operating mode until all external evidence gates pass.** Do not add Redis or Durable Objects merely to make the architecture look more scalable.

### Security and abuse surface

- The Cloudflare ingress source uses a fixed configured HTTPS origin, route/method allowlists, query allowlists, credential-query rejection, body-size bounds, redirect rejection, and an upstream header allowlist.
- A source-level proxy contract is not proof that the Worker is deployed or that its configured origin is owner-controlled.
- Provider credentials must remain server-side. Client-supplied source IDs, venue names, symbols, or sequence numbers cannot establish upstream authenticity.
- Production must fail closed if origin, identity, ticket validation, provider entitlement, rate limits, or the source feed is unavailable.
- No open proxy, arbitrary upstream URL, query-string credential, or synthetic fixture may be represented as a live production source.

## 4. Lane 3 — Cost and quota arithmetic

### Cloudflare Workers Free published ceilings

Official references:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/network/websockets/
- https://developers.cloudflare.com/workers/runtime-apis/websockets/

The official Free limits page lists 100,000 requests/day and 10 ms CPU per invocation, plus memory, subrequest, and outgoing-connection limits. A WebSocket upgrade counts as one HTTP request; subsequent frames do not each count as a new request. Bandwidth and runtime lifecycle still matter.

- Average theoretical request rate: 100,000 / 86,400 = 1.157 requests/second.
- One client reconnecting every 60 seconds: 1,440 upgrades/day.
- If each reconnect also obtains a separate ticket: up to 2,880 Worker requests/day/client.
- 34 such clients: 97,920 requests/day, before health checks, other routes, or unrelated account traffic.
- 35 such clients: 100,800 requests/day, exceeding the nominal Free ceiling.
- Upgrade-only arithmetic ceiling: 69 clients = 99,360 requests/day.

These are ceilings, not safe operating targets. The design must reserve quota headroom and apply reconnect backoff with jitter. Do not deploy to test capacity.

### Current account discrepancy

The prior read-only Cloudflare account inspection returned `usage_model: standard` for both `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`. Earlier dashboard evidence showed Workers Free. Billing API reads were denied (HTTP 403) due to insufficient billing scope. Neither result independently certifies current account-wide $0 status.

No usage-model mutation is authorized until the owner dashboard or correctly scoped billing evidence resolves the discrepancy. No Worker was deployed or modified in this audit.

### Backend production dependency

`backend/app/config.py` rejects production configuration when a Databento API key, live flag, or historical flag is enabled under the ZERO MONEY policy. It also requires `REDIS_URL` in production for shared security guards. A production Redis endpoint with verified perpetual zero-cost terms has not been evidenced. Therefore a production backend environment cannot be certified as zero-cost merely by pointing at Cloudflare Free.

Vercel Hobby and third-party free tiers are capped and subject to terms/limit changes. A current $0 price is not a perpetual guarantee. No Vercel deployment was performed.

## 5. Lane 4 — Five-mode pre-mortem

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Live feed starts without a subscriber | Future refactor bypasses coordinator | Provider reports connecting/live with zero leases | Unnecessary provider activity and quota use | Keep all live starts behind coordinator; add lifespan and route regression tests | Disable live provider flag |
| One timeframe OFF stops another timeframe | Lease key accidentally includes timeframe or release is not reference-counted | Larger timeframe stops updating after seconds panel closes | All charts using shared source | Keep one source-level key; test two independent owners/timeframes | Keep upstream lease until all dependent consumers release |
| Public WSS points to fixture or untrusted origin | Test endpoint mistaken for production origin | Probe works but origin ownership/provider proof absent | False live status and data integrity | Verify DNS/TLS ownership and bidirectional real-origin handshake separately | Keep live disabled; show disconnected state |
| Unplanned charge or quota exhaustion | Usage model mismatch, hidden dependency, reconnect storm, or trial/upgrade | Standard usage model, usage spike, billing visibility gap | Account cost exposure or service pause | No plan mutations/deployments; explicit quota budget and billing evidence | Disable Worker route and external invocation |
| Market data is unlicensed or not actually live | Free endpoint terms do not permit redistribution/derived use | No written license/terms or data timestamps/source metadata | Legal exposure and invalid chart data | Require explicit source, license, redistribution rights, and provenance | Remain offline/demo-only |

## 6. Lane 5 — Red-team findings and patches to the plan

1. **The earlier Batch 217 blocker statement was stale.** It said live-provider lease integration was not implemented. Source inspection now proves the coordinator is wired to the Databento provider manager and authorized WebSocket route. Do not repeat this implementation task.
2. **Lifecycle tests use fake sources.** They prove control flow only, not real provider availability, market-data licensing, public origin, or production behavior.
3. **The one-second source lease is shared across timeframes.** This is the correct architecture for seconds-based charts, but the server-side allowlist remains disabled by default unless explicitly configured. No UI preference should be misrepresented as upstream subscription control.
4. **Production zero-cost cannot currently be certified.** Databento is explicitly blocked in production by policy; production also requires Redis; no approved alternative source and no verified zero-cost Redis runtime are documented.
5. **Cloudflare billing state remains unresolved.** The usage-model metadata and earlier Free dashboard evidence conflict; billing API permission is insufficient.
6. **A green CI run is not a production-origin test.** The workflow does not prove deployed origin ownership, live market data, account billing, or physical Android behavior.
7. **No deployment should be used as a diagnostic shortcut.** It can consume quota or create account exposure without resolving the missing source/license evidence.

## 7. Exact next execution sequence and Definition of Done

1. **Freeze Scanner Pair at 50%.** Done: Batch 218's 5/10 acceptance packages remain unchanged; no Scanner UI/provider work is added now.
2. **Retain the existing demand wiring.** Done: source references and tests above are verified; do not rewrite it.
3. **Add/retain a dedicated multi-owner live-route regression test if current test coverage does not assert the final lease transition across two authenticated live sockets.** Done: two sockets share one provider start; closing one leaves provider running; closing the last stops it once. Run the backend suite.
4. **Verify server-side seconds timeframe gating.** Done: disabled configuration rejects 1s/5s/... subscriptions; enabled allowlist permits only explicitly configured intervals; shared source lease remains held until last dependent socket closes.
5. **Prove a real origin without deploying blindly.** Done: owner-controlled DNS/TLS origin and a controlled end-to-end bidirectional handshake are evidenced from a non-production test environment, or explicitly mark blocked. Do not invent origin.
6. **Accept a real zero-cost licensed market-data source.** Done: provider terms explicitly permit intended display/redistribution/derived metrics and the actual endpoint is authenticated and live. If no source meets this, use Plan D and keep live off.
7. **Resolve Cloudflare and Vercel billing/usage evidence.** Done: current plan, usage model, limits, add-ons, payment state and connected project triggers are reconciled without enabling paid features.
8. **Perform security and quota stress checks.** Done: malformed origin, credential query, oversize body, redirects, auth failure, rate limiting, reconnect storm, stale data, provider sequence gaps, and shutdown are bounded and tested.
9. **Declare WebSocket 100% only when items 3–8 all pass.** A transport-only or CI-only pass is insufficient.
10. **Validate Gate 10 and Stage 1 only after the full Stage 1 acceptance matrix passes.** Gate 10 remains locked before that point.
11. **Stages 2–6 remain sequential; APK final release only in Stage 6.**

### Exact Plan B trigger

Switch to Plan D immediately if either condition is true at the production acceptance deadline:
- no real market-data provider with explicit zero-cost and redistribution permission can be evidenced; or
- current account plan/usage/billing cannot be reconciled without enabling a paid plan or risking automatic charges.

Under Plan D, keep the real WSS transport code dormant and ship no claim of live exchange data. Do not substitute synthetic fixtures, scraping, or unlicensed endpoints.

## 8. Evidence and current status

- Scanner Pair foundation: **🟢 50% certified (5/10 bounded work packages)** — Batch 218 acceptance and exact-code-head CI.
- Provider manager demand lease adapter: **🟢 implemented and unit-tested**.
- WebSocket route live lease acquisition/release: **🟢 wired in source; deterministic integration test exists**.
- One shared upstream source key across timeframes: **🟢 source-level architecture verified**.
- Multi-socket live-route reference-count E2E: **🟠 needs explicit two-live-socket regression evidence**.
- Seconds timeframe server gate: **🟠 configuration and route checks exist; dedicated ON/OFF shared-lease E2E remains to be proven**.
- Cloudflare ingress source contract: **🟢 source-level checks exist**.
- Public owner-controlled WSS origin: **🟠 not verified**.
- Real, zero-cost, redistribution-compatible market-data provider: **🟠 not accepted**.
- Cloudflare current account-wide $0 proof: **🟠 unresolved usage-model/billing discrepancy**.
- Production Redis zero-cost proof: **🟠 not evidenced**.
- WebSocket Production 100%: **🔒 not certified**.
- Gate 10: **🔒 locked**.
- Stage 1: **🟠 prior 30/40 provisional; no increase from this audit**.
- Stage 2–5: **🔒 locked by stage order**.
- Stage 6 / APK: **🔒 not started**.

### CI provenance

Batch 218 code HEAD: `3134220ac7effc0f51edd3a70919c27a0e2af616`.
GitHub Actions run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47454750919
Result: completed success, 48/48 workflow steps successful, including 37/37 frontend test files and 379/379 frontend tests. The backend workflow and container/security checks also completed successfully.

The subsequent Batch 218 documentation commit is documentation-only; the above run is tied to the exact application code HEAD, not evidence of live deployment. CI does not prove public origin ownership, market-data licensing, billing state, or device E2E.

## 9. Change and cost record

- Application source changed in Batch 219: no.
- Tests changed in Batch 219: no.
- Existing source and test files re-audited: yes.
- Documentation added: this Batch 219 record.
- Cloudflare deployment/settings write: none.
- Vercel deployment: none.
- Paid plan/trial activation: none.
- Provider credential changes: none.
- APK build/release: none.
