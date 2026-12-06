# Batch 201 — FastAPI/Redis Production WebSocket Lease Source Audit

Date: 2026-12-06  
Project: DEZZTA CHART  
Base source: `dece38fb8686780bd65c00027cb04e634310854a`  
Scope: production WebSocket source-path audit, alarm-free semantics, lease timing, quota arithmetic, and acceptance work

## 1. Executive decision

The source-backed production WebSocket path inspected in this batch is **FastAPI + Redis**, not a Durable Object WebSocket runtime. The Cloudflare production-ingress Worker is a proxy layer; the Durable Object alarm implementation belongs to the separate synthetic proof Worker described in Batch200. The production FastAPI/Redis path inspected here contains no Durable Object Alarm API.

The architecture decision to prohibit DO Alarms in production is compatible with the existing FastAPI/Redis path. However, this source audit does **not** establish production readiness. It identifies two concrete lease-hardening items that must be implemented and tested before the WebSocket source path can be accepted:
1. A long initial replay can run before the periodic connection-lease renewal loop begins.
2. Redis lease expiry calculations use application-process wall-clock timestamps passed into Lua, rather than Redis server time. Clock skew between backend processes can therefore alter lease admission/renewal decisions.

No account settings, Cloudflare resources, deployment, billing settings, paid products, Vercel deployment, provider activation, or APK release were changed.

## 2. Files and exact source evidence inspected

Source commit: `dece38fb8686780bd65c00027cb04e634310854a`.

- `backend/app/main.py`
  - Builds `RedisSharedGuard` from configured Redis URL and enforces a shared Redis control store in production.
  - Uses `/ws/market-data` as the FastAPI WebSocket endpoint.
  - Generates a fresh `uuid4().hex` connection ID per socket.
  - Acquires a global connection reservation before authentication, then an account-scoped reservation after verified identity.
  - Starts the periodic lease-renewal deadline only after initial authentication, subscription validation, snapshot/replay preparation, and replay transmission.
  - In the live event loop, checks the lease deadline before processing a completed receive/queue task; Redis renewal failure or expired lease closes the socket.
  - Sends queued live events with `await websocket.send_json(queued_event)`.
  - Releases the exact random connection ID in the outer cleanup path.
  - The owner-controlled Server Master loop reads shared state, closes local sockets when OFF, reconciles provider lifecycle, and uses owner wake-up plus a 10-second bounded remote poll.
- `backend/app/shared_guard.py`
  - `WEBSOCKET_LEASE_SCRIPT` prunes expired sorted-set entries, enforces global/account caps, and writes lease expiry scores.
  - `WEBSOCKET_RENEW_SCRIPT` prunes expired entries and renews only a still-present connection ID; it does not recreate an expired lease.
  - `WEBSOCKET_RELEASE_SCRIPT` removes the connection ID from the global and account sets.
  - Current Lua scripts receive `now_ms` from the application process via ARGV; they do not call Redis `TIME`.
- `backend/app/ohlcv_redis_ack_lease.py` and the ACK receipt path are a separate concern: ACK consumer ownership has a fencing token and durable receipt protocol. That does not mean the general connection-cap lease itself has the same fencing semantics.
- `cloudflare/production-ingress/worker.mjs` and Batch200 document: ingress proxy and synthetic proof Worker are separate roles. Do not treat the proof Worker as a production provider feed.

## 3. Findings and severity

### Finding 201-A — lease renewal starts after initial replay

**Status: OPEN — requires code hardening and a regression test.**

The general Redis connection lease is acquired before authentication and renewed again with the verified account subject. However, the periodic renewal loop's `next_lease_refresh` deadline is initialized only after the initial snapshot/replay has been sent. Replay can contain up to `MAX_WEBSOCKET_REPLAY_EVENTS = 10,000` events. A sufficiently slow client or large replay can therefore consume the remaining lease TTL before the renewal loop begins.

