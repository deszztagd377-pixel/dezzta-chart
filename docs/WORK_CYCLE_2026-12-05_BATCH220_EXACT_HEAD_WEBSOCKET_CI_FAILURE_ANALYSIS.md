# DEZZTA CHART — Batch 220
## Exact-head WebSocket CI failure analysis and demand-coordinator documentation correction

Date: 2026-12-05
Branch: `work/batch144-fresh-trivy-container-gate`
Commit under test: `eee7b45730e108ed59ca44142192f094884acd99`
Workflow run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47456855263

## 1. Executive finding

The dedicated two-live-WebSocket/timeframe regression test **passed** on the exact tested commit. It proved one shared upstream start, no stop when the first timeframe disconnects, and exactly one stop after the final timeframe disconnects.

The complete backend suite did not pass: **2 failed, 1,559 passed, 1 skipped**. The workflow therefore ended with failure. The container build and fresh Trivy scan were skipped/not produced downstream of the backend-test failure; the later Trivy enforcement correctly refused to mark container security green because its report was absent. This is a fail-closed pipeline outcome, not a confirmed vulnerability finding.

## 2. Exact CI evidence

- Workflow: DEZZTA CHART - Automated Tests, run #3179.
- Run ID: `47456855263`.
- Job ID: `145472468351`.
- Backend test step: failed.
- Test summary: 2 failed, 1,559 passed, 1 skipped, 7 warnings, 77.88 seconds.
- Passed new test: `test_two_live_websocket_timeframes_share_one_upstream_until_last_disconnect`.
- Skipped test: `tests/test_shared_guard_tls_integration.py:23`, because the isolated Redis TLS CI fixture was not configured in this backend test invocation.

## 3. Failure analysis

### Finding A — existing authenticated live WebSocket integration test

Test: `tests/test_api.py::test_authenticated_websocket_receives_validated_live_ohlcv_update`.

Observed exception at the Starlette TestClient WebSocket context teardown: `concurrent.futures._base.CancelledError`. The available CI traceback does not preserve the originating ASGI-side exception, so the root cause is **not established**. Do not relabel this as fixed or attribute it to a speculative cause.

Next diagnostic requirement: rerun this test alone with server-side exception capture and explicit WebSocket close-code/reason assertions. Preserve the first exception raised by the ASGI task rather than allowing TestClient teardown cancellation to mask it.

### Finding B — provider restart-cycle test

Test: `tests/test_provider.py::test_stop_live_keeps_pipeline_running_and_allows_a_new_demand_cycle`.

First live cycle reached `live`; after `stop_live()`, the second `start_live()` returned true but the provider did not return to `live` within the test's wait bound. The fixture supplies the same `rec(0)` record on each source instance. The provider's live-state contract is tied to a successfully applied new 1-second bar; replaying an identical timestamp may be rejected as a duplicate. This is a **plausible fixture defect, not yet proven**.

Next diagnostic requirement: instrument the second cycle's source-start count, callback delivery, ingestion rejection reason, and `last_error/detail`. Then make the fixture emit a strictly newer valid record on its second cycle if duplicate suppression is confirmed. Do not weaken the production live-state criterion.

### Finding C — container security step

The backend test failure prevented the later image build/scan path from producing `trivy-current.json`. The fresh-report gate then failed closed. No HIGH/CRITICAL CVE finding was established by this run. Rerun the full workflow after backend tests pass so the image is built and a fresh Trivy report is generated.

## 4. Source-level correction

The module header in `backend/app/provider_demand.py` incorrectly described the coordinator as offline-only and not wired to the live source. The current application entry point constructs `ProviderManagerDemandAdapter`, `live_provider_demand_coordinator`, and acquires/releases that coordinator for authorized Databento WebSocket subscriptions. The offline adapter is a separate instance used for offline fixtures.

This batch corrects the module documentation only; it does not alter runtime behavior.

## 5. Parallel work lanes and decisions

| Lane | Result | Status |
|---|---|---|
| Scope / dependency map | Confirmed the test's scope is multi-socket shared upstream lifecycle | 🟢 |
| Research / evidence | Exact workflow, job, and test summary inspected | 🟢 |
| Architecture | Live and offline coordinator instances distinguished; timeframe excluded from shared live key | 🟢 |
| Red-team | Fake-provider CI cannot prove public WSS origin, exchange data, provider license, or account billing | 🟢 |
| Cost / quota | No deployment, Worker setting change, paid plan, trial, or Vercel usage incurred | 🟢 |
| Failure-mode stress | Two unresolved backend test paths isolated; Trivy evidence absence correctly fails closed | 🟠 |
| Execution / proof | Exact isolated rerun and full workflow rerun remain required | 🟠 |

## 6. Production readiness remains gated

The following are not certified by this CI run:
- Owner-controlled public WSS origin and DNS/TLS ownership.
- A real, licensed, zero-cost market-data provider with the intended display/redistribution rights.
- Current Cloudflare account-wide billing/usage reconciliation.
- Production Redis availability at verified zero cost.
- Production reconnect, rate, quota, stale-data and origin end-to-end behavior.

No deployment is authorized as a shortcut. Keep live production activation dormant until all external gates pass. Cloudflare remains the intended ingress/proxy layer, subject to resolving the usage-model/billing discrepancy.

## 7. Definition of Done for the next cycle

1. Isolated run of the two failed tests captures the originating exceptions and lifecycle telemetry.
2. Correct only the confirmed root cause; preserve strict live-state semantics.
3. Run the entire backend suite; require zero failures and inspect skips.
4. Run the complete workflow on the exact resulting commit; require all relevant jobs and the fresh image scan to complete.
5. Independently inspect the workflow's purpose: frontend tests, backend tests, Worker proxy contract, synthetic workerd proof, Android host preflight, dependency audit, container build and Trivy scan each prove only their own scope.
6. Continue production-origin, provider-license, Cloudflare billing and Redis cost evidence separately; CI green does not replace these checks.

**Current decision:** WebSocket implementation has meaningful lifecycle coverage, including the new two-client test, but WebSocket Production remains uncertified. Gate 10 remains locked until all required evidence is complete.
