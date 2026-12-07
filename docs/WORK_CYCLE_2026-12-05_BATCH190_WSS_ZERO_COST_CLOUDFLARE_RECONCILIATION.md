# Batch 190 — WebSocket Production Readiness, Zero-Cost Cloudflare Feasibility, and Gate Reconciliation

Date: 5 December 2026  
PR #20: OPEN / DRAFT / NOT MERGED  
Candidate branch: `work/batch182-websocket-server-master-switch`  
Latest tested application-code SHA: `524fe8dfa5772e91d41e0226b329bb0a22b31b90`  
CI run: [47534760293](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47534760293)  
Deadline: 24 December 2026 — 19 calendar days remain.

## 1. Executive decision

The source-level WebSocket implementation, Server Master lifecycle, owner API/UI source, and isolated transport tests are substantially implemented. The latest full CI for application-code SHA `524fe8dfa5772e91d41e0226b329bb0a22b31b90` completed successfully across all 47 steps including cleanup. Backend tests: 1,593 passed, 1 skipped, 6 warnings; frontend: 362 passed; the dedicated Redis TLS fixture test passed 1/1. Gitleaks scanned 3,710 commits and reported no leaks. Trivy's configured HIGH/CRITICAL scan reported zero OS-package and Python-package findings. This does **not** establish public production WSS: there is no deployed production ingress, no reachable configured origin, no named Tunnel, no production DNS/TLS proof, and no authenticated live market-data provider session.

The current Cloudflare Worker proxy still requires a reachable HTTPS origin. The documented Tunnel path requires a domain/zone and an always-on Linux/Docker host; those prerequisites are unavailable under the current no-domain, one-Android-device, no-PC/no-laptop constraint. No Cloudflare or Vercel deployment was attempted.

The only route worth a no-cost feasibility prototype without an owner host is a Cloudflare-native JavaScript Worker + SQLite-backed Durable Object on `workers.dev`. It is **not yet an approved production architecture**: it requires porting the public WebSocket/auth/data path, proving identity and entitlement parity, and meeting strict Free quotas. Cloudflare explicitly positions `workers.dev` for personal/hobby projects and does not recommend it for business-critical production. Therefore it cannot currently be accepted as the stable, TradingView-like production endpoint the project requires.

**Decision:** preserve the tested FastAPI implementation as the behavioral reference. Build an isolated Worker + Durable Object feasibility proof only; do not deploy it, create Cloudflare resources, enable billing, or migrate production until all proof gates pass. Do not substitute a paid plan, domain, Vercel, paid provider, or free trial that converts to paid.

## 2. Lane 01 — Scope and dependencies

### Current production source path

- `POST /v1/auth/websocket-ticket`: issues short-lived WebSocket tickets after authentication and entitlement checks.
- `GET /ws/market-data`: accepts authenticated market-data WebSocket connections.
- `GET|POST /v1/owner/websocket/server`: Firebase owner-authenticated global Server Master control.
- Cloudflare ingress Worker validates exposed paths/methods/query policy, rejects credentials in query strings, strips untrusted forwarding headers, and proxies to `PRODUCTION_ORIGIN_URL`.
- FastAPI retains Firebase/ticket/entitlement checks, shared Redis controls, socket lifecycle, replay/ACK, and provider lifecycle.

The Worker config's `workers_dev=true` means a workers.dev route can be assigned when deployed; it does not mean the Worker is deployed or that its origin exists. The existing Tunnel runbook is not executable with the current no-domain/no-host constraints.

### Three independent controls

1. **WebSocket Server Master ON/OFF:** owner-only, shared global gateway control; gates tickets/handshakes and coordinates provider lifecycle.
2. **Live Connection ON/OFF:** per-client connection/subscription lifecycle.
3. **Seconds Timeframe ON/OFF:** separately gates second-based intervals; default OFF.

Server Master OFF does not stop the ASGI process, Cloudflare Worker, Redis, hosting baseline, or every independent background process. It must not be described as a universal billing kill switch.

### Provider isolation

- Production `backend/requirements.txt` excludes Databento.
- `backend/requirements-dev.txt` contains Databento for development/contract tests only.
- The production Dockerfile installs `requirements.txt`, not `requirements-dev.txt`.
- The Databento adapter imports lazily; its key is blank and live/historical flags remain false.
- No paid data request or provider activation was performed.
- No free source has yet passed real-session, licensing/redistribution, reconnect and latency acceptance.

