# Batch 186 — Exact-Head WebSocket Evidence, Zero-Cost Cloudflare Feasibility, and Production Gate Reconciliation

Date: 5 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
PR: #20 (open, draft, not merged)  
Branch HEAD before this record: `5e737562aac2e5ef32b831ab29771fda4f13edd7`  
Latest completed full CI before this record: run [47533133987](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47533133987), tested code SHA `3fa8aeed2d25e0466fdf29f18465bd21cd7ba7ef`  
Deadline: 24 December 2026 — 19 calendar days remain.

## 1. Decision summary

The current WebSocket source and its local/synthetic verification are substantially implemented. The latest completed CI run for code SHA `3fa8aeed2d25e0466fdf29f18465bd21cd7ba7ef` completed successfully: 41 primary workflow steps plus cleanup; 1,591 backend tests passed, 1 expected skip, and 6 warnings; 362 frontend tests passed; the dedicated Redis TLS integration test passed; Gitleaks scanned 3,705 commits; the Trivy report contained zero OS-package and zero Python-package vulnerability findings for the built image.

This is **not** production WSS acceptance. The production ingress Worker is not deployed, there is no configured public FastAPI origin, no active named Tunnel, no owner-controlled always-on host, and no authenticated real-provider market-data session. The existing Tunnel runbook requires a domain/zone and Linux/Docker host that are not available under the current owner constraints. No Cloudflare resource was deployed or created in this batch.

The only viable no-domain/no-owner-host route worth prototyping is a Cloudflare-native Worker + SQLite-backed Durable Object architecture on the existing Workers Free plan. It is a **candidate for a dedicated feasibility proof**, not an approved production migration. It requires moving the public WebSocket endpoint and the necessary auth/data services into Workers-compatible code. The documented FastAPI-on-Workers integration does not mention WebSocket route support; that exact ASGI WebSocket behavior must be proven before migration. The native Durable Object WebSocket API is documented and supports hibernation, but an outbound upstream provider WebSocket prevents hibernation and introduces a strict daily message/duration budget.

No Workers Paid, Vercel deployment, paid provider, domain purchase, billing change, or APK release is authorized. The Scanner Pair remains deferred until WebSocket Production is accepted at 100%.

## 2. Lane 01 — Scope, boundaries, and dependency map

### Current request path

- `POST /v1/auth/websocket-ticket`: authenticated short-lived ticket issuance.
- `GET /ws/market-data`: authenticated WebSocket handshake and market-data stream.
- `GET|POST /v1/owner/websocket/server`: Firebase owner-authenticated Server Master control.
- Cloudflare production ingress Worker validates the route/method/query contract, rejects query credentials, removes untrusted forwarding headers, and proxies to `PRODUCTION_ORIGIN_URL`.
- FastAPI retains ticket validation, account entitlement, shared Redis guards, socket lifecycle, replay/ACK paths, and provider lifecycle.
- The current production path requires a reachable HTTPS origin. The Worker configuration has `workers_dev=true`, but this is only a publication setting; it is not proof that the Worker has been deployed or has an origin.

### Controls remain independent

1. **WebSocket Server Master ON/OFF** — shared gateway switch; blocks new tickets/handshakes and drains local active sockets; source-role ProviderManager lifecycle is also gated.
2. **Live Connection ON/OFF** — per-client subscription lifecycle; must not affect other clients.
3. **Second Timeframe ON/OFF** — separately controls second-based timeframe eligibility and remains disabled by default.

The Server Master switch does not stop the ASGI process, Cloudflare Worker, Redis, all publisher/replica loops, or hosting baseline. It is not a global billing kill switch. The second-timeframe switch is not interchangeable with Server Master.

### Zero-cost provider boundary

- Production `backend/requirements.txt` no longer includes the Databento SDK.
- `backend/requirements-dev.txt` contains Databento only for SDK contract/test work; it is excluded from the production backend image.
- `backend/app/databento_sources.py` imports the SDK lazily.
- `DATABENTO_API_KEY` remains blank and both live/historical flags remain false.
- This proves Databento is not a production image dependency or enabled source in the current configuration. It does not prove that a free, redistributable live market-data source has passed acceptance.

