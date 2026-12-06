# Batch 198 — Existing Durable Object Proof Audit and Production WSS Closure Plan

Date: 2026-12-06
Branch: work/batch182-websocket-server-master-switch
Scope: Stage 1 / WebSocket Production. This batch corrects the next-step assumption in Batch 197 after inspecting the repository. No indicator or Scanner implementation, no deployment, no Cloudflare resource creation, no paid-plan activation, no billing inspection.

## Executive result

The repository already contains a substantial local Cloudflare Durable Object proof. It is not correct to describe the next task as "create the first local DO proof". The existing proof consists of a SQLite-backed `SeriesCoordinatorDO`, Hibernation WebSocket API acceptance, serialized socket attachments, WebSocket message/close/error handlers, alarm-based lease expiry, single-use ticket consumption, per-series isolation, durable event replay and consumer fencing.

The test file `cloudflare/proof/worker.durable-object.runtime.mjs` contains 27 focused runtime tests. The exact code commit `dece38fb8686780bd65c00027cb04e634310854a` has successful workflow run `47539513143`; its Test and Build job completed all listed steps successfully, including local workerd WebSocket proof and Durable Object hibernation/alarms/isolation. This is repository/runtime evidence only. The proof Worker explicitly labels itself synthetic-only and is not connected to Firebase, a real market-data provider, the production FastAPI app, or the Android UI.

**Winning strategy:** preserve the existing Cloudflare-native Worker + SQLite Durable Object proof as the client-facing WSS edge candidate; do not rebuild it. Close the remaining production integration boundary by proving a real upstream market-data source and its lifecycle separately, then bind authenticated client sessions to that source under Server Master ON/OFF. Keep Seconds timeframe demand independently gated. Do not deploy until provider lifecycle, real identity, quotas, account plan and a real public endpoint are proven.

## 1. Lane 01 — Scope, definitions and dependencies

### What is already in the repository

- `cloudflare/proof/worker.mjs`: isolated synthetic-only Worker and `SeriesCoordinatorDO`.
- `cloudflare/proof/worker.durable-object.runtime.mjs`: Cloudflare Vitest runtime tests using the SQLite DO binding.
- `cloudflare/proof/worker.miniflare-test.mjs`: local workerd/Miniflare end-to-end proof.
- `cloudflare/production-ingress/worker.mjs`: separate ingress proxy contract for a public HTTPS origin.
- `cloudflare/wrangler.jsonc`: synthetic proof Worker configuration with SQLite-backed `SERIES_COORDINATOR` binding and migration.
- `vitest.cloudflare.config.mts`: isolated Cloudflare runtime test configuration.

### Existing DO behaviors observed in source/tests

- Uses `ctx.acceptWebSocket(server)`, not ordinary `socket.accept()`, for hibernatable inbound sockets.
- Stores connection identity with `serializeAttachment()`; restores and validates it with `deserializeAttachment()` after eviction/reconstruction.
- Uses `webSocketMessage`, `webSocketClose`, and `webSocketError` handlers.
- Uses alarms for unauthenticated connection expiry and authenticated consumer lease expiry.
- Enforces per-series connection caps, unauthenticated connection caps, bounded message size, single-use ticket consumption, ticket-to-series binding, duplicate-ticket race serialization, durable cursor/replay, canonical identity checks, consumer leases and fencing.
- Runtime tests explicitly cover DO eviction/reconstruction and message continuity, alarm expiry, ticket replay/races, per-series socket binding, ACK lease ownership and ordered event replay.

### Dependencies still not proven

1. A production market-data provider and a permitted, sustainable data-access method.
2. A persistent upstream provider connection or a justified alternative ingest design.
3. Real Firebase owner identity, token expiry/revocation and entitlement behavior in the target environment.
4. Production binding between owner-controlled Server Master state, provider lifecycle and WSS session admission/draining.
5. Public DNS/TLS/WSS endpoint and Android physical-device lifecycle/network-handover acceptance.
6. Actual account plan and product-wide free-quota headroom. Billing is deliberately not inspected in this batch.
7. Production observability, recovery, backup/restore, reconnect-storm control and soak/load evidence.

## 2. Lane 02 — Evidence and architecture options

### Official Cloudflare evidence reviewed

- Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
  - Free plan: 100,000 DO requests/day.
  - Free plan duration allowance: 13,000 GB-s/day.
  - Free SQLite: 5 million rows read/day, 100,000 rows written/day, 5 GB stored data/account.
  - A new WebSocket connection consumes a request; incoming WebSocket messages are metered at a 20:1 ratio for DO request billing; protocol pings and outgoing WebSocket messages are not charged as DO requests.
  - Duration is wall-clock time while the DO is active or idle in memory and unable to hibernate; allocation is billed as 128 MB regardless of actual memory use.
  - Exceeding a Free allowance causes further operations of that type to fail until the daily reset; it does not silently provide unlimited capacity.