## 3. Lane 02 — Architecture options

| Option | Pros | Cons / risk | Risk score / difficulty | Decision |
|---|---|---|---|---|
| A. Current Worker → Tunnel → FastAPI + Redis | Preserves tested FastAPI auth, ticket, replay, ACK and provider lifecycle | Requires public HTTPS origin, domain/zone, named Tunnel and always-on Linux/Docker host; unavailable now | 22/25; code 3/5, operations blocked | Keep as reference; no deploy |
| B. Worker + SQLite Durable Object on workers.dev | Public URL without purchasing a domain; DO has native WebSocket server and hibernation APIs; SQLite DO is available on Workers Free | Major auth/data/backend migration; ASGI WebSocket compatibility unproven; outgoing provider WS prevents hibernation; strict message/duration/storage limits; workers.dev not recommended for business-critical production | 16/25 for prototype; 5/5 overall | Next isolated feasibility proof only |
| C. Vercel Hobby | Familiar FastAPI deployment path | User's deployment quota concern; external persistent services still required; no evidence of a safe, permanent zero-cost path | 22/25; 3/5 | Reject |
| D. Cloudflare Quick Tunnel | Useful for temporary local testing | Needs a running local host and is temporary; no PC/always-on host available | 24/25; 2/5 | Development-only |

Cloudflare's FastAPI-on-Python-Workers guide documents ASGI/HTTP integration but does not document FastAPI WebSocket routes. This absence is not proof that it cannot work; it is a mandatory compatibility test before any migration. Native JavaScript Durable Object WebSockets are documented separately and are the safer prototype surface.

## 4. Lane 03 — Cost/quota mathematics

Current published Cloudflare Free limits relevant to the candidate:

- Workers Free: 100,000 requests/day and 10 ms CPU per HTTP request.
- SQLite-backed Durable Objects Free: 100,000 request-equivalents/day, 13,000 GB-s/day, 5 GB total account storage, 1 GB per object, 5 million row reads/day and 100,000 row writes/day.
- Free Durable Objects use SQLite storage; KV-backed DO namespaces require Workers Paid.
- On Free, exceeding a limit causes further operations of that type to fail until reset; do not upgrade to restore service.

### Session and feed budgets

- If ticket issuance and WebSocket handshake both traverse the Worker, a new session costs approximately 2 Worker requests. 10,000 new sessions/day ≈ 20,000 requests/day; 50,000/day ≈ 100,000 requests/day before other API calls and reconnects.
- A DO allocated 128 MB continuously for 24 hours uses approximately `0.125 GB × 86,400 s = 10,800 GB-s/day`. Against 13,000 GB-s/day, only about 2,200 GB-s/day remains for other active DO work. Two continuously active 128 MB objects exceed the daily allowance.
- DO incoming WebSocket messages are billed for request accounting at 20:1; protocol ping frames and outgoing WebSocket messages are not billed as DO requests. 100,000 request-equivalents therefore represent at most 2,000,000 incoming frames/day before ordinary DO requests, or about 23.1 frames/second averaged across a day.
- 100 symbols each producing one inbound frame per second would create 8,640,000 frames/day, or about 432,000 request-equivalents/day. That exceeds the 100,000/day DO allowance by more than four times.
- An outbound provider WebSocket prevents DO WebSocket hibernation while active. A continuous provider connection therefore consumes duration allowance even when no client is sending data.

The figures are design ceilings, not throughput guarantees. A zero-cost design must degrade by rejecting or reducing work at the Free boundary, never by silently upgrading or falling back to a paid provider.

### Existing backend watchdog

At a 10-second shared-state polling interval:

`86,400 / 10 = 8,640 Redis reads/day/process`

For `N` backend processes: `8,640 × N` reads/day, excluding ticket, handshake, lease, replay and ACK traffic. The local owner-switch path wakes immediately; remote processes reconcile on the watchdog cadence.

## 5. Lane 04 — Adversarial pre-mortem