## 3. Lane 02 — Architecture and research comparison

### Option A — Existing Cloudflare ingress Worker → named Tunnel → FastAPI + Redis

**Advantages:** preserves the existing FastAPI auth, ticket, entitlement, provider lifecycle, Redis guard, replay and ACK implementation; smallest source-code migration.

**Disadvantages:** current runbook requires an existing domain/Cloudflare zone, named Tunnel, Linux/Docker host and persistent Redis/SQLite services. The owner has one Android device and no PC/laptop or domain. This path cannot be deployed under the present constraints without adding unavailable infrastructure.

**Risk score:** 22/25. **Difficulty:** 3/5 for code, blocked operationally.  
**Decision:** retain as the compatibility/reference architecture; do not deploy or purchase prerequisites.

### Option B — Cloudflare-native JavaScript Worker + SQLite Durable Object, published on workers.dev

**Advantages:** workers.dev can provide a public hostname without buying a domain; Workers and SQLite-backed Durable Objects are available on the Workers Free plan; Durable Objects have a documented native WebSocket server API and hibernation API; this removes the need for an owner-run Linux host if all required application behavior can be ported.

**Disadvantages:** this is a material backend rewrite, not a proxy-only adjustment. Firebase signature/issuer/audience/expiry/revocation semantics, entitlements, tickets, owner identity, rate limiting, per-series isolation, replay/ACK, persistence and provider lifecycle must all be reimplemented or adapted and proven. The official FastAPI-on-Workers guide documents HTTP routes but does not document FastAPI WebSocket routes. A direct ASGI WebSocket proof is mandatory. A DO that maintains an outbound upstream WebSocket cannot use WebSocket hibernation while that outbound connection is active. Sustained market-data frames count against the DO's incoming-message request allowance.

**Current documented Free limits to design against:** Workers: 100,000 requests/day and 10 ms CPU per HTTP request. SQLite Durable Objects: 100,000 requests/day, 13,000 GB-s/day, 5 GB total account storage, 5 million row reads/day and 100,000 row writes/day. Free-plan over-limit operations fail until reset; do not upgrade to recover.

**Risk score:** 16/25 for a controlled prototype; production risk remains unscored until compatibility, auth and market-data tests pass. **Difficulty:** 5/5.  
**Decision:** select this only as the next no-domain feasibility proof. Do not replace the existing FastAPI path or deploy it yet.

### Option C — Vercel Hobby FastAPI/WebSocket

**Advantages:** could preserve a Python/FastAPI implementation with a public endpoint.

**Disadvantages:** deployment quota is a known owner concern; persistent external storage and reconnect/replay remain necessary; it introduces a second platform and does not remove the need to prove zero-cost behavior. A speculative deployment would consume quota and is not needed for the next test.

**Risk score:** 22/25. **Difficulty:** 3/5.  
**Decision:** reject for this project under the current zero-cost and quota constraints.

### Option D — Cloudflare Quick Tunnel

**Advantages:** useful for short-lived development tests without buying a domain.

**Disadvantages:** requires a local service and a running `cloudflared` host; endpoint is temporary and not a production hostname. No owner PC/always-on host is available.

**Risk score:** 24/25. **Difficulty:** 2/5.  
**Decision:** development-only; not a production plan.

## 4. Lane 03 — Cost and quota calculations

### Existing FastAPI watchdog

The Server Master shared-state watchdog polls every 10 seconds:

`86,400 seconds/day ÷ 10 = 8,640 Redis reads/day/process`

For `N` backend processes: `8,640 × N` reads/day, before ticket, handshake, lease, replay and ACK operations. The local owner-switch path wakes immediately; remote processes reconcile on the poll cadence. This is bounded, but not free and not yet measured against an owner production Redis quota.

### Cloudflare-native candidate budget

