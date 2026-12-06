# Batch 200 — Production Decision: No Durable Objects Alarms

Date: 2026-12-06  
Project: DEZZTA CHART  
Scope: WebSocket production architecture and zero-cost guardrails  
Decision status: ACCEPTED FOR ARCHITECTURE; implementation proof still required

## 1. Decision

DEZZTA CHART production MUST NOT depend on Cloudflare Durable Objects Alarms.

Prohibited in production paths:
- `storage.setAlarm(...)`
- `storage.deleteAlarm()`
- Durable Object `alarm()` handlers
- Any recurring alarm loop or short-interval alarm used to sweep sockets or renew leases

This is a cost-risk decision. It does not mean all Cloudflare usage is free or that removing Alarms guarantees a zero bill. Workers, Durable Objects requests, storage, compute duration, egress, and other enabled products retain their own plan limits and billing rules. The project must continue to use only verified free allocations and must not activate paid services.

## 2. Evidence boundary: current proof Worker

At the time of this audit, branch `work/batch182-websocket-server-master-switch` contains `cloudflare/proof/worker.mjs` with:
- `scheduleUnauthenticatedSocketAlarm()` at approximately line 1243
- `storage.setAlarm()` and `storage.deleteAlarm()` in that helper
- `alarm()` at approximately line 1272
- multiple lifecycle call sites from connection, subscription, ACK/replay, close, and error paths

The file header explicitly labels this Worker as a synthetic-only Cloudflare proof, not wired to the production FastAPI app, Firebase, a real market-data provider, or the UI. It is not evidence that a real provider WSS or production DO has been deployed.

The synthetic proof's alarm mechanism is retained as test-harness behavior for now. It MUST NOT be copied into production. Deleting it without replacing timeout and lease assertions would weaken the proof and could silently change test semantics. Any future removal from the proof harness must be a separate code change with replacement tests.

## 3. Required alarm-free production semantics

The production implementation must preserve security without relying on scheduled alarms:

1. **Authorization is event-gated.** Validate the ticket, subject, series binding, and expiry before accepting a subscription or any client command.
2. **Lease is checked at every authority boundary.** Before accepting ACKs, replay advancement, provider fan-out, or any state mutation, validate the current owner token, fencing token, generation, and lease deadline against authoritative state.
3. **Expiry is enforced lazily and fail-closed.** If a lease deadline has passed when an event is processed, reject the operation, release only the matching owner/fence tuple, and close that socket. Never let an expired owner mutate state or receive newly authorized fan-out.
4. **Reconnect takeover fences the old socket.** A new owner receives a strictly newer fence token. Any old socket must be rejected even if its transport remains open.
5. **Disconnect cleanup is event-driven.** Close/error handlers release only the exact lease they own. Cleanup must be idempotent.
6. **Bound idle unauthenticated sockets.** Enforce per-series connection caps at handshake time and re-check/prune expired unauthenticated sockets when a new connection or protocol event arrives. No claim of exact wall-clock closure while the DO is idle.
7. **Server Master OFF remains authoritative.** It must stop provider acquisition and reject/close consumer paths independently of timeframe configuration.
8. **No hidden recurring scheduler.** Do not replace DO Alarms with an unbounded timer, cron, queue loop, or paid external scheduler.

## 4. Explicit trade-off

Without an Alarm or another scheduler, an idle socket whose lease expires cannot be guaranteed to be physically closed at the exact expiry instant. It is instead rendered unauthorized at the first subsequent authority check. This is safe only if every data delivery and mutation path performs that check and fails closed.

If product requirements later demand exact wall-clock socket closure while completely idle, that requirement conflicts with the no-scheduler/no-added-cost constraint. Do not quietly reintroduce Alarms. Escalate to an architecture review with a measured quota and cost model; the default remains no scheduler.

## 5. Options reviewed

| Option | Advantages | Disadvantages | Decision |
|---|---|---|---|
| DO Alarms for lease and socket sweeps | Exact scheduled cleanup; simple central scheduler | Alarm writes, invocations and active-duration exposure; repeated rescheduling can consume free allocation | Rejected for production |
| Event-driven lazy expiry + fencing | No recurring scheduler; work occurs only on real events; aligns with fail-closed authorization | Physical close may be delayed until next event; requires exhaustive authority-boundary checks | **Selected** |
| External cron/queue scheduler | Can perform cleanup while DO is idle | Adds another product, quota surface, credentials and operational dependencies; free lifetime not guaranteed | Rejected under current zero-cost constraints |

## 6. Quantitative guardrail

Cloudflare's Durable Objects pricing documentation lists free allocations and billable operations. Each `setAlarm()` is a SQLite row write; deleting an alarm also writes storage. Alarm handlers consume requests and execution duration. Thus, an alarm-per-ping or alarm-per-ACK design scales linearly with message volume and can exhaust a daily write allocation even when the application payload is small.

Illustrative arithmetic only:
- One alarm write every 5 seconds = 17,280 writes/day per continuously active object.
- Six such objects = 103,680 writes/day.
- This exceeds a 100,000 writes/day allocation before counting other writes.