| Failure mode | Root cause / early signal | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|
| Current ingress has no origin | Missing HTTPS origin/DNS/TLS; Worker returns origin unavailable/502 | All public WSS sessions unavailable | Require independently verified origin health and public 101 before acceptance | Isolated Worker + DO proof; keep production disabled |
| Free quota exhaustion | Request/message/duration counters approach limit | New sessions or feed operations reject until reset | Per-user/session/symbol caps, budget headroom, fail closed; no billing fallback | Reduce active subscriptions; Seconds OFF |
| FastAPI ASGI WebSocket unsupported | Python Worker guide does not document WebSocket scope | Existing FastAPI WS routes cannot be moved as-is | Minimal exact-runtime ASGI connect/receive/send/disconnect proof | Keep WebSocket handling in JS DO; do not migrate API until proven |
| Auth parity is incomplete | Firebase revocation/issuer/audience/owner/entitlement behavior differs | Unauthorized access or owner control | Port existing tests first; fail closed on identity-service uncertainty | Keep production WSS inactive |
| Provider feed prevents hibernation or exceeds message budget | Outbound provider WS and high frame rate | Data gaps, quota exhaustion, unstable reconnect | Measure real frame rates; cap subscriptions; batch only where provider terms permit | Disable Seconds; show stale/unavailable state, never fabricated data |

## 6. Lane 05 — Latest evidence and its limits

### Full CI run

Run [47534760293](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47534760293), tested application-code SHA `524fe8dfa5772e91d41e0226b329bb0a22b31b90`. The sole job and all **47 workflow steps**, including cleanup, completed successfully.

- Backend: **1,593 passed, 1 skipped, 6 warnings** in 56.71 seconds. Both new provider-catalog guardrail tests passed.
- The broad-suite skip is `tests/test_shared_guard_tls_integration.py:23`, because the broad test process does not inherit the dedicated TLS fixture environment. The separate Redis TLS fixture step ran the real Redis TLS/CA/hostname/ACL test and reported **1 passed in 0.08 seconds**. AOF data, TLS-only listener and ACL survived a real container restart.
- Frontend: **36 test files, 362 tests passed**; dependency audit reported zero vulnerabilities; build and source/bundle secret checks passed.
- Gitleaks 8.30.1 scanned **3,710 commits** (approximately 13.64 MB) and logged **“no leaks found”**; the uploaded redacted report was an empty JSON array.
- Backend dependency audit reported **“No known vulnerabilities found.”**
- Trivy artifact `15939411097`: the workflow explicitly scans `HIGH,CRITICAL` only. The uploaded report contained zero HIGH/CRITICAL findings for Alpine 3.24.4 OS packages and Python packages. LOW/MEDIUM findings are outside this scan's configured scope.
- Cloudflare production-ingress contract tests, isolated synthetic Worker tests, pinned local `workerd` tests, Durable Object hibernation/alarm/per-series tests, and Tunnel Compose validation passed. The Durable Object runtime suite reported **27/27 tests**.
- Android host preflight and immutable preview-publisher tests passed; no APK release or physical-device E2E was performed.
- Container smoke test passed: health endpoint, Redis ACL authentication, AOF data across container restart, API fail-closed outage response, backend reconnection, non-root UID/GID, mounted-volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection.

### Synthetic benchmark artifacts

- ACK + Redis TLS lease path: 1,000 synthetic ACKs / 4 consumers; **1,033.02 ACK/s**; p50 1.131 ms, p95 13.121 ms, p99 34.966 ms, max 180.111 ms.
- SQLite outbox: 1,000 synthetic bars; persist p50 1.704 ms, p95 2.684 ms, p99 2.995 ms; two replay readers each processed 1,000 events, replay-page p95 1.326 ms.
- Metrics collector: all **899 logical series** verified. Sixteen concurrent threads: flush p95 344.149 ms, p99 577.159 ms, 81 retries. Four independent OS processes: flush p95 86.471 ms, p99 185.891 ms, zero retries.

All benchmark artifacts explicitly identify synthetic/local data. They are not exchange feed data, a public WSS handshake, reconnect-storm, production-host, multi-host or production-SLA measurements. The 16-thread retry result is retained as a capacity warning and is not hidden by the successful workflow status.

### Source-level lifecycle coverage

The branch includes tests for startup OFF without a transient provider start, stop retry until confirmed, remote OFF draining local client sockets before a slow provider stop, control-store outage fail-closed behavior, lifespan teardown, and immediate local owner-switch wakeup. The production polling interval remains 10 seconds. The Databento SDK is not a production dependency and no real SDK session was exercised.

### What CI does not prove

No public WSS hostname, external 101 handshake, production TLS/origin, deployed Cloudflare Worker, named Tunnel, real provider session, Firebase production owner identity, hosted multi-process Redis behavior, sustained reconnect/soak, physical Android runtime, or account-wide billing certification is established by this CI.

