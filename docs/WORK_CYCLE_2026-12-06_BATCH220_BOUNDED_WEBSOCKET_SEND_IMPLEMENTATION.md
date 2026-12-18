# Batch 220 — Target-branch WebSocket bounded-send implementation

Date: 6 December 2026
Target: `phase-2/market-data-foundation`
Implementation branch: `work/batch220-target-branch-websocket-bounded-send`
Pull request: https://github.com/deszztagd377-pixel/dezzta-chart/pull/27
Code/test SHA validated by CI: `e74c50b21f8a3000c8efee241b77ea3808d8d554`
CI runs: Automated Tests `47659083295`; CodeQL `47659083301`; OCI ARM64 `47659083315`; Full Git History Secret Audit `47659083292`.

## Executive result

The target-branch bounded-send gap has been implemented on an isolated branch based on the inspected target source ancestry. The route's 17 application-level `websocket.send_json(...)` calls now pass through `send_with_connection_lease(...)`; the only remaining direct call is inside that helper. A periodic lease-renewal task keeps idle authenticated sockets from silently outliving the shared Redis capacity lease. The change reuses existing Redis lease infrastructure and adds no new paid provider, database, Cloudflare resource, or Vercel deployment.

**Code-level acceptance for this bounded-send slice: GREEN.** This does not mean public production WSS, real provider delivery, Android lifecycle, Stage 1, or Gate 10 are complete.

## 1. Scope and dependency boundary

- Existing shared guard: `acquire_websocket`, `renew_websocket`, and `release_websocket`.
- Existing TTL setting: `Settings.websocket_lease_seconds` (45 seconds by default in the inspected target config).
- Local deadlines use the event loop monotonic clock; Redis remains the shared authority for lease ownership.
- Redis client uses `socket_connect_timeout=2` and `socket_timeout=2` in the inspected target implementation.
- No indicator or Scanner Pair implementation was added.
- No production switch was enabled and no APK was built.

The implementation branch contains only:
1. `backend/app/main.py`
2. `backend/tests/test_api.py`
3. this evidence document.

## 2. Five engineering lanes

| Lane | Work performed | Result |
|---|---|---|
| Scope / lineage | Started from target ancestry; did not merge the divergent Batch 202 branch wholesale | GREEN |
| Architecture / implementation | Added stable per-connection refresh cadence, lease renewal, deadline-bounded send path, fail-closed close behavior | GREEN |
| Fault injection / edge cases | Added TTL boundary/input validation, AST assertion for every route send, slow-send test with cancellation suppression, existing Redis-renewal-failure test retained | GREEN |
| Security / operations | Redis renewal failure closes the socket; all server frames are routed through the guard; CodeQL and full-history secret scan completed | GREEN |
| Cost / quota / release safety | Reused existing infrastructure; no Worker, Durable Object, Vercel deployment, paid plan, provider, or APK action | GREEN for actions taken; account-wide cost certification remains OPEN |

## 3. Quantitative mechanism

For lease TTL (T > 0):
- Base refresh interval: (T/3).
- Maximum deterministic jitter: (T/9).
- Therefore the maximum interval is (4T/9), strictly less than (T/2).
- For the default 45-second TTL, refresh is scheduled between 15 and 20 seconds.
- A 1-second-or-10%-of-T safety margin (whichever is smaller) is reserved before the local send deadline.
- Redis client socket connect/read timeout is 2 seconds in the target shared guard.

The deterministic jitter is derived from a SHA-256 digest of the connection ID and lease kind. It spreads renewal load without random state or an additional service.

## 4. Send timeout and cancellation design

The route creates a task for each server frame and waits using `asyncio.wait(..., timeout=remaining)`. On deadline:
1. cancel the send task;
2. close the WebSocket with code 1013;
3. attach a completion callback to consume the task's eventual result;
4. exit the route without awaiting cancellation completion.

This is intentional. Python documents that `asyncio.wait_for` waits until the cancelled awaitable is actually cancelled, so total wait can exceed its timeout. `asyncio.wait` returns pending tasks at timeout without cancelling them; the code explicitly cancels the pending task and closes the transport. This prevents a cancellation-resistant send coroutine from holding the route handler open. The test deliberately suppresses cancellation briefly and confirms the socket still closes.

Primary reference: Python asyncio task documentation — https://docs.python.org/3/library/asyncio-task.html

## 5. Test evidence

Exact SHA: `e74c50b21f8a3000c8efee241b77ea3808d8d554`.

| Test / check | Result | Evidence |
|---|---|---|
| Backend pytest | GREEN | 1,449 passed, 1 skipped, 6 warnings; 58.21 seconds |
| Lease interval bounds and deterministic jitter | GREEN | Explicit TTL values from 0.001 to 3,600 seconds |
| Invalid TTL values | GREEN | Zero, negative, NaN, infinity, and boolean inputs rejected |
| Route send coverage | GREEN | AST test: 17 guarded calls, one helper-internal direct send |
| Cancellation-suppressing slow send | GREEN | Dedicated test passed; 2.95-second call duration; closes with 1013 |
| Redis renewal failure | GREEN | Existing failure-injection test passed; connection closes fail-closed |
| Frontend unit tests | GREEN | 35 test files, 344 tests passed |
| Cloudflare Durable Object local runtime tests | GREEN | 1 test file, 27 tests passed; local synthetic runtime only |
| npm audit | GREEN | 0 vulnerabilities reported |
| pip-audit | GREEN | No known vulnerabilities found |
| Trivy image scan | GREEN | Report table showed 0 vulnerabilities for every listed OS/package target; scan configured for HIGH/CRITICAL exit-code enforcement |
| Redis TLS fixture | GREEN | Isolated TLS/CA/hostname enforcement step passed |
| Backend container smoke test | GREEN | Redis ACL/AOF restart, fail-closed outage response, recovery, non-root UID/GID, persistent volume, SQLite integrity, and rate-limit checks passed |

