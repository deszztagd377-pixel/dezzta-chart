# DEZZTA CHART — Master Project Dossier, Batch 212
Date: 4 December 2026 (local project checkpoint)
Target requested by owner: 24 December 2026 — **20 calendar days remain**
Repository: https://github.com/deszztagd377-pixel/dezzta-chart
Active branch: `work/batch144-fresh-trivy-container-gate`
PR: https://github.com/deszztagd377-pixel/dezzta-chart/pull/19 — OPEN / DRAFT / UNMERGED

> This dossier consolidates the current engineering state. It deliberately separates repository implementation, automated test evidence, owner-environment acceptance, cost certainty, and release authorization. A green CI badge is not a production acceptance certificate.

## 1. Executive checkpoint

- Latest observed PR head: `892fe54c48600e131b40717a8a613a0f3bf32482`.
- The most recent completed full Automated Tests run inspected in this cycle is run **#3137 / 47236720689**, terminal **SUCCESS**, on code/test SHA `9735c7333452660bb6605593d84185d3c1b10a97`.
- Run #3137's single `Test and Build` job completed all substantive steps, including secret-history scan, zero-deployment policy, Cloudflare ingress policy, ingress contract tests, synthetic Worker/DO runtime checks, frontend tests/build/scans, Android host preflight tooling, FastAPI WebSocket POC, Redis TLS fixture, backend tests, benchmarks, container smoke, Trivy and dependency audits.
- After the tested SHA, the branch received a test-only duplicate-cleanup commit `a3341b6bd0dc1a812e17c13902f3e4674e577f77`, then this documentation commit `892fe54c...`. Run #3139 for the newer head was **CANCELLED**. Therefore run #3137 must not be relabelled as a successful run on the current documentation head. The production Worker source was not changed by those two later commits; the cleanup changed only a test file.
- **Stage 1: 30/40 provisional (75%)**. Ten acceptance criteria remain open. No score increase is claimed by this dossier or by documentation/CI reruns.
- **Gate 10: 0/10, LOCKED**. It has not been validated. Stages 2–6 remain locked until Stage 1 is formally 40/40 and the owner explicitly authorizes the next gate.
- **Production WebSocket: source and CI foundation materially advanced, but production acceptance is NOT 100%.** No owner-controlled public origin, deployed application ingress, real provider stream, owner Firebase/Redis end-to-end evidence, or physical Android lifecycle acceptance has been demonstrated.
- **Zero-cost: no new paid resource, production deployment, DNS/Tunnel mutation, billing mutation, plan change, secret rotation, or Vercel deployment was performed in this cycle.** Account-wide Cloudflare $0 status is still unverified because prior dashboard/API evidence conflicts and Billing Read was unavailable.
- No final APK was built or released. Final APK remains Stage 6 only.

## 2. Schedule arithmetic and delivery risk

From 4 December to 24 December 2026 is 20 calendar days by date difference. The requested deadline covers all six stages and a finished APK, not merely Stage 1.

The remaining work includes owner-controlled infrastructure and identity evidence that cannot be manufactured by repository-only changes: public HTTPS/WSS routing, Firebase project and entitlement E2E, Redis TLS/ACL/persistence, backup/restore and key recovery, persistent-volume recreation, operations/alerts, and a physical Android acceptance pass. The project owner has one Android phone and no PC/laptop; therefore APK packaging must remain compatible with GitHub-hosted Actions and device-side installation/verification.

**Schedule assessment:** the date is an aggressive target, not a verified delivery commitment. It would be misleading to promise all six stages by 24 December while ten Stage 1 acceptance items and the cost/origin proof remain open. The correct strategy is to close owner-independent engineering evidence in parallel, then complete owner-environment acceptance as soon as the required owner-controlled environment exists. No gate may be bypassed to make the schedule appear green.

## 3. Status legend

