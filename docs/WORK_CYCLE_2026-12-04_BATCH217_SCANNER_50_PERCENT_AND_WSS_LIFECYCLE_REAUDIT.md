# DEZZTA CHART — Batch 217
## Exact checkpoint re-audit, Scanner 50% boundary, and WebSocket production blockers
Date: 2026-12-04
Branch: `work/batch144-fresh-trivy-container-gate`
Pull request: #19 (draft; unmerged)
Deadline: 2026-12-24 (20 calendar days after 2026-12-04)

## 1. Executive decision

This batch is a read-only source/account audit and execution-boundary correction. No application source, infrastructure setting, deployment, billing plan, or APK was changed.

The required order remains:
1. Reach a measured 50% Scanner Pair foundation.
2. Pause Scanner Pair at that boundary.
3. Complete WebSocket production readiness to 100%.
4. Validate Gate 10 only after Stage 1 reaches 100%.
5. Proceed through Stages 2–6 in order; final APK belongs only to Stage 6.

No percentage is increased in this batch. Existing evidence does not prove Scanner Pair 50%, WebSocket 100%, Gate 10, or Stage 1 completion.

## 2. Lane 1 — Scope, dependencies, and source truth

### Repository
- Branch `work/batch144-fresh-trivy-container-gate` exists.
- Compare against `work/batch134-websocket-evidence-reconciliation`: 119 commits ahead, 0 behind at audit time.
- Batch 216 source and test files are present on the branch.
- A separate recent repository commit `82ea2dc7543b57a8ea478d3392750b6f7319c836` has message `revert: restore main tree after unintended status documentation writes`; it changes `PROJECT_STATUS.md` and `docs/STAGE_1_ACCEPTANCE_MATRIX.md`. Do not assume this repository-default-branch commit is the PR branch head.
- The latest branch head SHA was not exposed by the available branch-search action; exact-head CI association remains to be verified.

### CI
- Workflow run `47294303943` has one completed job, `Test and Build`, with successful conclusion and all returned steps successful.
- The job includes frontend unit tests/build, backend tests, Cloudflare ingress contract and local workerd tests, container build and vulnerability scan, plus deployment-policy checks.
- The available commit-to-workflow lookup did not return this run for the previously recorded SHA `012c2f9034ec7f0c182274ac7b496385818ecdd9`. Therefore this run is recorded as observed successful CI, not certified exact-PR-head CI.
- CI does not prove a live owner-controlled WSS origin, licensed live market data, owner Firebase/Redis E2E, or physical Android behavior.

## 3. Lane 2 — Scanner Pair 50% scope

### Existing verified source
- `src/services/scannerPairMath.ts` provides deterministic close-to-close return calculation, relative percentage-point comparison, canonical UUID validation, duplicate exclusion, symbol validation, price/timestamp/staleness/time-skew checks, deterministic ordering, and explicit exclusion reasons.
- `src/services/scannerPairMath.test.ts` contains 10 focused tests for those behaviors.
- The module explicitly does not infer liquidity, predict direction, or emit trade signals.
- No ALL PAIR catalog acquisition, order-book analytics, volume/aggressive-flow analytics, or Scanner UI integration was found in this module.

### 50% acceptance boundary — to be frozen before implementation
Scanner foundation must complete the following four work packages before it is paused:
1. Canonical instrument identity and deterministic input normalization, including duplicate handling.
2. Relative-price comparison, sorting, and explicit exclusion reasons.
3. Order-book snapshot contract with freshness, sequence, and venue/source identity validation.
4. Pure deterministic metrics for spread, visible bid/ask depth, depth imbalance, and price-level concentration, with unit tests.

The following remain explicitly out of scope until the Scanner Pair stage resumes:
- ALL PAIR discovery/catalog synchronization and provider ingestion.
- Volume delta, aggressive buy/sell flow, and multi-window confirmation.
- Scanner UI, notifications, ranking presentation, and app activation.

The 50% label may be applied only when all four bounded work packages have implementation, tests, and a reviewed acceptance record. The existing close-to-close math alone is not 50% of the complete ALL PAIR feature.

All scanner output must remain descriptive and evidence-linked. Order-book size is visible resting liquidity, not proof of hidden orders, future price direction, or guaranteed movement. No buy/sell recommendation or certainty claim is allowed.

## 4. Lane 3 — WebSocket lifecycle architecture and zero-cost boundary

### Confirmed source behavior
- `backend/app/provider.py` implements `ProviderManager.start()`, which starts the ingestion consumer and, when live configuration is allowed, the live supervisor.
- `backend/app/main.py` currently calls `await provider.start()` from application lifespan in source mode.
- `ProviderDemandCoordinator` is constructed with `InMemoryOfflineProviderAdapter`.
- The coordinator is acquired by the WebSocket route only for `provider_id == "offline-fixture"`.
- Therefore live Databento provider startup is not controlled by real WebSocket subscriber leases.
- The existing coordinator tests prove reference counting and retryable stop semantics for an in-memory fixture only; they do not prove live-provider lifecycle control.

