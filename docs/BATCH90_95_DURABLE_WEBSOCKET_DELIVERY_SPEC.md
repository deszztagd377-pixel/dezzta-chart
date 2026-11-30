# Batches 90–95 — Durable WebSocket Delivery and Zero-Origin Acceptance Design

**Date:** 25 November 2026  
**Branch:** `phase-2/market-data-foundation`  
**Architecture:** Cloudflare Native / Zero-Origin  
**Status:** Owner-approved architecture; implementation specification only. No production acceptance is claimed.

## 1. Purpose and sequencing

This is one coordinated design package for the interdependent WebSocket work, not six disconnected mini-projects. It consolidates schema, API, event persistence, replay, acknowledgement, provider gate and E2E acceptance so the same invariants are applied end-to-end.

Implementation dependency chain:

`Batch 89 runtime gate → Batch 90 schema → Batch 91 API contract → Batch 92 event commit/replay → Batch 93 ACK/receipt/recovery → Batch 94 provider gate → Batch 95 public WSS/device E2E`.

Parallel work is permitted only for independent contract/test preparation. Runtime implementation must not skip its predecessor's acceptance gate.

## 2. Source audit baseline

The inspected synthetic proof currently:
- stores only `sequence:<series>` as the event cursor;
- accepts only the next sequence in a storage transaction;
- constructs the synthetic event after cursor acceptance;
- fans out to sockets after cursor acceptance;
- has no persisted event payload/digest replay source;
- accepts authenticated `ping` and rejects other authenticated messages;
- has no ACK, RESUME, or durable consumer receipt ledger;
- restores serialized socket attachments, which is not equivalent to replay/cursor durability.

The proof remains isolated, synthetic-only, localhost-origin restricted, with Worker deployment/preview disabled. These constraints must remain unchanged until a separately approved production acceptance decision.

## 3. Batch 90 — logical SQLite data model

The following is a logical schema contract. It deliberately does not prescribe an unverified Cloudflare SQL API call or migration syntax; concrete DDL must be validated in the pinned local runtime before implementation is accepted.

### 3.1 `series_state`

| Field | Logical type | Constraint / meaning |
|---|---|---|
| series_key | TEXT | Primary key; canonical validated series identity |
| generation_id | TEXT | Non-empty generation identifier |
| high_water | INTEGER | Last committed sequence; non-negative safe integer |
| retention_floor | INTEGER | Lowest sequence still replayable |
| updated_at_ms | INTEGER | Server commit timestamp |

Invariant: `0 <= retention_floor <= high_water`. State generation changes only through an explicit resnapshot/reset protocol, never silently during replay.

### 3.2 `series_events`

| Field | Logical type | Constraint / meaning |
|---|---|---|
| series_key | TEXT | Part of composite primary key |
| generation_id | TEXT | Part of composite primary key |
| sequence | INTEGER | Part of composite primary key; contiguous within generation |
| event_digest | TEXT | Canonical digest of exact serialized event bytes |
| payload | TEXT/BLOB | Bounded canonical event payload |
| committed_at_ms | INTEGER | Commit timestamp |

Primary key: `(series_key, generation_id, sequence)`.

A duplicate sequence with the same digest is idempotent only if its stored payload identity matches. A duplicate sequence with a different digest is a hard conflict. A sequence gap is rejected without changing state. Retention deletion and retention-floor advancement must be atomic with the relevant state update.

### 3.3 `consumer_receipts`

| Field | Logical type | Constraint / meaning |
|---|---|---|
| series_key | TEXT | Part of primary key |
| consumer_id | TEXT | Authenticated stable consumer identity |
| generation_id | TEXT | Generation acknowledged |
| committed_sequence | INTEGER | Monotonic acknowledged cursor |
| event_digest | TEXT | Digest at acknowledged cursor |
| receipt_version | INTEGER | Strictly increasing receipt revision |
| updated_at_ms | INTEGER | Server commit timestamp |

