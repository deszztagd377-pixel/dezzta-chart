# Batch 237 — Checkpoint Reconciliation and WebSocket Production Critical-Path Review

Date: 7 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
PR #20: OPEN / DRAFT; not merged  
Parent: Batch 236 + its Cloudflare Free/Standard errata  
Scope: reconcile authoritative project status, inspect the actual PR head and production-critical source boundaries, and define the shortest evidence-led route to close WebSocket Production. No deployment, resource creation, billing mutation, provider activation, Vercel deployment, Scanner Pair implementation, or APK release.

## Executive result

This batch closes a project-control/documentation defect: `PROJECT_STATUS.md` was still presenting Batch 232–233 as the authoritative checkpoint even though the branch had advanced through Batch 236 and the Cloudflare billing interpretation errata. The current checkpoint is now reconciled to the actual PR head.

It does **not** claim WebSocket Production is complete. PR #20 remains dependent on PR #18 and is not mergeable at this time. The current repository evidence still does not establish public WSS, a reachable HTTPS origin, production Firebase owner identity, production Redis behavior under replica churn, a real provider feed, or Android lifecycle acceptance.

## 1. Five parallel review lanes

### Lane 01 — Scope, definitions, dependencies

Fresh PR metadata at review time:

- PR #20: OPEN, DRAFT, not merged.
- Head branch: `work/batch182-websocket-server-master-switch`.
- Exact head at review: `2d61b3579c134c599ea67bb47cbd22fa199cf3ec`.
- Base branch: `work/batch134-websocket-evidence-reconciliation`.
- Base SHA: `a4f108a192ed01784fb6716c66f8889639ce70ba`.
- PR description explicitly says PR #20 must not merge before PR #18 is integrated.
- PR metadata reports `mergeable: false`.

Definitions kept separate:

1. WebSocket Server Master: global admission and provider lifecycle desired state.
2. Seconds timeframe switch/allowlist: separate permission for quota-sensitive second-based data.
3. Cloudflare Workers plan: account subscription tier (Free or Paid).
4. Worker `usage_model`: execution billing/configuration metadata, not an account-plan field.
5. Production WSS acceptance: live public TLS/WebSocket/provider/auth/lifecycle evidence, not source-code or CI evidence.

Dependency chain:
`owner identity + backend configuration -> shared Redis switch -> ticket/handshake gate -> ingress HTTPS origin -> provider lifecycle -> real WSS session -> reconnect/replay/ACK -> Android lifecycle -> Gate 10`.

### Lane 02 — Research, architecture, cost and operational options

Three architectural options were compared:

| Option | Pros | Cons | Risk (1–25) | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Existing FastAPI backend + Cloudflare JS ingress | Preserves existing auth, Redis, replay/ACK and provider behavior; minimal migration | Requires a publicly reachable HTTPS origin and separate hosting with proven free capacity | 9 | Medium | Existing backend can be hosted at no cost with verified TLS and stable Redis |
| B. Move the whole backend to Python Workers | Fewer externally hosted components; Cloudflare-native ingress | Exact Firebase Admin, redis-py, SQLite durability, threading, provider SDK and long-lived lifecycle parity are not established | 20 | Very high | Only after dependency-by-dependency runtime and persistence proofs |
| C. Keep ingress and isolated ASGI proof only, defer production connection | No new cost or deployment exposure; preserves a safe test fixture | Does not deliver public production WSS yet | 6 | Low | Current best option until A's origin and zero-cost prerequisites are proven |

**Selected strategy: A as target architecture, C as the current safe operating mode.** Do not select B as a shortcut. The isolated Python Worker proof remains an experiment and is not a replacement production backend.

Cost/quota envelope:

