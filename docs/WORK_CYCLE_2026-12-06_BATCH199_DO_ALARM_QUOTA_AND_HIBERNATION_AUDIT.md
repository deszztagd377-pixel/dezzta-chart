# Batch 199 — DO Alarm Write Budget, Hibernation Evidence and Independent Seconds Gate Audit

Date: 2026-12-06
Branch: work/batch182-websocket-server-master-switch
Scope: Stage 1 WebSocket production readiness and quota safety. Source audit only; no deployment, no Cloudflare resource creation, no paid plan, no billing inspection, no Scanner/indicator implementation.

## Executive decision

The previous Batch 198 quota model needs a precision correction and a new source-level quota issue is now identified.

1. The 10,800 GB-s/day calculation is a conservative continuous-non-hibernateable stress ceiling, not a valid prediction that one open outbound WebSocket pins a DO for 24 hours. Current Cloudflare documentation says each outbound connection prevents eviction for at most 15 minutes; after that, standard eviction rules resume even though the connection itself may remain open.
2. The existing synthetic DO calls `storage.setAlarm()` from its socket lease-maintenance path on every ping, ACK, and subscription update while a consumer lease exists. Cloudflare's current SQLite pricing explicitly meters every `setAlarm()` as one row write; deletes also count as row writes. This creates a direct Free-quota pressure point.
3. Existing forced-eviction tests prove that attachments and durable state can be restored after an explicit test eviction. They do not prove the DO naturally enters hibernation under the actual production-like idle conditions, nor do they measure production duration.
4. The Seconds timeframe gate is separate from Server Master in backend policy and defaults OFF, but the inspected implementation exposes it as environment configuration, not as a separate owner-facing runtime switch in the Android/web UI. Do not claim the requested second ON/OFF button already exists.

**Winning next step:** retain the DO proof, but optimize and measure its alarm/write path before considering any deployment. Separately, close the product-control gap for the Seconds switch with a distinct owner-controlled state machine only after its shared-state, auth, UI and tests are specified. Server Master and Seconds must remain independent.

## 1. Source evidence

### DO alarm path

File: `cloudflare/proof/worker.mjs`

Relevant methods and observed source locations:
- `scheduleUnauthenticatedSocketAlarm()` around lines 1243–1270.
- `alarm()` around lines 1272–1305.
- Auth handler calls the scheduler after successful authentication.
- Ping handler renews the consumer lease and calls the scheduler.
- ACK handler commits the consumer receipt, renews lease and calls the scheduler.
- Subscription handler registers a consumer lease and calls the scheduler.
- Close and error handlers also call the scheduler.

The scheduler scans accepted sockets. For an authorized socket with a consumer lease, it selects the earliest lease expiry and calls `storage.setAlarm(nextDeadline)`. Therefore, a client that repeatedly sends lease-renewing messages can repeatedly rewrite the scheduled alarm.

### Pricing evidence

Cloudflare Durable Objects Pricing, last updated Nov 13, 2026:
https://developers.cloudflare.com/durable-objects/platform/pricing/

The current page states:
- Workers Free DO request allowance: 100,000/day.
- Workers Free DO duration allowance: 13,000 GB-s/day.
- SQLite rows read: 5 million/day.
- SQLite rows written: 100,000/day.
- Total SQLite storage: 5 GB/account.
- Each `setAlarm()` is one SQLite row write.
- Deletes are counted as rows written.
- Incoming WebSocket messages are metered for request billing at a 20:1 ratio; outgoing WebSocket messages and incoming protocol ping frames are not charged as DO requests.
- Exceeding a Free allowance causes further operations of that type to fail until the daily reset.

### Lifecycle evidence

Cloudflare Durable Object Lifecycle:
https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/

Cloudflare WebSocket Hibernation:
https://developers.cloudflare.com/durable-objects/best-practices/websockets/

The official lifecycle page states:
- A DO can hibernate after 10 seconds of inactivity when all hibernation conditions are satisfied.
- Hibernation requires no scheduled setTimeout/setInterval callbacks, no unfinished I/O or open outbound connection, no Web Standard WebSocket API, and no request/event still being processed.
- Hibernatable inbound client WebSockets remain connected while the DO is removed from memory.
- An open outbound connection prevents eviction for up to 15 minutes per operation; after that, standard eviction rules resume. The connection itself may remain open.
- Duration is billed while the DO is active or idle in memory and not eligible to hibernate.