Primary key: `(series_key, consumer_id)`.

Consumer identity must come from authenticated server-side identity, not a client-supplied display label or synthetic fixed subject. Receipt state is durable and queryable after DO eviction.

### 3.4 Migration constraints

- Migration must be additive and versioned; never drop or rewrite existing ticket/sequence state without a tested compatibility plan.
- Existing `v1` migration and existing synthetic proof behavior must remain reproducible.
- Schema migration, initial series state, event commit, receipt commit and rollback behavior must be exercised in the actual local DO SQLite runtime.
- No production migration or Cloudflare resource creation is authorized by this document.

## 4. Batch 92 — atomic event commit and replay

### 4.1 Atomic commit algorithm

For each candidate event:
1. Validate canonical series, generation, bounded sequence and payload size before storage mutation.
2. Canonicalize the exact event envelope and compute its digest server-side.
3. Enter one database transaction.
4. Read series generation and high-water.
5. If the sequence equals high-water + 1, insert payload/digest and advance high-water in the same transaction.
6. If the sequence already exists with the same digest and payload identity, return idempotent duplicate without re-advancing state.
7. If the sequence exists with another digest, reject conflict.
8. If sequence is greater than high-water + 1, reject gap.
9. Commit; only after successful commit may socket fan-out begin.

If any statement fails, neither the event row nor high-water may become visible. Fan-out is never the source of truth.

### 4.2 Bounded replay contract

Request identity includes series, generation and an exclusive cursor. The server:
- rejects malformed/unsafe cursors;
- returns only contiguous rows after the cursor;
- applies a hard page-size and payload-byte ceiling;
- returns the next cursor and current high-water;
- returns explicit `resnapshot_required` when cursor is below retention floor or generation mismatches;
- never silently skips a missing sequence;
- never returns rows from another series or generation.

Replay page invariant: if page begins at cursor `c`, the first sequence is `c+1`; each following sequence increments by one; page end is no greater than committed high-water.

## 5. Batch 93 — ACK, durable receipt, RESUME

### 5.1 ACK validation

ACK must bind all of:
- authenticated consumer identity;
- canonical series;
- current generation;
- committed sequence;
- exact digest stored for that sequence;
- sequence not above high-water;
- receipt version expected by the transactional update.

Reject stale generation, unknown sequence, wrong digest, future cursor, malformed cursor, unauthenticated identity and receipt regression.

### 5.2 Receipt idempotency and concurrency

- Repeating the exact same ACK is idempotent and does not create a second logical advancement.
- A lower sequence is rejected as regression.
- Same sequence with a different digest is rejected.
- Competing ACK updates serialize through the same durable transaction/conditional write.
- Receipt version advances only when accepted state advances; version overflow is rejected.
- A receipt read after DO eviction must return the committed durable state.

### 5.3 RESUME state machine

1. Authenticate consumer and bind it to the requested series.
2. Compare requested generation and cursor with durable series state.
3. If generation differs or cursor is below retention floor, return `resnapshot_required` with current generation/high-water and no partial replay.
4. Otherwise return a bounded contiguous replay page.
5. Client applies events in sequence order and persists its local cursor only after successful application.
6. Client sends ACK for the highest fully applied event and its exact digest.
7. On disconnect, reconnect resumes from the last durable local cursor; duplicate replay is handled idempotently.

### 5.4 Hibernation and eviction

Socket attachments may contain only the minimum validated routing/session hints. Durable identity, generation, replay cursor and receipt truth must be recoverable from durable storage. Attachment restoration alone does not prove authorization continuity or replay continuity.

## 6. Batch 91 — provider-neutral API contract

Define provider-independent envelopes before provider-specific ingress:
- `series.identity`: canonical series key and generation;
- `snapshot`: generation, high-water, retention floor, canonical bars and provenance;
- `event`: series, generation, sequence, event time, bounded payload, digest;
- `replay.request/response`: cursor, page bound, next cursor, high-water, resnapshot reason;
- `ack.request/response`: consumer, series, generation, sequence, digest, receipt version;
- `error`: stable machine-readable code, retryability and correlation identifier.

