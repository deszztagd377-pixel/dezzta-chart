# DEZZTA CHART — Batch 101: Exact-Head CI Closure, Independent Switch Audit & Production Gate

**Audit date:** 6 December 2026 (Asia/Jakarta)  
**Deadline:** 24 December 2026 — 18 calendar days remain  
**Branch:** `phase-2/market-data-foundation`  
**Exact audited HEAD:** `9aa21bf15fece4ce35baf337bbab72ae9493c2ac`  
**Policy:** zero-cost only; no paid plans, no Vercel deployment, no Workers Paid, no production deployment, no billing mutation, no APK release, no alerts, no indicator development.  
**Scope:** exact-head CI purpose audit, UI switch source/test audit, production FastAPI protocol audit, Cloudflare synthetic boundary, cost and quota review.

## 1. Executive decision

This batch confirms that all required CI workflows are terminal SUCCESS on the exact current branch HEAD. The Automated Tests job completed every listed step, including the pinned workerd runtime test, Durable Object runtime tests, frontend/backend tests, dependency audits, container build/smoke test and backend image scan. CodeQL, full Git-history secret audit and native ARM64 build/smoke test also completed successfully.

The two independent application controls are now implemented in source and covered by focused tests:
- WebSocket Server preference: default OFF; OFF prevents supervisor acquisition and switching OFF releases the active chart lease; switching ON reacquires it.
- Seconds Timeframes preference: default OFF; stored independently; second-based intervals remain unavailable until verified interval data exists, even if the preference is ON.

These are meaningful source and CI results. They do **not** make the production WebSocket 100%. The current Settings UI still labels the chart data as DEMO/fixed sample data. The Cloudflare Worker in the repository remains synthetic-only. The FastAPI production status frame does not advertise ACK protocol v1, and its receive loop does not commit durable consumer ACK receipts. No approved recurring-$0 real market feed, public production WSS endpoint, live Firebase project E2E, or Android device lifecycle evidence is established by this batch.

**Decision:** keep production streaming disabled by default and do not deploy. Continue Stage 1 only. Gate 10 remains unvalidated; Stage 2 remains gated; scanner implementation remains deferred.

## 2. Exact-head evidence

### 2.1 Repository and commit

- Branch HEAD: `9aa21bf15fece4ce35baf337bbab72ae9493c2ac`
- Latest commits include:
  - `02ea425417083b14ec7a8eed1dfcaddbb88686ea` — patched WebSocket transitive dependencies.
  - `f1e0aa73c75aa853a246853f7a7bc3f1fd37af57` — explicit WebSocket OFF lifecycle regression coverage.
  - `fe9c65124aad5473d499e9eb5fd08b146390b70a` — Alpine runtime package remediation.
  - `66645257700a24c7862bb0ff7d5f0e40df3a68fa` — unsupported production ACK guard and quota audit documentation.
  - `9aa21bf15fece4ce35baf337bbab72ae9493c2ac` — WebSocket Server OFF→ON lease lifecycle test.

### 2.2 Required workflows — exact HEAD

| Workflow | Run | Result | What it proves |
|---|---:|---|---|
| Automated Tests | [47602228502](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47602228502) | SUCCESS | All listed test/build/security steps completed on this source commit |
| CodeQL JS/TS + Python | [47602228490](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47602228490) | SUCCESS | Static security analysis completed for both language jobs |
| OCI ARM64 | [47602228464](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47602228464) | SUCCESS | Native ARM64 backend image build and smoke test completed |
| Full Git History Secret Audit | [47602228517](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47602228517) | SUCCESS | Reachable Git history/ref scan completed |

Automated Tests job step audit:
- npm install and frontend dependency audit: completed.
- Synthetic Cloudflare Worker proof: completed.
- Temporary Miniflare audit reporter fail-closed test: completed.
- Pinned local workerd runtime test: completed.
- Durable Object hibernation, alarms and per-series isolation: completed.
- Frontend unit tests and production build: completed.
- Frontend source and bundle server-credential scans: completed.
- Read-only Android host preflight and immutable preview publisher test: completed.
- Redis TLS CA/hostname fixture: completed.
- Backend tests, bounded SQLite outbox benchmark and metrics collector benchmark: completed.
- Backend dependency audit, container build, Redis-backed smoke test, image scan and vulnerability report export: completed.
- Job conclusion: SUCCESS; no listed job step remained in progress.

