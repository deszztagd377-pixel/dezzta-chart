# Batch 194 — Server Master Startup/Shutdown Race Acceptance Test

Date: 5 December 2026  
PR: #20 — OPEN / DRAFT / UNMERGED  
Branch: `work/batch182-websocket-server-master-switch`  
Test commit: `dece38fb8686780bd65c00027cb04e634310854a`

## Scope

This batch adds a focused lifecycle regression test. It does not change provider runtime code or repeat the existing local wake-up, remote OFF drain, outage fail-closed, shutdown, and stop-acknowledgement tests.

## Scenario covered

A provider's asynchronous `start()` can remain in progress while the owner changes Server Master back to OFF. The test uses thread events to hold provider startup, submits OFF while startup is blocked, releases startup, and asserts the control loop subsequently applies the authoritative OFF state and stops the provider exactly once.

Assertions:
- ON and OFF control API calls both return HTTP 200 with the requested authoritative state.
- Provider startup enters the deliberately blocked section.
- OFF is accepted while startup is still pending.
- After startup is released, the lifecycle reconciler reaches disconnected state.
- Exactly one start and one stop are observed; no duplicate provider start occurs.

## Evidence and acceptance status

| Item | Status | Evidence |
|---|---|---|
| Test added | 🟢 | Commit `dece38fb8686780bd65c00027cb04e634310854a` |
| Existing lifecycle suite reviewed | 🟢 | `backend/tests/test_websocket_provider_lifecycle.py` inspected |
| New test executed | 🟡 | Exact-head CI not yet observed |
| Production runtime behavior | 🟡 | This is a controlled lifecycle regression test, not a real upstream provider session |
| Public WSS endpoint | 🟡 | No public production endpoint is available to probe |
| Gate 10 | ⏸️ | Remains locked pending Stage 1 100% and owner authorization |

The previously running CI workflow `47539015267` targets commit `266d0df6d4fbe1bc7212f6bc67f4a58b16b5b220`, not this test commit. Its completion cannot be used as proof that this new test passed. A separate exact-head CI result is required.

## Red-team boundary

The test verifies eventual reconciliation after an in-flight asynchronous startup settles. It does not claim that a non-cancellable third-party SDK startup can be interrupted instantly. The implementation intentionally avoids cancelling an SDK thread and racing its `start()` against `stop()`; the safe lifecycle contract is to reconcile the latest authoritative state once startup settles.

If a real provider's startup can remain blocked indefinitely, the production adapter must provide a bounded connect/definition-fetch timeout and a confirmed close contract before production acceptance. Do not weaken the no-overlap rule to make OFF appear faster.

## Zero-cost guardrails

No Cloudflare resources, Workers Paid, paid provider, paid plan, Vercel deployment, APK, or billing setting was changed. Databento live and historical flags remain disabled. No Scanner Pair or indicator work was started.

## Next proof

1. Observe CI run `47539015267` to terminal state and inspect its test step.
2. Confirm a new workflow is created for `dece38fb8686780bd65c00027cb04e634310854a`.
3. Require exact-head CI success for this test before marking it green.
4. Continue the remaining Stage 1 production prerequisites: reachable no-cost origin, lawful zero-cost market-data source suitable for the declared asset scope, public WSS handshake, real end-to-end reconnect/close behavior, and Android client verification.

**Conclusion:** The in-flight startup/OFF race now has a dedicated deterministic regression test in the PR. Its execution is not yet proven. This batch does not change the Stage 1 percentage or claim WSS Production readiness.
