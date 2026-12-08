# DEZZTA CHART — Batch 271 Exact-Head Acceptance

**Date:** 8 December 2026  
**Branch:** `work/batch263-provider-stop-confirmation`  
**Source/test HEAD:** `5d4da2d5c7cf5f52f5a570dee65e1fbe88a43757`  
**PR:** [#41](https://github.com/deszztagd377-pixel/dezzta-chart/pull/41), OPEN / DRAFT / unmerged  
**CI:** [Run #48069631520](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48069631520)

## Result

<badge>GREEN — source and exact-head CI</badge>

The production provider ownership claim now uses the Redis key namespace permitted by the repository's restricted Redis ACL fixture. The claim remains non-expiring. A real Redis TLS/ACL integration test exercises acquire, competing-owner denial, token-checked renewal, and release. The CI AOF procedure also proves that a persistent provider-owner key survives a Redis container restart.

Exact-head workflow: **52/52 steps successful**. Backend pytest: **1,657 passed, 1 skipped, 12 warnings**. Frontend: **373 passed**. The dedicated Redis TLS/ACL fixture test passed separately (**1 passed**); the backend pytest process itself reports that fixture test as skipped because its TLS environment is intentionally not configured in that separate process.

## Status boundaries

- **GREEN:** provider-owner key namespace/ACL compatibility in the isolated Redis TLS fixture; non-expiring claim semantics; AOF restart persistence in the isolated CI container; exact-head CI.
- **YELLOW / NOT ACCEPTED:** strict upstream fencing across Redis failover or data loss; provider-native fencing epoch; public WSS origin and HTTP 101; real permitted provider frames; production Redis topology; Firebase owner/revocation E2E; Android lifecycle E2E; multi-replica production soak/load; production quota evidence.
- **Stage 1:** 30/40 provisional (75%); this batch does not award additional points.
- **Gate 10:** 0/10, locked. Stages 2–6 remain gated. Final APK remains Stage 6 only.
- **ZERO COST:** no production deployment, Workers Paid, paid provider, Vercel deployment, billing mutation, or APK release. Account-wide $0 remains unverified; Billing Read remains untouched.
- Production WebSocket and seconds timeframe remain OFF. Scanner Pair ALL PAIR and indicator development remain deferred.

## Deadline

The repository checkpoint records 24 December 2026, which is 16 calendar days after 8 December. This is a target, not a verified delivery guarantee. Acceptance is based on evidence, not date pressure.