## 7. Lane 06 — Execution order and definitions of done

1. **Preserve current reference implementation.** Keep PR #20 draft/unmerged. Done: source SHA, PR base/head and CI SHA recorded independently.
2. **Prove native WSS transport locally.** Use pinned local `workerd`; no deployment/resources. Done: 101 handshake, bidirectional frames, close propagation, reconnect, DO hibernation restore, malformed/expired/replayed ticket rejection, per-series/account isolation and bounded counters all pass.
3. **Prove Firebase parity.** Done: signature, issuer, audience, expiry, revocation, configured owner UID, entitlements, ticket TTL/replay, rate limits and fail-closed outage tests pass against the intended adapter.
4. **Prove lawful zero-cost provider.** Done: source terms/redistribution, actual session lifecycle, reconnect, frame rate and latency measured without paid credentials or hidden trial.
5. **Prove Free headroom.** Done: request/message/duration/storage budgets include reconnect storms and all active symbols with margin; quota exhaustion fails closed and cannot activate billing.
6. **Reconcile the three switches.** Done: Server Master, per-client Live Connection and Seconds Timeframe are independently tested; Seconds remains OFF by default.
7. **Run production-like acceptance.** Done: all transport/auth/provider/fault cases pass against a genuine deployable origin; synthetic tests are not substituted for live evidence.
8. **Gate 10.** Only after WebSocket Production has 100% direct evidence; Gate 10 remains locked until then.
9. **Stages 2–6.** Preserve order. Scanner Pair is deferred until WebSocket Production is accepted and must remain educational; final APK release is Stage 6 only.

### Plan B trigger

If the Worker + DO proof cannot meet the transport and auth tests within the first three engineering days after this batch, freeze that migration. Do not deploy an unproven rewrite. Under the current no-domain/no-host constraints, production WSS remains blocked until an already-available zero-cost origin/host path is proven. No paid alternative is permitted.

## 8. Status board

| Workstream | Status | Evidence boundary |
|---|---|---|
| FastAPI WSS/ticket/replay/ACK source | 🟢 | Source and backend regression suite present |
| Cloudflare ingress proxy contract | 🟢 | Worker contract + local workerd synthetic handshake/frame/close/reconnect tests |
| Server Master provider lifecycle | 🟢 | Startup OFF, stop retry, remote drain, outage and teardown tests passed |
| Owner API/UI source | 🟢 | Firebase owner API and frontend component/unit tests exist; production Firebase identity/device proof still open |
| Seconds Timeframe separation | 🟢 | Separate disabled-by-default policy; not Server Master |
| Backend/frontend CI | 🟢 | 1,591 backend + 362 frontend tests passed; one disclosed skip |
| Redis TLS/ACL/AOF proof | 🟢 | Dedicated isolated TLS fixture passed 1 test and restart persistence |
| Gitleaks/dependency audits | 🟢 | 3,705 commits, no leaks; frontend/backend audits passed |
| Container HIGH/CRITICAL scan | 🟢 | Zero findings in configured HIGH/CRITICAL scope only |
| Synthetic benchmark suite | 🟢 | Artifacts inspected; synthetic/local only |
| Exact public production WSS | 🟡 | No deployed Worker, public origin, DNS/TLS/101 evidence |
| Real provider and licensing | 🟡 | No accepted real session or permanent no-cost source |
| No-domain Cloudflare-native path | 🟡🟢 | Officially feasible for a prototype; ASGI/auth/provider and business-critical hostname concerns remain |
| Free-tier quota safety | 🟡🟢 | Limits and workload math documented; no live account headroom certification |
| Account-wide zero-cost certification | 🟡 | Billing was intentionally left untouched; no certification claim |
| Stage 1 | 🟡 | Remains active; previous provisional score 30/40 is unchanged |
| Gate 10 | 🟡 | 0/10; locked |
| Stage 2–6 | ⏸️ | Not started under the Stage 1 gate rule |
| Scanner Pair | ⏸️ | Deferred; no implementation before WebSocket 100% |
| Final APK | ⏸️ | Stage 6 only |

## 9. Red-team conclusion