Synthetic proof provenance must remain explicit and must never be presented as live market data. Provider adapters may not bypass canonical validation, digesting, event persistence, replay, or receipt rules.

## 7. Batch 94 — zero-cost provider gate

No provider is selected by assumption. Before integration, evidence must establish:
- lawful use and redistribution rights for the intended use;
- documented API/WebSocket protocol and authentication;
- actual free-tier limits, expiry and attribution obligations;
- compatibility with the Worker runtime and resource limits;
- no required card, paid upgrade, trial conversion or recurring subscription;
- acceptable rate limits and reconnect behavior;
- provenance and timestamp semantics.

If any criterion fails or is unclear, provider integration remains blocked. Do not substitute scraped feeds or mislabel synthetic fixtures.

## 8. Batch 95 — public WSS and device acceptance

Public WSS is not enabled until all prior gates pass. Required E2E:
- TLS and origin policy;
- authenticated browser handshake and unauthorized rejection;
- Android connection and reconnect;
- process death and network handover;
- no lost committed event across crash/reconnect;
- bounded replay and retention-floor resnapshot;
- generation mismatch handling;
- ACK/receipt persistence after DO eviction;
- duplicate delivery idempotency and strict sequence order;
- quota, payload and connection limits;
- backup/restore and operational recovery evidence.

Gate 25 and Gate 36 remain open until their full acceptance evidence is attached to the tested commit.

## 9. Combined acceptance matrix

| ID | Acceptance condition | Batch | Status |
|---:|---|---:|---|
| D01 | Existing v1 migration remains compatible; new schema initializes | 90 | 🟥 OPEN |
| D02 | Event payload, digest and high-water commit atomically | 92 | 🟥 OPEN |
| D03 | Identical duplicate is idempotent; conflicting digest rejected | 92 | 🟥 OPEN |
| D04 | Sequence gap and transaction failure do not advance state | 92 | 🟥 OPEN |
| D05 | Fan-out occurs only after durable commit | 92 | 🟥 OPEN |
| D06 | Replay is contiguous, bounded and generation-aware | 92 | 🟥 OPEN |
| D07 | Retention-floor cursor returns explicit resnapshot | 92/93 | 🟥 OPEN |
| D08 | ACK binds authenticated identity, series, generation, sequence and digest | 93 | 🟥 OPEN |
| D09 | Receipt is durable, monotonic, idempotent and race-safe | 93 | 🟥 OPEN |
| D10 | RESUME/reconnect survives hibernation and DO eviction | 93 | 🟥 OPEN |
| D11 | Provider passes legal, free-tier and runtime compatibility gates | 94 | 🟥 OPEN |
| D12 | Public WSS/browser/Android/restore E2E passes | 95 | 🟥 OPEN |

No item is marked complete by design documentation alone.

## 10. Required failure-injection tests

- Force failure between event insert and state update: transaction must roll back both.
- Force failure after durable commit but before fan-out: replay must recover the event.
- Submit same sequence/same digest twice: one logical event.
- Submit same sequence/different digest: conflict and no state mutation.
- Submit gap, negative, unsafe or oversized sequence: reject without mutation.
- Replay at exact retention floor, below floor, at high-water and beyond high-water.
- Race two ACKs for same receipt version with same and conflicting cursors.
- Recreate DO after eviction and query event log and receipt.
- Reconnect after client process death and network handover.
- Verify all failure responses are bounded and do not leak identity or payload secrets.

## 11. Execution discipline and zero-cost boundary

