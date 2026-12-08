# Batch 200 — Authoritative WebSocket Branch Reconciliation and DO Quota Gate

Date: 6 December 2026
Authoritative branch: `work/batch134-websocket-evidence-reconciliation`
Authoritative branch HEAD at audit: `f3e91c0e03c72fa8be409f92aaff4992b19473e4`
Feature branch reviewed: `work/batch182-websocket-server-master-switch`
Scope: Stage 1 WebSocket only. No source runtime modification, deployment, Cloudflare resource creation, paid-plan activation, billing inspection, Scanner/indicator work, or APK release.

## Executive result

The Batch 182–199 implementation and audit work is real repository work, but it is on a non-authoritative feature branch. It must not be described as integrated into PR #18 or Stage 1. A direct branch comparison shows the feature branch is **diverged: 138 commits ahead and 12 commits behind** the authoritative branch. A whole-branch merge/cherry-pick is not a safe reconciliation strategy.

The latest feature-branch Batch 199 report identifies a concrete Cloudflare SQLite quota pressure point: the synthetic Durable Object reschedules its alarm from the socket lease-maintenance path on ping, ACK and subscription activity. Cloudflare counts each `setAlarm()` and delete as a SQLite row write. The authoritative branch's current `cloudflare/proof/worker.mjs` independently confirms the same scheduler and call pattern. This report records the cross-branch reconciliation; it does not duplicate or claim completion of the Batch 199 implementation work.

## 1. Exact branch/source evidence

| Item | Evidence |
|---|---|
| Authoritative branch | `work/batch134-websocket-evidence-reconciliation` |
| Authoritative HEAD | `f3e91c0e03c72fa8be409f92aaff4992b19473e4` |
| Authoritative DO source blob | `43dbff1a66d297ff4b0e68d6fa4a5bc61b9d663b` |
| Authoritative DO runtime-test blob | `54b113e79c3420a3443c6f6fc84c622db86d9e29` |
| Feature branch | `work/batch182-websocket-server-master-switch` |
| Feature vs authoritative | Diverged; 138 ahead / 12 behind |
| Feature-branch latest quota audit | `docs/WORK_CYCLE_2026-12-06_BATCH199_DO_ALARM_QUOTA_AND_HIBERNATION_AUDIT.md` |

The source audit counted **9** explicit calls to `await this.scheduleUnauthenticatedSocketAlarm()` in the authoritative Worker source. The scheduler computes the earliest unauthenticated-socket or consumer-lease deadline and invokes `storage.setAlarm()` when a deadline exists, otherwise `storage.deleteAlarm()`. The scheduler also scans attached sockets and can release/close expired leases.

## 2. What is already proven and must not be repeated

- Durable Object protocol, durable event log/replay, consumer receipts/fencing, and forced-eviction restoration have existing local runtime coverage on the feature branch. Keep these tests; do not recreate a second DO proof.
- Server Master owner lifecycle, Redis-backed shared state, local socket drain, cross-process polling, and provider start/stop race coverage exist on the feature branch with CI evidence recorded in Batches 194–195.
- Second-timeframe policy is separate from Server Master and defaults OFF with an empty allowlist in the backend configuration. It is not the same switch.
- The production-ingress Worker is a proxy contract, not a live public WSS origin. Its source and local tests do not prove a reachable public endpoint.
- Batch 199 already documents alarm-write scaling, forced-vs-natural hibernation distinction, and the four-state Server Master/Seconds matrix. This batch does not claim those tests or measurements have been run on the authoritative branch.

## 3. Source-level quota model retained from Batch 199

Cloudflare's published Workers Free Durable Objects limits documented in Batch 199 include 100,000 SQLite rows written/day/account and 13,000 GB-s/day. Each `setAlarm()` and delete counts as a row write. These are account-wide allowances, not a separate allowance per Durable Object.

