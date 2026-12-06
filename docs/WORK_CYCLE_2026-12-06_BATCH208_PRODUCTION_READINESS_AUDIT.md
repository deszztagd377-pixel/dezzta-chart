# DEZZTA CHART — Batch 208 Production Readiness Audit
**Audit date:** 6 December 2026 (UTC; project timezone WIB)  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Working branch:** `work/batch202-fastapi-redis-server-time-lease`  
**Scope:** latest WebSocket branch reconciliation, owner/server switch separation, second-timeframe gating, Cloudflare ingress, origin policy, zero-cost envelope.  
**Change class:** documentation-only audit. No production resource or runtime setting changed.

## 1. Executive decision
The repository's WebSocket implementation and its automated source-level checks have advanced materially beyond the Batch 150 checkpoint. Batch 202/203 lease correctness and bounded-send hardening are present, and the exact-head Automated Tests workflow completed successfully on commit `0c6bf4d6c30898bcae5d1e803e61e6487be7441c` (run 47627749652).

This is not production acceptance. Public origin, Cloudflare production ingress deployment, production Firebase identity, owner-host Redis quota/recovery, real provider connection and physical Android E2E remain unproven. Stage 1 stays 30/40 provisional; Gate 10 remains locked. No green item is reopened or re-executed by this audit.

## 2. Exact-head CI: what passed and what it proves
Run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47627749652  
Exact HEAD: `0c6bf4d6c30898bcae5d1e803e61e6487be7441c`  
Branch: `work/batch202-fastapi-redis-server-time-lease`  
Terminal result: SUCCESS; job completed at 2026-12-06T08:33:00Z.

Successful steps included:
- Git-history secret scan and positive/negative scanner controls.
- Frontend dependency audit, unit tests, build and bundle secret scan.
- Cloudflare ingress proxy-contract tests.
- Synthetic Worker and pinned local workerd runtime proof.
- Tunnel Compose configuration validation (configuration validation only).
- Durable Object hibernation/alarm/per-series-isolation synthetic tests.
- Android host preflight and immutable preview publisher tests (tooling tests only).
- Isolated FastAPI WebSocket POC.
- Dedicated Redis TLS CA/hostname fixture.
- Backend tests, SQLite outbox and metrics benchmarks.
- Backend dependency audit, container build/smoke, Trivy report and enforcement.

Interpretation: the tested repository paths passed. The run does not establish that a public endpoint, owner host, Firebase production project, provider session or Android device is connected. No CI count is converted into a production gate point.

## 3. Six parallel engineering lanes

### Lane A — Scope and state-machine boundaries
Three independent switches must remain separate:
1. **WebSocket Server Master ON/OFF**: global gateway admission and provider lifecycle.
2. **Per-client/session lifecycle**: one authenticated client connection and its cleanup.
3. **Seconds timeframe enable + allowlist**: permission to request only configured second intervals.

Source evidence:
- `backend/app/config.py`: supported seconds intervals are `1s`, `5s`, `15s`, `30s`, `45s`; non-second intervals are unaffected by the second-timeframe switch.
- `websocket_timeframe_allowed()` fails closed for second intervals unless both the explicit boolean and allowlist match.
- `backend/app/main.py`: ticket issuance checks the global server state and separately checks second-timeframe permission.
- Server control loop uses one shared-state read per process per 10-second fallback interval; local owner writes wake the local process immediately. Remote instances reconcile by bounded polling.

Boundary cases already covered in lifecycle tests include OFF at startup, OFF during provider startup, remote OFF while provider stop is slow, stop retry after an unconfirmed response, shared-control-store outage, and shutdown while ON.

**Status:** source and automated lifecycle coverage GREEN; owner-host multi-instance production behavior remains YELLOW pending real Redis and deployed identity tests.