- Batch 89 must provide actual local runner evidence before runtime changes.
- Use the repository lockfile and pinned test dependencies; capture Node/npm versions and exact commit SHA.
- Run independent read-only audits and test design in parallel; serialize writes to shared files and storage migrations.
- Never commit unexecuted runtime code as tested.
- Never touch `main`, deploy, create Cloudflare resources, provision paid runners or use paid data.
- A missing, skipped, timed-out or logless test is OPEN, not PASS.
- CI status must be verified from the exact commit; empty status is UNKNOWN.
- Indicator calculations and UI are outside this backend work package and receive zero implementation credit.

## 12. Current state

This document consolidates the next dependent batches into one implementation contract. It is **design evidence only**:
- Batch 89: 🟨 execution gate documented; runtime evidence pending.
- Batch 90–93: 🟦 detailed implementation contract; runtime implementation not accepted.
- Batch 94–95: 🟥 external/provider and public E2E gates remain blocked.
- Gate 25 and Gate 36: 🟥 OPEN.
- No runtime source, deployment, Cloudflare resource or `main` branch is changed by this design.


## 13. Source audit reconciliation — 25 November 2026

See [BATCH89_93_SOURCE_AUDIT_2026-11-25.md](BATCH89_93_SOURCE_AUDIT_2026-11-25.md) for exact blob SHAs, package metadata, test declaration inventory and source-level blockers.

The latest inspected Worker confirms the event sequence transaction currently writes only `sequence:<series>`; the synthetic event payload is constructed after cursor acceptance. Therefore Batch 92 remains a real durability blocker: payload+digest+high-water are not atomically persisted, and a committed cursor has no durable replay payload in the inspected source. Current authenticated WebSocket messages support ping/pong only; ACK, durable receipts and RESUME are absent, so Batch 93 remains blocked. Existing eviction tests restore socket attachments and ping/pong, not durable event replay or receipt recovery.

Static declaration inventory: 31 Node proof tests + 11 Durable Object Vitest tests + 1 Miniflare test = 43 proof test declarations, **not executed**. Package lock root declarations match package.json; this does not constitute npm install or test evidence. No runtime implementation was changed in this audit cycle.

## 14. Superseding source reconciliation — 30 November 2026

This section supersedes the **source-state assertions** in Sections 2, 12 and 13 above. Those sections are retained as historical audit records dated 25 November; they must not be read as the current source state.

### 14.1 Current synthetic Worker implementation observed

Read-only inspection at branch `work/batch134-websocket-evidence-reconciliation` found that the current Worker source now contains implementation for several previously design-only Batch 90–93 capabilities:

- Versioned SQLite schema migrations through schema version 5, including `series_state`, `series_events`, `consumer_receipts`, immutable canonical `series_identity`, and required-consumer lease fields.
- Canonical event persistence in a synchronous SQLite transaction: validates series identity, generation, sequence, digest and payload bound; stores event payload/digest and advances high-water in the same transaction; identical stored events are idempotent; conflicting sequence/digest and gaps are rejected.
- Bounded durable replay: maximum 100 events/page, 65,536-byte response ceiling, contiguous-sequence checks, generation checks, retention-floor checks and explicit resnapshot reasons.
- Consumer lease acquisition, renewal and release with owner-token and fencing-token checks.
- Durable consumer receipt/ACK logic and compaction rules that require active required-consumer receipts to reach the proposed retention floor.
- Durable Object hibernation handling, socket attachment validation, alarm-based unauthenticated-socket cleanup and lease-expiry cleanup.

Observed source files:
- `cloudflare/proof/worker.mjs`
- `cloudflare/proof/worker.durable-object.runtime.mjs`

The Durable Object runtime test file contains explicit tests for schema migration, consumer lease fencing, ACK receipt persistence across reconnect, replay and retention behavior. This is source/test inventory, not a claim that the latest runtime-parity commit has passed execution.

### 14.2 Backend and client implementation observed

Read-only inspection also confirms that the FastAPI backend has:
- Redis-backed one-time WebSocket tickets with 90-second TTL and exact-Origin/series binding;
- Firebase identity verification and entitlement revalidation in the authenticated WebSocket lifecycle;
- durable outbox replay, snapshot/live-queue handoff, ACK receipt persistence and Redis lease fencing;
- token renewal and periodic identity/entitlement rechecks.