- 🟢 **GREEN / evidenced:** exact source or test artifact was inspected and the stated scope passed.
- 🟢🟡 **NEAR-GREEN:** implementation/test evidence exists, but a final independent or exact-head confirmation remains.
- 🟡 **OPEN / owner evidence required:** repository work exists or is prepared, but target-environment proof is absent.
- 🔴 **BLOCKED / not established:** a required dependency or proof is absent; do not claim completion.
- 🔒 **LOCKED by governance:** work must not start until the preceding gate and explicit authorization are satisfied.

## 4. Multi-workstream engineering ledger

### Workstream A — Cloudflare ingress / WSS proxy

**Repository evidence — 🟢**
- Worker source: `cloudflare/production-ingress/worker.mjs`.
- Tests: `cloudflare/production-ingress/worker.node-test.mjs`.
- Manifest: `cloudflare/production-ingress/wrangler.jsonc`.
- Explicit route/method allowlist: `/health` GET, `/v1/auth/websocket-ticket` POST, `/ws/market-data` GET.
- Query allowlists are route-specific; credential-like query keys are rejected after normalization; duplicate and malformed values are rejected.
- Ticket POST requires JSON and enforces a bounded body; streamed bodies are read with a hard byte ceiling.
- Upstream headers are allowlisted; caller-supplied proxy headers are not forwarded; Content-Length is removed after bounded streaming validation.
- WebSocket route requires an actual upgrade; non-WebSocket routes reject protocol upgrades.
- Origin configuration requires HTTPS and rejects credentials, non-root path, query/fragment, non-default port, localhost, local domains, Workers.dev, private/loopback IP patterns and malformed hostnames.
- Upstream redirects are rejected so origin routing is not disclosed through a redirect.
- Ingress-loop protection and bounded origin-unavailable responses are covered.
- The latest origin regression tests exercise WHATWG URL-normalized decimal, hexadecimal and octal IPv4 spellings plus IPv6 loopback, unique-local and link-local addresses.
- Exact run #3137 reported production-ingress Node tests **18/18**, Wrangler manifest tests **3/3**. The duplicate test cleanup commit removes the duplicate regression declaration without changing Worker runtime source.

**Production acceptance — 🟡 / 🔴**
- The Worker implementation is a real proxy implementation, not a fabricated echo-only Worker.
- The configured `PRODUCTION_ORIGIN_URL` is an environment binding, not proof that an owner-controlled origin is configured, reachable, secured, and serving the application.
- Current manifest has `workers_dev: true`, `preview_urls: false`, observability disabled. This is configuration, not deployment evidence.
- No verified public application WSS hostname or live origin handshake has been accepted.
- No Cloudflare production deployment was performed in this batch.

**Closure evidence still required:** owner-controlled HTTPS origin; actual Worker deployment on an independently verified zero-cost account; public WSS handshake through the proxy; Firebase-authenticated ticket issue/consume; browser and Android connection; reconnect/resume under real network changes; rate/abuse controls; quota and soak measurements; rollback and incident evidence.

### Workstream B — WebSocket protocol, client lifecycle and backend

**Repository foundation — 🟢**
- Client supervisor in `src/services/ohlcvStreamSupervisor.ts` manages authenticated ticket acquisition, connection timeout, resume cursor, sequence-gap recovery, snapshot refresh, reconnect backoff, and release of streams when chart/tab visibility or network state requires it.
- Multiple chart panels can share a canonical series stream; distinct series remain independently managed. Registry capacity is bounded.
- Backend ticket path uses short-lived, single-use tickets; production ticket storage is intended to use Redis rather than process-local memory.
- Backend stream/provider state distinguishes connecting, live, recovering, degraded and disconnected; live is not declared merely because a socket opened.
- Backend subscription paths include origin checks, identity/series authorization, Redis lease/fencing, renewal/revalidation, queue bounds, replay cursor and cleanup/release behavior.
- `WEBSOCKET_CONSUMER_ACK_ENABLED` remains OFF by default pending target-environment proof.
- The current production provider configuration remains fail-closed; Databento live/historical access is disabled.