### Lane B — Lease, delivery and send-path correctness
Batch 202/203 source review records:
- Redis server `TIME` anchors lease expiry inside atomic Lua scripts.
- Application wall-clock values are removed from acquire/renew script arguments.
- Snapshot/replay and live sends share a lease controller and refresh schedule.
- Pong, ACK accepted/rejected, auth-renewed and live-event frames use bounded sends.
- A blocked send is cancelled at the remaining lease deadline and closes with 1013.
- Regression case: delayed pong with a three-second lease completed in 2.98 seconds.

Earlier exact source/test SHA: `b89487c6f93897d9361e8f396f73baa55dad7b3b`; PR description records its exact-head run with 1,600 backend tests passed, 1 skipped and 6 deprecation warnings. The current exact-head workflow on `0c6bf4d...` also completed successfully after subsequent CI-only changes.

**Status:** repository implementation and covered automated tests GREEN. Production Redis TLS/ACL, quota headroom, restart/recovery and owner-host load remain YELLOW.

### Lane C — Cloudflare ingress and origin
Current deployed-source inventory from the Cloudflare account audit found:
- `dezzta-chart-wss-lifetime-probe`: a real WebSocket handshake probe, but not a market-data proxy.
- `dezzta-chart-runner-relay`: workflow relay, not WebSocket ingress.
- No production ingress Worker deployment confirmed.
- No Durable Objects namespace listed.
- No verified `PRODUCTION_ORIGIN_URL`.

The repository contains `cloudflare/production-ingress/worker.mjs`. Its static validation rejects missing/invalid production origin, ingress loops, unexposed routes, disallowed query parameters and non-WebSocket upgrades on `/ws/market-data`. It forwards only allowlisted headers and uses manual redirect handling. CI proves the proxy contract and route tests, not a deployed origin.

**Origin policy finding:** `POST /v1/auth/websocket-ticket` currently rejects a supplied non-allowlisted Origin, but accepts a missing Origin header. This is not automatically a defect for native clients, which may not send browser Origin; however, browser-origin enforcement and native-client policy are not yet explicitly distinguished in the ticket contract. Before public exposure, require an explicit client class in the signed ticket contract: browser tickets must bind an exact allowlisted Origin; native tickets must use a separately defined authenticated policy and must not be treated as browser-origin proof. Add positive/negative E2E cases for missing, allowed, disallowed and malformed Origin.

**Status:** ingress source/contract tests GREEN; production ingress/origin E2E YELLOW.

### Lane D — Zero-cost and quota arithmetic
Hard constraints:
- Do not activate Workers Paid, paid hosting, paid provider data or billing mutations.
- Do not deploy merely to obtain a green signal.
- Do not add Durable Objects to the production path without proving they are essential and their free quota fits.
- Keep second-based streams disabled by default and explicitly allowlisted.

Official Cloudflare documentation currently lists Workers Free at 100,000 requests/day and 10 ms CPU per invocation. Durable Objects Free has a separate 100,000 requests/day allowance and 13,000 GB-s/day compute allowance; WebSocket messages to a Durable Object are included in its request metering. Therefore a design that routes every market-data message through a Durable Object can consume request quota at message frequency, not merely at connection establishment. This is a material risk for an always-on market feed.

Preferred zero-cost architecture: Cloudflare Worker as thin authenticated WSS ingress/proxy to a separately operated persistent FastAPI origin; keep market-data fan-out, Redis leases and replay at the origin. Do not require Durable Objects for the baseline. This remains subject to origin hosting being genuinely free, persistent, reachable and operationally acceptable; no such host is currently verified.

Quota model:
- Let C = concurrent client sockets, F = average inbound market events per second per client subscription, M = average subscriptions per client, and D = active seconds/day.
- Origin delivery volume is approximately C × F × M × D frames/day before protocol overhead.
- If every frame invokes a Durable Object, DO request demand is of the same order as that frame count, plus handshakes/control operations. At only 1 frame/second × 1 subscription × 1 client × 86,400 seconds, that is 86,400 messages/day before any other request; the 100,000/day allowance leaves only 13,600/day headroom. This is why DO-per-frame is not accepted for this project.
- A thin Worker proxy has a different invocation/billing model; do not confuse it with Durable Object message metering. Monitor Worker daily requests and CPU separately.