For a planning-only model, if one lease-renewing message causes one alarm write:
- 10-second interval: 86,400 / 10 = 8,640 messages/client/day.
- 12 clients: 12 × 8,640 = 103,680 potential alarm writes/day, before ACKs, subscriptions, cleanup or other account workloads.
- This is an upper-bound source-path estimate, not measured usage or proof that every ping in a production configuration will execute this exact path.

No deployment is authorized to measure account usage. The next proof must instrument the local runtime and assert exact alarm write counts.

## 4. Architecture and security decisions

1. Do not merge the 138-commit divergent feature branch wholesale.
2. Port only reviewed, dependency-complete changes into the authoritative branch, preserving its current source and PR governance.
3. Keep Server Master and Seconds as separate state machines:
   - Server Master OFF blocks new tickets/sockets, drains active sockets and stops provider demand.
   - Seconds OFF rejects only second-resolution subscriptions; it must not stop non-second streams or toggle Server Master.
   - Server Master OFF dominates every Seconds state.
4. Do not remove or weaken lease expiry/fencing until stale sockets are proven unable to receive frames, ACK, retain compaction rights or block a replacement consumer.
5. Do not claim natural hibernation from forced-eviction tests.
6. Keep the Worker + SQLite DO as a local proof only. No account resource, public route or deployment is created in this batch.

## 5. Next implementation gate — alarm write reduction

The next code change must be an isolated patch against the authoritative branch, not a feature-branch merge.

Definition of done:
- Count `setAlarm` and `deleteAlarm` calls by reason in deterministic local tests without logging secrets or user identifiers.
- Demonstrate that ping/ACK/subscription renewal does not cause an unnecessary alarm rewrite when the existing scheduled deadline is still correct.
- Preserve unauthenticated-socket timeout and consumer-lease expiry semantics.
- Prove expired/replaced/fenced consumers cannot receive events or commit ACKs.
- Prove a stale lease cannot block a replacement owner.
- Test 1, 4, 8, 12, 32 and 64 synthetic clients with bounded messages; assert row-write counts remain within an explicit account-wide budget with headroom.
- Run the exact-head local workerd and Durable Object suites, then inspect each CI job's purpose and output. CI success is necessary but not sufficient for production acceptance.

Do not change the timer/alarm policy based on quota arithmetic alone. The alarm reduction patch must retain a bounded cleanup mechanism and pass the stale-lease red-team matrix before acceptance.

## 6. Production boundary and status

| Workstream | Status | Evidence boundary |
|---|---|---|
| Cross-branch source reconciliation | 🟢 | Exact branch comparison and direct source inspection completed |
| Existing synthetic DO protocol/replay proof | 🟢 | Local runtime tests on the feature branch; synthetic-only |
| Alarm write reduction | 🟡 | Concrete source-level hotspot; implementation/measurement pending |
| Natural idle hibernation | 🟡 | Forced eviction is not natural hibernation evidence |
| Server Master | 🟡 | Implementation exists on non-authoritative branch; not integrated into PR #18 |
| Seconds owner-facing runtime switch | 🟡 | Backend config gate exists; separate runtime UI/API control remains unproven |
| Production origin/Tunnel | 🟡 | No qualifying public origin/Tunnel evidence |
| Real provider + production WSS + Android E2E | 🟡 | Not accepted |
| Account-wide permanent zero-cost certification | 🟡 | Not verified; no billing mutation or deployment permitted |
| Stage 1 / Gate 10 | 🟡 / LOCKED | Stage 1 remains 30/40 provisional; Gate 10 remains 0/10 |

No stage acceptance points are awarded by this reconciliation. The 24 December 2026 target remains a planning target; 18 calendar days remain by date difference as of 6 December 2026.

## 7. Zero-cost guardrails

- No Workers Paid.
- No paid services, paid providers, trials that convert to paid, or auto-upgrades.
- No Cloudflare resource creation, route creation or deployment.
- No Vercel deployment.
- No billing inspection or mutation in this batch.
- No indicator development or Scanner Pair implementation.
- No final APK release before Stage 6.
- No claim of public production WSS or live market data from synthetic fixtures.