**Automated proof — 🟢 within CI scope**
- Run #3137 included the isolated FastAPI WebSocket POC, local Worker/workerd runtime, Durable Object hibernation/alarms/isolation, and Redis TLS CA/hostname fixture.
- Batch 211 recorded Cloudflare runtime Vitest at 36 test files, frontend at 36 test files, and backend at 1,555 passed / 1 skipped / 6 warnings.
- The dedicated Redis TLS fixture is separate from the aggregate backend run. The aggregate skip must not be described as an owner Redis test; the ephemeral fixture does not prove the owner's Redis host.

**Production proof — 🟡 / 🔴**
- No live provider market-data stream.
- No owner Firebase token/revocation/entitlement E2E.
- No owner Redis TLS/ACL/persistence/failover acceptance.
- No real public WSS soak, mobile network handover or browser-to-Android production E2E.
- Synthetic Worker/DO and ephemeral Redis fixtures are test evidence only, not production substitutes.

### Workstream C — Authentication, authorization and data integrity

**Repository coverage — 🟢**
- Exact Origin allowlisting and ticket Origin binding are present in the project history.
- Canonical series identity and subscription authorization are enforced in the backend path.
- Ticket lifetimes are short and single-use; renewal and authorization revalidation are part of the protocol.
- Timeframe authorization is fail-closed for seconds intervals.
- Sequence gaps and stale cursors lead to recovery/resnapshot rather than silently advancing the chart.
- Queue/lease and consumer-ACK mechanisms are bounded and designed to fail closed.

**Owner acceptance — 🟡**
- Real Firebase project credentials, token revocation, actual entitlement claims and Android/WebView identity integration have not been proven end-to-end in the owner's environment.
- No production secret rotation drill has been completed against an owner-controlled host.

### Workstream D — Second timeframe / quota guard

**Implementation state — 🟢**
- Server-side seconds timeframe is OFF by default and the allowlist is empty by default.
- Both explicit enablement and an allowed interval are required before seconds can be accepted.
- Ticket issuance and WebSocket subscription reject unapproved seconds intervals.
- UI preference is a local ON/OFF preference only; it does not activate a provider or bypass backend quota checks.
- Verified live-seconds set remains empty, so seconds intervals are not actually selectable for live production data.

**Decision:** keep seconds OFF until provider, quota, reconnect rate, request accounting and cost are verified. Do not infer that a UI toggle means live seconds data is available.

### Workstream E — Scanner Pair mathematical foundation

**Foundation — 🟢, intentionally limited**
- Module: `src/services/scannerPairMath.ts`.
- Current function performs deterministic close-to-close relative comparison against a selected base series.
- Formula: return percentage = ((latest / previous - 1) × 100); delta is measured in percentage points.
- Inputs are validated for canonical identity, duplicate IDs, symbols, positive finite prices, timestamps, bar freshness and latest-time skew.
- Invalid or incomparable rows are explicitly excluded with a reason.
- Sorting uses absolute relative difference with stable tie-breaks.
- Latest test additions cover arithmetic overflow exclusion and valid negative relative returns.
- Run #3137's frontend suite included the scanner math tests.

**Strict scope boundary — 🔒**
- This is math foundation only, not the Scanner Pair feature rollout.
- No live scanner feed, exchange aggregation, order-book concentration, liquidity ranking, prediction, indicator or trade signal was implemented.
- Order-book concentration is a snapshot observation and cannot establish that price will rise or fall.
- No indicator development is authorized in Stage 1. Scanner Pair feature development remains deferred until WebSocket completion and the appropriate later stage.

### Workstream F — Android / one-phone delivery

**Repository tooling — 🟢**
- CI covers Android host preflight and immutable preview-release publisher tooling.
- The release workflow is designed around GitHub-hosted Actions so a PC/laptop is not required for APK build orchestration.
- Secret scanners check frontend source and built bundle for server credential exposure.

**Device/release acceptance — 🟡 / 🔒**
- No physical Android device lifecycle, background/foreground, process recreation, network handover, WebView auth, installation or long-running chart acceptance was completed in this cycle.
- No final APK was produced or released. Final APK is explicitly Stage 6 only.
- The owner's single Android phone is a constraint for the eventual Stage 6 acceptance; CI cannot claim that the physical phone was tested.