The largest gap is not another synthetic protocol test. It is the absence of a production origin that can be reached from the Cloudflare ingress without violating the no-domain/no-host/zero-cost constraints. `workers.dev` removes the custom-domain requirement, but Cloudflare labels it for personal/hobby projects rather than business-critical production. A native DO can serve WebSockets and hibernate server-side connections, but an outbound provider socket and high-rate market frames consume the Free budget. The ASGI FastAPI WebSocket bridge remains unproven.

**Winning next move:** build the isolated Worker + SQLite Durable Object proof, keep the existing FastAPI behavior as the compatibility reference, and refuse production activation until the exact acceptance tests pass. This is a prototype decision, not a claim that WSS Production is complete.

No deployment, resource creation, billing change, Workers Paid activation, paid provider, Vercel deployment, scanner implementation, Stage 2 transition, PR merge, or APK release occurred in this batch.

## 10. Official references

- Workers Free limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers pricing and request accounting: https://developers.cloudflare.com/workers/platform/pricing/
- `workers.dev` availability and production caveat: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- Durable Objects pricing and Free allowances: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Durable Objects limits, including per-object storage: https://developers.cloudflare.com/durable-objects/platform/limits/
- Durable Objects WebSocket/hibernation behavior: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- FastAPI on Python Workers: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Python Workers framework support announcement: https://developers.cloudflare.com/changelog/post/2026-09-02-python-workers-web-framework-support/

## 11. Market-data licensing check for the current instrument scope

The current backend instrument catalog is futures-oriented: the default supported products are ES, NQ and GC outright futures. The crypto spot candidates already present in the provider catalog are not drop-in replacements for these CME futures contracts. The later Scanner Pair scope must remain separate from this Stage 1 provider decision.

Official CME evidence reviewed on 5 December 2026:

- CME's 2026 fee list, effective 1 June 2026, lists real-time distribution at $29,280/year per licensee group, real-time display at $134.50/device/month, a real-time data feed at $610/month, and non-professional depth-of-market at $12.10/device/month. Fees are assessed per exchange and other conditions apply. This is not a zero-cost real-time feed.
- CME's website delayed quotes are at least 10 minutes delayed; auto-refresh stops after 10 minutes of user inactivity. CME says its website market data is reference-only and must not be used to validate or complement the real-time MDP feed. This is not a public WSS source and must not be scraped or presented as live data.
- CME does provide a real-time futures/options WebSocket API, but access is through its data licensing portal and the fee schedule remains applicable.

The code catalog now records two explicit guardrails:
- `cme_group_realtime`: PAID + RESTRICTED, with a dedicated `paid_source_prohibited` activation blocker.
- `cme_delayed_quotes_website`: recurring-free website reference only, delayed/cached, rights UNKNOWN, therefore ineligible for the zero-cost live WSS baseline.

**Result:** no lawful, recurring-zero-cost, real-time CME futures feed has been verified for the current ES/NQ/GC instrument set. The current WSS transport source can be tested independently, but production market-data acceptance cannot be declared complete while its only live source is Databento or another paid/licensing-dependent feed. Do not silently substitute crypto spot data, delayed website quotes, scraped pages, or synthetic records.

Official sources:
- [CME Group 2026 Market Data Fee List](https://www.cmegroup.com/market-data/files/june-2026-market-data-fee-list.pdf)
- [CME Group Delayed Quotes](https://www.cmegroup.com/market-data/browse-data/delayed-quotes.html)
- [CME Group About Market Data](https://www.cmegroup.com/trading/about-quotes.html)
- [CME Group Market Data APIs](https://www.cmegroup.com/market-data/market-data-api.html)
- [CME Group Real-Time and Historical Data](https://www.cmegroup.com/market-data/real-time-and-historical-data.html)

### Synthetic Durable Object proof boundary

A direct source review of `cloudflare/proof/worker.mjs` confirms its own header labels it **synthetic-only** and explicitly says it is not wired to FastAPI, Firebase, a market-data provider, or the UI. Its ticket issuer accepts only the hard-coded `synthetic-proof-subject`; the client status asserts `providerConnected=false` and `liveProviderEnabled=false`; its bars/snapshots are generated by `createSyntheticBar`. Therefore the 27/27 Durable Object runtime tests prove DO/WebSocket protocol, hibernation, alarm, isolation and persistence behavior in the isolated proof only. They do not prove production authentication or real market data. Do not reuse this proof as the production endpoint without replacing those synthetic-only boundaries and adding Firebase/ticket/provider parity tests.