**Status:** zero-paid architecture decision GREEN; permanent zero-cost production host and quota headroom YELLOW until the owner environment is verified. No claim of unlimited free usage.

### Lane E — Adversarial review and top five failure modes
| Failure mode | Root cause | Early signal | Blast radius | Hard prevention | Fallback |
|---|---|---|---|---|---|
| Origin absent/wrong | No persistent owner origin or wrong secret | ingress returns 503/502; TLS mismatch | all public WSS clients | validate hostname/TLS/health before deployment; exact Origin policy | keep ingress disabled; local tests only |
| Redis lease unavailable | TLS/ACL/host quota/restart | lease renewals fail or degraded state | duplicate/paused consumers | fail closed, server TIME, token fencing, restart drill | stop new sockets; resnapshot after recovery |
| Master OFF does not stop source | provider SDK stop is asynchronous/unconfirmed | `source_stop_unconfirmed` | upstream usage may continue | serialized lifecycle, retained handle, retry and observable state | keep server OFF; do not restart source until stop confirmed |
| DO quota exhaustion | per-message DO routing or alarms | requests/day and compute approach free limits | live stream interruption | no DO per-frame; no alarm in production path; quota budget | bypass DO; origin-owned fanout |
| Origin/auth policy ambiguity | missing Origin accepted without explicit native/browser distinction | ticket minted with no origin binding | cross-origin browser risk / native lockout | signed client-class policy + E2E negative matrix | disable browser public ticket issuance until policy is proven |

Red-team correction: local tests, successful CI, static ingress tests, and dashboard plan labels are different evidence classes. None proves owner-host production readiness or a permanent $0 invoice.

## 4. Three implementation options
Risk score is qualitative (1=low, 25=highest), not a measured probability.

| Option | Pros | Cons | Risk /25 | Difficulty | Best fit |
|---|---|---|---:|---|---|
| Thin Cloudflare Worker proxy → persistent FastAPI origin | Low edge complexity; no DO per-message metering; reuses current backend | Requires a genuinely free persistent origin and secure origin reachability | 8 | Medium | Preferred if free host is verified |
| Durable Object as every series/session hub | Strong per-object coordination and WebSocket hibernation | Per-message request metering; extra state/migration complexity; quota exhaustion risk | 18 | High | Only when coordination is essential and measured quota fits |
| Cloudflare Python Worker hosting FastAPI | Runtime compatibility now has local proof; one platform | Current POC is synthetic; full backend dependencies/Redis/provider compatibility and runtime limits not proven | 17 | Very high | Research-only until full production compatibility is proven |

Winner: Option 1, conditional on a verified zero-cost persistent origin. If no such host is available, do not claim production readiness; keep the application in non-production mode rather than silently moving to a paid plan.

## 5. Stage/Gate status (no double-counting)
| Item | Status | Evidence boundary |
|---|---|---|
| FastAPI WebSocket protocol, ticket, ACK/replay and local transport suite | GREEN | prior exact-head CI and current regression workflow |
| Redis-time lease and bounded send hardening | GREEN | Batch 202/203 exact source/test evidence |
| WebSocket Server Master ON/OFF source + lifecycle tests | GREEN | PR #20 implementation and lifecycle matrix; not live owner E2E |
| Seconds timeframe fail-closed config + independent allowlist | GREEN | config source and automated validation |
| Cloudflare ingress source/proxy contract | GREEN | source review and CI contract tests |
| Cloudflare production ingress deployment | YELLOW | not deployed/verified |
| Public HTTPS origin + WSS 101 | YELLOW | no owner origin/TLS evidence |
| Browser/native Origin policy E2E | YELLOW | missing-Origin policy needs explicit client-class contract |
| Production Firebase identity/revocation/entitlement | YELLOW | no owner-project E2E |
| Owner Redis TLS/ACL/quota/persistence/recovery | YELLOW | CI fixture is not owner deployment |
| Physical Android WSS lifecycle/network handover | YELLOW | no device E2E evidence |
| Stage 1 | YELLOW | 30/40 provisional; criteria 8,20,25,30,31,34,35,36,38,39 open |
| Gate 10 | LOCKED | 0/10 formally accepted; do not open early |
| Stages 2–6 and final APK | LOCKED | final APK remains Stage 6 only |
| Scanner Pair / indicator development | DEFERRED | explicitly not started in this stage |