- Cloudflare Workers Free published request allowance referenced by Batch 236: 100,000 requests/day.
- Uniform arithmetic: 100,000 / 86,400 = 1.1574 requests/second average.
- With 50% planning reserve: 50,000/day = 0.5787 requests/second average.
- This is an average planning envelope, not a concurrency guarantee. It excludes other account Workers and does not prove WebSocket message accounting.
- The 10-second replica switch polling cadence corresponds to 8,640 shared-state reads/day/backend process; for N backend processes, 8,640 × N reads/day before other Redis operations.
- No Workers Paid, paid add-on, Databento subscription, Vercel deployment, or other paid fallback is permitted.

Cloudflare account evidence correction carried forward from Batch 236 errata:

- Dashboard screenshot: Workers Free; no payment method shown.
- API: `default_usage_model=standard`; two listed Workers also return `usage_model=standard`.
- These usage-model fields are not account-plan or invoice fields and must not independently be interpreted as proof of Paid.
- Billing/subscription API reads returned 403 for missing Billing Read scope. Therefore invoice/ledger status remains unverified; no evidence of an actual charge was observed in the inspected responses.
- No Cloudflare writes were issued.

### Lane 03 — Causality and premortem

| Top risk | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Origin cannot serve WSS | Missing/invalid HTTPS origin, DNS/TLS mismatch, or wrong upstream | Ingress 503/502, health contract mismatch, failed TLS handshake | All public WSS and owner control | Validate exact origin syntax, DNS, TLS and backend health before any ingress deployment | Keep ingress undeployed and master OFF |
| Owner control cannot operate in production | `WEBSOCKET_SERVER_OWNER_UID` or Firebase project/token configuration absent or mismatched | 503 missing owner config, 401 identity failure, 403 owner mismatch | Owner cannot safely control global switch | Exact Firebase project/UID verification and live auth test in a non-production-safe environment | Keep Server Master OFF; do not embed credentials in APK |
| Shared state is unavailable or inconsistent | Redis TLS/auth/network/lease configuration or stale state | Startup refusal, fail-closed switch, revision disagreement | Admission and provider lifecycle | Exact production Redis contract and multi-process tests | Fail closed; no process-local production fallback |
| Provider OFF is mistaken for immediate upstream stop | SDK stop is asynchronous and replica polling is eventual | `source_stop_unconfirmed`, degraded state, active source handle | Unwanted upstream session or duplicate start risk | Preserve source handle until confirmed stop; block restart; measure actual stop latency | Keep desired state OFF and retry stop reconciliation |
| Free quota/cost assumptions are wrong | Shared account quota, uncounted Worker usage, hosting or provider costs | Usage approaches reserve; provider or host requests payment | ZERO COST commitment | Per-product inventory, conservative budget, no automatic upgrade, no paid credentials | Disable optional traffic and keep system OFF |

Second-order consequence: a false GREEN on origin, billing, or provider readiness could trigger an irreversible deployment or cost exposure. The control decision is therefore evidence-gated; deadline pressure does not waive the checks.

### Lane 04 — Adversarial review and gap correction

Red-team challenges applied to the current evidence:

- CI passing on an earlier SHA is not current-head proof and never proves public WSS.
- A local workerd WebSocket echo fixture is not the production FastAPI application, upstream provider, or Android app.
- `usage_model=standard` is not a Workers Paid subscription record.
- A Dashboard screenshot is time-bounded visual evidence, not a live billing ledger.
- A syntactically acceptable origin is not DNS, TLS, reachability, route, or identity acceptance.
- The 10-second watchdog is a polling cadence, not a hard upper bound on stop convergence.
- A desired OFF state is not proof all replicas and upstream SDKs have stopped.
- The PR head is not mergeable and PR #18 remains an explicit dependency.
- The PR's source-level tests and historical CI do not exercise a live Firebase owner account or production Redis cluster.
- The branch is explicitly configured to suppress Vercel deployments; no deployment should be used as an ad hoc test.

Corrections: authoritative status file reconciled; Batch 236 billing interpretation errata remains in force; no green status is promoted from source inspection to live-production acceptance.