### Production configuration constraint
- `backend/app/config.py` explicitly rejects production configuration when a Databento API key, live-provider flag, or historical-provider flag is present, with the ZERO MONEY policy.
- This means the current production profile deliberately prevents Databento live activation.
- No alternative permanent-zero-cost, permission-compatible, real-time market-data source has been accepted or verified in the repository.
- A real WebSocket transport and a real market-data source are separate acceptance items. A functioning WSS proxy to an origin does not itself prove the origin supplies licensed live exchange data.

### Winning architecture
Use one process-local demand coordinator only if the accepted runtime is a single process. Use a distributed lease only if the actual production topology has multiple independent provider processes and a verified zero-cost Redis owner runtime already exists. Do not add a new paid service or assume Redis is free.

The lifecycle must:
1. Keep the ingestion pipeline initialized without automatically opening an external live source.
2. Start one shared upstream source only after the first authorized subscriber acquires the source-feed lease.
3. Reuse that source for all consumers and timeframes that depend on the same `ohlcv-1s` feed.
4. Stop it only after the last dependent subscriber releases its lease.
5. Retain/reconcile a lease when shutdown is not confirmed; never report stopped while the source may still be active.
6. Handle disconnect, cancellation, process restart, duplicate acquire, concurrent acquire/release, and stale lease recovery.
7. Keep the default production live source OFF until data licensing, permanent-zero-cost terms, and owner environment are proven.

Do not simply wire the existing offline adapter to `ProviderManager`: the adapter must have explicit production lifecycle semantics and tests, while the source remains disabled by default.

## 5. Lane 4 — Cost, quota, and security audit

### Cloudflare
- Previously inspected Worker usage-model metadata returned `standard` for the two remaining Workers.
- Prior owner dashboard evidence showed Workers Free. These records conflict.
- Billing Read permission was unavailable; account-wide zero-charge status is not certified.
- No Worker deployment, invocation, plan upgrade, usage-model mutation, or resource deletion was performed.

Official references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/websockets/

The current official Workers Free limits page lists 100,000 requests/day, 10 ms CPU per invocation, 128 MB memory, 50 subrequests/request, and 6 simultaneous outgoing connections/request. These are hard ceilings, not a performance guarantee.

### Vercel
- Account team plan was observed as Hobby.
- Two projects are connected to the repository; recent deployment records were inspected.
- Billing charge lookup returned `costs_not_found`; this does not certify that all account usage is zero.
- No deployment, paid upgrade, or trial activation was performed.
- No push/deployment should be used merely as a test until the exact Git integration triggers and project build usage are bounded.

Official references:
- https://vercel.com/docs/plans/hobby
- https://vercel.com/docs/limits
- https://vercel.com/docs/pricing/manage-and-optimize-usage

Hobby is a free plan for personal/non-commercial use, with included resource limits. The official plan guidance says exceeded included usage can pause affected capabilities; it is not a promise of unlimited lifetime free hosting. Do not activate Pro trials or paid upgrades.

### Security boundary
- Keep all provider credentials server-side.
- Fail closed when origin, auth, ticket, source, entitlement, or rate-limit checks are unavailable.
- Never place provider keys or owner secrets in frontend build artifacts, URL query strings, logs, test fixtures, or documentation.
- Do not expose an unauthenticated public proxy that allows arbitrary upstream URLs.
- Require origin allowlisting, route allowlisting, payload bounds, rate limits, connection caps, and safe reconnect behavior.

## 6. Lane 5 — Red-team pre-mortem

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Upstream runs without subscribers | Provider starts in app lifespan, not on lease demand | Provider state connecting/live with zero leases | Unnecessary resource use and uncontrolled feed lifecycle | Separate pipeline startup from source startup; lease-gate source | Keep live source disabled |
| One panel OFF disrupts other timeframes | Lease identity is per panel/timeframe instead of shared source dependency | Larger timeframe stalls after 1s panel stops | All dependent charts | Key leases by shared source feed; test multi-owner release | Keep source running until all dependent leases are gone |
| False production-live claim | Proxy fixture is mistaken for real origin/feed | Only local fixture handshake is green | Users see no genuine market data | Separate transport, origin, and provider acceptance gates | Show explicit disconnected/demo state |
| Unexpected billing/limit exhaustion | Usage model, connected projects, or third-party terms misunderstood | Plan mismatch, usage spikes, missing billing visibility | Service pause or account cost exposure | No paid trials, no deployment until billing/plan proof, bounded requests | Disable external invocation and run local/offline mode |
| Credentials or origin abuse | Overbroad proxy or secret exposure | Arbitrary target, query credentials, unexpected origin | Account compromise and uncontrolled usage | Fixed origin, strict auth, secret redaction, fail-closed policy | Disable ingress and rotate affected secrets |

## 7. Comparison matrix

