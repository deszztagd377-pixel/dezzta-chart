# Batch 193 — exact-head CI closure and multi-lane WebSocket production re-audit

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN / DRAFT / UNMERGED  
Reviewed head: `5ad54e62beb59cd40e5ffa09749a000bea4bcb11`  
Deadline: 24 December 2026 — 21 calendar days remain.

## 1. Exact-head CI — terminal evidence

Push-triggered workflow run #3083 / run ID `47084514744` was fetched for the exact reviewed SHA. GitHub returned terminal `completed / success`.

- Job `Test and Build`, job ID `144176857831`: completed / success.
- All 42 substantive workflow steps: completed / success.
- Post-job and cleanup steps: completed / success.
- No failed or cancelled workflow steps were reported.
- Run URL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47084514744

Purpose-level inspection of the job logs:

1. Cloudflare production-ingress contract suite: **16 passed, 0 failed, 0 skipped**. This includes the new ticket POST content-type, malformed/oversized Content-Length, absent/understated Content-Length streaming cap, and exact 16 KiB forwarding boundary cases.
2. Production-ingress Wrangler manifest contract: **3 passed**. Confirms the checked-in manifest targets the proxy Worker, disables preview URLs and billable Observability, and does not prove a deployed production Worker.
3. Backend pytest suite: **1,552 passed, 1 skipped, 6 warnings**. The skipped test is the real Redis TLS integration test because the general backend-suite invocation does not set its dedicated fixture variables.
4. The dedicated workflow step then generated an ephemeral Redis TLS CA/server certificate and ACL, ran `tests/test_shared_guard_tls_integration.py`: **1 passed**. It then restarted the Redis container and verified AOF data, TLS-only listener and ACL survived restart.
5. Durable ACK benchmark used the same isolated TLS/ACL fixture with **1,000 synthetic ACKs**, 1,000 lease renewals and four receipt/fence rows. This is synthetic benchmark evidence, not live market data.
6. Backend container smoke test verified health, Redis ACL/TLS access, AOF restart persistence, fail-closed Redis outage behavior, backend reconnection, non-root execution, mounted-volume ownership, SQLite integrity/restart persistence and HTTP rate-limit rejection.
7. Fresh Trivy database was downloaded; report matched `dezzta-chart-backend:ci`; configured HIGH/CRITICAL OS/library gate reported no findings. This is scoped to the scanned image and configured severities, not a claim that every vulnerability severity or every external host is clean.
8. Frontend dependency audit enforcement completed successfully. Secret-history scan, frontend bundle secret scans, build, isolated Worker/workerd tests, DO synthetic tests and bounded synthetic benchmarks all completed successfully.

Artifacts from run #3083:
- Container vulnerability report: artifact ID `15708751389`, SHA-256 `32276ad5498fdb1725163e5972209f7ceca963c237e66d9f1c441026f9026510`.
- Synthetic WebSocket ACK benchmark: artifact ID `15707757628`.
- Synthetic outbox benchmark: artifact ID `15708391662`.
- Synthetic metrics collector benchmark: artifact ID `15708825839`.

CI is GREEN for the exact repository checks listed above. The dedicated Redis TLS fixture is separately accepted; the one skip in the broad backend suite is not counted as a pass and is not silently hidden.

## 2. Five parallel engineering lanes

### Lane A — Cloudflare ingress source and bounded ticket request

Batch 192 implementation is now exact-head CI-verified:
- `application/json` required for ticket POST.
- Numeric-only Content-Length validation.
- Declared and actual streamed body capped at 16 KiB.
- Missing or understated Content-Length cannot bypass the streaming cap.
- Oversized/unreadable bodies are rejected before upstream forwarding.
- Reconstructed upstream request does not forward caller-supplied Content-Length.
- 16 ingress contract tests pass.

Disposition: **GREEN — source contract and exact-head CI accepted.** This does not mean the ingress Worker is deployed or publicly reachable.

### Lane B — Backend ticket identity and Origin policy

Source inspection confirms:
- Firebase Bearer identity is required before ticket issuance.
- Ticket is short-lived, single-use, purpose-bound and bound to the normalized series identity.
- Ticket storage is Redis-backed in production; memory storage is non-production.
- Exact disallowed Origins are rejected and the ticket's Origin binding is checked at consumption and renewal.

Remaining hardening:
- HTTP ticket issuance currently rejects an Origin only when one is present and unlisted; missing Origin is accepted.
- WebSocket handshake has the same optional-Origin behavior.
- Do not make Origin mandatory until the real Android WebView/native client Origin is verified from the actual app build configuration/runtime. No reliable checked-in Capacitor configuration path was found at the inspected root paths. Enforcing a guessed Origin risks locking out the real app; leaving it optional means production Origin binding is not yet fully accepted.

Disposition: **OPEN — compatibility evidence and production-only missing-Origin policy remain.**

### Lane C — WebSocket transport, protocol and recovery

The exact-head workflow exercised backend tests, isolated FastAPI WebSocket POC, synthetic Worker/workerd tests, Durable Object synthetic tests, Redis TLS/ACL integration, ACK and outbox benchmarks, container restart and fail-closed outage behavior.