The official testing guide:
https://developers.cloudflare.com/durable-objects/examples/testing-with-durable-objects/

It documents `evictDurableObject()` as an explicit test helper for evicting a DO. The repository's tests call this helper to force reconstruction. That proves restoration behavior after forced eviction, not that a naturally idle production DO will hibernate with the current alarm and message workload.

## 2. Quota arithmetic — alarm writes

Let:
- (N) = number of connected clients sharing one DO.
- (P) = average lease-renewing messages per client per day.
- (A) = alarm writes caused by these messages.

For the currently observed source path, one ping or ACK that reaches `scheduleUnauthenticatedSocketAlarm()` with at least one active consumer lease can result in one `setAlarm()` call.

Conservative planning model:
[
A approx N 	imes P
]

For an illustrative 10-second client ping interval:
[
P = 86,400 / 10 = 8,640
]

| Clients per DO | Pings/client/day | Approx. setAlarm writes/day | Share of 100,000/day Free row-write allowance |
|---:|---:|---:|---:|
| 1 | 8,640 | 8,640 | 8.64% |
| 4 | 8,640 | 34,560 | 34.56% |
| 8 | 8,640 | 69,120 | 69.12% |
| 12 | 8,640 | 103,680 | 103.68% |
| 32 | 8,640 | 276,480 | 276.48% |
| 64 | 8,640 | 552,960 | 552.96% |

For an illustrative 30-second interval:
[
P = 86,400 / 30 = 2,880
]
35 clients would produce approximately 100,800 alarm writes/day before counting ACKs, subscription transitions, deletes, or any other DO writes.

**Important boundary:** these are workload estimates, not observed usage. The synthetic Worker is not wired to the Android app or a real provider. The actual client heartbeat cadence and message frequency must be read from the client implementation and measured in a bounded local test before any quota conclusion.

The request-metering side is less restrictive for pings alone because Cloudflare applies a 20:1 ratio to incoming WebSocket messages for DO request billing. At 12 clients and 10-second pings, 103,680 inbound messages correspond to approximately 5,184 metered request units, while the corresponding alarm writes already exceed the 100,000 row-write allowance. ACK traffic adds more writes and metered messages.

The account-wide quota is shared across all relevant DO workloads. Multiple series objects do not each receive an independent 100,000-row-write allowance.

## 3. Correcting the prior outbound-connection estimate

Batch 198 calculated:
[
0.125 	imes 86,400 = 10,800 	ext{GB-s/day}
]
and compared that with 13,000 GB-s/day.

That arithmetic is correct only for a DO that is continuously active or idle in memory and non-hibernateable for the full 24 hours. It is not a verified estimate of a single outbound WebSocket's lifecycle.

Cloudflare's current lifecycle documentation limits the eviction-prevention effect of each outbound connection to 15 minutes. The connection may remain open after that, but the DO returns to standard eviction rules. Therefore:
- Do not claim a single outbound provider WebSocket necessarily pins the DO for 24 hours.
- Do not claim that the provider WebSocket remains controllable by the DO after the DO is evicted.
- Do not claim that a 15-minute eviction-prevention window guarantees a continuous provider-ingestion design.
- Treat the outbound-provider-connection pattern as an unresolved lifecycle/continuity design, not an approved zero-cost ingestion architecture.

The 10,800 GB-s/day value remains a useful stress ceiling for a DO that is actually kept non-hibernateable continuously by ongoing work, not the default forecast for a single outbound connection.

## 4. Hibernation evidence correction

Existing tests named:
- `restores serialized socket identity and resumes messages after DO eviction`
- `restores every authenticated socket attachment after Durable Object eviction`
- `replays the committed event after Durable Object eviction and reconstruction`

These tests use `evictDurableObject()`. Their proof is valid for forced reconstruction, persisted attachments and durable state. They do not prove that the current production candidate naturally reaches the hibernated state under its live alarm/message schedule.

Required additional proof:
1. Establish a hibernatable inbound client WebSocket.
2. Verify all application work has settled.
3. Confirm no outbound connection, pending I/O, standard WebSocket API, timer or active event remains.
4. Allow the runtime to naturally idle/hibernate using a Cloudflare-supported test or deployed non-production proof environment.
5. Confirm the client socket remains connected through hibernation and wakes the DO on the next message.
6. Measure duration and SQLite writes separately.
7. Verify the alarm/lease policy does not cause unacceptable wakeups or storage writes.