The CI workflow proves the purpose of each named automated check, not a live production deployment. No claim of live exchange data or public WSS is derived from CI.

### 2.3 Android build artifact boundary

The CI workflow built an **installable debug APK** and verified its checksum. Artifact metadata:
- Name: `dezzta-chart-android-debug-apk`
- Size: 3,885,401 bytes
- SHA-256: `c169e4d9f56a73c39ac7aba5edec7fdff89f1f7f140be30fa37728ef556a3f41`
- Created: 6 December 2026
- CI artifact expiry: 13 December 2026
- Immutable preview release publication: skipped.

This is a temporary CI debug artifact, not the Stage 6 final release APK. No APK release was published. Do not treat this build as target-device acceptance.

## 3. Lane 1 — scope, variables and state boundaries

The following controls are separate and must remain separate:

1. **WebSocket Server ON/OFF**
   - Persisted under `WEBSOCKET_SERVER_ENABLED_STORAGE_KEY`.
   - Defaults OFF.
   - OFF blocks supervisor acquisition and restores the demo chart state.
   - OFF→ON reacquires the series lease; ON→OFF releases the active lease.

2. **Seconds Timeframes ON/OFF**
   - Persisted under `SECONDS_TIMEFRAME_ENABLED_STORAGE_KEY`.
   - Defaults OFF.
   - It gates second-based intervals only.
   - The selector still disables seconds intervals when no verified data exists, even when the preference is ON.

3. **Provider/data availability**
   - Separate from both switches.
   - The current Settings panel explicitly labels the chart as DEMO and says the fixed sample dataset is not exchange-sourced, live or delayed data.
   - Enabling a preference does not create a server, provider, endpoint, licence, or data entitlement.

Boundary cases already covered by focused frontend tests:
- both network-expanding preferences default OFF;
- storage keys are independent;
- malformed/unavailable storage falls back safely;
- WebSocket OFF does not acquire a supervisor;
- ON→OFF releases a lease;
- OFF→ON reacquires only after ON;
- unmount releases the active lease;
- offline/hidden/pagehide pause and online/pageshow resume;
- rapid lifecycle events do not create overlapping supervisors;
- seconds preference ON cannot enable a timeframe without verified data.

Still required for production: real-device lifecycle, production endpoint behavior, live provider freshness, and backend ACK/receipt/retention correctness.

## 4. Lane 2 — technical, security, cost and operational research

### 4.1 Current production FastAPI protocol