### Workstream G — Security, supply chain and CI integrity

**Exact CI evidence — 🟢 on SHA 9735c733**
- Run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47236720689
- Run number: 3137; run ID: 47236720689.
- Tested SHA: `9735c7333452660bb6605593d84185d3c1b10a97`.
- Job: `Test and Build`; job ID `144719070171`; terminal SUCCESS.
- All substantive steps inspected in the job summary completed successfully.
- Included full reachable-ref secret-history scan, zero-deployment policy, ingress exposure policy, frontend dependency audit, ingress contract, synthetic Worker and DO tests, frontend tests/build/secret scans, Android preflight tests, backend WebSocket POC, Redis TLS fixture, backend tests, synthetic benchmarks, backend container build/smoke, Trivy and audit enforcement.
- Batch 211 records: backend 1,555 passed, 1 skipped, 6 warnings; frontend 36 test files; ingress Node 18/18; Wrangler 3/3; Cloudflare Vitest 36 test files.
- Dependency audit results: frontend audit 0 vulnerabilities for the audited dependency snapshot; backend audit reported no known vulnerabilities in its audited snapshot.
- Trivy artifact: ID `15790090687`, SHA-256 `f337be705897ff6e9ec046694643810cdcf5dd2a5c2e66816eafda0e4b20ec0a`; CI reports zero HIGH/CRITICAL OS/library findings within configured scan scope. This is not a blanket guarantee for every severity, image, runtime, host or future dependency.
- Synthetic benchmark artifacts:
  - ACK: ID `15789202507`, SHA-256 `16be725d01ca83f52520f48ff0bcb3437cab47aa0da7c1fa95f8d13e9683db1f`.
  - SQLite outbox: ID `15789975465`, SHA-256 `3a301255aee208b63f4d2d83a61801dee7f34a5c0919cb8a88404eeaf799af2e`.
  - Metrics collector: ID `15788279031`, SHA-256 `4c0185db28ca123278e2133cdae51df4136f237a35781db4c2a6e56622c53d4d`.

**Current-head CI boundary — 🟢🟡**
- The branch's current PR head is `892fe54c48600e131b40717a8a613a0f3bf32482`.
- Run #3139 / 47239456924 for this newer head was CANCELLED. It is not a successful current-head CI run.
- Run #3137 validates the code/test SHA `9735c733...`; it does not validate the later cleanup/doc commit SHA as a whole.
- Do not manually dispatch extra workflows merely to create a green badge if that burns quota or duplicates expensive scans. Prefer the normal branch CI trigger and inspect terminal status.

### Workstream H — Zero-cost and deployment governance

**Changes avoided — 🟢**
- No Cloudflare deployment or resource creation.
- No DNS zone, Tunnel, Durable Object namespace, custom domain or production binding created.
- No Cloudflare billing/plan/usage-model/payment-method mutation.
- No paid data provider, Redis host, monitoring provider or domain purchased.
- No Vercel deployment initiated for smoke testing; avoid spending preview/build quotas.
- No secret values were exposed or rotated.
- No 10-minute interval automation; the owner explicitly cancelled it and it must remain disabled.

**Account-level zero-cost proof — 🔴 / UNVERIFIED**
- Prior owner dashboard evidence displayed Workers Free as current at screenshot capture time.
- Prior API/Worker metadata showed `usage_model: standard`, creating an unresolved discrepancy.
- Billing profile/history/usage reads were denied (403); the available connector could not certify account-wide subscriptions, invoices, add-ons or usage charges.
- The usage-model field is not itself proof of an invoice, but it is not safe to ignore given the pricing documentation and unresolved billing access.
- Do not change `standard` to a guessed `free` value. The documented usage-model enum does not provide a `free` setting; usage-model writes are not a supported way to select the Workers Free plan.
- No deployment is authorized until the account's actual plan, billable add-ons, invoice state, Worker usage model, request quotas and origin cost are independently reconciled.
- “Zero cost forever” cannot be certified from repository code. Free-tier limits can change, and an account may have separately billable products. The enforceable engineering policy is no paid service activation, no unapproved deployment/resource creation, bounded quotas, and fail-closed behavior.

