# Batch 189 — Exact-Head Provider Shutdown Regression and CI Acceptance

Date: 5 December 2026  
Repository: `deszztagd377-pixel/dezzta-chart`  
PR: #20 — OPEN / DRAFT / NOT MERGED  
Branch: `work/batch182-websocket-server-master-switch`  
Validated commit: `95beb0c705e0b4c030977b45c9bdf3ddb52c56eb`  
CI run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47527302005

## 1. Source change under test

Commit `95beb0c705e0b4c030977b45c9bdf3ddb52c56eb` adds two provider lifecycle regressions in `backend/tests/test_websocket_provider_lifecycle.py`:

- `test_lifespan_shutdown_stops_provider_when_server_master_remains_on`: verifies application lifespan teardown requests provider stop even when the shared server master state remains ON.
- `test_shared_control_read_outage_fails_closed_and_stops_provider`: verifies a shared control-store read outage closes the active client connection with code 1012, stops the provider once, and does not duplicate the stop transition on repeated failed reads.

These tests use controlled test doubles. They do not establish a live provider session or hosted multi-process runtime behavior.

## 2. Exact commit and CI result

The GitHub Actions job checked out the exact branch HEAD above. The single reported job, `Test and Build`, completed with conclusion `success`.

- Backend test suite: **1,590 passed, 1 skipped, 6 warnings**, 75.45 seconds.
- Both new lifecycle regression tests: **PASSED**.
- Every job-step record returned by the GitHub Actions job API completed with conclusion `success`.
- Frontend unit tests and production frontend build: completed successfully.
- Frontend and backend dependency audit steps: completed successfully.
- Gitleaks CLI checksum verification and repository secret scan: completed successfully.
- Cloudflare Worker ingress contract, isolated synthetic Worker, pinned local workerd, Durable Object tests, and Tunnel Compose validation: completed successfully.
- Backend container build and smoke test: completed successfully. The smoke test exercised Redis ACL authentication, AOF persistence across restart, fail-closed API behavior during Redis outage, backend reconnection, non-root execution, mounted-volume ownership, SQLite integrity/persistence, and HTTP rate-limit rejection.
- Trivy container scan: completed. The displayed Alpine OS and Python package targets reported zero vulnerabilities.

### Disclosed skip and warnings

The one skipped backend test is `tests/test_shared_guard_tls_integration.py:23`; the workflow reports that the isolated Redis TLS fixture required by that test is not configured. A separate workflow step for Redis TLS CA/hostname enforcement completed successfully, but that is not equivalent to running the skipped integration test.

The six pytest warnings include upstream `websockets` / Uvicorn deprecation warnings. The job also emitted container/tool notices. These did not fail the workflow; they remain maintenance items and are not evidence of production acceptance.

## 3. Artifacts

The run uploaded the following artifacts:

- `synthetic-websocket-ack-benchmark`
- `synthetic-outbox-benchmark`
- `synthetic-metrics-collector-benchmark`
- `redacted-secret-scan-metadata`
- `container-vulnerability-reports`

Benchmark names are intentionally marked **synthetic**. They measure isolated test workloads; they are not proof of live market data, production WSS availability, or provider performance. Artifacts are temporary GitHub Actions outputs and have finite retention; they are not permanent production telemetry.

## 4. Architecture and safety interpretation

The implementation now has test evidence for these source-level shutdown paths:

1. Master OFF / remote control change leads to local gateway reconciliation.
2. Active client sockets are drained before a potentially slow upstream provider stop.
3. A shared control read outage is treated as fail-closed.
4. Application lifespan teardown attempts to stop the provider even if the master state was left ON.
5. Provider start/stop task ownership and retry behavior are covered by the lifecycle test suite.

The global WebSocket Server Master remains separate from the per-client Live Connection control and the Second Timeframe allowlist. Second-based live timeframes remain disabled by default unless explicitly enabled and allowlisted.

## 5. Remaining Stage 1 acceptance evidence

The successful CI is source-level and isolated-runtime evidence. It does not establish:

- production origin address, DNS, valid TLS certificate, and origin health;
- publicly reachable WSS endpoint with an external HTTP 101 handshake;
- sustained public reconnect/soak behavior and real network fault recovery;
- a real authorized upstream market-data feed and actual SDK session lifecycle;
- hosted multi-process shared Redis behavior under a real deployment;
- Firebase identity verification against the production Firebase project and configured owner UID;
- owner-control behavior inside the packaged Android APK on an Android device;
- permanent zero-cost availability, account-wide quota headroom, or future provider terms.

The synthetic Worker and local workerd tests do not replace public Cloudflare ingress validation. The fake-provider lifecycle tests do not replace a real provider session. No production origin or real provider is inferred from CI success.

## 6. Cost and change boundary

For this batch:

- No Vercel deployment was initiated.
- No Cloudflare production resource, route, secret, or billing setting was changed.
- No Workers Paid plan or paid provider was activated.
- No live provider credential was configured or used.
- No production WSS endpoint was activated.
- No billing APIs were read.
- No PR merge or APK release was performed.

This records actions taken in this batch only. It does not certify account-wide zero cost or inspect existing account usage.

## 7. Stage decision

| Area | Status | Evidence / boundary |
|---|---|---|
| Exact-head CI | GREEN | Run 47527302005, exact commit above |
| Backend tests | GREEN | 1,590 passed; 1 skipped disclosed; 6 warnings disclosed |
| New provider shutdown regressions | GREEN | Both named tests passed |
| Frontend build and unit tests | GREEN | Completed in the same CI job |
| Dependency and secret scanning steps | GREEN | Audit and Gitleaks steps completed successfully |
| Container smoke and configured Trivy scan | GREEN | Smoke test passed; displayed package targets reported zero vulnerabilities |
| Public production WSS | AMBER / NOT ACCEPTED | No public hostname, TLS, or external 101 proof |
| Real upstream provider | AMBER / NOT ACCEPTED | No authorized live session or SDK runtime proof |
| Production Firebase owner identity | AMBER / NOT ACCEPTED | Production project identity and owner UID not proven |
| Android APK owner control | AMBER / NOT ACCEPTED | Source component exists; packaged APK/device proof absent |
| Permanent zero-cost certification | AMBER / NOT VERIFIED | No paid changes in this batch; account-wide usage is not certified |
| Stage 1 | IN PROGRESS | Earlier provisional score remains 30/40; this CI does not justify increasing it |
| Gate 10 | LOCKED | Stage 1 acceptance evidence is incomplete |
| Stage 2–6 | NOT STARTED | Stage ordering preserved |
| Scanner Pair | DEFERRED | No feature implementation before its authorized stage |
| Stage 6 APK release | NOT PRODUCED | Release remains gated |

## 8. Next execution order

1. Establish the production origin and its health without provisioning a paid resource.
2. Verify the existing Cloudflare ingress configuration and the route-to-origin contract without changing production settings.
3. Obtain public WSS DNS/TLS/101 evidence only when a genuine origin is available.
4. Prove Firebase production project identity and server-side owner UID configuration without exposing credentials.
5. Prove the Android owner-control integration through automated build/test artifacts; do not ask the phone-only project owner to perform PC work.
6. Establish a legally authorized real market-data provider path that satisfies the permanent-zero-cost constraint. If no such path is verified, keep the production provider disabled rather than substituting synthetic data.
7. Reconcile all acceptance evidence before Gate 10. No Gate 10 or Stage 2 transition is inferred from this CI.

The target date 24 December 2026 is 19 calendar days after 5 December 2026. It remains a target, not a guaranteed completion date. The current evidence does not support declaring Stage 1 complete.
