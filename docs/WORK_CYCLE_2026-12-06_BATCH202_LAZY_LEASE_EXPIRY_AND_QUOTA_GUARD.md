# Batch 202 — Lazy Lease Expiry and Alarm Quota Guard

Date: 6 December 2026
Branch: `work/batch134-websocket-evidence-reconciliation`
Authoritative implementation head: `00ae9d6d1a4ebb0a65755a7d922fef10f0c245aa`

## Delivered changes

Files changed:
- `cloudflare/proof/worker.mjs`
- `cloudflare/proof/worker.node-test.mjs`
- `cloudflare/proof/worker.durable-object.runtime.mjs`

### Alarm policy

The Durable Object now schedules background alarms only for unauthenticated socket expiry. An authenticated consumer lease expires by its SQLite lease timestamp and fencing rules; it no longer gets a dedicated background alarm.

The new `pruneExpiredSockets(now)` path:
1. closes malformed socket attachments;
2. releases and closes authenticated sockets whose lease timestamp has expired;
3. counts only still-valid sockets for per-series capacity checks;
4. runs before admitting a new connection and during lifecycle/alarm reconciliation.

Lease security is still enforced independently of alarm timing:
- `renewRequiredConsumerLease` rejects an expired lease;
- consumer receipt/ACK validation checks current ownership, fencing token, and expiry;
- registration permits takeover only after expiry and advances the fencing generation;
- durable-event compaction excludes and deactivates expired consumers.

An idle expired socket can remain attached until the next lifecycle event or new connection attempt, but its expired lease is not valid for ACK/retention/fan-out. New connection admission prunes expired sockets before enforcing the 64-socket capacity.

### Regression and runtime tests

Added/updated coverage for:
- unchanged/later unauthenticated deadlines not causing redundant alarm writes;
- earlier deadlines replacing later scheduled alarms;
- concurrent alarm reconciliation preserving the earliest deadline;
- 64 authorized sockets not creating 64 lease-expiry alarms;
- expired authorized sockets being pruned before connection capacity is enforced;
- authorized leases not creating a background alarm by themselves;
- an expired authorized lease being released when an unrelated authentication alarm runs;
- unauthenticated socket timeout still being enforced by a real Durable Object alarm.

## Verification evidence

<badge>Not used in repository docs; see status table below.</badge>

| Verification | Status | Evidence |
|---|---|---|
| Worker source committed | 🟢 | Commit `38683d6e6022ebae3b4079b2514caa91f1f6d075` |
| Node regression tests committed | 🟢 | Commit `b074d9250272d8ff36acc8b1a53aaa1122a4ebff` |
| Workerd runtime test updated | 🟢 | Commit `00ae9d6d1a4ebb0a65755a7d922fef10f0c245aa` |
| Latest full GitHub Actions run | 🟢 | [Run 47662068562](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47662068562) — completed `success`, 47/47 steps, including the Durable Object hibernation/alarm/per-series isolation step |
| Real Cloudflare deployment | 🟡 | Not performed; zero-cost guardrail preserved |
| Live production WSS origin | 🟡 | Not established by this synthetic-only proof |
| Real provider stream + Android E2E | 🟡 | Not established |

The preceding run for the first lazy-expiry change still had a runtime test asserting the old alarm behavior. That assertion was replaced with a real-runtime test of the new behavior. The latest run above is the passing run for the corrected test contract.

## Cloudflare quota model — source-backed

Official references:
- Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Durable Objects alarms: https://developers.cloudflare.com/durable-objects/api/alarms/
- Durable Objects WebSocket guidance: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/