## 5. Cloudflare quota and WebSocket cost model

Official Cloudflare documentation previously reviewed for this project describes Workers Free ceilings including 100,000 requests/day and 10 ms CPU per invocation. Cloudflare counts the initial WebSocket upgrade as a request; messages on an established connection are not each separate HTTP requests. Connections can still terminate during runtime updates, so reconnect/resume and snapshot recovery are required.

For planning, if (N) sessions each reconnect every (T) seconds:
[
R_{day} = N 	imes 86{,}400 / T
]
Illustrative arithmetic:
- 500 sessions reconnecting every 5 minutes: 144,000 upgrades/day, already above 100,000 before ticket/health/API traffic.
- Every 10 minutes: 72,000 upgrades/day.
- Every 15 minutes: 48,000 upgrades/day.

These are upper-bound estimates, not capacity promises. Actual reconnect bursts, tickets, health checks, other Workers and Durable Object operations add load. The correct design is bounded connections, backoff with jitter, tab/visibility/network gating, resume cursors, quota guard, and measured request accounting. Do not use an always-on second timeframe by default.

Official references:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers pricing and usage models: https://developers.cloudflare.com/workers/platform/pricing/
- Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- WebSockets: https://developers.cloudflare.com/network/websockets/
- Workers WebSocket runtime API: https://developers.cloudflare.com/workers/runtime-apis/websockets/

## 6. Stage 1 acceptance ledger — 30/40 provisional

The project checkpoint remains **30/40 provisional**. The following ten criteria remain OPEN and are not to be awarded points based on synthetic CI alone:

| Criterion | Acceptance requirement | Current state | Required evidence |
|---|---|---|---|
| 8 | Secret injection, host permissions, runtime exposure and rotation | 🟡 OPEN | Owner-controlled secret lifecycle, least privilege and rotation/revocation drill |
| 20 | Firebase sign-in, revocation, entitlement and browser/Android integration under verified zero-billing terms | 🟡 OPEN | Real Firebase project E2E, revoked-token and entitlement denial, cost review |
| 25 | Owner-host Redis TLS, ACL, persistence and failover | 🟡 OPEN | Actual target Redis TLS/hostname/ACL and restart/failover evidence |
| 30 | Database backup/restore drill with application record verification | 🟡 OPEN | Restore on target environment and verify application-level records |
| 31 | Encrypted off-host backup and independent key recovery | 🟡 OPEN | Off-host encrypted backup plus separate recovery-key test |
| 34 | Persistent volume mount, permissions, restart durability and recovery | 🟡 OPEN | Target host restart/recreate test with durable data verification |
| 35 | Backend HTTPS deployment on an existing zero-incremental-cost host | 🟡 OPEN | Existing host ownership, zero-cost terms, TLS and health evidence |
| 36 | Public WSS/reverse proxy browser and Android E2E | 🟡 OPEN | Public hostname, authenticated handshake, reconnect, network handover |
| 38 | External metrics/logging/dashboard retention and access control | 🟡 OPEN | Actual configured retention, access boundaries, cost and data-redaction proof |
| 39 | Delivered alert acknowledgement, escalation and incident recovery drill | 🟡 OPEN | Test alert delivered/acknowledged, escalation and rollback/recovery evidence |

The criteria are owner-environment acceptance items. A synthetic test can support readiness but cannot substitute for the target host, identity provider, physical device, billing record or public endpoint.

## 7. Gate and stage authorization