Existing source controls include bounded Uvicorn message size/queue, auth and subscription deadlines, ping rate limits, short-lived ticket renewal, per-account/global connection leases, authorization recheck, sequence/digest validation, durable ACK checkpoints, replay and resnapshot recovery. Second-based intervals remain disabled by default with an empty allowlist.

Disposition: **GREEN — source and CI-tested mechanisms; NOT ACCEPTED as a public production stream.** Synthetic/isolated tests do not prove a public handshake or live market-data delivery.

### Lane D — Quota, cost and provider feasibility

- Second-based subscriptions remain OFF; explicit enable plus an allowlist is required.
- No paid provider credential or live/historical Databento switch was enabled.
- No permanent zero-cost ES/NQ/GC feed with documented redistribution/display rights has been accepted.
- A successful synthetic benchmark is not a market-data source or proof of provider licensing.
- Free-tier quotas are finite and can reject/stop work; they do not imply unlimited lifetime capacity.

Disposition: **OPEN — permanent no-cost data rights and production compute/persistence plan are not established.**

### Lane E — Container, dependency and supply-chain security

- Backend image build and smoke test passed.
- Fresh Trivy report was generated and validated against the expected image identity.
- Configured HIGH/CRITICAL OS/library gate passed.
- Frontend dependency audit enforcement passed.
- Gitleaks history scan and client/server bundle secret scans completed successfully.
- These are repository/container checks; they do not certify Firebase, Cloudflare billing, Vercel account usage, production host hardening or all external dependencies.

Disposition: **GREEN — scoped repository CI security checks.**

### Lane F — Cloudflare production topology and owner environment

The production ingress Worker is not deployed. `PRODUCTION_ORIGIN_URL` is not configured. No public WSS handshake against a real origin has been observed. The Cloudflare Tunnel Compose file describes a host-side runtime and mounted tunnel token; it does not provide a running host, public DNS origin, Redis service or permanent-free compute entitlement. One Android phone alone is not a durable always-on public backend host.

Disposition: **OPEN — production origin, runtime host, tunnel and persistent Redis are not provisioned/accepted.**

## 3. Billing and ZERO COST boundary

No Cloudflare writes, Worker deployments, plan changes, subscriptions, payment methods, usage-model writes, secrets, paid providers, Vercel deployments or account resource creation occurred in this batch.

The known evidence remains:
- Owner-provided dashboard screenshots at capture time showed Workers Free — Active, no payment method and no invoices.
- API account/Worker metadata returned `usage_model: standard`.
- The connected Cloudflare session lacks Billing Read, so account subscription/invoice state cannot be independently certified through that API connection.
- `standard` metadata alone is not an invoice or proof of a paid subscription.
- Account-wide permanent ZERO COST is **not certified** until the dashboard/API discrepancy and all other provider entitlements are reconciled.

No billing setting is changed to try to force the evidence to agree.

## 4. Stage governance

- Stage 1: **30/40 provisional**, unchanged by this CI/documentation batch.
- Outstanding Stage 1 owner-environment criteria remain: **8, 20, 25, 30, 31, 34, 35, 36, 38, 39**.
- Gate 10: **0/10, locked**.
- Stages 2–6: locked until Stage 1 reaches 40/40 and the owner explicitly authorizes transition.
- Indicators and Scanner Pair: deferred.
- Final APK: Stage 6 only.
- PR #19 remains OPEN / DRAFT / UNMERGED. No automatic merge.

## 5. Production WebSocket closure checklist

The following are still required before calling WebSocket production readiness 100%:

1. Reconcile Cloudflare account plan/subscription/invoices and certify zero-cost status without a billing write.
2. Select a permanent no-cost compute and persistent Redis arrangement with documented quotas, terms and stop-before-paid behavior.
3. Establish the real HTTPS origin and public Cloudflare ingress deployment only after the zero-cost and host gates pass.
4. Verify the Android app's actual Origin, then enforce mandatory Origin for production ticket issuance, handshake and renewal.
5. Run owner Firebase identity, entitlement, revocation, single-use ticket and renewal E2E against the actual environment.
6. Run persistent Redis restart, replay, ACK, cursor-gap, retention-floor and reconnect E2E on the selected production persistence layer.
7. Accept a real ES/NQ/GC data source with explicit free-use and redistribution/display rights and validate its provider handshake.
8. Perform physical Android foreground/background, network handover, process restart and snapshot recovery acceptance.
9. Measure production quota/load/retention and enforce a fail-closed stop before any paid threshold.

No public production endpoint or live provider is claimed by this document.

## 6. Next work order — no gate bypass

1. Complete the Android Origin evidence audit from repository build configuration and current Capacitor/WebView runtime code; do not invent an allowlist.
2. Review trusted-proxy identity and end-user HTTP throttling because forwarding headers are stripped at ingress and peer-IP limits behind a proxy are not end-user limits.
3. Reconcile the no-cost compute/Redis design without creating Cloudflare/Vercel resources.
4. Continue owner-independent source and CI hardening only where tests can prove the change.
5. Keep public deployment, provider activation, Gate 10, Stage 2 and APK release locked until their prerequisites are evidenced.

This batch is a CI/evidence reconciliation and engineering audit. It does not increase the Stage 1 score, declare WebSocket production 100%, certify account-wide zero-cost, or authorize deployment/merge.