## 6. Ordered next execution and Definition of Done
1. **Origin contract:** finalize browser-vs-native Origin policy and add tests for missing/allowed/disallowed/malformed Origin. DoD: all four cases pass; browser tickets bind exact Origin; native ticket policy remains Firebase-authenticated and signed.
2. **Origin feasibility:** perform read-only host/provider eligibility and pricing verification. DoD: written proof of $0 recurring cost, persistent storage, outbound/inbound reachability, TLS and no auto-upgrade/paid fallback. If not proven, no deployment.
3. **Runtime composition:** verify source publisher and gateway replica factories are injected as separate roles. DoD: source role publishes to Redis; gateway role consumes/replays from Redis; default module app does not silently fall back to local-only market data in production.
4. **Redis production profile:** validate TLS CA/hostname, ACL least privilege, persistence, lease takeover and restart recovery. DoD: owner-host test artifacts tied to exact release SHA.
5. **Ingress:** only after steps 1–4, configure `PRODUCTION_ORIGIN_URL` and deploy the thin Worker proxy under explicit approval. DoD: external HTTPS health and WSS 101; approved Origin succeeds; disallowed Origin/ticket rejected; no origin bypass.
6. **Firebase + Android:** real test identity, token expiry/revocation/entitlement, device foreground/background and Wi-Fi/mobile recovery. DoD: all expected positive/negative cases recorded on a physical Android device.
7. **Gate 10:** validate all 10 criteria against evidence, not CI labels. DoD: all criteria pass and owner approval is recorded; only then Stage 1 can close.

## 7. Deadline arithmetic
As of 6 December 2026, the 24 December 2026 target is 18 calendar days away (counting the remaining dates through the deadline). There are 14 weekdays from 7–24 December, excluding weekends. Stage 1 closure and Stages 2–6 plus APK are not currently supportable as a guaranteed commitment from the evidence available. The critical path is owner origin → production ingress → Firebase/Redis → Android E2E → Gate 10 → Stages 2–6. Parallel source/test work reduces engineering time but cannot replace owner-host/device evidence.

## 8. Governance and non-actions
- No production deployment.
- No Workers Paid activation.
- No paid provider or Databento activation.
- No Vercel deployment.
- No billing/subscription mutation.
- No production secrets copied into repository or chat.
- No final APK release.
- No Scanner Pair or indicator development in Stage 1.
- No previously green suite repeated for its own sake.

## 9. Primary references
- Cloudflare FastAPI on Python Workers: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Cloudflare WebSockets: https://developers.cloudflare.com/network/websockets/
- Cloudflare WebSocket runtime API: https://developers.cloudflare.com/workers/runtime-apis/websockets/
- GitHub PR #20 (server master switch): https://github.com/deszztagd377-pixel/dezzta-chart/pull/20
- GitHub PR #23 (Redis-time leases/bounded sends): https://github.com/deszztagd377-pixel/dezzta-chart/pull/23
- GitHub PR #25 (production DO alarm guard): https://github.com/deszztagd377-pixel/dezzta-chart/pull/25
- GitHub PR #26 (FastAPI ASGI runtime POC): https://github.com/deszztagd377-pixel/dezzta-chart/pull/26
- Exact-head CI run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47627749652
