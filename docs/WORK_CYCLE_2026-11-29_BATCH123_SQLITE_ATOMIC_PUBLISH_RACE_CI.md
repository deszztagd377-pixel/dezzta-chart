# Batch 123 — SQLite atomic publication race coverage and exact-head CI (29 November 2026)

## Executive result

- Source/test commit: `fb2e091ae00becb483d35cebf067546f0d2b9504`.
- Added `backend/tests/test_sqlite_backup_atomic_publish.py` with a parameterized race test covering both backup and restore publication.
- The test simulates a competing writer creating the destination between the initial existence check and the atomic hard-link publication. It verifies that the concurrent file is preserved, the operation raises `FileExistsError`, temporary artifacts are removed, and the source/backup database remains readable and unchanged.
- Exact-head CI: **4/4 terminal SUCCESS**, all runs point to the exact source/test SHA above.
- Automated Tests: **1,514 passed, 1 skipped, 6 warnings**. The skip is the existing isolated Redis TLS integration test when its dedicated fixture is not configured; the separate Redis TLS CI fixture step passed.
- Backend dependency audit: no known vulnerabilities reported.
- Container image scan: 0 vulnerabilities reported for the scanned Alpine base and Python package targets.
- CodeQL: Python and JavaScript/TypeScript analyses both completed successfully.
- Full reachable Git-history secret audit: SUCCESS.
- OCI ARM64 image readiness: SUCCESS.
- The CI job completed all 43 steps, including backend tests, outbox and metrics benchmarks, backend image build, container smoke test, image scan, report export, and cleanup.

## Exact-head workflow evidence

- [Automated Tests — run 46234718305](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46234718305)
- [CodeQL — run 46234718298](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46234718298)
- [OCI ARM64 — run 46234718304](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46234718304)
- [Full Git History Secret Audit — run 46234718302](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46234718302)

## Parallel engineering evidence

1. **SQLite durability:** race-safe no-overwrite publication is now covered for both backup and restore paths. This is repository/CI evidence, not an owner-host restore acceptance.
2. **WebSocket backend:** existing ACK receipt, fencing, lease ownership, and replay tests remain in the exact-head backend test suite.
3. **Redis:** the isolated TLS CA/hostname fixture completed successfully in CI.
4. **Frontend:** unit tests, production build, and frontend bundle secret scans completed successfully.
5. **Cloudflare:** synthetic Worker/DO tests and production Tunnel Compose syntax validation completed successfully. These do not create a live Tunnel or public WSS endpoint.
6. **Supply chain/container:** CodeQL, full-history secret audit, backend dependency audit, OCI ARM64 readiness, container build/smoke, and image scan completed successfully.

## Stage and release controls

- Deadline: 24 December 2026; 25 calendar days remained on 29 November 2026.
- Stage 1 remains **30/40 provisional (75%)**. This regression test strengthens an existing durability criterion but does not independently add a formal acceptance point.
- WebSocket production acceptance is **not 100%**. Public WSS, real Firebase signed-ticket/entitlement E2E, owner-host Redis TLS/ACL, owner-host backup/restore, browser/WebView lifecycle E2E, and production load/retention/quota evidence remain open.
- Cloudflare account inventory last checked read-only: 0 DNS zones and 0 named Tunnels. No Cloudflare resources were created.
- Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until owner-controlled acceptance is complete.
- Gate 10 remains 0/10 and closed. It requires complete WebSocket acceptance and explicit owner authorization.
- Stage 2 remains unauthorized. Indicator feature development remains out of scope.
- APK packaging and release work remain Stage 6 only.
- Dependabot is configured for weekly npm, pip, backend Docker, Cloudflare Tunnel Docker, and GitHub Actions updates. Updates target `phase-2/market-data-foundation`; automatic updates create reviewable pull requests rather than silently changing production dependencies.
- PR #13 remains OPEN and unmerged. No merge, rebase, force-push, or retarget was performed.
- ZERO COST maintained: no paid service, Vercel deployment, production deployment, or Cloudflare resource creation.

## Known boundaries

Synthetic CI cannot prove the availability or correctness of the owner's DNS zone, Cloudflare Tunnel, Firebase project credentials, Redis endpoint, host storage, Android device, or production traffic profile. These remain explicitly unaccepted until tested in their actual owner-controlled environments.