Do not call forced eviction alone "natural hibernation proof".

## 5. Server Master vs Seconds timeframe — verified separation and remaining UI gap

### Existing Server Master

The backend shared Server Master state is runtime mutable and owner-controlled. It:
- Rejects new ticket issuance while OFF.
- Rejects new WebSocket handshakes while OFF.
- Drains active local sockets.
- Reconciles provider lifecycle in the backend source role.
- Uses a shared Redis-backed state in production and fails closed when shared control is unavailable.

The current provider lifecycle test suite includes startup OFF, stop retry, remote OFF socket draining, process shutdown, shared-store outage and ON/OFF during blocked startup.

### Existing Seconds gate

Files:
- `backend/app/config.py`
- `backend/app/main.py`
- `backend/tests/test_config.py`
- `backend/tests/test_api.py`

Existing configuration:
- `WEBSOCKET_LIVE_SECOND_TIMEFRAMES_ENABLED`
- `WEBSOCKET_LIVE_SECOND_TIMEFRAMES`
- Default is OFF and allowlist empty.
- Supported values are `1s`, `5s`, `15s`, `30s`, and `45s`.
- Ticket issuance and WebSocket subscribe validate the setting and reject second-based frames unless explicitly enabled and allowlisted.

**Gap:** this is currently an environment/configuration gate, not a distinct live owner-facing ON/OFF button. The frontend component inspected is `src/components/WebSocketServerControl.tsx`, which controls Server Master only. Do not label it as the Seconds switch.

Required four-state truth table:

| Server Master | Seconds gate | Expected result |
|---|---|---|
| OFF | OFF | No new WSS ticket/session; no provider lifecycle start |
| OFF | ON | Still no new WSS ticket/session; Seconds ON cannot override Server Master OFF |
| ON | OFF | Non-second frames may proceed; second frames rejected |
| ON | ON | Only explicitly allowlisted second frames may proceed |

The Seconds gate must never start or stop the entire provider by itself. It only controls eligibility/demand for second-resolution subscriptions.

## 6. Options and selection

Risk score: comparative engineering score 1 (lower) to 25 (higher), not a probability.

| Option | Pros | Cons | Risk | Difficulty | Best fit |
|---|---|---|---:|---|---|
| A. Keep alarm on every lease-renewing message | Strong proactive lease expiry; current code path already exists | Row writes scale with client messages; Free quota can be exceeded at modest fan-out | 20/25 | Low | Only for tiny, measured proof workloads |
| B. Remove per-message alarm rewrites; validate lease at message/fan-out boundaries; retain a bounded cleanup mechanism only where needed | Greatly reduces storage writes; preserves hibernatable inbound socket model | Idle stale sockets may remain connected until next message/event or transport close; cleanup and fencing semantics must be carefully specified | 15/25 | High | Preferred zero-cost optimization if security and stale-session behavior can be proven |
| C. Replace the DO proof with the existing FastAPI + Redis origin path | Existing owner/provider lifecycle and Redis shared-state semantics are more mature | Requires a public always-on origin and a permitted free host; those prerequisites are not evidenced | 18/25 | High | Use only after origin and permanent-free host are proven |

**Selection:** Option B is the preferred next local engineering proof. Do not remove lease alarms until the red-team acceptance tests prove stale consumers cannot receive events, ACK after expiry, retain compaction rights, or block a replacement owner. The fallback is Option C only if a real always-free origin is independently verified. Paid plan is never Plan B.

## 7. Five premortem risks

| Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|
| Alarm writes scale with active client heartbeats | Row writes/day approach 100,000 | DO storage operations are throttled for the rest of the daily window | Count setAlarm/deleteAlarm calls per message; remove redundant alarm rewrites; budget account-wide | Keep DO live path disabled; use separately verified zero-cost origin |
| Stale lease remains connected after removing alarm | Expired socket still receives a frame | Stale or replaced consumer sees data | Validate active lease, owner token and fencing token before every send/ACK; close on next activity; test replacement races | Keep bounded expiry alarm only at a measured cadence |
| Forced-eviction test mistaken for natural hibernation | Local test passes but production duration remains high | Quota assumptions wrong | Separate forced reconstruction from natural idle hibernation proof | Do not deploy until runtime proof exists |
| Outbound provider WS assumed to be continuous through DO eviction | Provider feed stalls or becomes orphaned after 15-minute prevention window | All live clients lose fresh data or see stale feed | Provider connection must have an explicit owner/lifecycle independent of client DO hibernation | Use separate proven ingest runtime or leave provider OFF |
| Seconds config mistaken for user-facing control | UI says Seconds OFF but backend env differs | Unexpected second-frame demand or confusing controls | One authoritative state, separate Server Master and Seconds endpoints, readback and four-state tests | Keep Seconds default OFF and expose no enable action until UI/API is complete |

