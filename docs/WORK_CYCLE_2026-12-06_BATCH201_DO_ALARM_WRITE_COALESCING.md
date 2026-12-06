# Batch 201 — Durable Object Alarm Write Coalescing

Date: 6 December 2026
Branch: `work/batch134-websocket-evidence-reconciliation`
Implementation commits:
- Worker: `cd96c9507fd78ae57fb3cbfd1073eeb52c62ff63`
- Runtime test: `8cc3546be7cc89360b256beb1268c1ad0b9d5854`

## Scope clarification

This batch concerns only the Cloudflare Durable Objects Storage Alarms API. It is not a user-facing alert, market alert, push notification, email, SMS, or Android notification feature. User-facing alerts remain out of scope and must not be implemented.

The internal DO alarm remains a lifecycle mechanism for expiring unauthenticated sockets and consumer leases. Removing it without an alternative bounded expiry mechanism would weaken connection cleanup and lease fencing.

## Source change

Files changed:
- `cloudflare/proof/worker.mjs`
- `cloudflare/proof/worker.node-test.mjs`

The Worker now serializes alarm reconciliation through a dedicated `alarmTail`, separate from the protocol-operation queue. This prevents overlapping socket lifecycle scans from racing to overwrite alarm state.

The reconciliation rule is intentionally conservative:
1. Read the current scheduled alarm with `getAlarm()`.
2. If there is no alarm, set the earliest required deadline.
3. If the new required deadline is earlier than the existing alarm, move the alarm earlier immediately.
4. If the existing alarm is earlier than or equal to the newly computed deadline, keep it. The earlier alarm wakes the DO and recomputes the current state; this avoids a storage write every time a lease is renewed later.
5. If there is no remaining deadline, delete only when an alarm currently exists.

This preserves bounded cleanup. It does not extend a deadline beyond the existing scheduled wake-up; it can cause one early wake-up, after which the current state is recomputed.

## Quantitative effect

Before this change, every invocation of the scheduler issued `setAlarm(nextDeadline)` when any socket had a deadline, even if the currently scheduled alarm was still valid.

After this change, a later lease renewal does not rewrite an earlier pending alarm. A set operation occurs only when there is no alarm or a newly discovered deadline must be enforced sooner. A delete occurs only when an alarm exists and no socket requires one.

Illustrative bound for a continuously renewed lease:
- Previous behavior: potentially one alarm write for every scheduler invocation/message that reaches this path.
- New behavior: later lease extensions are coalesced behind the existing earlier wake-up; one scheduled wake-up can service many renewals before the next required alarm update.
- Exact production savings are not claimed. They depend on socket count, lease timing, scheduler call frequency, and how many sockets share a Durable Object. No live account usage was measured.

## Test changes

The in-memory storage fixture now counts alarm set/delete calls. A regression test covers:
- first required alarm creation;
- repeated scheduling with the same deadline;
- a lease extension to a later deadline without a redundant write;
- moving the alarm earlier when a genuinely earlier deadline appears;
- deleting an alarm once after all sockets no longer require one;
- avoiding repeated deletes when no alarm exists.

The existing expiry test was aligned with Cloudflare's documented behavior: while an alarm handler is executing, `getAlarm()` can return null unless a new alarm was set during that handler. The in-memory fixture models that state transition explicitly before invoking `alarm()`.

## Verification status

| Check | Status | Evidence |
|---|---|---|
| Worker source updated | 🟢 | Commit `cd96c9507fd78ae57fb3cbfd1073eeb52c62ff63` |
| Regression test source added | 🟢 | Commit `8cc3546be7cc89360b256beb1268c1ad0b9d5854` |
| Required branch contains both changes | 🟢 | Both files re-fetched from the target branch; expected methods and test names present |
| CI run for implementation commit | 🟡 | GitHub workflow-run lookup returned no run for push or pull_request event at audit time |
| Node test execution on exact commit | 🟡 | Not independently executed in this environment; do not infer pass from source presence |
| Workerd / real Durable Object runtime | 🟡 | Not executed |
| Live Cloudflare quota measurement | 🟡 | Not performed; deployment prohibited by zero-cost guardrail |
| Production WSS acceptance | 🟡 | Not established by this synthetic-only proof |

The CI workflow declares a push trigger for this branch and contains separate steps for Node source tests, pinned workerd runtime tests, and Durable Object hibernation/alarm tests. The absence of a returned run is not a passing result. Do not award production acceptance until those exact-head tests have run and their purpose and logs have been inspected.

## Red-team review and constraints

1. Earlier alarm retained after lease extension: bounded early wake-up, not late expiry. The alarm handler re-reads socket attachments and recomputes deadlines.
2. Newly shortened lease: the earlier deadline replaces a later pending alarm immediately.
3. Concurrent scheduler calls: serialized by `alarmTail`.
4. No sockets remain: an existing alarm is removed; repeated empty scans do not issue repeated deletes.
5. Alarm handler running: `getAlarm()` null behavior is accounted for in the test fixture.

Remaining required tests include concurrent calls with interleaved storage awaits, stale/fenced consumer expiry, lease replacement, alarm retries/idempotency, and 1/4/8/12/32/64 synthetic-client load. These are not claimed complete by this batch.

## Zero-cost and product guardrails

- No Workers Paid activation.
- No Cloudflare resource, route, Tunnel, or deployment created.
- No Vercel deployment.
- No provider usage or live market data.
- No user-facing alerts or push notifications.
- No Scanner Pair implementation.
- No APK release.
- No billing mutation or account usage measurement.

## Acceptance decision

Alarm-write coalescing is implemented in the authoritative Stage 1 branch and has targeted regression coverage authored. It is **not yet production-accepted** because exact-head automated execution and real-runtime validation are outstanding. Preserve this distinction; do not mark WebSocket Production, Stage 1, or Gate 10 complete from this batch.