- WebSocket Hibernation: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
  - Hibernation preserves inbound client sockets while the DO is evicted from memory.
  - Use serialized attachments to restore socket state.
  - The Hibernation API is the recommended server-side WebSocket pattern.
  - Outgoing provider WebSockets do not hibernate.
- DO lifecycle: https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/
  - Hibernation requires no timers, unfinished I/O, open outbound connections, standard WebSocket API sockets or active request/event.
  - Outbound sockets and pending operations prevent eviction; each operation can prevent eviction for up to 15 minutes, and the object continues accruing duration while non-hibernateable.
- Spending limits and alerts: https://developers.cloudflare.com/billing/manage/spend-management/
  - Workers and DO spending controls are separate product-wide policies.
  - A spending limit is not an absolute invoice cap: metering delay, in-flight work and enforcement delays can allow spend to exceed it.
  - Stored-data charges can continue while DOs are paused.
  - This project does not assume a spending limit guarantees zero billing.

### Quota arithmetic (planning bounds, not measured account usage)

- One continuously non-hibernateable DO allocated 128 MiB for 24 hours:
  `0.125 GB × 86,400 s = 10,800 GB-s/day`.
- Compared with the 13,000 GB-s/day Free DO allowance, that is `10,800 / 13,000 = 83.08%`; nominal remaining allowance is 2,200 GB-s/day (16.92%) before any other DO activity on the account.
- This is not a zero-cost guarantee: additional active DOs, requests, SQL rows, stored data, other account workloads, plan changes or metering details can consume headroom. The actual billable duration must be measured from the account usage metrics before any deployment decision.
- Existing backend watchdog model remains `86,400 / 10 = 8,640` Redis reads/day/backend process, assuming one read per poll and no retries. For N processes, `8,640N` reads/day. This is a code-derived estimate, not an observed production metric.
- Seconds timeframe OFF must reduce second-resolution subscription/ingest demand. It must not switch off Server Master, and Server Master OFF must stop provider demand and drain/reject sessions independently.

### Three architecture options

Risk score is a comparative engineering score from 1 (lower) to 25 (higher), not a probability.

| Option | Pros | Cons | Risk | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Existing FastAPI + Redis behind Cloudflare Worker/Tunnel | Preserves existing backend lifecycle, Firebase integration and Redis semantics; minimal redesign | Requires public HTTPS origin, domain on Cloudflare and an always-running host/VM; these prerequisites are not currently evidenced | 19/25 | High | Select only when a real origin and free/authorized hosting are available and proven |
| B. Cloudflare Worker + SQLite DO edge, provider connection inside DO | Reuses existing synthetic DO proof; native client WSS; no external VM required; inbound client sockets can hibernate | Outbound provider WS cannot hibernate; a persistent connection can pin the DO and consume most of the daily duration allowance; provider auth, reconnect and quotas still need proof | 16/25 | Very high | Select only if provider terms permit it and measured single-object plus account-wide quota headroom remains within Free limits with safety margin |
| C. Cloudflare Worker + hibernating DO edge, separate provider ingest service | Keeps client edge hibernatable and isolates provider connection lifecycle from client fan-out; independently scalable | Still needs a genuinely available, zero-cost always-on ingest host or service; phone-only constraint and no budget make this unproven | 17/25 | Very high | Select only after a permanent-free provider-ingest runtime is independently verified; no trial-to-paid or card-triggered upgrade |

### Selection

Option B is the leading *local proof direction*, not yet the production deployment decision. Option A remains blocked by origin/domain/host prerequisites. Option C is the preferred fallback if the provider connector cannot safely share the DO lifecycle, but it is blocked until a genuinely free always-on runtime is verified. No option is authorized for deployment in this batch.