This is a scenario calculation, not measured DEZZTA CHART usage. It is sufficient to reject unnecessary alarm churn, not to predict an invoice.

## 7. Required verification before production readiness

- Static scan confirms production entrypoints contain no `setAlarm`, `deleteAlarm`, or `alarm()` scheduling path.
- Tests prove expired leases cannot ACK, replay, mutate durable state, or receive fan-out after expiry.
- Tests prove old owner/fence tuples cannot release or mutate a newer owner's lease.
- Tests prove reconnect takeover invalidates stale sockets.
- Tests prove close/error cleanup is idempotent and cannot delete another owner's lease.
- Tests prove unauthenticated connection caps hold under concurrent handshakes and malformed messages.
- Tests prove Server Master OFF blocks provider start and drains/rejects consumers, independently of Seconds timeframe OFF.
- Tests cover clock boundary values: before expiry, exactly at expiry, after expiry, missing timestamp, malformed timestamp, and clock rollback policy.
- Tests include concurrency interleavings: ACK vs takeover, close vs reconnect, fan-out vs expiry, and OFF vs provider startup.
- Evidence clearly distinguishes local/miniflare synthetic tests from public DNS/TLS/WSS, real provider connectivity, and Android end-to-end proof.

## 8. Red-team failure modes

| Failure mode | Root cause | Early signal | Prevention | Fallback |
|---|---|---|---|---|
| Expired socket still receives data | Fan-out path omits lease validation | Expired attachment still receives frames | Validate authoritative lease and fence immediately before each fan-out | Close socket and fail closed for the series |
| Old socket releases new lease | Cleanup keyed only by consumer ID | New owner disappears after stale close | Conditional release on series + consumer + generation + owner token + fence | Keep newer lease; record stale cleanup as no-op |
| Idle unauthenticated socket occupies slot | No scheduled wall-clock cleanup | Connection count remains at cap | Admission cap + prune on each connect/event; strict handshake auth | Reject new handshakes until slots clear |
| Clock skew or rollback extends lease | Deadline computed from untrusted client clock | Deadline moves backwards/forwards unexpectedly | Server-owned timestamps; monotonic/fencing authority; bounded TTL | Reject ambiguous lease state and require reconnect |
| Server Master OFF races provider startup | OFF arrives during asynchronous startup | Provider reports connected after OFF | Serialize lifecycle transition and re-check desired state after startup settles | Stop immediately; remain OFF |

## 9. Definition of Done

The architecture decision is complete when this document is merged and production implementation is proven alarm-free. This document alone does NOT complete WebSocket Production, Gate 10, Stage 1, or public WSS readiness.

No deployment, Cloudflare resource creation, Workers Paid activation, paid trial, Vercel deployment, billing inspection, or Databento activation is authorized by this decision.

## 10. Primary references

- Cloudflare Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Cloudflare Durable Objects Alarms API: https://developers.cloudflare.com/durable-objects/api/alarms/
- Cloudflare Durable Objects best-practice rules: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- Cloudflare Durable Object lifecycle: https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/
- Cloudflare WebSocket best practices: https://developers.cloudflare.com/durable-objects/best-practices/websockets/


## 11. Billing boundary clarification — official documentation audit (2026-12-06)

The no-Alarm decision reduces one avoidable usage path; it is NOT a guarantee of a zero invoice.

Cloudflare's current official documentation states:
- Workers Free has a daily request allocation and CPU/subrequest limits. Workers Paid has a different pricing model. A project must not infer plan status from a generic usage-model label.
- Durable Objects spending limits apply to usage charges after included usage for requests/duration and SQLite/KV operations. The documented exclusions include stored-data charges and the shared Workers Paid subscription fee. Therefore, a spending limit is not a complete account-wide financial kill switch.
- SQLite-backed DO storage has its own storage billing rules and APIs. Alarm methods are available on SQLite-backed DOs; their availability does not make their use free.
- Alarms are at-least-once scheduled work, and a failed handler can be retried. This is another reason not to make production correctness depend on an Alarm loop.

Zero-cost policy for this project:
1. Do not activate Workers Paid, paid trials, or any paid product.
2. Do not assume that a spending limit protects against every category of charge.
3. Do not create or deploy resources merely to test this decision.
4. Do not inspect or mutate billing settings under this work item; the project owner explicitly deferred billing inspection.
5. Do not claim a guaranteed zero invoice without current account-level plan and usage evidence. Since billing inspection is deferred, current account-wide billing state remains unverified.
6. Treat any feature whose free allocation, storage treatment, egress, or overage behavior cannot be established from official documentation as not approved for production.

Additional official references:
- Workers plan limits: https://developers.cloudflare.com/workers/platform/limits/
- Durable Objects spending limits and exclusions: https://developers.cloudflare.com/durable-objects/platform/spend-management/
- SQLite-backed Durable Object Storage and Alarm API: https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- Durable Objects Alarms behavior and retry semantics: https://developers.cloudflare.com/durable-objects/api/alarms/

## 12. Updated verification statement

This document was fetched back from GitHub after the original commit and its content was inspected. A documentation-only commit had no workflow run returned by GitHub; no CI success is claimed. This addendum does not alter source code, account settings, deployments, or product activation.