- One Worker request per WSS handshake. If ticket issuance and handshake both traverse the Worker, a simple upper bound is approximately 2 Worker requests per new session: 10,000 new sessions/day ≈ 20,000 requests/day; 50,000 new sessions/day ≈ 100,000 requests/day before health, owner-control, retries or other API calls.
- One DO request is needed to create each WebSocket. DO incoming WebSocket messages use a 20:1 request-billing ratio; protocol ping frames are not billed as messages, and outgoing WebSocket messages are not billed as DO requests.
- A DO allocated 128 MB for 24 hours uses approximately `0.125 GB × 86,400 s = 10,800 GB-s/day`. Against the 13,000 GB-s/day Free allowance, that leaves only about 2,200 GB-s/day for other active DO instances and non-hibernating work. Two continuously active 128 MB DO instances would exceed that allowance.
- 100,000 DO request-equivalents/day at a 20:1 incoming-message ratio corresponds to at most 2,000,000 incoming WebSocket messages/day before ordinary DO requests, alarms and other operations. This is about 23.1 incoming messages/second averaged over a day. A feed that emits one frame per symbol per second for 100 symbols would produce 8,640,000 frames/day and exceed that budget by more than four times before client-originated application messages.
- The DO Free allowance is not a promise of unlimited market-data throughput. Quota exhaustion means operations stop/fail; it must never trigger a Paid upgrade or billing fallback.

**Cost decision:** only the no-billing Free plan is permitted. No paid plan, auto-upgrade, free trial with conversion, overage, paid data provider, domain purchase or deployment is authorized. Free quotas are hard ceilings, not service-level guarantees. Current vendor terms can change; “free forever” cannot be guaranteed by an engineering document.

## 5. Lane 04 — Adversarial pre-mortem: five highest risks

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| No public origin for current proxy | No domain, named Tunnel or owner host | Worker returns `production_origin_unavailable` / `502`; no public DNS/TLS evidence | All public WSS sessions unavailable | Do not mark current proxy production-ready until public origin and TLS are independently verified | Run the isolated Worker+DO feasibility proof on workers.dev |
| Free quota exhausted | Request/message/duration budget underestimated | Daily request headroom falls; DO duration or message rate approaches limits | WSS/API operations reject until reset | Hard quota budget, conservative per-user/session caps, no billing fallback | Fail closed, reduce subscriptions, keep seconds timeframe OFF |
| Unsupported ASGI WebSocket behavior | FastAPI guide does not document WebSocket route compatibility | ASGI scope handshake/send/receive/disconnect proof fails | Backend port cannot preserve existing WS semantics | Build a minimal exact-runtime ASGI WebSocket proof before any migration | Keep public WS in JavaScript Durable Object; use a separately proven API adapter |
| Auth/entitlement parity weakened in rewrite | Firebase revocation, owner identity or entitlement checks are not ported exactly | Missing issuer/audience/revocation or cross-account tests | Unauthorized market-data access or owner control | Port tests first; fail closed on unavailable identity/entitlement services | Keep production disabled until parity tests pass |
| Provider feed prevents hibernation / exceeds message quota | DO maintains an outbound upstream WebSocket; high-rate frames wake the DO | DO duration grows continuously; incoming-message equivalents exceed budget | Data gaps, quota rejection, delayed reconnect/replay | Batch/aggregate upstream records where legally permitted; cap active symbols and measure actual frames | Disable seconds timeframe; serve explicit stale/unavailable state, never fabricated data |

## 6. Lane 05 — Exact test evidence and limitations

### Latest completed CI run

Run: [47533133987](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47533133987)  
Tested code SHA: `3fa8aeed2d25e0466fdf29f18465bd21cd7ba7ef`  
Branch head at review time: `5e737562aac2e5ef32b831ab29771fda4f13edd7` (a later documentation clarification; do not label the branch head itself as having an exact-SHA run unless a run for that SHA exists).