The current post-replay loop does fail closed when renewal returns false. That protects the subsequent live loop, but it does not prove that the lease remained valid during every replay frame.

Required correction:
- Establish a monotonic connection-lease deadline immediately after the account-scoped lease acquisition succeeds.
- Bound each replay send by the remaining lease lifetime; abort/close if the deadline is reached.
- Ensure the first renewal is scheduled from the actual account-lease acquisition time, not from completion of replay.
- Keep Redis renewal frequency bounded; do not renew once per market-data frame.
- Add deterministic tests with a deliberately slow replay/send path and an injected lease expiry.

### Finding 201-B — application wall-clock drives Redis lease score

**Status: OPEN — requires Lua change and real Redis integration test.**

Both lease acquisition and renewal pass `int(time.time() * 1000)` from the application process to Redis Lua. Multiple backend hosts with clock skew can disagree about expiry. A host whose clock is ahead can prune a still-valid lease; a host whose clock is behind can retain an expired lease longer than intended.

Important Redis scripting constraint: do **not** naively call `TIME` inside the mutating Lua script. Redis scripting documentation describes determinism restrictions on non-deterministic commands such as `TIME` when followed by dataset mutations. The command reference confirms `TIME` returns the Redis server's seconds and microseconds, but that alone does not authorize its use inside a write script.

Required correction:
- Retrieve the authoritative timestamp with a separate Redis `TIME` command, then pass that timestamp into the atomic lease Lua script. This avoids application-host clock skew while preserving deterministic mutation scripts.
- Quantify the time gap between the separate `TIME` call and the subsequent `EVAL`; use a conservative bound or reject/retry if the observed round-trip exceeds the configured safety budget.
- Do not use a two-command time read/write sequence without explicitly testing its latency and race envelope.
- Keep lease duration bounded and validate the configured value.
- Add a Redis integration test that monkeypatches application wall-clock time far ahead/behind and proves lease decisions follow Redis time, plus a delayed-Redis-response boundary test.
- Document Redis fail-closed behavior when the shared store is unavailable.

### Finding 201-C — general connection lease is not the ACK fencing lease

**Status: VERIFIED DISTINCTION; no conflation permitted.**

The connection-cap lease uses a per-socket random UUID and sorted-set expiry. The ACK consumer lease has a separate fencing token and durable receipt path. Do not claim that ACK fencing protects every WebSocket connection or that the general connection lease supports a same-ID reconnect takeover. A new connection receives a new UUID; stale cleanup removes only that UUID.

Required guard:
- Preserve UUID uniqueness and exact-ID cleanup.
- Add a regression test proving close/error cleanup for an old connection ID cannot remove a different new connection ID for the same account.
- Keep ACK receipt fencing tests separate from connection-cap tests.

### Finding 201-D — Server Master and Seconds timeframe controls remain separate

**Status: SOURCE-INTEGRATED; live owner environment unverified.**

The Server Master is a Redis-shared owner/operator control with production default OFF and fail-closed state reads. Seconds timeframe admission is separately gated by configuration and an allowlist. Server Master OFF drains this process's sockets and reconciles the source provider lifecycle; remote processes observe OFF through bounded polling. The switch does not stop the ASGI host, Redis, Worker ingress, or hosting baseline.

Operational bound from current source:
- Remote state polling: 10 seconds per backend process.
- Maximum shared-state reads from this loop: (86,400 / 10 = 8,640) reads/day/process, excluding startup and owner writes.
- For (N) backend processes: (8,640N) periodic reads/day.

This is source-derived arithmetic, not measured Redis quota or account cost.

## 4. Five-lane review

### Lane 1 — scope and definitions

The inspected production path is:
1. Cloudflare ingress Worker (proxy boundary)
2. FastAPI `/ws/market-data`
3. Firebase identity verification and single-use ticket consumption
4. Redis connection admission lease and Server Master state
5. SQLite/Redis-backed OHLCV snapshot, replay, and stream hub
6. Optional ACK consumer lease/receipt path, disabled unless explicitly configured