| Gate / stage | Current status | Rule |
|---|---|---|
| Stage 1 | 🟡 30/40 provisional | Must reach 40/40 with evidence for all criteria |
| Gate 10 | 🔒 0/10, not validated | Validate only after Stage 1 40/40 and explicit owner authorization |
| Stage 2 | 🔒 LOCKED | No entry before Gate 10 passes and owner authorizes |
| Stage 3 | 🔒 LOCKED | Follow approved stage order |
| Stage 4 | 🔒 LOCKED | Follow approved stage order |
| Stage 5 | 🔒 LOCKED | Follow approved stage order |
| Stage 6 / final APK | 🔒 LOCKED | Final packaging, signing, physical-device QA and release only here |

No indicator development is permitted during Stage 1. Scanner Pair math foundation is limited to its deterministic calculation and tests; full feature work is deferred. No final APK release before Stage 6.

## 8. Parallel work plan — next engineering cycles

The next cycle should keep at least five genuinely different lanes active, without creating parallel edits to the same files or duplicating CI spend:

1. **WSS protocol/security lane:** inspect ticket-to-series binding, Origin continuity, replay cursor and sequence-gap behavior; add narrowly scoped tests only where a specific missing case is demonstrated.
2. **Cloudflare ingress lane:** maintain origin parser/URL normalization tests, request/header/body bounds, redirect and upgrade behavior; no deployment until billing/origin proof.
3. **Backend/persistence lane:** strengthen Redis lease renewal, fail-closed outage, outbox recovery, SQLite restore and backup verification in isolated tests; clearly label CI fixtures.
4. **Client/Android lane:** review lifecycle and reconnect tests plus GitHub-hosted APK preview workflow; avoid claiming physical acceptance before the phone is used.
5. **Quota/zero-cost lane:** re-evaluate request/reconnect math, seconds OFF guard, dependency/build quotas and Cloudflare account evidence; never mutate billing or usage model.
6. **Scanner foundation lane:** keep only deterministic math and data validation; no live feed, liquidity inference, indicators or prediction in Stage 1.
7. **Documentation/release-governance lane:** update this dossier and the Stage 1 evidence matrix after each meaningful accepted result; do not inflate score for docs or CI-only reruns.

Parallelism means distinct bounded workstreams with non-overlapping file ownership and explicit acceptance. It does not mean claiming multiple agents or background processes that are not actually running.

## 9. Immediate next actions and stop conditions

1. Reconcile why the current PR head run #3139 was cancelled; rely on a natural exact-head CI run rather than manual repeated dispatches.
2. Keep the duplicate-cleanup test file exactly once and ensure the latest PR head receives a full terminal CI result before treating that cleanup as validated.
3. Continue only owner-independent Stage 1 source/test work while production prerequisites are absent.
4. Do not create Cloudflare resources, deploy Workers, create DNS/Tunnel, activate providers, alter account plans or deploy to Vercel while account-wide $0 and origin ownership remain unverified.
5. Do not mark public WSS production-ready until real external handshake + authenticated ticket + provider/source + Firebase entitlement + Redis persistence/recovery + browser/Android lifecycle + quota/soak evidence all exist.
6. Do not validate Gate 10 before Stage 1 40/40; do not enter Stage 2 without explicit owner authorization.
7. Do not produce or release the final APK before Stage 6.

## 10. Evidence index

- PR #19: https://github.com/deszztagd377-pixel/dezzta-chart/pull/19
- Current PR-head documentation commit: https://github.com/deszztagd377-pixel/dezzta-chart/commit/892fe54c48600e131b40717a8a613a0f3bf32482
- Latest completed full CI run on code/test SHA: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47236720689
- Current-head cancelled CI run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47239456924
- Code/test SHA: https://github.com/deszztagd377-pixel/dezzta-chart/commit/9735c7333452660bb6605593d84185d3c1b10a97
- Duplicate test cleanup SHA: https://github.com/deszztagd377-pixel/dezzta-chart/commit/a3341b6bd0dc1a812e17c13902f3e4674e577f77
- Batch 211 report: https://github.com/deszztagd377-pixel/dezzta-chart/blob/work/batch144-fresh-trivy-container-gate/docs/WORK_CYCLE_2026-12-04_BATCH211_EXACT_HEAD_ORIGIN_SCANNER_ZERO_COST_RECONCILIATION.md