## 3. Lane 03 — Premortem: five highest-impact risks

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Provider socket pins DO and exhausts free duration | Outbound WebSocket prevents hibernation | GB-s/day trends toward 10,800 for one always-on DO; usage rises with reconnects | DO operations may be throttled after Free allowance; chart feed unavailable | Measure allocated duration, use strict single-connection ownership, bound reconnects, verify account-wide headroom and daily reset behavior before activation | Separate ingest runtime or do not claim continuous live provider feed |
| Provider reconnect storm | Network interruption, auth expiry or upstream restart causes synchronized reconnects | Reconnect attempts/minute, simultaneous sessions and error rates spike | Provider throttling, DO request/compute surge, delayed data | Exponential backoff with full jitter, one active connector per provider partition, circuit breaker, max retry budget | Keep provider OFF and serve explicit disconnected/educational state |
| Hibernation state is incomplete | In-memory state assumed to survive DO eviction | Reconstructed socket has missing identity, lease or cursor | Unauthorized fan-out, duplicate delivery or dropped sessions | Persist only validated minimal attachments; reconstruct from SQLite; test forced eviction and restart | Close invalid sessions and require fresh authenticated reconnect |
| Server Master and Seconds switches become coupled | Shared boolean or mixed lifecycle ownership | Seconds OFF stops all streams, or Server Master OFF leaves provider running | Unwanted provider use or unexpected outage | Separate state machines and explicit transition tests for all four ON/OFF combinations | Fail closed: provider OFF; do not silently enable Seconds |
| Quota/account plan is misidentified | `standard` usage model or a Worker label mistaken for Free/Paid status | Missing plan proof, usage metrics unavailable, unrecognized product charges | Unplanned charges or hard service pause | Do not infer plan from usage_model; no deployment until product/plan/usage evidence is read-only verified; never enable Paid | Keep all live paths disabled and use synthetic proof only |

## 4. Lane 04 — Adversarial review and patches to assumptions

1. **Correction to Batch 197:** a local DO proof already exists. Batch 197's suggestion to create the first such proof is superseded by this repository inspection. The work now is to audit and extend the existing proof only where a concrete gap is found.
2. **Correction to quota evidence:** the general DO limits page does not list row quotas, but the dedicated DO pricing page does: 5 million SQL rows read/day and 100,000 rows written/day on Free. Use the pricing page for these billing dimensions.
3. **Synthetic is not real market data:** every fixture explicitly reports `synthetic_only`, `providerConnected: false` and `liveProviderEnabled: false`. It must never be displayed as a live provider feed.
4. **Hibernation is not free always-on upstream ingestion:** it protects inbound client WebSockets only when the DO is eligible to hibernate. A live outbound provider socket prevents hibernation and incurs duration.
5. **A spending limit is not a guaranteed maximum bill:** official Cloudflare documentation explicitly warns of metering/enforcement delays and excluded stored-data charges. The zero-cost policy must rely on avoiding paid products and staying within verified Free allowances, not on treating a spend limit as an absolute cap.
6. **CI does not prove public WSS:** exact-head local workerd/Miniflare success proves source behavior in the simulated runtime. It does not prove DNS, TLS, public route, real identity, provider feed, account quota, Android radio handover or production recovery.
7. **PR dependency remains:** PR #18 is OPEN and unmerged; PR #20 is OPEN/DRAFT and GitHub currently reports `mergeable: false`. PR #20's description explicitly says not to merge before PR #18 is integrated. Do not force-merge or rewrite branch history to hide this dependency.

## 5. Lane 05 — Ordered execution and proof checklist

| Step | Definition of done | Verification evidence required |
|---|---|---|
| 1. Preserve existing DO proof | No duplicate implementation; source and test inventory reconciled | Exact file hashes, 27 runtime test names, CI run SHA recorded |
| 2. Close local protocol gaps | Ticket replay, wrong-series, message bounds, close/error, cursor replay and eviction recovery are deterministic | Cloudflare Vitest runtime suite + Miniflare/workerd suite on exact code SHA |
| 3. Prove switch orthogonality | Server Master and Seconds demand operate independently across all four combinations | State-transition matrix tests; provider start/stop counters; no provider activity while Server Master OFF |
| 4. Prove provider connector contract | Real provider session is authenticated, bounded, reconnect-safe and explicitly disabled by default | Provider sandbox/approved free feed evidence, redacted handshake, reconnect/expiry/close tests; no paid key or paid data |
| 5. Prove account quota envelope | All relevant Cloudflare products and Free allowances are identified; expected and measured usage fit with margin | Read-only plan/usage evidence; request, duration, SQL reads/writes, storage, connections and reconnect measurements |
| 6. Prove public ingress and identity | Public DNS/TLS/WSS works and owner identity cannot be forged or replayed | Public 101 handshake, valid/expired/revoked token, wrong-owner 403, absent config fail-closed, single-use ticket and origin checks |
| 7. Prove mobile lifecycle | Android app survives background/foreground, network handover, sleep and reconnect without duplicate subscriptions | Physical Android E2E logs and bounded soak; no reliance on desktop-only browser tests |
| 8. Gate 10 acceptance | Every Stage 1 criterion has objective evidence; no synthetic evidence is mislabeled production | Gate 10 checklist signed off against exact commit and target environment |
| 9. Stage transition | Only after Stage 1 is 100% and Gate 10 passes | Stage 2 authorization; Scanner remains excluded until its own stage |

### Exact Plan B trigger