## 8. Ordered implementation and proof plan

1. **Instrument the alarm path locally**
   - Done when every setAlarm/deleteAlarm call can be counted by reason (auth timeout, lease expiry, close cleanup, etc.) without logging credentials or user identifiers.
   - Test: deterministic fake-clock message sequence; assert exact write count for ping, ACK, subscribe, close and multiple sockets.

2. **Implement alarm-write reduction**
   - Done when lease renewal no longer rewrites a scheduled alarm for every heartbeat/ACK unless required by the selected expiry strategy.
   - Test: one, 12, 32 and 64 synthetic clients; compare rows written/day model and assert bounded writes.

3. **Red-team lease correctness**
   - Done when expired, replaced, fenced, revoked and disconnected sockets cannot receive events or commit ACKs.
   - Test: expire lease, emit event, send ACK, reconnect same consumer ID with new owner token/fence, then attempt stale socket message; stale consumer must not receive or commit.

4. **Prove natural hibernation separately**
   - Done when Cloudflare runtime evidence shows a naturally idle hibernation cycle with live inbound sockets and successful wake/recovery.
   - Test: use supported runtime/deployment proof; forced evict test remains a separate test category.

5. **Measure actual quota envelope**
   - Done when request units, SQLite rows read/written, alarms, storage, duration, active sessions and reconnect churn are measured under bounded load.
   - Test: load levels 1/4/8/12/32/64; stop before any free allowance is approached; no deployment or account resource creation without explicit cost approval.

6. **Complete Seconds owner control**
   - Done when a separate authenticated owner switch exists, readback is authoritative, default OFF is preserved, and all four combinations above pass.
   - Test: unauthorized mutation denied; shared-store outage fails closed; ON/OFF revision monotonic; Seconds OFF never affects non-second frames or Server Master; Seconds ON cannot override Server Master OFF.

7. **Public production acceptance**
   - Done only with public DNS/TLS/WSS, real identity, real permitted provider, Android E2E, reconnect/recovery, quota evidence and Gate 10 acceptance.
   - No deployment in this batch.

## 9. Zero-cost controls retained

- No Workers Paid activation.
- No paid provider or Databento activation.
- No Cloudflare resource creation or deployment.
- No Vercel deployment.
- No billing inspection or mutation.
- No APK final release before Stage 6.
- No Scanner Pair or indicator implementation before its authorized stage.
- Seconds gate remains OFF by default.

## 10. Current evidence status

| Workstream | Status | Evidence boundary |
|---|---|---|
| DO protocol and durable-state source | 🟢 | Source and local runtime tests |
| Forced eviction and attachment restoration | 🟢 | Explicit test-helper eviction/reconstruction |
| Natural hibernation under actual idle policy | 🟡 | Not proven by forced-eviction tests |
| Alarm/write quota model | 🟡 | Source call path identified; no measured deployment usage |
| Server Master owner lifecycle | 🟢 | Source and controlled lifecycle tests |
| Seconds backend gate | 🟢 | Config default OFF and request/subscribe validation |
| Separate Seconds owner-facing runtime button | 🟡 | Not present in inspected frontend/API |
| Real provider lifecycle on Cloudflare | 🟡 | No real provider/Cloudflare integration evidence |
| Public WSS and Android E2E | 🟡 | Not proven |
| Stage 1 / Gate 10 | 🟡 | Remains open and locked |

## Official references

1. Cloudflare Durable Objects Pricing — https://developers.cloudflare.com/durable-objects/platform/pricing/
2. Cloudflare Durable Object Lifecycle — https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/
3. Cloudflare WebSocket Hibernation — https://developers.cloudflare.com/durable-objects/best-practices/websockets/
4. Cloudflare Durable Objects Testing — https://developers.cloudflare.com/durable-objects/examples/testing-with-durable-objects/
5. Cloudflare Durable Objects Rules — https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