Observed evidence:
- Workflow job and all primary/cleanup steps: success.
- Gitleaks 8.30.1 scanned 3,705 commits across reachable refs; scan step succeeded.
- Frontend: 36 test files, 362 tests passed; production build passed; source and bundle secret scans passed.
- Backend: 1,591 passed, 1 skipped, 6 warnings. The skip is the TLS integration test in the broad suite because the fixture variables are scoped to a separate dedicated step; the dedicated `tests/test_shared_guard_tls_integration.py` step passed 1 test.
- Dedicated Redis TLS fixture: CA validation, hostname enforcement, wrong-host rejection, untrusted-CA rejection, plaintext downgrade rejection, ACL-backed operations, ACK lease operations, and AOF persistence across a real Redis container restart passed.
- Worker contract tests, isolated synthetic Worker handshake/frame/close/reconnect tests, pinned local `workerd` test, and Durable Object hibernation/alarms/per-series isolation tests passed.
- Android host preflight and immutable preview-publisher tests passed; this is not an APK release or physical-device test.
- Trivy artifact `15938044046`: Alpine 3.24.4 OS packages 0 vulnerability findings; Python packages 0 vulnerability findings. This is a point-in-time image report, not a permanent security guarantee.
- Frontend dependency audit and backend dependency audit passed.

### Benchmark artifacts — synthetic only

- ACK + Redis TLS lease path: 1,000 synthetic ACKs across 4 consumers; 944.719 ACK/s; p50 1.399 ms, p95 9.865 ms, p99 54.501 ms, max 179.917 ms. This is a CI fixture, not a production WSS latency SLA.
- SQLite outbox: 1,000 synthetic bars; persist p50 1.934 ms, p95 3.080 ms, p99 5.602 ms; two replay readers processed 1,000 events each, page p95 1.363 ms. Single-process local microbenchmark only.
- Metrics collector: all 899 declared logical series verified. With 16 concurrent worker threads, flush p95 320.409 ms, p99 540.828 ms, 90 retries. Four independent processes: flush p95 109.587 ms, p99 234.561 ms, zero retries. CI filesystem results are not an owner-host or multi-host SLA.

### What these tests do not prove

They do not prove a public WSS URL, production TLS/origin, a deployed Cloudflare Worker, a live Tunnel, real exchange/provider market-data records, Firebase production owner identity, real multi-instance Redis headroom, production reconnect/soak, Android WebView runtime behavior, or account-wide zero-cost billing status.

## 7. Lane 06 — Execution sequence and definition of done

1. **Freeze and preserve current candidate source.** Keep PR #20 draft and unmerged until its source and base relationship are reviewed. Done when the latest source SHA, PR base/head and CI SHA are recorded separately.
2. **Prove the no-domain Cloudflare transport.** Build a minimal Worker + SQLite Durable Object WebSocket proof on local `workerd`, with no deployment. Done only after 101 handshake, bidirectional frames, close propagation, hibernation restore, reconnect, malformed ticket rejection, cross-account isolation, and bounded quota counters pass.
3. **Prove identity and authorization parity.** Implement only after the transport proof; test Firebase issuer/audience/expiry/revocation, configured owner identity, ticket TTL/replay protection, entitlement checks, rate limiting and fail-closed behavior. Done only when negative and positive cases pass.
4. **Prove provider and data licensing.** Identify a genuinely no-cost, lawful source; inspect redistribution/attribution terms; measure actual message rates for a small capped symbol set. Done only when no paid credentials, paid API, or unverified redistribution assumption remains.
5. **Prove Free-plan headroom.** Use measured requests, messages, duration, rows and storage; include reconnect bursts and owner-control calls. Done only with a safety margin and a fail-closed quota response. Never enable billing to extend a quota.
6. **Reconcile Server Master and Seconds Timeframe switches.** Test independent states, startup OFF behavior, owner authorization, remote replica convergence, provider start/stop confirmation, and seconds default OFF. Done only when both switches are independent in API and UI.
7. **Run production-like acceptance without deployment.** Use pinned runtime, real TLS fixtures and controlled upstream test server. Done only when all transport/security/lifecycle cases pass and no synthetic result is represented as live data.
8. **Gate 10 validation.** Start only after WebSocket Production reaches its own 100% evidence criteria. Do not begin Stage 2 before the owner-approved Gate 10 validation succeeds.
9. **Stage 2–6 and APK.** Follow the project stage plan; final APK release remains Stage 6 only. No APK release in this batch.