Switch away from Option B before any deployment if any one condition is true:
- Provider terms prohibit the required use or there is no genuinely free permitted provider source.
- Outbound provider connectivity prevents hibernation and measured DO duration plus other account usage cannot remain below the 13,000 GB-s/day Free allowance with a conservative margin.
- SQL writes exceed 100,000/day, reads exceed 5 million/day, storage exceeds 5 GB, or any other applicable Free quota cannot be bounded.
- Provider reconnect behavior cannot be bounded or one-owner/one-connector semantics cannot be proven.
- Real Firebase identity, Android lifecycle or public WSS acceptance cannot be demonstrated without a paid product or an unverified host.

Plan B is not "turn on Paid". Plan B is to keep live provider activation OFF, preserve the synthetic proof as an internal test fixture, and continue only with a separately verified zero-cost host/provider combination. If none exists, continuous live WSS cannot honestly be called production-ready under the current no-budget constraints.

## 6. Current project status (evidence-based)

| Workstream | Status | Meaning |
|---|---|---|
| Existing synthetic Worker + SQLite DO proof | 🟢 | Implemented in source; local runtime tests exist |
| DO hibernation/attachment restoration/alarms | 🟢 | Covered by dedicated runtime tests and exact-code CI |
| Ticket single-use, replay, lease fencing and per-series isolation | 🟢 | Covered by local runtime tests; not production identity proof |
| Cloudflare ingress proxy contract | 🟢 | Source/fixture tests only; not a public endpoint |
| Server Master owner switch | 🟢 | Source-integrated; production identity/provider wiring remains unproven |
| Real upstream provider lifecycle | 🟡 | No production provider session evidence; activation remains OFF |
| Public DNS/TLS/WSS | 🟡 | No live public DEZZTA endpoint acceptance |
| Real Firebase owner/revocation E2E | 🟡 | Test fixture/source only |
| Account-wide zero-cost quota proof | 🟡 | No deployment; plan and billing deliberately not inspected |
| Physical Android WebSocket E2E | 🟡 | Not yet evidenced |
| Stage 1 / Gate 10 | 🟡 | Stage 1 remains active; Gate 10 remains locked |
| Scanner Pair | ⏸️ | Not implemented; prohibited until WSS 100% and later stage authorization |

Status colors describe evidence boundaries, not cosmetic completion. Green here means source/runtime evidence only, never production readiness.

## 7. Exact CI evidence and limits

- Tested code SHA: `dece38fb8686780bd65c00027cb04e634310854a`.
- Workflow run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47539513143
- Workflow: DEZZTA CHART - Automated Tests.
- Test and Build job: completed, conclusion SUCCESS; all listed steps completed successfully.
- Relevant steps include production ingress proxy contract tests, isolated synthetic Cloudflare Worker proof, local workerd runtime test, Durable Object hibernation/alarms/per-series isolation, frontend tests/build/secret scans, FastAPI WebSocket POC, Redis TLS fixture, backend tests, container smoke and security scans.
- Documentation commit `aabb853ac3fa2d076c60f25f669e1f2d1978f822` has no workflow run. Do not claim it has CI.
- PR #18 is OPEN/unmerged and currently mergeable according to GitHub. PR #20 is OPEN/DRAFT/unmerged and currently not mergeable; it depends on PR #18.
- No public WSS, real provider, production Firebase, Android physical E2E, production quota or zero-cost account-wide proof is claimed.

## 8. Zero-cost and release controls

- Keep Workers Paid disabled; no paid service, paid trial, auto-upgrade or billing mutation.
- No Cloudflare deployment, namespace, DO migration, DNS/Tunnel or account resource creation in this batch.
- No Vercel deployment for test convenience.
- Keep provider activation disabled; no Databento activation.
- Do not inspect billing unless the project owner explicitly requests it.
- No APK final release before Stage 6.
- No Scanner Pair implementation before WSS reaches its full acceptance boundary and its own stage is authorized.
- Target 24 December 2026: 18 calendar days remain after 6 December. The date is a target, not evidence that production prerequisites can be bypassed.

## Official references

1. Cloudflare Durable Objects Pricing — https://developers.cloudflare.com/durable-objects/platform/pricing/
2. Cloudflare Durable Objects WebSocket Hibernation — https://developers.cloudflare.com/durable-objects/best-practices/websockets/
3. Cloudflare Durable Object Lifecycle — https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/
4. Cloudflare Spending Limits and Alerts — https://developers.cloudflare.com/billing/manage/spend-management/
5. Cloudflare Durable Objects Limits — https://developers.cloudflare.com/durable-objects/platform/limits/
6. Cloudflare Workers Limits — https://developers.cloudflare.com/workers/platform/limits/