### Lane 05 — Ordered execution blueprint and proof criteria

| Order | Work item | Definition of done | Concrete proof |
|---:|---|---|---|
| 1 | Resolve PR #18 dependency and branch mergeability | Base dependency integrated through the project's approved sequence; no unrelated green work repeated | PR metadata and exact merge-base/head review |
| 2 | Origin acceptance without deployment | Exact HTTPS origin passes strict syntax, DNS, TLS, health and route checks | Reproducible read-only network evidence and response assertions |
| 3 | Firebase owner-control acceptance | Correct project, verified ID token, exact owner UID, 401/403/503 behavior | Auth integration tests against the intended non-production identity |
| 4 | Redis/shared switch acceptance | Shared state persists across restart; multi-process ON/OFF and store outage remain fail-closed | Multi-process integration tests, revision/state assertions |
| 5 | Provider lifecycle closeout | ON creates one source session; OFF closes clients and confirms upstream stop; no restart before confirmation | Deterministic lifecycle tests plus provider sandbox/fixture evidence |
| 6 | WSS protocol acceptance | Public TLS WebSocket handshake, auth, subscription, ACK/replay, disconnect and reconnect all pass | End-to-end test against the exact production candidate |
| 7 | Android lifecycle acceptance | Background/foreground, network loss, token expiry, reconnect and resource release pass | Instrumented Android tests on supported device/runtime |
| 8 | ZERO COST and Gate 10 | Every product, quota, billing path, fallback and release condition has evidence | Per-product billing/usage review plus all 10 Gate 10 checks |
| 9 | Stage 2–6 | Only after Stage 1 100% and Gate 10 pass | Stage-specific acceptance evidence; APK release only in Stage 6 |

### Five-mode comparison and selected path

Risk scores are ordinal engineering judgments (1 = low, 25 = extreme), not measured probabilities. Option C is selected for present operation because it has the lowest cost and deployment exposure while preserving Option A as the intended production design. Switching from C to A is permitted only when origin, auth, Redis, provider and cost proofs are complete. Option B is not selected without exact runtime parity evidence.

## 2. Current verified status

- GREEN: PR metadata and current head identified; Batch 236 billing interpretation errata committed; `PROJECT_STATUS.md` checkpoint reconciliation committed.
- GREEN (source/test scope only, carried from prior evidence): distinct Server Master and seconds timeframe controls; production shared-state requirement and OFF default; fail-closed behavior; provider transition serialization; ingress allowlist source checks; local isolated Python Worker ASGI handshake contract.
- YELLOW / NOT ACCEPTED: exact production origin reachability; production Firebase owner identity; Redis production TLS/auth and multi-replica convergence; real provider feed and stop confirmation; public WSS; Android lifecycle; account-wide invoice/usage ledger verification.
- PR #20 remains OPEN/DRAFT and `mergeable=false`; no merge.
- Stage 1 remains active. The last documented provisional score is 30/40 from the earlier checkpoint; this batch does not recalculate or promote it.
- Gate 10 remains locked at 0/10 accepted in the prior checkpoint.
- Stages 2–6 remain locked. Scanner Pair is deferred; no indicator implementation is included.
- Target 24 December 2026: 17 calendar days remain from 7 December 2026.

## 3. Execution boundaries

No Cloudflare writes, no usage-model changes, no Workers Paid activation, no billing changes, no Vercel deployment, no provider activation, no Databento subscription, no PR merge, and no APK release. This batch is documentation/status reconciliation and source-evidence review only.

## 4. Validation record

- PR metadata and current head were read directly from GitHub.
- Current PR patch was reviewed; no new code patch was applied in this batch.
- Existing CI runs were queried for the exact documentation commit; no pull_request workflow run was returned. This is expected because the change is documentation-only and the workflow ignores `docs/**` and Markdown files.
- No claim of fresh CI, local runtime test, public WSS test, or production acceptance is made.
