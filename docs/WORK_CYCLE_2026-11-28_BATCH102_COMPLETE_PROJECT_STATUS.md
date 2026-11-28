# Batch 102 — Complete project status and production ACK acceptance report

**Snapshot date:** 28 November 2026 (UTC)  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Branch:** `work/batch95-websocket-ack-protocol`  
**Pull request:** [#13](https://github.com/deszztagd377-pixel/dezzta-chart/pull/13) — OPEN, unmerged  
**Current branch HEAD:** `30aaf0d15a2aca6831a4d037a3143926281b4682`  
**Latest CI-verified application tree:** `d9bdd7a919a5c76e91aa2de85d91b11dc1a21eee`  
**Stage:** Stage 1 only — 30/40 provisional (75%); Gate 10 0/10 formally closed  
**Deadline:** 24 December 2026 — 26 calendar days remain from the snapshot date  
**Cost policy:** zero-cost only; no paid plan, service, deployment or billing change used

## 1. Executive determination

The Production WebSocket ACK v1 path is now integrated into the FastAPI `/ws/market-data` route and has passed route-level CI on the application source tree `d9bdd7a`. The ACK path is opt-in and disabled by default. Four required GitHub Actions workflows are terminal SUCCESS on that exact application tree: automated tests, CodeQL, OCI ARM64 readiness, and full Git-history secret audit.

The current branch HEAD is `30aaf0d`. A Git comparison from the CI-verified source tree `d9bdd7a` to this HEAD shows only two documentation files changed: `PROJECT_STATUS.md` and this Batch 101 report. No application source or test files changed after the verified source tree. The latest documentation commit explicitly uses `[skip ci]`; therefore no separate Actions run exists for the documentation-only HEAD. The application CI evidence remains tied to `d9bdd7a`, not falsely attributed to `30aaf0d`.

This is not production acceptance. Public WSS, real Firebase identity/revocation/entitlement, production Redis TLS/ACL, multi-host durable receipt topology, browser/Android E2E, capacity/retention and final APK acceptance remain open.

## 2. Exact CI evidence

All four runs below are completed; every listed job is completed with conclusion SUCCESS.

| Workflow | Run | Terminal result |
|---|---:|---|
| Automated Tests | [46157683134](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683134) | SUCCESS — 41/41 workflow steps |
| CodeQL | [46157683166](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683166) | SUCCESS — Python 8/8 and JavaScript/TypeScript 8/8 |
| OCI ARM64 readiness | [46157683128](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683128) | SUCCESS — native ARM64 build/smoke 7/7 |
| Full Git-history secret audit | [46157683132](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683132) | SUCCESS — 6/6 |

Automated test details from the run log:
- Backend pytest: 1,509 passed, 1 skipped, 6 warnings.
- The skipped test is `tests/test_shared_guard_tls_integration.py::test_real_redis_tls_ca_hostname_acl_and_shared_guard_operations`; the isolated real-Redis TLS fixture was not configured.
- The production ACK route contract test passed.
- SQLite backup/restore, backend container health, Redis ACL persistence/AOF restart checks, backend reconnect, non-root runtime, mounted-volume ownership, SQLite integrity and HTTP rate-limit checks passed in the CI workflow.
- Frontend suite: 35 test files passed, as recorded by the authoritative Batch 101 workflow report.
- Six warnings are visible and retained; they are not silently suppressed.

The skipped Redis TLS integration test is an explicit limitation. Unit validation and container checks do not prove the actual production Redis endpoint, certificate chain, hostname validation, ACL policy, network policy or credential rotation.

## 3. Production WebSocket ACK v1 — implemented behavior

### Configuration and negotiation
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false` by default.
- ACK v1 is advertised only when the feature is explicitly enabled, required Redis lease support is available, and the authenticated client supplies a validated stable installation identifier.
- Browser installation identity is non-secret and stored in local storage. If persistent storage or secure random generation is unavailable, the client omits ACK negotiation and ordinary streaming remains available.
- The authenticated account subject, installation ID and canonical exact-series digest scope the consumer.

### Ownership, lease and fencing
- Redis `SET NX PX` acquires an exclusive consumer lease.
- Token-checked Lua scripts validate, renew and release lease ownership.
- The route acquires the Redis lease before allocating the durable SQLite fencing token.
- The token is monotonic and persists beside the receipt data, so Redis restart does not reset the fence sequence.
- The route binds the allocated fence to the lease and rechecks ownership after allocation and before receipt commits.
- SQLite rejects a receipt whose fencing token is not the latest allocated token for the account/consumer/series tuple.

### Event ledger and durable receipt
- Events enter the per-socket bounded ledger only after successful WebSocket send.
- ACK validation checks stream identity, sequence, durable cursor, event ID and SHA-256 digest against an event sent on that socket.
- Receipt commit is transactional and precedes the outbound `market_data.acknowledged` confirmation.
- Duplicate ACK for the same durable event is idempotent.
- Invalid ACK, stale fence, lease loss or receipt storage error fails closed.
- Lease release is attempted during socket cleanup; Redis TTL is the fallback.

### Route-level tests
CI covers authenticated route negotiation, replay-to-ACK, receipt persistence, duplicate ACK, monotonic fencing, stale-owner rejection, Redis lease contention/ownership and the contract that durable commit happens before ACK confirmation.

## 4. Production acceptance still open

| Gate | Current status | Evidence required to close |
|---|---|---|
| Public WSS and reverse proxy | YELLOW | Owner-controlled public endpoint, TLS chain, proxy upgrade headers, idle timeout and reconnect acceptance |
| Firebase identity | YELLOW | Real signed ticket, signature/issuer/audience checks, revocation, expiry and entitlement E2E |
| Production Redis TLS/ACL | YELLOW | Real target Redis TLS fixture, CA/hostname validation, ACL least privilege, credential rotation and network restrictions |
| Durable receipt topology | YELLOW | Prove all backend workers share one durable SQLite file with safe single-writer/volume semantics, or use a cluster-wide durable store |
| Browser E2E | YELLOW | Real browser reconnect, replay, restart, lease takeover, invalid digest, duplicate delivery and slow-consumer tests |
| Android WebView E2E | YELLOW | Same lifecycle cases on a real Android/WebView build/device |
| Receipt retention and quotas | YELLOW | Bounded retention policy, per-account consumer quota and cleanup/restore tests |
| ACK capacity | YELLOW | Concurrent ACK throughput, SQLite lock-wait, latency and back-pressure benchmark |
| Current final APK | YELLOW | Rebuild from accepted integrated source, verify signature/hash/package, install and run Android E2E |

**SQLite topology warning:** the current receipt store is file-backed SQLite. Independent local database files on separate backend hosts do not constitute a shared durable receipt store. Do not enable ACK in a multi-host deployment until the topology is proven safe.

**Activation rule:** keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until the production Redis, database topology, Firebase identity, public WSS and browser/Android acceptance gates are closed.

## 5. Android artifact status

A previous zero-cost Android debug APK workflow succeeded on older frontend/client source SHA `23b25c78780e485b918e3a81bc898362b34c94ab` (run [46154686017](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46154686017)). That artifact is not the final integrated APK and is not device-accepted. It expires 5 December 2026 according to the earlier artifact record. The four Batch 101 CI runs did not include an Android APK workflow. Rebuild and verify the APK after the integrated client identity changes; do not label the old artifact as final.

## 6. Repository and deployment safety

- PR #13 is OPEN and unmerged.
- At this snapshot GitHub reports the PR as non-mergeable. The PR base is `phase-2/market-data-foundation`; current compare reports 193 commits ahead and 0 behind, but GitHub still reports `mergeable=false`. Do not merge, force-push or rewrite history blindly. Reconcile the PR/base relationship and inspect conflicts first.
- The two Vercel commit status contexts report `failure` with the `build-rate-limit` URL. This is the free-tier preview build quota, not a failed GitHub Actions workflow. Do not upgrade or spend money.
- No production deployment, paid service, billing change or new Cloudflare resource was used.
- Main branch was not modified in this work cycle.
- No unattended 10-minute loop or background CI waiting is claimed. CI statuses above were explicitly queried to terminal state.

## 7. Stage control and scope

- Stage 1: 30/40 provisional (75%) according to the current project acceptance ledger.
- Gate 10: 0/10 formally closed.
- Stage 2: not authorized until Stage 1 is 40/40 and the project owner explicitly approves.
- Footprint, Volume Profile and Heatmap feature development is out of scope during Stage 1. Only indicator foundation/integration work is allowed.
- The ACK work belongs to Stage 1 infrastructure/reliability foundation; it does not authorize indicator feature development or automatic transition to Stage 2.

## 8. Parallel Stage 1 workstreams — distinct engineering disciplines

1. **Market-data protocol/backend:** finish ACK failure-path tests, replay/reconnect reconciliation and API contract review.
2. **Identity/security:** validate Firebase ticket verification, revocation, entitlement, origin policy and rate limits.
3. **Infrastructure/storage:** prove Redis TLS/ACL and SQLite durable topology, backup/restore and failover behavior.
4. **Client/mobile integration:** browser and Android WebView reconnect, process restart, duplicate delivery and lease-takeover E2E.
5. **Performance/reliability:** benchmark concurrent ACK throughput, SQLite lock contention, memory bounds, receipt retention and slow consumers.
6. **Release engineering/acceptance:** rebuild APK, verify package/signature/hash, produce release evidence and close Stage 1 acceptance matrix.

These are workstreams to execute in parallel only where dependencies allow. They are not claims that all gates have already passed.

## 9. Deadline mathematics and decision

There are 26 calendar days from 28 November to 24 December 2026. The project needs six stages plus a final APK within that interval. A guaranteed completion date cannot be responsibly asserted while Stage 1 remains 30/40 provisional and external production acceptance has not been performed.

The correct critical path is:
1. Close remaining Stage 1 owner-acceptance evidence and the 10 formal gates.
2. Complete production WebSocket/identity/storage/E2E acceptance without enabling unsafe defaults.
3. Obtain explicit Stage 1 approval before starting later stages.
4. Run stages 2–6 in dependency-aware parallel workstreams and keep indicator development within its own authorized stage.
5. Build, sign, install-test and hash-verify the final APK from the accepted integrated release source.

Do not trade correctness for a green dashboard. Green means evidence-backed acceptance; yellow-green means implementation is strong but a production/owner gate remains; yellow means work or proof is outstanding.

## 10. References

- [Batch 101 Production WebSocket ACK report](WORK_CYCLE_2026-11-28_BATCH101_PRODUCTION_WEBSOCKET_ACK.md)
- [Stage 1 acceptance matrix](STAGE_1_ACCEPTANCE_MATRIX.md)
- [Project stage roadmap](PROJECT_STAGE_ROADMAP.md)
- [PR #13](https://github.com/deszztagd377-pixel/dezzta-chart/pull/13)
- [Automated Tests run 46157683134](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683134)
- [CodeQL run 46157683166](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683166)
- [OCI ARM64 run 46157683128](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683128)
- [Secret History Audit run 46157683132](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46157683132)