Relevant source files include `backend/app/main.py`, `backend/app/shared_guard.py`, `backend/app/websocket_tickets.py`, and `backend/app/ohlcv_ticket_identity.py`.

These are repository implementation facts only. They do not establish owner-project Firebase E2E, owner-host Redis acceptance, public Cloudflare WSS, Android lifecycle, or production provider acceptance.

### 14.3 Current validation boundary

- PR #13 contains the synthetic Worker/DO, backend ACK, receipt, replay and client work. Historical exact-SHA CI evidence is recorded in that PR's history.
- PR #15 adds canonical OHLCV ticket binding and remains open/unmerged.
- PR #16 changes the Miniflare package pin to `5.20261123.1-beta` and aligns its compatibility date to `2026-11-23`. Its exact commit is `8c53956ce8813bb29c079f5da0de39575282a415`.
- At this audit, the GitHub workflow-run lookup for that exact PR #16 SHA returned no pull-request workflow runs. Its combined status contains only Vercel preview statuses; those are not the required CI suite. Therefore the Miniflare 5 runtime-parity change remains **NOT VALIDATED** until Automated Tests, CodeQL, OCI ARM64 and Secret Audit are run and reach terminal success on the exact SHA.
- The local container cannot reach GitHub to execute the repository test suite independently. Do not describe a static source inspection as a runtime test.

### 14.4 Current production acceptance remains separate

The synthetic Worker is not connected to production FastAPI, Firebase, a live market-data provider, or the application UI. The connected Cloudflare account inventory previously showed no DNS zone and no named Tunnel; the deployed runner-relay Worker is not the market-data ingress.

Consequently, these owner-environment conditions remain open:
1. Public HTTPS/WSS ingress, origin TLS and routing through an owner-controlled Cloudflare Tunnel.
2. Real Firebase signed-token, revocation and entitlement E2E.
3. Owner-host Redis TLS/ACL, persistence, restart and outage recovery.
4. Controlled production ACK activation after target-host receipt/lease/reconnect acceptance.
5. Browser and physical Android WebView lifecycle, process recreation and network handover.
6. Independent encrypted backup, restore, integrity and recovery-point/time evidence.
7. Load/soak, quotas, bounded resource use, alert delivery and incident/rollback drill.
8. A lawful provider that satisfies the zero-cost, usage-rights and technical compatibility gate.

