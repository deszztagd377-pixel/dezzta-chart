# DEZZTA CHART — Batch203 Live WebSocket Send-Lease Hardening

Date: 2026-12-06  
Application/test source commit: `b89487c6f93897d9361e8f396f73baa55dad7b3b`  
PR: [#23](https://github.com/deszztagd377-pixel/dezzta-chart/pull/23)  
Exact-head CI: [run 47593615224](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47593615224)  
Branch: `work/batch202-fastapi-redis-server-time-lease`

## 1. Executive result

Batch203 closes a source-level gap found during red-team review: the snapshot/replay path already bounded WebSocket sends by the connection lease, but live-stream control and event sends still called `websocket.send_json()` directly. A blocked live send could delay the event loop's periodic lease renewal.

The route now uses one lease controller and one refresh schedule for both replay and live sends. When a send cannot complete within the remaining conservative lease deadline, the send is cancelled and the socket is closed with code 1013.

**Exact-head CI passed** on application/test SHA `b89487c6f93897d9361e8f396f73baa55dad7b3b`:
- Backend tests: 1,600 passed, 1 skipped, 6 warnings, 89.74 seconds.
- The new slow-pong regression test passed in 2.98 seconds.
- Full workflow: 47/47 steps successful; no failed workflow steps.
- Container smoke test passed for health, Redis ACL persistence, Redis AOF data across restart, fail-closed outage response, backend reconnection, non-root UID/GID, mounted-volume ownership, SQLite integrity and restart persistence, and HTTP rate-limit rejection.
- Secret scan and frontend dependency audit passed.
- Trivy container report was generated and inspected: 0 OS-package vulnerabilities and 0 Python-package vulnerabilities in the scanned `dezzta-chart-backend:ci` image.

The skipped test is `tests/test_shared_guard_tls_integration.py:23`, skipped because that separate invocation did not configure its isolated Redis TLS fixture. The workflow's dedicated Redis TLS CA/hostname fixture step did run and pass. Six warnings remain; they are not represented as zero. The pytest warning summary identifies deprecations in `websockets.legacy`, Uvicorn's legacy `websockets` implementation, and the two-argument `ws_handler` signature. These should be handled in a compatibility-focused follow-up rather than silently suppressed.

## 2. Scope and boundaries

This batch is still Stage 1 work. It does not implement indicators, Scanner Pair, Gate 10, Stage 2–6, or final APK packaging.

The following were not performed:
- No Cloudflare Worker or Durable Object deployment/resource creation.
- No Workers Paid activation, payment-method change, or billing mutation.
- No Vercel deployment.
- No paid market-data provider or Databento activation.
- No production origin, DNS/TLS configuration, or public WSS activation.
- No final APK release.

## 3. Source change

### 3.1 One lease state machine

Before Batch203, replay sends had a bounded helper, while the live loop maintained a separate periodic-renewal schedule. The two schedules could diverge.

The route now has:
1. `renew_connection_lease()`: one fail-closed renewal path that updates the monotonic lease deadline and next refresh time.
2. `send_with_connection_lease(payload)`: checks the same deadline, renews when due, and wraps the actual ASGI send in `asyncio.wait_for()` using the remaining lease time.
3. The live loop uses the same `next_connection_lease_refresh` value for its wake-up deadline and periodic renewal.

The bounded helper now covers:
- Initial status and snapshot/replay frames.
- Live pong.
- ACK accepted and ACK rejected responses.
- Authentication-renewed response.
- Queued live market-data events.

A source audit of `backend/app/main.py` found only two direct `websocket.send_json()` calls, both inside the shared helper: the bounded guarded path and the local-development fallback when no shared guard is configured.

### 3.2 Regression test

Added `test_production_websocket_live_send_is_bounded_by_connection_lease` in `backend/tests/test_api.py`.

Test design:
- Shared connection guard enabled.
- Lease TTL set to 3 seconds.
- Test sends a ping after replay completion.
- The server-side pong send is deliberately held for 5 seconds.
- The client must receive a disconnect with code 1013 instead of receiving a stale pong.

Observed exact-head result: PASSED; measured call time 2.98 seconds.

This is an isolated integration test of the application lease/send behavior. It is not a public WSS, live-provider, or physical Android test.

## 4. Architecture options and selection

Risk score is 1–25; higher means greater combined reliability, cost, compatibility, and operational risk.

| Option | Advantages | Limitations | Risk | Difficulty | Fit |
|---|---|---|---:|---|---|
| FastAPI + Redis + Cloudflare Worker proxy + Tunnel | Preserves current backend and Redis guard; clear separation | Requires an always-on origin host, Tunnel process, public routing and owner-managed infrastructure; phone-only constraint makes hosting unavailable | 22/25 | High | Only if a compliant always-on host already exists |
| Native Worker + SQLite Durable Object | No separate server host; can use Workers Free and DO SQLite; native WebSocket lifecycle | Free quotas are bounded; outbound connection eviction protection is limited; `workers.dev` is not positioned as business-critical; provider and auth parity are unproven | 16/25 | High | Best zero-cost feasibility prototype, not accepted production yet |
| FastAPI on Python Workers | Could reduce server-host dependency while retaining some Python application structure | Framework support does not prove this repository's complete dependency graph, Redis integration, WebSocket lifecycle and operational behavior | 21/25 | Very high | Only after a bounded compatibility prototype |
| Vercel Hobby origin | Familiar deployment workflow | User's usage-limit constraint; external Redis and always-on WebSocket lifecycle need separate validation; deployment is not a free-tier guarantee | 22/25 | Medium | Rejected for this project unless a later verified need changes |
| Android phone as public origin | No separate host purchase | Android background execution, battery, network changes, NAT and process lifecycle make it unsuitable as a stable always-on public origin | 24/25 | High | Rejected as production origin |

**Selected strategy:** preserve FastAPI/Redis as the tested reference implementation and use native Worker + SQLite Durable Object only as a bounded zero-cost feasibility path. Do not deploy it as production until provider connectivity, authentication parity, quota headroom, lifecycle behavior, and public WSS acceptance are proven.

## 5. Zero-cost and quota analysis

### 5.1 Cloudflare account evidence

The supplied dashboard screenshot shows:
- Workers Free: Active.
- Workers Paid: not shown as activated.
- Payment method: “No payment method on file”.

This is evidence for the screenshot's timestamp and displayed product only. It is not an account-wide audit of every Cloudflare product or every possible billing surface. No billing inspection or mutation was performed in this batch.

### 5.2 Workers and Durable Objects limits

Official references:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Outbound connection lifecycle: https://developers.cloudflare.com/changelog/post/2026-06-19-outbound-connections-keep-dos-alive/
- `workers.dev` guidance: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/

Documented Free-plan limits include:
- Workers Free: 100,000 requests/day and 10 ms CPU per HTTP invocation.
- Durable Objects Free: 100,000 request-equivalents/day and 13,000 GB-s/day.
- Incoming WebSocket messages use a 20:1 request billing ratio; outgoing WebSocket messages and protocol pings are not request-charged.
- Free-tier over-limit Durable Object operations are rejected rather than converted into unlimited free capacity.
- Workers Free has a 100,000-request/day ceiling; Cloudflare documents Error 1027 after the daily limit is exceeded. Treat this as an availability cutoff, not as spare or guaranteed capacity.
- An outbound connection keeps a Durable Object from eviction for at most 15 minutes per connection; after that, standard eviction rules resume even if the connection itself continues.

A continuously active 128 MB Durable Object would consume approximately:
`0.125 GB × 86,400 seconds = 10,800 GB-s/day`
That is approximately 83.1% of the 13,000 GB-s/day free allocation for one continuously active object, before other active objects or workloads. This is a conservative model, not measured account usage.

Illustrative incoming-message load:
- 100 symbols × 1 incoming message/second × 86,400 seconds = 8,640,000 messages/day.
- At the 20:1 billing ratio: 432,000 request-equivalents/day, or 4.32× the 100,000/day DO Free request allowance.
- If the provider genuinely batches all 100 symbols into one message per second: 86,400 messages/day = 4,320 request-equivalents/day.

The batching case is only valid if the actual provider protocol supports the aggregation and licensing permits it. It must not be assumed from synthetic benchmarks.

### 5.3 Redis lease renewal load

With the current 45-second lease TTL and 15-second refresh interval:
- 5,760 renewals per active socket/day.
- 10 sockets: 57,600 renewals/day.
- 100 sockets: 576,000 renewals/day.
- 500 sockets: 2,880,000 renewals/day.

These are modelled EVAL counts, not observed production usage. A production quota decision requires measured connection counts, reconnect bursts, renewal latency, Redis memory, and provider message rate.

### 5.4 Exchange data licensing

CME's published 2026 fee list (effective June 1, 2026) lists real-time distribution, real-time display-device and data-feed fee categories. Examples include $29,280/year for real-time distribution per licensee group, $134.50/month per real-time display device, and $610/month for a real-time data feed. Actual applicability depends on the licensee and use category; this is not a claim that every personal user owes each line item.

Official schedule: https://www.cmegroup.com/market-data/files/june-2026-market-data-fee-list.pdf

Therefore, a zero-cost real-time CME futures feed cannot be assumed. No paid feed is activated or proposed as a workaround.

## 6. Adversarial review and failure-mode controls

| Failure mode | Root cause | Early signal | Impact | Prevention / current control | Fallback |
|---|---|---|---|---|---|
| Live send blocks beyond lease | Client backpressure or slow transport | Send duration approaches remaining lease | Stale socket can outlive capacity reservation | Shared bounded send helper; 1013 close; slow-pong regression test | Close and reconnect only after a fresh lease |
| Redis renewal unavailable | Redis timeout, ACL mismatch, network interruption | Renewal exception or false lease result | Connection capacity cannot be proven | Fail-closed renewal; Redis server TIME; ACL fixture includes `+time` | Stop stream; do not bypass shared guard |
| Clock skew across backend nodes | App wall clocks differ | Inconsistent expiry decisions | Lease may be over-held or released early | Atomic Lua uses Redis server TIME; Python monotonic deadline is local safety bound | Fail closed on uncertain lease state |
| Excessive renewal load | Too many concurrent sockets or too-short refresh interval | EVAL rate, Redis latency, memory growth | Free/hosted quota exhaustion or latency | Explicit connection caps; measured renewal counts; independent Server Master and seconds-timeframe switches | Keep seconds timeframe OFF; reduce active sockets; do not enable paid plan |
| No production origin/provider | No always-on origin and no verified licensed provider feed | No real DNS/TLS/101/provider evidence | WSS cannot be accepted as production | No synthetic result is promoted to production | Keep Server Master OFF and production WSS pending |

## 7. Exact CI evidence and interpretation

Workflow run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47593615224  
Run number: 3335  
Event: pull_request  
Application/test SHA: `b89487c6f93897d9361e8f396f73baa55dad7b3b`  
Result: SUCCESS

Evidence:
- 1,600 backend tests passed.
- 1 skipped test: `tests/test_shared_guard_tls_integration.py:23`, because that separate invocation did not configure its isolated TLS fixture.
- 6 warnings remain.
- New slow-pong live-send regression test passed.
- Dedicated Redis TLS CA/hostname fixture step passed.
- Frontend unit tests and build passed.
- Cloudflare ingress contract and synthetic Worker tests passed; these are contract/synthetic checks, not public-origin proof.
- Durable Object hibernation, alarm and per-series isolation tests passed; these are local runtime tests, not production account quota evidence.
- Backend container build and persistent-volume/Redis smoke test passed.
- Secret scan and dependency audit steps passed.
- Trivy report artifact: 0 OS-package vulnerabilities and 0 Python-package vulnerabilities for the scanned CI backend image. This does not prove the absence of every application-level or runtime security issue.

Artifacts:
- `synthetic-websocket-ack-benchmark`
- `synthetic-outbox-benchmark`
- `synthetic-metrics-collector-benchmark`
- `container-vulnerability-reports`
- `redacted-secret-scan-metadata`

Synthetic benchmark artifacts are not live market-data throughput measurements.

## 8. Status ledger

| Workstream | Status | Evidence / remaining acceptance |
|---|---|---|
| Redis server-time lease scripts | GREEN | Exact-head backend tests and Redis TLS fixture |
| Replay send bounds | GREEN | Source + integration tests |
| Live WebSocket send bounds | GREEN | Exact-head slow-pong regression passed |
| Server Master ON/OFF source path | GREEN | Existing tests; separate from seconds-timeframe switch |
| Seconds timeframe ON/OFF separation | GREEN | Existing source/test coverage; resource-saving control remains separate |
| Backend container + Redis persistence smoke | GREEN | Exact-head CI step passed |
| Secret scan / dependency audit | GREEN | Exact-head CI steps passed |
| CI container CVE inventory | GREEN | 0 OS and 0 Python package vulnerabilities in scanned image |
| Public WSS origin | AMBER | No real public endpoint/101 evidence |
| DNS + TLS | AMBER | No production hostname/certificate acceptance |
| Live provider session | AMBER | No verified zero-cost, licensed provider feed |
| Production Firebase owner UID | AMBER | Production identity config not proven |
| Production Redis quota/headroom | AMBER | Only modelled workload; no production telemetry |
| Android physical-device E2E | AMBER | Not run; user device installation reserved for later release acceptance |
| Cloudflare account-wide billing | DEFERRED | User requested billing-read issue be left alone; screenshot is not account-wide proof |
| Stage 1 ledger | IN PROGRESS | Prior ledger remains 30/40 provisional; Batch203 CI does not automatically add a stage point |
| Gate 10 | LOCKED | Waits for WebSocket Production acceptance and full Stage 1 closure |
| Stages 2–6 | NOT STARTED | Do not bypass stage gates |
| Scanner Pair | DEFERRED | No implementation until WebSocket reaches accepted 100% |
| Final APK | DEFERRED | Stage 6 only |

## 9. Execution blueprint and definition of done

1. **Close source-level WebSocket lease work** — Done for Batch202/203. Definition: one lease controller covers replay and live sends; exact-head regression test passes.
2. **Verify production origin feasibility** — Pending. Definition: a real public WSS hostname, TLS certificate, HTTP 101, correct auth and owner identity, reconnect/close behavior, and no synthetic provider frames.
3. **Verify a permitted real provider feed** — Pending. Definition: provider agreement/terms, target instrument coverage, stable real messages, depth/volume semantics, and zero-cost status proven without paid activation.
4. **Measure free-tier capacity** — Pending. Definition: measured request, duration, CPU, storage, Redis EVAL, connection, reconnect and message rates remain below configured safety thresholds with headroom.
5. **Run Android E2E** — Pending. Definition: physical device connects, backgrounds/foregrounds, network changes, server master OFF/ON and seconds timeframe OFF/ON behave correctly.
6. **Reconcile Stage 1 ledger and Gate 10** — Pending. Definition: every Stage 1 criterion has direct evidence; only then validate Gate 10 and unlock Stage 2.

### Plan B trigger

If, within the next 3 engineering days, a Workers Free/DO Free prototype cannot demonstrate a stable provider-independent public WSS lifecycle **and** a legally usable zero-cost provider feed for the target instruments, stop the production migration attempt. Keep the production Server Master OFF, retain FastAPI/Redis as the tested reference, and do not substitute paid hosting, Workers Paid, Vercel, or synthetic data.

## 10. Deadline and release boundary

As of 2026-12-06, 18 calendar days remain until 2026-12-24. The date is a target, not a guarantee. The project is still in Stage 1; Stages 2–6 and Stage 6 APK release are not complete. A full six-stage release by the target date cannot honestly be promised while public origin, provider entitlement, production quotas and Android E2E remain unproven.

No stage gate is bypassed. No Scanner Pair or indicator development starts before its authorized stage.


## 11. Batch 208 — 6 December 2026: cross-PR and pool-capacity re-audit

### Source-level findings (independent of CI)
- Re-read `backend/app/shared_guard.py` at branch `work/batch202-fastapi-redis-server-time-lease`. The Redis client is constructed with `socket_connect_timeout=2`, `socket_timeout=2`, `health_check_interval=30`, and `max_connections=100`. TLS URLs require certificate-chain validation (`ssl_cert_reqs="required"`) and hostname validation (`ssl_check_hostname=True`); a custom CA bundle is optional and must be an absolute path.
- The application-level WebSocket global admission limit defaults to 500, while the Redis connection pool is capped at 100. This is not automatically a defect: Redis commands are short-lived and pooled connections are reused. It does mean 500 concurrent sockets are not proven by the configured values alone. At a 15-second nominal refresh, 500 sockets can generate approximately 33.3 lease renewals/second on average, before handshakes, ACK leases, HTTP limits, watchdog reads, reconnect bursts, or other Redis work. A synchronized reconnect/refresh burst can queue behind the 100-connection pool; measured pool wait, timeout rate, Redis latency and recovery under burst remain required before advertising 500 supported concurrent clients.
- The production TLS guard is materially stronger than a plain `rediss://` URL: certificate validation and hostname checks are explicitly enabled. The dedicated CA/hostname integration fixture remains the acceptance evidence; do not infer the live Redis provider has been provisioned or tested from source alone.
- `backend/app/config.py` defaults second-based WebSocket timeframes OFF with an empty allowlist and rejects a mismatch between the master flag and allowlist. This remains independent from the owner-controlled WebSocket Server Master switch in PR #20.

### Fresh exact-head workflow reconciliation
- PR #23 remains OPEN, DRAFT, unmerged; head `c786986f4e38e067e112f7b21eb69909812cd2d1`. Exact-head **push** workflow run [47613779879](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47613779879) completed SUCCESS. No pull_request-event run was returned for that exact SHA. The tested application commit and documentation-only branch head must not be conflated.
- PR #25 remains OPEN, DRAFT, unmerged; head `f69d2d9a397ca289f1c2bd9216152d1cf2949929`. Exact-head push workflow [47611753719](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47611753719) completed SUCCESS. This is a static production-entrypoint alarm guard, not public WSS proof.
- PR #26 remains OPEN, DRAFT, unmerged; current head `e53874e475fb9ae6f47e7bbc537e1ab4a22ee21b`. Exact-head push workflow [47613758005](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47613758005) completed SUCCESS. Its exact-head pull_request workflows also completed SUCCESS: automated tests [47613762337](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47613762337), CodeQL [47613762320](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47613762320), OCI ARM64 image readiness [47613762343](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47613762343), full Git-history secret audit [47613762410](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47613762410), and Python Worker compatibility [47613762424](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47613762424). These prove the isolated compatibility probe only; no public Worker deployment or real provider is included.
- PR #18 remains OPEN and unmerged; head `15f3e5676eff035b3419314a2067f514c323e3dd`, base `work/batch133-b-e-acceptance-separation`; GitHub reports mergeable true. PR #20 remains OPEN, DRAFT and unmerged; head `2d8e9dc44773de8255eb3be406292ccf363efda1`, base PR #18's branch; GitHub reports mergeable false. Do not merge the dependent chain out of order.

### Corrected acceptance interpretation
- PR #26's earlier Gitleaks/CodeQL concern referred to a prior revision/workflow state. The current exact head `e53874e...` has successful exact-head pull_request runs, so the earlier result must not be repeated as the current state.
- The 100-connection Redis pool is now confirmed directly from source; the 500-socket limit remains a configured admission ceiling, not a benchmarked service capacity. Do not raise the pool, raise the socket limit, or tune refresh intervals without measured memory/connection budgets and a bounded load test.
- No CI result in this addendum proves public DNS/TLS/HTTP 101, a live production origin, Firebase owner identity/revocation, real market-data provider entitlement, production Redis quota/headroom, or physical Android E2E.

### Scope and safety
- This is an evidence/documentation reconciliation only. No runtime source, secrets, account settings, Cloudflare resources, DNS, Tunnel, Worker deployment, provider activation, Vercel deployment, billing setting, or APK was changed.
- Billing-read inspection remains deliberately deferred per project instruction. No paid service or plan is activated.
- Stage 1 remains active; Gate 10 remains locked. No Scanner Pair, indicator, alert, Stage 2–6 or final APK work is started here.


## 12. Batch 209 — 6 December 2026: lease-refresh jitter and corrected Redis load model

### Direct source audit
- Re-read `backend/app/main.py` on `work/batch202-fastapi-redis-server-time-lease`, including `_websocket_lease_refresh_interval_seconds` and the live WebSocket connection/ACK lease loops.
- The helper validates a non-empty connection ID, accepts only the `capacity` or `ack` lease kinds, and rejects non-finite or non-positive TTL values.
- The base refresh interval is `max(0.1, lease_ttl / 3)`. A SHA-256-derived stable per-connection offset is added, bounded by `min(5 seconds, base_interval / 3)`. For the configured default TTL of 45 seconds, the refresh interval is therefore **15–20 seconds**, not a fixed 15 seconds.
- The refresh offset is deterministic for a given connection ID and lease kind. It spreads connections across the interval without requiring a periodic random-number generator. It is not proof of perfectly uniform distribution for every real connection population.
- The connection lease uses the event loop's monotonic clock for local deadlines, starts immediately after account-scoped admission, reserves a one-second/10%-of-TTL safety margin, and bounds outbound sends by the remaining lease time. Renewal failures close the socket rather than silently extending local validity.
- The ACK lease, when enabled, uses the same bounded helper with a separate `ack` hash namespace. Do not assume ACK renewals are absent in every deployment; the default configuration and production acceptance must be checked independently.

### Corrected nominal Redis renewal model
For a 45-second TTL, the configured refresh interval lies in [15, 20] seconds. If connection identifiers distribute approximately uniformly across the deterministic hash space, the planning mean is 17.5 seconds:

| Concurrent leased connections | Approx. mean capacity-lease renewals/s | Conservative all-at-15s bound |
|---:|---:|---:|
| 10 | 0.57 | 0.67 |
| 100 | 5.71 | 6.67 |
| 250 | 14.29 | 16.67 |
| 500 | 28.57 | 33.33 |

These are mathematical planning estimates, not measured Redis throughput. They exclude ticket operations, admission/release, HTTP limits, ACK leases if enabled, health checks, reconnect storms, other application Redis users, retries, and pool wait. The 100-connection Redis pool remains a reusable command-connection pool, not a one-to-one limit on WebSocket sessions. The configured 500-session admission ceiling is not an accepted production capacity.

### Acceptance interpretation
- **GREEN — source inspection:** stable jitter, finite TTL validation, monotonic local deadlines, lease safety margin, bounded send timeout, and fail-closed renewal handling are present in the inspected source.
- **GREEN — existing exact-code evidence:** PR #23 records successful exact-SHA push and pull-request workflows for application/test SHA `b89487c6f93897d9361e8f396f73baa55dad7b3b` (runs [47593611520](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47593611520) and [47593615224](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47593615224)). This evidence is for that tested code SHA, not a live production service.
- **AMBER — measured capacity:** no production Redis latency, pool-wait, timeout, reconnect-burst, or 500-session load/soak measurement is evidenced. Keep 500 as a configured ceiling only; do not advertise it as supported concurrency.
- **AMBER — production WSS acceptance:** public origin, public DNS/TLS/HTTP 101, real provider session, production Firebase owner identity, production Redis quota/headroom, and physical Android E2E remain unproven.

### Scope and safety
- Documentation-only reconciliation. No runtime code, secrets, account settings, Cloudflare resources, DNS, Tunnel, Worker deployment, provider activation, Vercel deployment, billing setting, or APK was changed.
- No billing-read API was inspected. No alerting Worker, Cron, Durable Object alarm, or application alert/notifier was added.
- WebSocket Server Master and second-based timeframe controls remain separate; both remain default OFF until Stage 6 release acceptance.
- Stage 1 remains active. Gate 10 remains locked. Scanner Pair and indicator development remain deferred. No final APK is produced.


## 13. Batch 210 — 6 December 2026: PR #18 secret-scan gate investigation

### Exact-head workflow evidence
- Rechecked PR #18 head `15f3e5676eff035b3419314a2067f514c323e3dd`.
- Exact-head push workflow [47611078081](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47611078081) completed with a failed terminal conclusion. No exact-head `pull_request` event run was returned.
- The `Test and Build` job reports 40 substantive steps successful; the only failed substantive step is `Enforce secret and dependency audit results`. Frontend tests/build, isolated Cloudflare ingress/Worker/DO proofs, FastAPI WebSocket POC, Redis TLS CA/hostname fixture, backend tests, container smoke and image scan all completed successfully in that run.
- The failing Gitleaks 8.30.1 scan examined 3,836 commits and reported one `generic-api-key` finding in `PROJECT_STATUS.md`, line 5433, attributed to commit `533eecb376a329035236ac66e5e717b49f31a5a1`. The line is descriptive project-status prose about real Firebase owner-project token acceptance; inspection of that exact line shows no credential value. Treat this as a high-confidence documentation false positive, not as proof that all repository secrets are clean.
- The exact PR #18 head's `.gitleaks.toml` already contains a narrow exception matching that exact commit, path and line. The scan nevertheless reports the finding. Therefore the unresolved defect is in the effective allowlist/config loading or matching path, not evidence that the sentence itself contains an exposed credential.
- Official Gitleaks documentation states that `GITLEAKS_CONFIG` is a supported configuration source and documents global allowlists, `regexTarget = "line"`, commit/path filters, and AND conditions: https://github.com/gitleaks/gitleaks/blob/master/README.md. The workflow log shows `GITLEAKS_CONFIG=.gitleaks.toml` and the pinned 8.30.1 binary checksum succeeded. A local reproduction could not be performed in this environment because outbound GitHub DNS/network access was unavailable.
- Do not disable `generic-api-key`, add broad stopwords, or whitelist the whole status file. The correct remediation is to isolate why the exact narrow allowlist is not effective, then re-run the same exact-head secret scan and verify zero findings without widening the suppression surface.

### Cross-PR status correction
- PR #20 exact head `2d8e9dc44773de8255eb3be406292ccf363efda1`: exact-head push workflow [47591868378](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47591868378) is SUCCESS; no pull_request-event run was returned.
- PR #23 application/test SHA `b89487c6f93897d9361e8f396f73baa55dad7b3b`: exact-head push [47593611520](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47593611520) and pull_request [47593615224](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47593615224) are SUCCESS. The later Batch 209 commit is documentation-only and is not represented as a new runtime-code test.
- PR #18 remains the dependency-chain gate requiring its secret-scan finding to be resolved. Do not merge PR #20/#23 out of order or mark the entire WebSocket production work complete from these repository runs.

### Safety and scope
- Investigation only; no secret value was printed or copied into this document.
- No Gitleaks rule was disabled and no allowlist was broadened.
- No Cloudflare account, billing setting, resource, DNS, Tunnel, Worker, Vercel deployment, provider, secret, or APK was changed.
- No alerting Worker, Cron, Durable Object alarm, or application alert/notifier was introduced.
- Stage 1 remains active; Gate 10 remains locked; Stage 2–6, Scanner Pair, indicators and final APK remain deferred.


## 14. Batch 211 — 6 December 2026: Gitleaks 8.30.1 global commit-allowlist root cause

### Verified root cause (supersedes Batch 210's initial hypothesis)
- Re-fetched PR #18 exact head `15f3e5676eff035b3419314a2067f514c323e3dd`, workflow run [47611078081](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47611078081), job `145961374262`, and its redacted logs.
- The only failed substantive step is `Enforce secret and dependency audit results`; its dependency audit outcome is `success`, while `GITLEAKS_OUTCOME=failure`. Gitleaks 8.30.1 reports one `generic-api-key` finding at `PROJECT_STATUS.md:5433`, introduced by commit `533eecb376a329035236ac66e5e717b49f31a5a1`.
- Fetched the file at that exact introducing commit. The line is descriptive project-status prose, not a credential value. This inspection does not certify the entire repository as secret-free.
- Fetched the upstream Gitleaks source file `sources/git.go` at tag `v8.30.1`. Its global commit-allowlist loop uses `continue` inside the inner allowlist loop, then falls through to build `commitInfo` and launch the scan goroutine. The commit allowlist therefore does not skip that commit in `gitleaks git`.
- Upstream issue [gitleaks/gitleaks#2165](https://github.com/gitleaks/gitleaks/issues/2165) documents this exact defect and root cause. This explains why the existing exact commit + path + line exception did not suppress the finding. Batch 210's earlier suspicion of a generic configuration-loading/matching issue is superseded by this source-level diagnosis.
- Fetched `detect/detect.go` at `v8.30.1`: rule-level allowlists are checked per finding; for `condition = "AND"`, configured path and line-regex checks are all required. Fetched `config/config.go` at the same tag: global allowlists with `targetRules` are attached to the specified rule's allowlist collection. These mechanics support a narrowly scoped correction that avoids the defective global commit criterion.

### Selected remediation (not yet applied to PR #18 source)
Replace only the affected allowlist with a rule-targeted, exact-line + exact-path allowlist and remove its `commits` criterion:
```toml
[[allowlists]]
description = "Exact Firebase owner credential acceptance status sentence false positive"
targetRules = ["generic-api-key"]
condition = "AND"
regexTarget = "line"
regexes = ['''^- Real Firebase owner-project [t]oken, expiry/revocation and entitlement acceptance[.]
paths = ['''^PROJECT_STATUS[.]md$''']
```
- This retains the `generic-api-key` detector, does not whitelist the entire file, does not exempt the whole historical commit, and does not match a different line or path.
- Local deterministic regex checks passed for the exact line/path and rejected a modified line and a different path. These are configuration-shape checks only, not a substitute for running Gitleaks 8.30.1 against the repository history.
- Acceptance test required after source patch: run the same pinned Gitleaks 8.30.1 `git --log-opts="--all"` scan; expect this one documented false positive to be absent. Add a negative control containing a synthetic test-only generic API key on a different line in `PROJECT_STATUS.md` (or an isolated fixture) and prove the detector still reports it. Never add a real credential.
- If the exact line changes, the narrow allowlist must stop matching and the scan must fail closed. If any other finding remains, investigate it independently; do not broaden the exception.

### Options and red-team decision
| Option | Benefit | Weakness | Risk (1–25) | Decision |
|---|---|---|---:|---|
| Keep commit-based global allowlist | No config redesign | Known v8.30.1 source defect means it does not suppress this commit | 22 | Reject |
| Target `generic-api-key` with exact line + exact path; no commit criterion | Narrow, rule-scoped, compatible with per-finding evaluation | Requires exact-head scan and negative control | 5 | Selected |
| Remove the sentence only from current HEAD | Cleans current prose | Full-history scan still sees the historical introducing commit | 18 | Reject as sole fix |
| Upgrade scanner | May contain upstream correction | A fixed release/tag and compatibility are not yet established | 12 | Fallback only after version verification |

### Five premortem cases
1. **Allowlist still fails:** signal is the same finding remains. Root cause would be a mismatch in targeted-rule parsing or regex/path scope. Hard prevention: verify the effective Gitleaks version/config and inspect trace output; Plan B is an explicitly rule-local allowlist with the same exact line/path, still no commit criterion.
2. **Suppression becomes too broad:** signal is a synthetic unrelated secret in the same file no longer being reported. Hard prevention: mandatory negative-control scan; revert the exception if the control is missed.
3. **Documentation wording changes:** signal is a new finding on a changed line. Hard prevention: keep exact anchors and allow the scan to fail closed; review the new line rather than broadening the regex.
4. **Another historical finding is mistaken for this false positive:** signal is a different rule, file, line, or commit in the JSON artifact. Hard prevention: triage every finding independently; no blanket suppressions.
5. **Validation consumes Vercel quota:** signal is a preview deployment created by a source push. Hard prevention: do not push a PR #18 source change until the deployment trigger/quota exposure is bounded; use existing read-only evidence and a non-deploying validation path first. Plan B is to keep the patch prepared and defer the push rather than risk a paid or quota-consuming deployment.

### Execution and cost boundary
- No change to `.gitleaks.toml`, application runtime, Cloudflare, DNS, Tunnel, Workers, Durable Objects, Vercel settings, billing, secrets, or APK was made in this batch.
- No CI was triggered by this documentation-only audit. No deployment was requested.
- The source remediation is prepared precisely but remains unimplemented/unverified until the targeted configuration is applied and exact-head Gitleaks plus negative-control tests pass.
- This scanner issue is a repository security gate; it does not prove or disprove public WSS, real provider, Firebase production, Android E2E, or account-wide zero-cost acceptance.
'']
paths = ['''^PROJECT_STATUS[.]md$''']
```
- This retains the `generic-api-key` detector, does not whitelist the entire file, does not exempt the whole historical commit, and does not match a different line or path.
- Local deterministic regex checks passed for the exact line/path and rejected a modified line and a different path. These are configuration-shape checks only, not a substitute for running Gitleaks 8.30.1 against the repository history.
- Acceptance test required after source patch: run the same pinned Gitleaks 8.30.1 `git --log-opts="--all"` scan; expect this one documented false positive to be absent. Add a negative control containing a synthetic test-only generic API key on a different line in `PROJECT_STATUS.md` (or an isolated fixture) and prove the detector still reports it. Never add a real credential.
- If the exact line changes, the narrow allowlist must stop matching and the scan must fail closed. If any other finding remains, investigate it independently; do not broaden the exception.

### Options and red-team decision
| Option | Benefit | Weakness | Risk (1–25) | Decision |
|---|---|---|---:|---|
| Keep commit-based global allowlist | No config redesign | Known v8.30.1 source defect means it does not suppress this commit | 22 | Reject |
| Target `generic-api-key` with exact line + exact path; no commit criterion | Narrow, rule-scoped, compatible with per-finding evaluation | Requires exact-head scan and negative control | 5 | Selected |
| Remove the sentence only from current HEAD | Cleans current prose | Full-history scan still sees the historical introducing commit | 18 | Reject as sole fix |
| Upgrade scanner | May contain upstream correction | A fixed release/tag and compatibility are not yet established | 12 | Fallback only after version verification |

### Five premortem cases
1. **Allowlist still fails:** signal is the same finding remains. Root cause would be a mismatch in targeted-rule parsing or regex/path scope. Hard prevention: verify the effective Gitleaks version/config and inspect trace output; Plan B is an explicitly rule-local allowlist with the same exact line/path, still no commit criterion.
2. **Suppression becomes too broad:** signal is a synthetic unrelated secret in the same file no longer being reported. Hard prevention: mandatory negative-control scan; revert the exception if the control is missed.
3. **Documentation wording changes:** signal is a new finding on a changed line. Hard prevention: keep exact anchors and allow the scan to fail closed; review the new line rather than broadening the regex.
4. **Another historical finding is mistaken for this false positive:** signal is a different rule, file, line, or commit in the JSON artifact. Hard prevention: triage every finding independently; no blanket suppressions.
5. **Validation consumes Vercel quota:** signal is a preview deployment created by a source push. Hard prevention: do not push a PR #18 source change until the deployment trigger/quota exposure is bounded; use existing read-only evidence and a non-deploying validation path first. Plan B is to keep the patch prepared and defer the push rather than risk a paid or quota-consuming deployment.

### Execution and cost boundary
- No change to `.gitleaks.toml`, application runtime, Cloudflare, DNS, Tunnel, Workers, Durable Objects, Vercel settings, billing, secrets, or APK was made in this batch.
- No CI was triggered by this documentation-only audit. No deployment was requested.
- The source remediation is prepared precisely but remains unimplemented/unverified until the targeted configuration is applied and exact-head Gitleaks plus negative-control tests pass.
- This scanner issue is a repository security gate; it does not prove or disprove public WSS, real provider, Firebase production, Android E2E, or account-wide zero-cost acceptance.
