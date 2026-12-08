# Batch 103 — Parallel foundation hardening, scope correction and APK verification

**Snapshot:** 28 November 2026, 15:40 UTC  
**Application branch:** `work/batch95-websocket-ack-protocol`  
**Application source/test HEAD:** `e7e9c9c93c7a9c61d580a326c2f5127535a7b21f`  
**PR:** [#13](https://github.com/deszztagd377-pixel/dezzta-chart/pull/13), OPEN and unmerged  
**Stage:** Stage 1 only — 30/40 provisional (75%); Gate 10 = 0/10 formally closed  
**Deadline:** 24 December 2026 — 26 calendar days remained on 28 November  
**Cost:** ZERO COST; no paid service, billing change, production deployment or new Cloudflare resource

## 1. Executive result

Batch 103 closed two engineering gaps and corrected one scope violation:

1. Redis ACK lease access is now included in the CI least-privilege ACL using only `~dezzta:{ohlcv-ack-*}:lease`. A real TLS-only Redis integration test exercised acquire, ownership assertion, renew and release through the restricted ACL. The dedicated test passed.
2. Chart-visible SMA/EMA/Bollinger overlays were removed from `CandlestickChart.tsx`; the related lifecycle test was restored to the integration-base version. Calculation and hook foundations under `src/indicators/` remain, but no visible indicator development is carried forward in Stage 1.
3. The debug APK was rebuilt from this exact source/test HEAD. CI verified package identity, v1/v2 signature and SHA-256 checksum.

**No Stage 1 criterion was awarded by these CI runs.** CI cannot substitute for owner-host, Firebase, public endpoint or real-device acceptance.

## 2. Exact-head CI — 5/5 terminal SUCCESS

All five runs target the same application source/test SHA `e7e9c9c93c7a9c61d580a326c2f5127535a7b21f` and are terminal:

| Workflow | Run | Result |
|---|---:|---|
| Automated Tests | [46160839641](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46160839641) | SUCCESS — 41/41 steps |
| CodeQL | [46160839602](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46160839602) | SUCCESS |
| OCI ARM64 Image Readiness | [46160839616](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46160839616) | SUCCESS |
| Full Git History Secret Audit | [46160839604](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46160839604) | SUCCESS |
| Android APK Build | [46160839595](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46160839595) | SUCCESS |

Automated Tests evidence:
- Frontend: **35 test files, 341 tests passed**.
- Backend: **1,509 passed, 1 skipped, 6 warnings**.
- The one pytest skip is the Redis TLS integration test inside general backend pytest because that step does not receive the isolated TLS fixture variables.
- Separately, the dedicated TLS-only Redis step configured the fixture and ran `tests/test_shared_guard_tls_integration.py`: **1 passed**. This test includes ACK lease acquire/ownership/renew/release under the least-privilege ACL.
- The dedicated step also confirmed TLS-only Redis connectivity and AOF/ACL persistence across a real container restart.
- Synthetic Worker, frontend production build, backend dependency audit, SQLite benchmarks, backend container build/smoke and image vulnerability reporting completed successfully.
- Six backend warnings remain visible; they were not suppressed.

The dedicated Redis TLS test is CI evidence only. It does not prove the owner's production Redis endpoint, certificate rotation, firewall/private network, credential injection or host persistence.

## 3. Redis ACK ACL hardening

Commit `208165820ae0b02cfb55eff4b388786d55b6277b` added:
- Exact key pattern `~dezzta:{ohlcv-ack-*}:lease` to the isolated Redis TLS ACL and container ACL smoke fixture.
- A real Redis TLS integration assertion for lease acquire, ownership check, renew and release.
- Matching deployment/backend documentation.

The key pattern is intentionally narrow. Redis documents `~<pattern>` as a glob-style key-access rule and permits multiple patterns; broad `~*` access is not used here. See [Redis ACL documentation](https://redis.io/docs/latest/management/security/acl/).

Production activation remains disabled by default: `WEBSOCKET_CONSUMER_ACK_ENABLED=false`.

## 4. Stage 1 scope correction — indicator UI deferred

The prior branch contained chart integration that created five line-series overlays for SMA20, EMA20 and Bollinger bands. That was chart-visible indicator work and did not comply with the Stage 1 boundary.

Commit `e7e9c9c` restores these files to their integration-base versions:
- `src/components/CandlestickChart.tsx`
- `src/components/CandlestickChart.lifecycle.test.tsx`

The calculation/hook foundations under `src/indicators/` remain for the later authorized stage. The chart component no longer imports or renders the indicator hook or line overlays. No Footprint, Volume Profile or Heatmap implementation was added.

## 5. Android artifact — successful debug build, not final release

- Workflow: [Android APK Build — run 46160839595](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46160839595)
- Artifact: [dezzta-chart-android-debug-apk](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46160839595/artifacts/15269955401)
- Artifact ID: `15269955401`
- Archive size: **3,884,718 bytes**
- Artifact expiry: **5 December 2026, 15:39:39 UTC**
- Package: `com.dezzta.chart`
- Version: `versionCode=1`, `versionName=1.0`
- APK SHA-256: `a7fa473fb2b6d40b6939fc08f7711b0054d5806f69a94d0fa6e2ec3654ad2893`
- Signature verification: v1 = true; v2 = true; v3/v3.1/v4 = false.
- Preview-release publication was skipped by design.

This is a debug APK produced with the CI debug signing configuration. It is **not** a production release-signed APK, is not a final Stage 6 artifact, and has not passed owner-device installation or Android WebView E2E acceptance. Do not label it final.

## 6. Production WebSocket acceptance boundary

The FastAPI `/ws/market-data` route contains the opt-in ACK v1 path. The feature flag remains false by default. The route uses authenticated account scope, a stable client installation ID, Redis exclusive lease, durable SQLite fencing token, per-socket sent-event ledger, sequence/cursor/event-ID/digest validation, transactional receipt commit before ACK confirmation, duplicate idempotency and fail-closed error handling.

Still not accepted:
- Real Firebase signed-ticket issuer/audience/signature, revocation, expiry and entitlement E2E.
- Owner-host Redis TLS/ACL, certificate rotation, private binding/firewall, persistence and recovery.
- Public HTTPS/WSS endpoint, reverse-proxy upgrade/timeout configuration and TLS acceptance.
- Safe durable receipt topology for every possible backend owner.
- Browser and Android WebView reconnect/replay/restart/lease-takeover/slow-consumer E2E.
- ACK load, SQLite lock contention, bounded retention and per-account consumer quota evidence.
- Final production-signed APK and real-device acceptance.

**SQLite topology warning:** the receipt store is file-backed SQLite. Independent per-host database files are not a shared durable receipt store. SQLite WAL requires participating processes to be on the same host and does not work over a network filesystem; there is only one WAL writer at a time. Do not put a WAL database on NFS/network storage or claim cross-host durability without a supported storage design. See [SQLite WAL documentation](https://www.sqlite.org/wal.html) and [SQLite corruption guidance](https://www.sqlite.org/howtocorrupt.html).

Keep ACK disabled until owner-host Redis, Firebase identity, public WSS, durable storage topology and browser/Android acceptance are closed.

## 7. Parallel workstream reconciliation

| Workstream | Batch 103 result | Remaining boundary |
|---|---|---|
| Backend / WebSocket | ACK route remains integrated and opt-in; Redis lease contract exercised | Production WSS, identity, receipt topology and lifecycle E2E |
| Security / Redis | Least-privilege ACK namespace added; real TLS/ACL integration passed | Owner-host ACL, rotation, private network and recovery |
| CI / supply chain | Four required CI workflows passed on exact SHA | Owner/device acceptance is separate |
| Frontend / stage control | Visible indicator overlays reverted; foundations retained | No indicator feature work until Stage 4 |
| Android / release | Debug APK built, signed, checksum-verified and uploaded | Final release signing, install/device E2E and final package |
| Runner / governance | Runner docs reconciled in commit `279132f`; recurring 10-minute automation remains cancelled | Legacy AI/Batch89 workflows remain manual; no autonomous coding |
| Project / integration | PR body and current checkpoint reconciled | PR divergence must be resolved safely before merge |

## 8. Stage control, deadline and merge safety

**Stage 1:** 30/40 = 75% provisional.  
**Gate 10:** 0/10 formally closed. Remaining owner-controlled criteria: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**.  
**Stage 2:** not authorized until Stage 1 reaches 40/40 and the owner explicitly approves. Stages 2–6 are not complete; no overall project percentage is claimed.

The ten remaining criteria require real owner evidence: secret injection/rotation, Firebase identity and entitlement, owner-host Redis, DB restore, encrypted backup/key recovery, persistent-volume durability, HTTPS/WSS deployment, browser/Android lifecycle, monitoring/log retention and incident-response drill. Synthetic CI cannot close these items.

**Deadline arithmetic:** 26 calendar days remained on 28 November. A 75% Stage 1 provisional score is not 75% of the entire six-stage project. There is no defensible basis to guarantee all six stages and a final device-accepted APK by 24 December while ten owner-controlled Stage 1 evidence criteria remain open and Stages 2–6 are not yet authorized/scoped. Treat the date as a high-risk delivery target, not a reason to bypass gates.

PR #13 remains OPEN and unmerged. Current compare is **196 commits ahead / 16 behind**, and GitHub reports `mergeable=false`. Do not merge or force-push blindly. Application `main` remains untouched.

**Automation and cost:** recurring 10-minute automation remains cancelled; no autonomous background coding is running. All CI results above were explicitly checked to terminal status. ZERO COST preserved; no paid service, deployment, billing change or new Cloudflare resource used.

---
