# Work Cycle 256 — Exact-Head Redis Lease Acceptance and Server Master Reconciliation

**Date:** 7 December 2026  
**Integration branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** [#18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18)  
**Verified head:** `912e7c2772c0342b005387d68241a65ba0416613`

## 1. Accepted work in this cycle

### GREEN — Redis-server-time WebSocket lease semantics

The Batch255 source change is accepted for its repository-test scope:

- WebSocket lease acquire and renew Lua scripts use Redis `TIME` as the clock authority.
- `redis.replicate_commands()` is called before the time read and writes in both scripts.
- The Python acquire/renew path no longer supplies host-local wall-clock time to these scripts.
- The CI Redis ACL grants only the `TIME` command needed by these scripts.
- A real Redis integration test covers lease renewal across the original expiry boundary and eventual expiry using Redis server time.

Exact evidence:
- Earlier run [47814477805](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47814477805) was **not accepted**: 1,577 passed, 1 skipped, 6 warnings; one older lease timing test failed.
- Follow-up commit `0018e236f0c033e0b20b8e659b8df74c1a38225e` aligned that test with Redis-server-time semantics.
- Exact current-head run [47822319060](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47822319060) on `912e7c2772c0342b005387d68241a65ba0416613`: terminal **SUCCESS**.
- Backend suite: **1,588 passed, 1 skipped, 6 warnings**. The new `test_redis_websocket_lease_expiry_and_renewal_use_server_time` ran and passed.
- Frontend build, production ingress contract tests, and isolated Cloudflare Worker/workerd tests passed.
- Backend container smoke passed health response, Redis ACL authentication, AOF persistence across restart, fail-closed outage response, backend reconnection, non-root execution, mounted-volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection.

This acceptance is limited to the tested code and isolated CI environment. It does not establish a public production WSS origin, a real HTTP 101 handshake, licensed live provider frames, production Firebase revocation, production Redis failover, or Android physical-device behavior.

## 2. Five-lane engineering review

### Lane 1 — Scope and boundaries

- Lease clock source: Redis server time, not independent backend host clocks.
- Lease TTL remains 45 seconds in the production default; refresh scheduling remains in the backend event loop.
- The Redis server-control hash and the connection lease sorted sets use the same Redis security store but are separate state machines.
- The global connection ceiling remains 10 and per-account ceiling remains 1.
- Seconds-based intervals remain a separate opt-in preference and backend allowlist; they are not the global Server Master switch.

### Lane 2 — Architecture, security, cost, operations

Three integration choices were compared:

| Option | Pros | Cons | Risk (1–25) | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| Bulk merge PR #20 into PR #18 | Fastest apparent path; all dependent work arrives together | PR branches diverge substantially; unrelated provider, ingress, security, docs and lockfile changes arrive together | 23 | High | Only after a clean, reviewed merge base and full exact-head validation |
| Selective port of the Server Master dependency chain | Limits blast radius; preserves PR #18 work; enables focused tests | Requires explicit dependency mapping and several exact-head CI cycles | 9 | High | **Selected** |
| Reimplement the switch independently on PR #18 | Can match the current branch directly | Duplicates existing PR #20 design and risks semantic drift in auth, provider shutdown and remote replicas | 15 | Medium–high | Only if the PR #20 design fails a documented security or lifecycle requirement |

Security requirements for the selected path:
- Owner-only mutation must be authenticated by Firebase token verification and exact configured owner UID comparison.
- Redis shared state must be the production source of truth; process-local state is not sufficient for multi-instance production.
- Missing/malformed shared state or Redis outage must fail closed.
- OFF must close local client sockets before waiting for upstream provider shutdown.
- Provider start/stop must be serialized and cancellation-safe.
- Cloudflare ingress must expose only the intended owner-control route and methods, with no credentials in query strings.

Cost boundary:
- No Workers Paid activation, paid provider activation, Cloudflare deployment, Vercel deployment, DNS/Tunnel/route mutation, or billing read was performed.
- Redis-server-time is part of the same Lua EVAL; it does not add a separate Redis round trip.
- At 10 active sockets and a 15–20 second renewal interval, expected lease renewals are 43,200–57,600 per day. This is a request-volume estimate, not a statement of a provider's free quota.
- A 10-second Server Master watchdog performs approximately 8,640 state reads per backend process per day. Owner writes wake the local process immediately; remote processes reconcile on the polling interval.
- ZERO COST cannot be certified for a future deployed topology until every provider, hosting, Redis and observability product is checked against its actual account plan and usage. The billing-read issue remains untouched as instructed.

### Lane 3 — Premortem: five leading failure modes

| Failure mode | Root cause | Early warning | Blast radius | Prevention | Fallback |
|---|---|---|---|---|---|
| Backend clock drift expires leases inconsistently | Independent host clocks | Lease churn differs across replicas | Capacity accounting and reconnect storms | Redis TIME inside atomic lease scripts; keep Redis clocks synchronized | Fail closed and restore service after Redis clock/failover health is confirmed |
| Redis control state unavailable | Redis outage, ACL omission or malformed hash | Control read timeout / invalid fields | New WSS admission and existing sockets | Startup Redis ping, strict ACL, fail-closed control reads | Keep gateway OFF until shared state recovers |
| OFF closes clients but provider remains live | SDK stop stalls or races with start | Provider status remains live after OFF | Provider resource use continues | Serialize lifecycle; retain provider handle until stop confirmed; drain sockets first | Keep gateway closed; retry stop under bounded lifecycle supervision |
| Multiple backend replicas disagree | Process-local control used in production | Different state/revision per replica | Some clients remain connected or provider sessions duplicate | Require shared Redis store in production; bounded watchdog | Refuse production startup without shared store |
| Seconds toggle mistaken for Server Master | UI preference confused with provider lifecycle | Seconds preference changes but server/provider remains on | Quota assumptions become incorrect | Separate controls and explicit UI copy; empty verified seconds allowlist by default | Keep all second intervals unavailable until end-to-end source and quota gates pass |

### Lane 4 — Adversarial review findings

- **PR #18 does not yet contain the complete Server Master application wiring.** It has the Redis shared-control primitives and a process-local control class, but its current `backend/app/main.py` does not call the shared server-control methods. A class and unit tests alone do not prove the switch controls the running gateway/provider.
- PR #20 contains the broader implementation: Redis-backed store selection, production fail-closed startup requirement, watchdog loop, provider lifecycle reconciliation, owner-authenticated endpoints, gateway checks, Cloudflare route forwarding, and frontend owner control.
- PR #20 is not a safe bulk-merge candidate: current comparison against PR #18 reports **232 commits ahead, 31 behind, 80 changed files**, and PR #20 metadata reports `mergeable=false`. This includes provider lifecycle, Cloudflare ingress, dependencies, docs and unrelated source changes.
- The seconds preference is local UI state. The UI says it is not the global server switch. The backend default remains OFF with an empty allowlist, and the verified live seconds interval set is empty. Thus no seconds-based live interval is currently selectable. This protects the current code path, but it is not evidence of a deployed per-user live feed-unsubscribe feature.
- Redis TIME removes inter-process application-clock skew from lease calculations, but it does not prove clock correctness after Redis failover to a node with a materially different wall clock. Redis host time synchronization and failover testing remain required.
- CI uses an isolated Redis service and container fixture. It does not prove production Redis TLS credentials, ACL rotation, failover or capacity.

### Lane 5 — Ordered execution and definition of done

1. **Port Server Master backend dependency chain selectively.** Done only when PR #18 startup requires shared Redis in production, owner routes authenticate the configured Firebase owner, gateway admission checks shared state, OFF drains sockets, and provider lifecycle start/stop is serialized.
2. **Port the frontend Server Master control.** Done only when the UI reads authoritative shared state, owner-only mutation uses Firebase ID token, non-owner and unauthenticated states are rejected, uncertain writes re-read state, and no token is placed in URL/query.
3. **Port the Cloudflare ingress contract.** Done only when the owner route allows only GET/POST, rejects query credentials/unknown methods, and forwards bearer identity only to the configured HTTPS origin.
4. **Run focused and full exact-head tests.** Done only when provider start/stop race, remote OFF, Redis outage, malformed state, owner auth, frontend API contract, ingress route contract, and full CI all pass on the same commit.
5. **Production proof.** Done only after a real owner-controlled WSS origin returns HTTP 101, provider data provenance and redistribution rights are verified, Firebase revocation and Redis recovery are tested in the target environment, and Android lifecycle/soak evidence exists.
6. **Stage 1 / Gate 10.** Close only after every Stage 1 criterion is individually evidenced; Gate 10 remains locked until WebSocket Production reaches 100%.

## 3. Stage and project status

| Item | Status | Evidence boundary |
|---|---|---|
| Batch255 Redis-server-time lease source + regression test | **GREEN** | Exact-head run #47822319060; 1,588 backend tests passed, 1 skipped |
| Backend container Redis persistence/outage smoke | **GREEN** | Isolated CI container smoke, not production Redis |
| Global WebSocket cap 10 / account cap 1 | **GREEN** | Previously integrated and exact-head validated; not reworked here |
| Seconds interval preference / default-off allowlist | **GREEN — source/config scope** | All seconds intervals remain unavailable without verified source |
| Complete Server Master app/provider wiring on PR #18 | **OPEN** | Selective PR #20 integration required |
| Public production WSS origin + HTTP 101 | **OPEN** | No production endpoint proof |
| Eligible recurring-$0 provider and redistribution rights | **OPEN** | No provider passes the full rights/cost gate |
| Production Firebase owner/revocation E2E | **OPEN** | Isolated tests only |
| Production Redis TLS, failover and recovery | **OPEN** | Isolated CI only |
| Android physical-device lifecycle E2E | **OPEN** | Not yet executed |
| WebSocket Production / Stage 1 | **OPEN — not 100%** | Last accepted checkpoint remains 30/40 provisional criteria |
| Gate 10 | **LOCKED — 0/10** | Requires Stage 1 at 100% first |
| Stages 2–6 / final APK | **NOT STARTED / LOCKED** | APK remains Stage 6 only |
| Scanner Pair | **DEFERRED** | Educational-only scope; no implementation before WebSocket 100% |

## 4. Deadline and decision

From 7 December to 24 December 2026 there are **17 calendar days**. The deadline remains the planning target, not a substitute for missing external prerequisites.

**Selected strategy:** selective Server Master integration from PR #20 into PR #18, one dependency slice at a time. Do not merge the divergent PR #20 wholesale.

**Plan B trigger:** if a required PR #20 dependency cannot be isolated without overwriting PR #18 work, create a minimal adapter and regression tests on PR #18 rather than merging the divergent branch. If no recurring-$0 provider with explicit redistribution rights is verifiable, keep transport code implemented but mark live market-data production acceptance blocked; do not substitute synthetic frames or silently activate a paid provider.

**Zero-cost record:** no paid plan, paid provider, Cloudflare resource, production deployment, Vercel deployment, DNS/Tunnel change or billing-read operation was performed in this cycle.