No production gate is closed by this source reconciliation. Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false`; do not deploy, create Cloudflare resources, or introduce paid services as part of this audit.

### 14.5 Stage control

Stage 1 remains **30/40 provisional** at the recorded checkpoint; Gate 10 remains closed at 0/10; Stage 2–6 remain unauthorized until the project's prescribed sequence is met. This addendum changes no acceptance score. APK packaging, signing, physical-device QA and distribution belong to Stage 6 and are not counted as WebSocket Stage 1 evidence.

### 14.6 Zero-cost quota model — mandatory design constraint

Cloudflare's official Durable Objects pricing page (updated 13 November 2026) lists Workers Free allowances of 100,000 Durable Object requests/day, 13,000 GB-s/day, 5 million SQL rows read/day, 100,000 SQL rows written/day and 5 GB total SQLite storage. On Free, exceeding a daily limit causes further operations of that type to stop until the daily reset; this is not a guarantee of unlimited free production capacity. See https://developers.cloudflare.com/durable-objects/platform/pricing/ and https://developers.cloudflare.com/durable-objects/platform/limits/.

The repository's current synthetic DO protocol model uses a 10-second ACK interval and 20-second text heartbeat. If each ACK writes one receipt row and one lease row, and each heartbeat renews one lease row:

- ACKs/day: 86,400 / 10 = 8,640.
- ACK-related row writes/day: 8,640 × 2 = 17,280.
- Heartbeats/day: 86,400 / 20 = 4,320.
- Heartbeat lease writes/day: 4,320.
- Total: **21,600 SQL row writes/day per continuously active consumer-series**.
- Simplified ceiling: 100,000 / 21,600 = **4.62 continuously active consumer-series**, before event inserts, ticket/schema operations, alarms, compaction deletes, other account workloads and any additional consumers.

This is an arithmetic upper-bound model derived from the current client/DO intervals and Cloudflare's published Free allowance, not a measured production capacity result. It demonstrates that the current per-consumer ACK/heartbeat persistence pattern cannot be assumed to scale while remaining within Free quotas. Do not claim that a particular number of users is guaranteed free.

**Engineering decision:** keep the synthetic DO as protocol proof until the write-amplification profile is measured and optimized. Evaluate ACK batching, lease heartbeat cadence, and separating transient socket liveness from durable receipt writes. Preserve durable ACK semantics; do not simply remove receipts or weaken recovery guarantees to reduce quota use. Production transport/storage selection must be based on a measured workload and an explicit zero-incremental-cost owner topology. Do not enable paid overages, paid plan, or production DO traffic to test this hypothesis.


## 15. Terminal CI evidence and consolidated engineering status — 30 November 2026

This section records the terminal GitHub Actions evidence available after the Miniflare v5 harness migration. It supersedes the earlier "NOT VALIDATED" statement in Section 14.3 **for the exact CI scope and SHA stated below only**. It does not supersede the owner-environment acceptance requirements in Section 14.4.

### 15.1 Exact successful run

- Repository: `deszztagd377-pixel/dezzta-chart`.
- Pull request: [PR #18](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18), open and unmerged.
- Branch: `work/batch134-websocket-evidence-reconciliation`.
- Exact tested commit: `7a040ff90eb43f0f9bb6f4512d963bcb50eb5cac`.
- Workflow: `DEZZTA CHART - Automated Tests`.
- Run: [#46351807715](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46351807715).
- Event: push; run status: completed; conclusion: **success**.
- Job: `Test and Build`; all 43 listed steps completed successfully, with no skipped or failed step.

The run is attached to the exact PR #18 head SHA. Vercel's preview comment is a separate integration status and is not counted as a test.

### 15.2 Workstreams covered by that run

The following distinct work types were exercised in one CI run:

1. **WebSocket / Cloudflare runtime proof** — isolated synthetic Worker proof, pinned local workerd execution, Durable Object hibernation, alarms and per-series isolation.
2. **Frontend quality** — frontend unit tests, secret scan before bundling, bundle secret scan, and production frontend build.
3. **Backend and identity/storage guardrails** — backend test suite, isolated Redis TLS fixture enforcing CA and hostname checks, backend dependency audit, backend container build, and container smoke test using shared Redis guard plus persistent volume.
4. **Durability/performance evidence** — bounded synthetic SQLite outbox benchmark, same-host SQLite metrics collector benchmark, and synthetic WebSocket ACK benchmark report.
5. **Supply-chain and release engineering** — pinned Gitleaks verification and reachable Git-ref/history scan, frontend/backend dependency audits, container image scan and vulnerability report export, read-only Android host preflight, and immutable Android preview-release publisher tests.

The run's success establishes that these repository checks passed on the tested commit. It does **not** mean that benchmark throughput has been accepted as production capacity, that a real Firebase/Redis owner host has been tested, or that an APK has been built and verified on the user's physical Android device.

### 15.3 Miniflare v5 compatibility correction

The initial test attempt exposed that the old flat Miniflare constructor options were not accepted by the pinned v5 runtime. A subsequent adapter-only attempt exposed that the Worker module graph was incomplete. The accepted harness now imports Cloudflare's `convertV4MiniflareOptions` adapter and explicitly declares both `worker.mjs` and `market-data-contract.mjs` as ES modules, with the repository root and SQLite Durable Object binding configured. The successful run above executes the synthetic Worker through local workerd and the Durable Object runtime tests.

This correction is test-harness compatibility work. It is not a production Cloudflare deployment and does not convert synthetic proof into live provider acceptance.

### 15.4 Preview quota disclosure

The repository's Vercel Git integration automatically generated a READY preview for the `dezzta-chart` project and marked the `dezzta-chart-ws-poc` preview as canceled/ignored. No manual deployment or production deployment was initiated. Because Git-triggered previews may consume project build quota, avoid additional pushes solely to obtain a preview. Prefer GitHub Actions for verification; configure preview behavior only through an explicitly reviewed, quota-safe repository setting change.

### 15.5 WebSocket acceptance boundary after CI

**Repository CI: PASS on the exact SHA above. Production WebSocket acceptance: OPEN.**

Still not established by this CI run:
- a public owner-controlled HTTPS/WSS hostname and live Cloudflare ingress;
- Cloudflare Worker/DO integration with the real FastAPI backend and real market-data provider;
- Firebase signed-token, revocation and entitlement end-to-end tests against the owner's Firebase project;
- owner-host Redis TLS/ACL, persistence, restart and recovery;
- browser and physical Android WebView background/foreground, process recreation, reconnect and network handover;
- measured multi-client load/soak, account-wide quota headroom and production alert delivery;
- independent encrypted backup, restore, integrity verification, RPO/RTO and incident/rollback drill.

Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until the production receipt, reconnect, lease and recovery protocol has been accepted on the actual target topology. Do not route live traffic to the synthetic proof Worker.

### 15.6 Stage 1 / Gate 10 status — unchanged

The last accepted project checkpoint remains **Stage 1: 30/40 provisional**. The successful CI run adds repository test evidence; it does not award owner-host acceptance points. The ten outstanding Stage 1 criteria remain:

| Criterion | Required evidence | Current acceptance |
|---:|---|---|
| 8 | Owner-approved secret injection and host permission boundary | OPEN |
| 20 | Firebase sign-in, revocation, entitlement and device E2E | OPEN |
| 25 | Owner-host Redis TLS, ACL, persistence and recovery | OPEN |
| 30 | Database restore with integrity verification | OPEN |
| 31 | Encrypted off-host backup and key custody | OPEN |
| 34 | Persistent-volume and restart recovery on target host | OPEN |
| 35 | Backend HTTPS hosting on owner-controlled origin | OPEN |
| 36 | Public WSS plus browser and Android E2E | OPEN |
| 38 | Monitoring, retention, backup and alert delivery | OPEN |
| 39 | Incident, escalation and recovery drill | OPEN |

Gate 10 remains **0/10 and closed**. Stage 2–6 remain gated by the project's Stage 1 and Gate 10 acceptance sequence. No indicator implementation is authorized by this work.

### 15.7 Deadline arithmetic and delivery constraint

As of 30 November 2026, 24 December 2026 is 24 calendar days away. The deadline includes all six stages and a verified Android APK, not merely Stage 1. The remaining work is therefore on a compressed schedule and requires parallel workstreams where dependencies permit. Owner-controlled infrastructure, Firebase credentials, DNS, provider rights and physical-device acceptance are external prerequisites; repository CI cannot manufacture those approvals or credentials.

The user operates from one Android phone. Repository changes and Actions monitoring can be performed through the GitHub mobile web interface; final APK installation and device lifecycle testing must be performed on that Android device. No PC-only local-build assumption is allowed.

### 15.8 Zero-cost operating rule

- Use GitHub Actions and existing free allowances only while account usage and repository policy permit.
- Do not assume Cloudflare Free is unlimited; enforce the quota model in Section 14.6 and monitor aggregate account usage.
- Do not use Vercel previews as a substitute for tests or create repeated preview builds merely to check a commit.
- Do not add paid runners, paid hosting, paid data feeds, paid overages or paid observability.
- A zero-cost target is a constraint to validate against actual quotas and legal provider terms, not a guarantee that any requested traffic volume is free.
