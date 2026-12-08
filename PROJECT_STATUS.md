# CURRENT AUTHORITATIVE CHECKPOINT — Batch 276 (8 December 2026)

Latest integrated source commit: [5f8a0fd69368d6e119642b5ac42d6aab451570c6](https://github.com/deszztagd377-pixel/dezzta-chart/commit/5f8a0fd69368d6e119642b5ac42d6aab451570c6), squash-merged from [PR #48](https://github.com/deszztagd377-pixel/dezzta-chart/pull/48).

- Batch 276 fixes ambiguous Redis `SET NX` acquisition: after an exception, read back the persistent ownership key and accept only the exact per-instance token (string or bytes); a different/missing token is denied, and read-back unavailability fails closed.
- Exact-head CI: [run #48101136716](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48101136716) — terminal SUCCESS.
- Backend pytest: **1,663 passed, 1 skipped, 12 warnings**. Four new ambiguous-acquisition regressions passed individually. The skipped backend Redis TLS integration test was not executed in that pytest invocation; the workflow separately ran the isolated Redis TLS/CA/hostname fixture.
- PR #45 was closed unmerged as a duplicate/superseded proposal after its change was transferred to PR #48. No accepted Batch 273–275 implementation was repeated.
- Batch 276 records: [01 scope](BATCH276_01_AMBIGUOUS_REDIS_SET_SCOPE.md), [02 state machine](BATCH276_02_ACQUISITION_STATE_MACHINE.md), [03 security](BATCH276_03_SECURITY_BOUNDARIES.md), [04 tests](BATCH276_04_TEST_MATRIX.md), [05 CI](BATCH276_05_CI_EVIDENCE.md), [06 integration](BATCH276_06_INTEGRATION_AND_DUPLICATE_CLEANUP.md), [07 operations](BATCH276_07_OPERATIONAL_FAILURE_MODES.md), [08 zero-cost boundary](BATCH276_08_ZERO_COST_BOUNDARY.md), [09 red-team limitations](BATCH276_09_RED_TEAM_LIMITATIONS.md), [10 gate impact](BATCH276_10_GATE_AND_NEXT_EXECUTION.md).

## Acceptance boundary

- **GREEN:** Batch 276 ambiguous Redis ownership-acquisition sub-control; exact-token recovery, other-token rejection, unavailable-read fail-closed behavior, and bytes-returning Redis compatibility.
- **YELLOW / NOT ACCEPTED:** WebSocket Production remains blocked on public WSS hostname/TLS/external HTTP 101, real approved provider frames and SDK verification, Redis failover fencing and production topology, Firebase owner/revocation E2E, Android lifecycle E2E, multi-replica soak/load, and measured production quota.
- The Tunnel runbook explicitly requires a Cloudflare-managed domain/zone and an owner-controlled Linux/Docker host. Those prerequisites are not confirmed; do not buy a domain or start deployment.
- Server Master remains OFF; seconds timeframe remains OFF/empty allowlist. Scanner Pair, indicator expansion, alerts, and final APK remain gated.
- Stage 1 remains **30/40 provisional (75%)**; Gate 10 remains **0/10 LOCKED**; Stages 2–6 remain gated; APK release remains Stage 6 only.
- Zero-cost actions in Batch 276: no paid provider, Workers Paid, Cloudflare production resource/deployment, Vercel deployment, domain purchase, or billing mutation. Account-wide billing is not verified.

Deadline: 24 December 2026; 16 calendar days remain as of 8 December 2026.

---