## 11. Final integrity statement

This dossier is a consolidated engineering record, not a claim of production completion. The strongest verified result is repository CI on SHA `9735c733...`; the current PR head `892fe54...` has a cancelled run and must not be called exact-head green. The Cloudflare ingress code and synthetic protocol tests are real repository assets, but production WSS, owner Firebase/Redis, public origin, account-wide zero-cost proof, physical Android acceptance, Stage 1 40/40, Gate 10, Stages 2–6 and final APK remain unaccepted or locked.

No paid service, deployment, billing change, account resource creation, Vercel deployment or secret mutation was performed in this documentation cycle.


---

## Batch 213 — exact current-head verification and Cloudflare runtime feasibility (4 December 2026)

This addendum supersedes stale current-head and CI statements in the earlier sections. Historical Batch 212 observations remain historical evidence.

### Exact PR head and CI

- PR #19 remains OPEN / DRAFT / UNMERGED.
- Exact current PR head: caba02b2c531bd77bfde9b0b78a5036f961077fa.
- Exact-head workflow run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47267670494
- The job log independently confirms that checkout and git log -1 both resolved to caba02b2c531bd77bfde9b0b78a5036f961077fa.
- Job Test and Build, ID 144822201586: terminal SUCCESS; all 42 substantive steps completed successfully, followed by successful post-job cleanup.
- This supersedes the older statement that the latest current-head run was cancelled. Run #3139 remains historical; run #3140 is the newer exact-head completed run.

### Purpose-level WebSocket evidence

Run #3140 includes an important test that was not described precisely enough in earlier summaries:

- The production-ingress local workerd integration suite completed 6/6 tests.
- One test explicitly exercised a real workerd WebSocket handshake and bidirectional frames through a service-bound origin.
- This is stronger than a stubbed fetch response: it verifies an actual WebSocket exchange in the local workerd runtime.
- The separate Durable Object runtime suite completed 27/27 tests.
- The FastAPI backend suite completed 1,555 passed, 1 skipped, 6 warnings. The skipped TLS test is the aggregate suite's TLS fixture check; a separate CI step ran the dedicated Redis TLS CA/hostname test and reported 1 passed. The same step verified AOF data, TLS-only listener and ACL after a Redis container restart.
- Frontend completed 36 test files / 368 tests.
- Android host preflight completed 1/1 and immutable preview publisher tests 4/4.
- These results establish local-runtime and CI behavior. They do not establish an externally reachable production origin, an account deployment, live market data, owner Firebase/Redis, or physical handset acceptance.

### Source-level runtime wiring audit

Read-back of backend/app/main.py, backend/app/ohlcv_redis_config.py, backend/app/ohlcv_redis_publisher.py, backend/app/ohlcv_redis_consumer.py, and backend/app/ohlcv_redis_worker.py confirms:

- Publisher and replica factories are injectable and validated at application construction.
- OHLCV_REDIS_ENABLED defaults OFF. If enabled, the explicit source/gateway role and matching injected runtime factory are mandatory; otherwise startup fails closed.
- Source publisher startup verifies that publisher, checkpoint, Redis client and stream key all refer to the same source/outbox, checks checkpoint identity and pings Redis before starting the publisher loop.
- Gateway startup requires a pre-installed replica snapshot, dedicated Redis client, matching consumer/store/stream, acquires a generation-scoped ownership lease and creates the consumer group before accepting traffic.
- The application currently does not construct these owner-specific factories by itself. Setting environment variables alone is insufficient. No production publisher/replica runtime is currently evidenced as connected.
- This is intentional fail-closed behavior. Do not remove it or fabricate a default factory without the owner snapshot, separate ACL credentials, persistent storage and verified host runtime.

### Cloudflare-native no-domain investigation