Relevant documented Free-plan limits:
- Durable Object requests: 100,000/day, including HTTP requests, RPC sessions, WebSocket messages, and alarm invocations.
- Durable Object duration: 13,000 GB-s/day.
- SQLite row reads: 5,000,000/day.
- SQLite row writes: 100,000/day.
- SQLite storage: 5 GB total.
- Each `setAlarm()` is one SQLite row write; deletes are counted as row writes.
- Incoming WebSocket messages use a 20:1 billing-only ratio for Durable Object compute requests. Outgoing WebSocket messages and incoming WebSocket protocol ping frames are not charged as requests. The 20:1 ratio does not change raw usage metrics.
- A standard Worker WebSocket upgrade counts as one initial Worker request; messages routed through a standard Worker do not count as Worker requests.
- On Workers Free, exceeding a free limit causes further operations of that type to fail; it does not silently convert the Free account into a Paid plan. Workers Paid remains prohibited for this project.

### Illustrative request arithmetic

For 64 connected clients, assuming one incoming application-level WebSocket message per client per interval:

| Interval | Raw incoming messages/day | DO request equivalents at 20:1 |
|---|---:|---:|
| 10 seconds | 552,960 | 27,648 |
| 30 seconds | 184,320 | 9,216 |
| 60 seconds | 92,160 | 4,608 |

These figures exclude connection handshakes, alarm invocations, HTTP/RPC calls, ACK traffic beyond the assumed one message, and other Durable Objects in the same account. They are planning arithmetic, not live account measurements.

Alarm invocations count separately as Durable Object requests. Alarm writes count separately against SQLite row writes. The lazy-expiry policy removes recurring authorized-lease alarm scheduling; it does not eliminate the remaining unauthenticated timeout alarms or their quota use.

## Red-team findings and residual risks

1. **Expired socket remains idle:** its lease is invalid immediately by timestamp/fencing; the socket is pruned on the next lifecycle event or before new connection admission. Residual impact is temporary use of a socket slot until that event.
2. **Stale owner sends ACK after expiry:** receipt validation rejects it; it cannot advance the durable cursor.
3. **Concurrent alarm scheduling:** serialized by the alarm queue; regression test covers a delayed storage read and a newly earlier deadline.
4. **Malformed attachment:** socket is closed and excluded from capacity counts.
5. **Unauthenticated connection churn:** unauthenticated sockets remain capped at 8 per series and expire after 15 seconds. Repeated churn can still consume alarm invocations and row writes; production ingress rate-limiting and account-level usage observation remain required before activation.

## Options evaluated

| Design | Pros | Cons | Internal risk score / 25 | Difficulty | Best fit |
|---|---|---|---:|---|---|
| Per-authorized-lease alarms | Precise background socket cleanup | Alarm invocations and writes can scale with staggered client leases | 16 | Low | Small isolated DO with very few sockets |
| Lazy lease expiry — selected | Timestamp/fencing remains authoritative; removes per-lease alarm churn | Idle stale socket cleanup is deferred until a lifecycle event or new connection | 8 | Medium | Zero-cost-sensitive charting stream with bounded per-series sockets |
| Coarse periodic sweep | Predictable cleanup cadence | Still incurs alarm invocations/writes and allows bounded cleanup delay | 11 | Medium | Workloads that require periodic physical cleanup independent of client traffic |

Risk scores are engineering estimates, not measured incident probabilities.

## Stage and zero-cost decision

- This batch improves the isolated Durable Object proof only.
- It does not prove a live production origin or provider-connected WebSocket.
- It does not complete WebSocket Production, Stage 1, or Gate 10.
- No Workers Paid plan, paid product, Cloudflare resource, route, Tunnel, or deployment was activated.
- No Vercel deployment was performed.
- No market alerts, push notifications, Scanner Pair implementation, or APK release was performed.
- Scanner Pair remains outside this batch and must not be represented as implemented.

## Next execution order

1. Add a deterministic churn test for repeated unauthenticated connections and measure alarm invocations plus row writes.
2. Verify the production ingress/origin contract against a locally controlled origin without deploying a paid resource.
3. Verify provider reconnect, backpressure, and shutdown paths in the backend source and tests.
4. Complete live-origin and Android E2E evidence only when a zero-cost origin and permitted test environment are available.
5. Reconcile all evidence into Stage 1 acceptance before Gate 10. Do not mark production readiness from CI alone.