It is not proven that this path is deployed or reachable publicly. No public WSS origin, public DNS/TLS handshake, real Firebase production identity, or real provider stream is established by this source audit.

### Lane 2 — architecture options

| Option | Pros | Cons | Risk score (1–25) | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Keep FastAPI + Redis; harden lease timing and Redis-time authority | Smallest change; preserves current code; no DO Alarm dependency; no new Cloudflare product | Still requires a reachable origin and separately proven Redis hosting/quota | 8 | Medium | Existing origin and Redis are genuinely available at verified zero cost |
| B. Move the complete WebSocket service to native Worker + DO | Cloudflare-native WebSocket ingress; potential hibernation for eligible inbound sockets | Requires provider, auth, persistence and quota redesign; outbound provider connection does not inherit inbound hibernation; Alarm ban still applies | 17 | Very high | Only after a separate architecture and quota proof shows it is safer and remains within free allocation |
| C. Keep proxy + external scheduler/cron for lease sweeps | Exact scheduled cleanup while idle | New scheduler, quota, credentials and billing surface; violates current no-scheduler/no-added-cost decision | 22 | Medium | Not approved under current project constraints |

**Selected strategy: Option A.** It has the smallest blast radius and preserves the already-tested FastAPI/Redis architecture. Do not migrate to DO merely to solve a lease-timing issue.

### Lane 3 — premortem (top five)

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Replay continues after lease deadline | Renewal starts only after replay | Replay duration approaches lease TTL | One stale socket may receive a replay tail | Monotonic deadline + bounded send timeout + test | Abort replay and require fresh authenticated reconnect |
| Backend clock skew distorts lease expiry | App wall-clock passed to Redis Lua | Inconsistent connection-cap behavior across hosts | Premature disconnects or stale capacity occupancy | Redis `TIME` inside Lua | Fail closed and restart lease acquisition after time source is stable |
| Old close removes a new connection | Cleanup key reused or identity weakened | Connection count drops unexpectedly after reconnect | Account/global cap accounting becomes inaccurate | UUID per socket + exact-ID release | Rebuild admission state from live lease set after controlled expiry |
| Redis unavailable during renewal | Shared guard outage/network interruption | 1013 close reason and Redis errors | Active clients disconnect | Fail closed; bounded reconnect/backoff; health/readiness gating | Keep Server Master OFF until shared guard is healthy |
| Server Master OFF races provider startup | Async startup overlaps owner OFF | Provider reports connected after OFF | Unwanted upstream session and client fan-out | Serialized lifecycle lock + re-read desired state after start settles | Stop source, keep gateway OFF, block restart until confirmed |

### Lane 4 — red-team checks

- A lease timer is not enough if replay sends occur before the timer starts.
- A lease check after a frame is sent cannot revoke that frame; outbound sends must be bounded by the lease deadline.
- Renewing on every frame would add avoidable Redis work and is not the selected fix.
- Application wall-clock values are not an authoritative distributed lease clock.
- ACK fencing is not a substitute for connection-cap lease validation.
- A 10-second Server Master poll is a bounded operational delay, not instantaneous global shutdown.
- Source integration tests do not prove public WSS, provider availability, Android network handover, or account-wide zero billing.

### Lane 5 — ordered implementation and proof

1. **Fix 201-A.** Add monotonic lease deadline from account lease acquisition; bound replay/live sends by remaining deadline.  
   Done only when replay and live event tests show no frame send is initiated after local lease deadline and expiry closes the socket.
2. **Fix 201-B.** Move lease time calculation into Redis Lua with `TIME`.  
   Done only when real Redis integration proves clock-skewed application time cannot change lease validity.
3. **Prove 201-C.** Add old-connection cleanup isolation test.  
   Done only when releasing connection A cannot remove connection B's global/account entries.