Direct source inspection at this HEAD confirms:
- Production settings require Redis configuration and Firebase project configuration.
- Production Redis requires TLS (`rediss://") and ACL username/password.
- Production configuration rejects Databento credentials and Databento live/historical enable flags under the ZERO MONEY policy.
- Ticket storage uses the shared guard when configured; the in-memory ticket store is the fallback for non-production configurations.
- WebSocket Origin is checked against the configured allowlist when present. Origin is defense in depth, not authentication.
- The server sends `market_data.status` without `consumerAckProtocolVersion: 1`.
- The production receive loop handles authentication renewal and heartbeat controls but does not implement a durable `market_data.ack` receipt commit.
- The client only emits ACK when the server advertises the capability. This preserves fail-closed compatibility.

Do not enable ACK capability advertisement until the server persists an ACK receipt bound to authenticated connection/session, series generation, delivered sequence, digest and durable global cursor. Client ACK sequence and the source-publisher relay checkpoint are different consumers and must not be conflated.

### 4.2 Cloudflare role and limits

Repository Worker configuration remains:
- `dezzta-chart-synthetic-proof`
- `workers_dev: false`
- `preview_urls: false`
- `PROOF_MODE: synthetic-only`
- localhost development Origin allowlist
- SQLite-backed Durable Object binding.

The Worker is an isolated proof fixture, not the production FastAPI route and not a live exchange data source. It must not be deployed as if it were production market data.

Official Cloudflare references to recheck before any future deployment:
- Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- WebSocket hibernation: https://developers.cloudflare.com/durable-objects/examples/websocket-hibernation-server/
- Spend management: https://developers.cloudflare.com/workers/platform/spend-management/

The preceding quota audit deliberately uses the lower current developer-documentation SQLite read allowance where Cloudflare marketing material has shown a conflicting larger figure. Recheck official developer documentation immediately before any deployment. A free quota is a bounded allowance, not a lifetime price guarantee.

### 4.3 Heartbeat and quota arithmetic

The current client sends an application text heartbeat `ping` every 20 seconds by default. If this protocol is routed through a Durable Object, do not assume it is equivalent to an RFC WebSocket control ping.

Upper-bound arithmetic for an always-connected client:
- 86,400 seconds/day ÷ 20 seconds = 4,320 text heartbeat messages/day.
- Under the documented Durable Objects 20:1 incoming application-message request accounting, this is 216 request-equivalents per connection/day, before connection establishment, subscriptions, tickets, renewals, market messages, alarms and cleanup.
- 100 continuously active connections imply 21,600 request-equivalents/day for heartbeat traffic alone.
- Theoretical ceiling against 100,000 requests/day is approximately 462 such connections, but this is **not** a safe capacity target because it leaves no allowance for other traffic or operational headroom.

For one SQL row write per ACK:
- 10-second ACK interval: 8,640 writes/series/day; 11 series = 95,040; 12 = 103,680, above a 100,000/day write allowance.
- 30-second ACK interval: 2,880 writes/series/day; 34 series = 97,920; 35 = 100,800, above that allowance.

These are conservative mathematical scenarios, not measured production usage. A single ACK transaction may write multiple rows. Production must budget below the published limit and fail closed before quota exhaustion. No load test or deployment is authorized until a real source, concurrency target and bounded request/write model are available.

### 4.4 Architecture option matrix

Risk scale: 1 = lower risk, 25 = higher risk.

| Option | Pros | Cons | Risk / 25 | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Cloudflare Worker + SQLite Durable Objects | Native WSS/DO path; existing local workerd proof; hibernation can reduce eligible idle duration | Tight daily quotas; SQL writes and duration can dominate; no real provider feed currently approved | 15 | High | A lawful recurring-free feed and measured quota headroom are established |
| B. FastAPI + Redis TLS/AOF | Existing Python identity, ticket, entitlement, stream and Redis guard code; local TLS integration tests exist | Needs genuinely always-on, durable, recurring-$0 host and Redis; no complete host topology is currently proven | 21 | High | A permanent free host and Redis arrangement are independently verified |
| C. Offline/demo-only chart until a qualifying source exists | No server/provider bill; smallest external attack surface; existing UI already labels sample data | Not real-time exchange data and not multi-user streaming | 5 | Low | No lawful, sustainable zero-cost source and host can pass the acceptance gate |

**Selected strategy:** keep Cloudflare as an architecture candidate and retain the FastAPI implementation as tested source, but do not deploy either until the production protocol, feed rights, host and quota controls are all proven. If no source/host meets the recurring-$0 requirement, the correct fallback is explicit OFF/DEMO mode—not synthetic data presented as live and not a paid fallback.

## 5. Lane 3 — pre-mortem: five failure modes

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Quota exhaustion | Heartbeat, ACK, SQL and reconnect volume exceed daily free limits | Daily request/write counters approach the reserved cap | New subscriptions rejected; data becomes stale | Per-account/per-series caps, budget headroom, bounded heartbeat/reconnect, fail-closed admission | Turn off server/seconds switches and show unavailable/demo |
| Synthetic data mistaken for live | Proof Worker or sample chart is connected to a production label | Missing provider/venue provenance or synthetic flag | Misleading chart data and invalid user trust | Permanent provenance labels; proof Worker isolated; no provider-less production mode | Force DEMO and block production status |
| ACK/retention race | Per-series ACK is confused with global durable outbox cursor | Cursor gap, duplicate replay, stale consumer receipt | Lost replay continuity for active clients | Delivered-event ledger, generation/digest validation, atomic receipt, lease-aware compaction | Disable ACK/compaction and require authoritative resnapshot |
| Identity/Origin abuse | Origin treated as authentication or tickets replayed | Origin-only acceptance, duplicate ticket consume, unexpected 4401/4403 | Unauthorized subscriptions or availability loss | Firebase server verification, one-use short TTL ticket, entitlement recheck, exact Origin allowlist, per-identity caps | Reject ticket issuance and keep endpoint OFF |
| Mobile lifecycle churn | Background timer suspension, network transitions and stale ownership race | Repeated reconnects, duplicate leases, stale chart status | Quota use and inconsistent data display | Existing visibility/offline pause and lease ownership; real-device stress test before release | Keep streaming OFF in background; fresh snapshot on foreground |

## 6. Lane 4 — adversarial review and corrections

1. **CI-green is not Production-green.** CI tests the checked-in code and isolated test services; it does not create a public WSS endpoint or a licensed exchange feed.
2. **A successful APK build is not device acceptance.** The artifact is a debug APK, short-lived CI artifact, and was not published as a release.
3. **Origin is not authentication.** Native clients can omit or forge Origin; authenticated tickets and authorization are mandatory.
4. **A Worker proof is not a market feed.** Synthetic fixtures cannot close data-source, provider-freshness or licensing requirements.
5. **A free plan is not unlimited.** The correct invariant is no paid-plan activation, no paid fallback, bounded admission and explicit unavailable state when caps are reached.
6. **No lifetime zero-cost promise is technically enforceable.** Provider terms and platform quotas can change. The repository can enforce a no-paid-service policy and keep production OFF if the free envelope changes.
7. **The app must not claim an absolute “anti-attack” guarantee.** Security is layered: authentication, authorization, rate/connection limits, schema bounds, secret isolation, dependency scanning, observability and recovery.
8. **The 24 December target is a schedule objective, not evidence.** Remaining external dependencies cannot be closed by adding documentation or repeating CI.

## 7. Lane 5 — ordered execution and definition of done

### Step 1 — independent switch acceptance
**Source status:** implemented and focused CI tests pass.  
**Remaining DoD:** run the full 2×2 switch matrix against the chart integration, include persistence/reload and simultaneous ON/OFF plus contract-selection races, and prove no network request occurs when transport is OFF. Seconds ON must not bypass missing-data validation.

### Step 2 — production ACK receipt protocol
**DoD:** server capability negotiation, delivered-event ledger, connection/session binding, generation and digest validation, monotonic sequence, idempotent receipt persistence, expiry and stable close/error policy are implemented.  
**Tests:** ACK-before-delivery, ACK-ahead, duplicate, wrong digest, wrong generation, regression, stale session, concurrent ACK, reconnect, replay, resnapshot, storage unavailable and restart.

### Step 3 — retention/compaction safety
**DoD:** durable receipts bind to exact global outbox cursor; compaction cannot pass an active consumer's required cursor; dead/slow consumer leases expire under bounded rules.  
**Tests:** multiple consumers, interleaved series, cursor gaps, expired lease, restart, transaction rollback, empty/full retention window and concurrent publish/ACK/compact.

### Step 4 — production runtime composition
**DoD:** source publisher and gateway replica roles are composed explicitly, signed snapshot installation and Redis TLS/ACL/lease recovery are wired, and deployment entrypoint matches the tested topology.  
**Tests:** source-to-gateway integration, invalid signature, wrong source identity, key rotation, Redis outage/restart, persistent-volume restart and owner takeover.

### Step 5 — provider and zero-cost deployment gate
**DoD:** a provider has documented recurring $0 access, the required data family/venue/freshness, explicit display/redistribution rights, quotas and a compatible host. Billing/plan evidence and hard application caps are independently verified before deployment.  
**Plan B trigger:** if no provider/host satisfies every criterion without trial conversion, card-backed overage or paid fallback, leave production OFF and ship only the explicitly labelled offline/demo experience until an eligible source exists.

### Step 6 — real endpoint and Android lifecycle
**DoD:** public TLS/WSS endpoint, live authorized data, snapshot/replay/reconnect, quota caps and kill switch are proven; target Android app passes foreground/background, offline/online, process recreation and OFF/ON tests.  
**Constraint:** user has Android-only access; CI debug APK can support a later device test, but it does not replace it.

### Step 7 — Gate 10 and stage transition
**DoD:** all Stage 1 acceptance rows are evidenced on exact source HEAD, every Gate 10 sub-gate has a concrete artifact/test result, and the gate reviewer signs the roll-up. Only then can Stage 2 begin. Final APK release remains Stage 6.

## 8. Status roll-up — exact evidence only

| Workstream | Status | Evidence |
|---|---|---|
| Exact-head Automated Tests | 🟢 SUCCESS | Run 47602228502, all listed job steps completed |
| Frontend dependency audit | 🟢 SUCCESS | Exact-head Automated Tests |
| workerd synthetic Worker runtime | 🟢 SUCCESS | Exact-head Automated Tests |
| Durable Object runtime tests | 🟢 SUCCESS | Exact-head Automated Tests |
| Frontend tests and build | 🟢 SUCCESS | Exact-head Automated Tests |
| Backend tests and dependency audit | 🟢 SUCCESS | Exact-head Automated Tests |
| Backend container build/smoke/image scan | 🟢 SUCCESS | Exact-head Automated Tests |
| CodeQL JS/TS and Python | 🟢 SUCCESS | Run 47602228490 |
| Git-history secret audit | 🟢 SUCCESS | Run 47602228517 |
| OCI ARM64 build/smoke | 🟢 SUCCESS | Run 47602228464 |
| Debug APK artifact | 🟢 BUILT — NOT RELEASED | SHA-256 and artifact metadata recorded; preview release step skipped |
| WebSocket Server switch | 🟢 SOURCE + FOCUSED TEST | Independent persisted preference; OFF blocks acquisition; ON/OFF lease test passes |
| Seconds timeframe switch | 🟢 SOURCE + FOCUSED TEST | Independent persisted preference; missing verified seconds data remains unavailable |
| Chart data provenance | 🟢 DEMO LABEL PRESENT | Settings explicitly states fixed sample dataset; not exchange-sourced |
| Production FastAPI ACK/receipt | 🟡 NOT IMPLEMENTED | No ACK v1 advertisement or durable consumer receipt handler |
| Global outbox ACK-aware retention | 🟡 NOT CLOSED | Production receipt/lease relationship not proven |
| Production source/gateway composition | 🟡 NOT CLOSED | Exact deployed topology not proven |
| Real recurring-$0 feed and data rights | 🟡 NOT APPROVED | No provider passes the complete evidence gate |
| Public production WSS endpoint | 🟡 NOT PROVEN | No live production endpoint E2E evidence |
| Live Firebase project E2E | 🟡 NOT PROVEN | Injected/local tests are not real-project signed-token E2E |
| Android device lifecycle | 🟡 NOT PROVEN | Debug APK build is not device execution |
| Cloudflare account-level billing/quota readback | 🟡 NOT AUDITED HERE | No billing mutation; account-level subscription/invoice is outside this batch |
| WebSocket Production 100% | ⛔ NOT ACCEPTED | Required production criteria remain open |
| Gate 10 | ⛔ NOT VALIDATED | Formal acceptance not performed |
| Stage 2–6 | ⛔ NOT STARTED | Stage 1 gate remains open |
| Scanner Pair | ⛔ DEFERRED | No scanner implementation before WebSocket Production acceptance |

## 9. Zero-cost and change-control record

- No Vercel deployment.
- No Cloudflare Worker deployment or resource mutation.
- No Workers Paid activation.
- No paid API/provider/service or trial-to-paid plan.
- No account billing mutation.
- No alerts added.
- No scanner implementation.
- No Stage 6 release APK.
- No main-branch change.
- This batch is an evidence/documentation checkpoint; it does not claim that unresolved production requirements have been implemented.

**Batch 101 conclusion:** exact-head CI is fully green for its tested scope and both independent switches are implemented/tested. Production WebSocket, Gate 10 and Stage 1 closure remain gated by real ACK/receipt and retention integration, runtime composition, lawful recurring-free data source, production WSS, live identity, quota evidence and Android device lifecycle.