The general pytest run skipped one separate TLS integration test because its dedicated isolated Redis TLS fixture is not configured in that pytest invocation. The workflow ran the dedicated Redis TLS fixture step separately and that step passed.

Trivy artifact: `15992031821`; synthetic outbox benchmark: `15991831826`; synthetic metrics benchmark: `15992145775`. Artifact reports are retained by GitHub Actions and were uploaded successfully. The Trivy summary showed zero vulnerabilities on all displayed targets; the Secrets column was not used as proof of secret-free source. The separate full-history secret audit and frontend credential scans passed.

## 6. Four workflow outcomes

| Workflow | Run ID | Result |
|---|---:|---|
| Automated Tests | 47659083295 | GREEN |
| CodeQL Security Analysis (Python + JavaScript/TypeScript) | 47659083301 | GREEN |
| OCI ARM64 Image Readiness | 47659083315 | GREEN |
| Full Git History Secret Audit | 47659083292 | GREEN |

The Automated Tests workflow's backend test step and frontend test step were inspected individually. The aggregate workflow status is not being used as a substitute for the test-purpose review.

## 7. Red-team premortem and mitigations

| Failure mode | Prevention / detection | Fallback |
|---|---|---|
| A server frame bypasses the lease guard | AST test asserts all 17 route sends use the helper; one direct call remains only inside the helper | Keep production switch OFF and revert the isolated change |
| Idle socket outlives its capacity lease | Periodic renewal loop runs independently of outbound market traffic; Redis renewal failure closes the socket | Require reconnect and re-authentication |
| Slow client blocks a server send | Every guarded send has a monotonic remaining-lease deadline | Close with 1013; client reconnects/resnapshots |
| Send coroutine suppresses cancellation | Timeout path does not await cancellation completion; dedicated cancellation-suppression test | Close transport and consume eventual task completion |
| Redis renewal path is unavailable | Redis client has 2-second connect/socket timeouts; renewal exceptions fail closed | Close with 1013; no local lease fallback |

## 8. Option matrix

| Option | Benefit | Cost / weakness | Risk / 25 | Decision |
|---|---|---|---:|---|
| Merge the divergent Batch 202 branch wholesale | Reuses its broader implementation | Imports hundreds of unrelated commits and conflict surface | 24 | REJECT |
| Port bounded-send slice onto target ancestry | Small reviewable change; reuses existing Redis primitives | Requires exact-head test and separate production acceptance | 7 | SELECTED |
| Leave direct sends unchanged | No code change | Leaves slow-send and lease-expiry exposure unaddressed | 19 | REJECT |

## 9. Zero-cost and release boundary

- No Workers Paid activation.
- No Cloudflare Worker, Durable Object, Tunnel, DNS, secret, or billing setting was created or modified in this batch.
- No Vercel deployment was created.
- No paid market-data provider was enabled.
- No APK was generated or released.
- `main` was not changed.
- GitHub Actions ran existing repository workflows. The account's complete billing/usage ledger was not audited in this batch; therefore this document does not certify unlimited free usage or make an account-wide zero-cost guarantee.

The supplied Cloudflare dashboard screenshot shows Workers Free active and no payment method on file at the time of capture. That screenshot does not prove the billing state of every Cloudflare product or any third-party service.

## 10. Project stage and remaining gates

| Project item | Status | Evidence / reason |
|---|---|---|
| Bounded WebSocket send + idle lease refresh slice | GREEN | Exact target-ancestry PR code and dedicated tests passed |
| PR #27 | OPEN / DRAFT | Not merged; awaiting source review |
| Public production WSS 101 | OPEN | No public endpoint handshake proof in this batch |
| Real production provider frames | OPEN | No live provider acceptance in this batch |
| Production Firebase owner-token/revocation | OPEN | Local tests are not production identity proof |
| Production Redis TLS/ACL runtime | OPEN | Isolated CI fixture is not the production endpoint |
| Browser and Android reconnect/lifecycle E2E | OPEN | No real Android-device runtime proof in this batch |
| Account-wide zero-cost certification | OPEN | Complete billing/usage ledgers not available in this batch |
| Stage 1 | 30/40 provisional; unchanged | No Stage 1 points are added by CI success alone |
| Gate 10 | 0/10; LOCKED | Must not validate until all Stage 1 criteria and WebSocket production acceptance are proven |
| Stages 2–6 and APK | LOCKED | APK remains Stage 6 |
| Scanner Pair and indicator implementation | DEFERRED | No implementation before its authorized stage |

## 11. Next execution sequence

1. Review PR #27's source diff and exact branch ancestry; do not merge the divergent candidate branch.
2. Verify production Redis lease settings, renewal timing, and server-clock behavior without changing billing or deploying.
3. Reconcile Cloudflare Free routing, origin protection, and WSS handshake using read-only account inspection first.
4. Prove real WSS 101, authenticated session, provider-originated frame, reconnect/resnapshot, and Android lifecycle on a permitted free test path before any production switch activation.
5. Recalculate Stage 1 evidence. Only after Stage 1 reaches 40/40 with artifact-level proof may Gate 10 be validated.

**Batch 220 decision:** bounded-send implementation and its CI evidence are green. Public WebSocket production readiness is not green yet. Gate 10 and Stages 2–6 remain locked.