4. **Run targeted backend suite and exact-head CI.**  
   Done only when tests and security checks complete on the exact source SHA; report skipped fixture tests separately.
5. **Re-audit ingress and production topology.**  
   Done only when a real public WSS endpoint, origin, Firebase identity, provider and Redis runtime are independently exercised. No deployment is authorized by this document.

## 5. Quota and cost arithmetic

With the current default lease duration of 45 seconds and refresh cadence of one-third of the lease (15 seconds):
- Refreshes per continuously connected socket per day: (86,400 / 15 = 5,760).
- For (C) continuously connected sockets: (5,760C) lease-renewal EVAL operations/day, plus acquire/release operations.
- At 100 concurrent sockets: 576,000 renewal EVAL operations/day.
- At 500 concurrent sockets: 2,880,000 renewal EVAL operations/day.

These are upper-bound continuous-connection scenarios, not observed usage and not a Cloudflare invoice estimate. The Redis provider's plan, command quota, persistence and billing are not verified here. This arithmetic is a strong reason to avoid per-frame renewals and to keep connection counts bounded.

Server Master periodic polling:
- (8,640N) shared-state reads/day for (N) backend processes at a 10-second interval.
- This is separate from per-socket lease renewal load.

No billing inspection was performed, in accordance with the owner's instruction to defer billing. No claim of account-wide zero invoice is made.

## 6. Production acceptance boundary

The following remain unproven and must not be colored green:
- Public DNS/TLS/WSS handshake to a deployed DEZZTA endpoint.
- Real FastAPI origin reachability behind the selected Cloudflare ingress.
- Real Firebase ticket issuance, consumption, revocation and entitlement E2E.
- Real provider stream, reconnect, backpressure, data integrity and licensing approval.
- Redis production TLS/ACL/persistence/recovery and quota headroom.
- Android physical-device lifecycle, network handover, background/foreground and reconnect E2E.
- Load/soak, backup/restore, incident response and rollback evidence.
- Account-wide billing status (explicitly deferred).

Stage 1 remains active. Gate 10 remains locked. Stage 2–6 and final APK remain locked. No Scanner Pair or indicator feature development is authorized by this batch.

## 7. Zero-cost and release guardrails

- No Workers Paid, paid trial, paid product, new Cloudflare resource, deployment, Vercel deployment, billing inspection/change, Databento activation, or APK release.
- Do not treat a generic Cloudflare `standard` usage-model label as proof of Free or Paid.
- Do not treat CI success as live production acceptance.
- No scheduled alarm, cron, queue loop, or per-frame Redis renewal is introduced.
- Keep Seconds timeframe default OFF and Server Master production default OFF until owner runtime acceptance.

## 8. References

- Source commit: https://github.com/deszztagd377-pixel/dezzta-chart/commit/dece38fb8686780bd65c00027cb04e634310854a
- Batch200 no-Alarm decision: https://github.com/deszztagd377-pixel/dezzta-chart/blob/2c7ea6b259105f99f13b365928fef5c0940be442/docs/WORK_CYCLE_2026-12-06_BATCH200_NO_DO_ALARMS_PRODUCTION_DECISION.md
- Cloudflare Workers plan limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Cloudflare Durable Objects Alarm API: https://developers.cloudflare.com/durable-objects/api/alarms/
- Redis TIME command (server time, seconds + microseconds): https://redis.io/docs/latest/commands/time/
- Redis Lua scripting determinism constraints: https://redis.io/docs/latest/develop/programmability/eval-intro/
- Redis sorted-set commands: https://redis.io/docs/latest/develop/data-types/sorted-sets/

## 9. Verification statement

This is a source audit and implementation decision record. No source runtime change or test run is claimed in this batch. The findings above are based on the exact source SHA listed at the top. A documentation commit does not earn Stage 1 acceptance points and does not close the production WebSocket gate.