## 8. Status board

| Workstream | Status | Evidence / reason |
|---|---|---|
| WebSocket source implementation | 🟢 | FastAPI ticket/handshake, replay/ACK and lifecycle source exists on candidate branch |
| Server Master switch source | 🟢 | Shared Redis control, Firebase owner routes, ticket/handshake gate and provider lifecycle gate implemented |
| Seconds Timeframe separation | 🟢 | Independent disabled-by-default allowlist; keep separate from Server Master |
| Automated source tests | 🟢 | Latest tested code SHA CI passed; 1,591 backend and 362 frontend tests passed |
| Redis TLS/ACL integration proof | 🟢 | Dedicated real TLS/ACL Redis fixture and AOF restart test passed in CI |
| Secret/dependency/image scan | 🟢 | Gitleaks 3,705 commits; dependency audits passed; Trivy report has zero OS/Python vulnerability findings |
| Synthetic transport and benchmark evidence | 🟢 | Pinned local workerd, synthetic handshake/frame/close/reconnect and benchmark artifacts passed |
| Exact current PR-head CI | 🟡🟢 | Latest tested code SHA is 3fa8ae; later 5e737 head is a documentation clarification; do not mislabel as exact-head CI |
| Public Cloudflare ingress deployment | 🟡 | Worker source/config exists; no production deployment or public route verified |
| Production origin/Tunnel/host | 🟡 | No domain/zone, named Tunnel or owner host; current runbook cannot be executed |
| Real provider + licensed market data | 🟡 | Databento disabled; no free source accepted against latency and redistribution requirements |
| Cloudflare-native no-domain proof | 🟡🟢 | Current docs and limits support feasibility; FastAPI ASGI WebSocket and full auth/provider compatibility still unproven |
| Account-wide zero-cost certification | 🟡 | No billing mutation; account-wide billing was explicitly deferred; no certification claim |
| Production WSS acceptance | 🟡 | Transport source and synthetic proofs exist; public origin, real feed, soak and device tests remain open |
| Stage 1 / Gate 10 | 🟡 | Stage 1 remains open; Gate 10 is locked until WebSocket 100% |
| Scanner Pair | ⏸️ | Deferred; educational only and inside DEZZTA CHART after WebSocket 100% |
| Stages 2–6 / final APK | ⏸️ | Not started; final APK only in Stage 6 |

## 9. Red-team correction and final decision

The largest false assumption to avoid is that “Cloudflare Worker source + green synthetic CI” equals a deployable production WebSocket. It does not. The current proxy still needs a public origin. The named Tunnel path is incompatible with the owner's no-PC/no-domain constraints. A Cloudflare-native Worker + Durable Object path removes those prerequisites but is a backend migration with a hard free-tier message/duration budget and unproven auth parity.

**Winning next strategy:** retain the current FastAPI implementation as the behavioral reference and build a separate, isolated Cloudflare Worker + SQLite Durable Object proof on the Workers Free plan. Do not deploy it. Do not create resources. Do not enable billing. Do not port the full application until the exact WebSocket and auth proofs pass.

**Plan B trigger:** if the native proof cannot meet the ASGI/auth/data-source acceptance tests within the first 3 engineering days after this batch, freeze the migration and keep the current FastAPI source as a candidate only; production WSS remains blocked until an already-available zero-cost host/origin exists. Do not substitute Vercel, a paid Tunnel/domain, a free trial, or a paid market-data provider.

**Stage decision:** no Stage 1 percentage increase; Gate 10 remains locked; no Stage 2; no Scanner Pair implementation; no final APK. This record is a candidate-branch evidence reconciliation, not a production-release declaration.

## 10. Official technical references

- Cloudflare Workers Free limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers pricing and request accounting: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Cloudflare Durable Objects pricing and Free allowances: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Durable Objects WebSocket and hibernation behavior: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- FastAPI on Python Workers: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Cloudflare Python Workers framework support announcement: https://developers.cloudflare.com/changelog/post/2026-09-02-python-workers-web-framework-support/