| Option | Pros | Cons | Risk / 25 | Difficulty | Best fit |
|---|---|---|---:|---|---|
| A. Process-local reference-counted source lease | No new service; lowest cost; straightforward deterministic tests | Not cross-process | 8 | Medium | Single provider process |
| B. Redis distributed lease | Coordinates multiple provider processes | Requires verified owner Redis, TLS, persistence/TTL and additional failure handling | 14 | High | Multiple replicas already deployed |
| C. Cloudflare Durable Object coordinator | Centralized coordination near ingress | Adds runtime dependency and quota/account-plan uncertainty | 17 | High | Only if DO is already provisioned and verified free |

Winning strategy: A until production topology proves multiple independent provider processes. Do not select B or C based on hypothetical scale. If a multi-process topology is required and no already-owned zero-cost coordinator is available, keep the live source disabled rather than introducing a billable dependency.

## 8. Exact execution order and definition of done

1. Freeze Scanner Pair 50% acceptance scope. Done: four work packages and explicit exclusions reviewed.
2. Implement and test Scanner work packages 1–4. Done: deterministic tests cover empty/malformed/stale/crossed/duplicate snapshots, zero depth, extreme values, and stable ordering.
3. Pause Scanner at 50%. Done: acceptance evidence committed; no Scanner UI or provider activation.
4. Refactor provider lifecycle. Done: ingestion can initialize without starting external live source; explicit source start/stop API is idempotent.
5. Add a production-capable lease adapter. Done: first acquire starts once, concurrent owners share, final release stops once, stop uncertainty retains ownership.
6. Wire authorized WebSocket subscription lifecycle. Done: every relevant live series acquires/releases the shared upstream source lease; fixture path remains isolated.
7. Prove second-timeframe ON/OFF behavior. Done: turning one panel off does not stop a feed still required by another timeframe; last dependent consumer stops the source.
8. Reconcile zero-cost source and account status. Done: provider licensing/terms, Cloudflare usage model, Vercel plan/usage, and all required owner resources are evidenced without paid trial or deployment.
9. Verify production origin and transport. Done: owner-controlled origin, real handshake, bidirectional frame, close, reconnect, auth, rate-limit, and outage recovery tests pass.
10. Close WebSocket 100%. Done: transport, origin, lifecycle, security, data-source and cost acceptance are all independently proven.
11. Validate Gate 10 and Stage 1. Done: all 10 gate items and all Stage 1 acceptance criteria have explicit evidence.
12. Proceed Stages 2–6. Done: each stage passes its own acceptance criteria; APK release only in Stage 6.

## 9. Deadline and capacity math

From 2026-12-04 to 2026-12-24 is 20 calendar days. This is a deadline constraint, not evidence that the work can safely be compressed.

Parallel lanes can progress independently only where source dependencies do not conflict:
- Scanner data-contract and math work can proceed while provider lifecycle design is reviewed.
- Cost/security verification can proceed while source tests are written.
- Provider lifecycle implementation must be completed before its route-level integration tests.
- Public WSS acceptance must wait for an owner-controlled origin and a compliant data source.
- Gate 10 cannot be run early to bypass Stage 1 acceptance.

No claim is made that all six stages can be guaranteed by the deadline. The critical path remains owner-controlled origin + zero-cost market data source + provider lifecycle + Stage 1 evidence. Do not hide this schedule risk by inflating progress percentages.

## 10. Current status ledger

| Item | Status | Proof |
|---|---|---|
| Branch and 119-commit comparison | 🟢 | GitHub compare: 119 ahead / 0 behind |
| Scanner relative-price math | 🟢 | Source and 10 unit tests inspected |
| Scanner Pair 50% acceptance | 🟠 | Order-book contract and metrics not implemented |
| Scanner ALL PAIR ingestion | 🔒 | Deferred beyond 50% boundary |
| Provider demand coordinator fixture | 🟢 | Source and tests inspected; offline-only |
| Live provider lease integration | 🟠 | Not implemented |
| Second-timeframe local preference disclosure | 🟢 | UI source inspected |
| Server-side shared-source ON/OFF | 🟠 | Not implemented |
| Cloudflare ingress proxy source | 🟢 | Source and local contract tests exist |
| Public owner-controlled WSS origin | 🟠 | Not verified |
| Permanent-zero-cost real market-data source | 🟠 | No accepted source verified |
| Cloudflare account-wide $0 | 🟠 | Usage-model/dashboard conflict; Billing Read unavailable |
| Vercel account-wide usage $0 | 🟠 | Hobby observed; charge lookup does not prove zero usage |
| Exact PR-head CI association | 🟠 | Successful run observed; SHA association not established |
| Stage 1 | 🟠 30/40 provisional | Existing prior ledger; no increase |
| Gate 10 | 🔒 0/10 | Locked |
| Stages 2–5 | 🔒 | Stage order preserved |
| Stage 6 / final APK | 🔒 | Not started |

## 11. Change and deployment record

- Source code changed: no.
- Tests added or rerun by this batch: no.
- CI triggered by this batch: no.
- Cloudflare deployment or settings write: no.
- Vercel deployment: no.
- Paid plan/trial activation: no.
- APK build/release: no.

This batch records an evidence-based engineering decision and prevents the offline fixture, local UI preference, or proxy contract test from being misrepresented as a production live feed.