Official Cloudflare documentation confirms:
- Python Workers support FastAPI through the Workers ASGI adapter: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Python Workers support ASGI frameworks generally: https://developers.cloudflare.com/workers/languages/python/
- Cloudflare Workers can accept WebSocket connections, and Durable Objects are the recommended coordination point for long-lived stateful WebSocket sessions: https://developers.cloudflare.com/workers/runtime-apis/websockets/ and https://developers.cloudflare.com/durable-objects/best-practices/websockets/

Important limitation: current FastAPI-on-Workers documentation demonstrates HTTP routes, but does not explicitly demonstrate or certify a FastAPI WebSocket route through the Python ASGI adapter. Therefore this is a candidate architecture, not an accepted production solution. A minimal local Python-Worker ASGI WebSocket proof (handshake, receive/send, close, reconnect) and a dependency-portability audit must pass before selecting it. No deployment or account binding is authorized by this research.

### Zero-cost and security controls

- Current ingress manifest is configured with workers_dev true, preview_urls false, observability disabled and no declared KV/R2/D1/Queue/DO/Hyperdrive bindings. The CI zero-deployment and ingress-exposure policy steps passed on exact HEAD.
- The CI workerd WebSocket test uses a local service-bound origin; it does not create a Cloudflare production resource or incur a production deployment.
- Cloudflare Free plan limits include 100,000 Workers requests/day and 10 ms CPU per invocation: https://developers.cloudflare.com/workers/platform/limits/
- WebSocket sessions can be interrupted by runtime updates or disconnects, so reconnect/resume and snapshot recovery remain mandatory: https://developers.cloudflare.com/workers/runtime-apis/websockets/
- Account-wide zero-cost status remains UNVERIFIED because the previously captured dashboard says Workers Free while account/Worker metadata reports standard, and Billing Read returned 403. No account mutation, deployment, plan change, provider activation, payment-method change, DNS/Tunnel change, or Vercel deployment was performed.

### Updated status — no score inflation

| Area | Updated status | Evidence boundary |
|---|---|---|
| Exact-head CI | GREEN | Run #3140 on exact SHA caba02b... |
| Production-ingress local workerd WebSocket | GREEN | 6/6; includes real bidirectional WebSocket frames through service-bound origin |
| Cloudflare DO runtime fixtures | GREEN | 27/27 local tests |
| Frontend and backend suites | GREEN | 368 frontend tests; 1,555 backend passed, 1 skipped, 6 warnings |
| Redis TLS fixture and AOF restart | GREEN | Dedicated ephemeral CI Redis only |
| Backend publisher/replica runtime wiring | OPEN | Owner-injected factories and owner snapshot are not connected |
| Public production origin and deployed WSS | OPEN | No external public-origin handshake or production deployment accepted |
| Live provider feed | OPEN | No compatible, licensed, permanent-zero-cost feed accepted |
| Account-wide $0 certification | OPEN | Dashboard/API usage-model discrepancy unresolved |
| Firebase owner-project E2E | OPEN | No owner-project token/revocation/entitlement E2E |
| Physical Android lifecycle | OPEN | No handset acceptance run |
| Stage 1 | 30/40 provisional | No score increase; ten criteria remain open |
| Gate 10 | 0/10, LOCKED | Do not validate before Stage 1 40/40 |
| Stages 2–6 | LOCKED | Preserve stage order and owner authorization |
| Final APK | Stage 6 only | Not produced or released |

### Work performed in this audit cycle

Five independent lanes were inspected: (1) exact-head CI and purpose-level test logs, (2) Cloudflare ingress and workerd WebSocket behavior, (3) backend publisher/replica lifecycle and Redis wiring, (4) Cloudflare Python ASGI and free-tier feasibility, and (5) zero-cost controls, Android pipeline and Scanner Pair scope. No application source code was changed in this audit cycle because the remaining production prerequisites are owner-environment dependencies, not safe defaults that can be invented.

Next owner-independent engineering target: implement and test the isolated Cloudflare Python ASGI WebSocket proof without deployment, while keeping production origin/provider activation disabled. In parallel, continue Stage 1 source-level acceptance evidence; do not claim 40/40, Gate 10, Stage 2 or final APK until their gates are met.
