# DEZZTA CHART — WebSocket CI & container remediation checkpoint
**Date:** 6 December 2026  
**Branch:** `phase-2/market-data-foundation`  
**Source commit tested:** `fe9c65124aad5473d499e9eb5fd08b146390b70a`  
**Scope:** Stage 1 WebSocket foundation; no production deployment or billing changes.

## 1. Result
The Docker image remediation is verified on the exact source commit above. All four required GitHub Actions workflows completed successfully:
- Automated Tests: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47600100665
- CodeQL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47600100667
- OCI ARM64 readiness: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47600100710
- Full Git History Secret Audit: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47600100751

Automated Tests job: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47600100665/job/145926099971

## 2. Root cause and source correction
The prior exact-head CI run `47599400716` failed only at **Scan backend container image**. The Trivy JSON artifact contained seven HIGH OS-package findings in Alpine runtime packages:
- BusyBox / busybox-binsh / ssl_client: CVE-2026-140044.
- libcrypto3 / libssl3: CVE-2026-107494 and CVE-2026-124709.

The Dockerfile previously upgraded only `krb5-libs`, leaving other base-image packages at vulnerable versions. The source change in `backend/Dockerfile` replaces that narrow package upgrade with a full Alpine runtime package upgrade:
```dockerfile
RUN python -m pip install -r requirements.txt \
    && apk add --no-cache su-exec \
    && apk upgrade --no-cache
```

This does not suppress advisories, set `ignore-unfixed`, or weaken the Trivy gate.

## 3. Verification evidence
On source commit `fe9c65124aad5473d499e9eb5fd08b146390b70a`:
- Frontend Vitest: 35 test files, 343 tests passed.
- Cloudflare Durable Object / workerd runtime: 27 tests passed.
- Synthetic Worker Node suite: 38 tests passed.
- Backend pytest: 1,437 passed, 1 skipped, 6 warnings. The skipped test is the separately configured Redis TLS integration fixture; that fixture ran in its own CI step and passed.
- Frontend npm audit: zero vulnerabilities.
- Temporary Miniflare dependency audit: zero vulnerabilities.
- Backend dependency audit: passed.
- Backend container build and Redis-backed smoke test: passed.
- Redis ACL checks rejected unauthenticated access, incorrect credentials, and unrelated SET commands.
- Redis AOF data and ACL survived container restart; backend returned fail-closed 503 while Redis was unavailable, then recovered after Redis restart.
- Container ran as UID/GID 10001; persistent volume ownership and SQLite integrity checks passed.
- Trivy 0.76.2 scanned OS and Python library packages with HIGH/CRITICAL severity, `ignore-unfixed=false`, and `exit-code=1`. The exported JSON report contains zero HIGH/CRITICAL vulnerabilities, zero secrets, and zero misconfigurations in the report's scanned result set.
- CodeQL JavaScript/TypeScript and Python: success.
- OCI ARM64 image build and smoke test: success.
- Full reachable Git history secret audit: success.

Trivy report artifact: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47600100665/artifacts/15966642372

## 4. WebSocket scope boundary — not a production sign-off
Verified in source/tests:
- WebSocket Server and Seconds Timeframes are separate preferences.
- Both default OFF.
- WebSocket Server OFF prevents supervisor acquisition.
- Seconds intervals remain unavailable when their independent preference is OFF.
- Client lifecycle, ticket, reconnect, series ownership, replay and local synthetic Cloudflare Durable Object tests pass in CI.

Still not proven:
1. No public production WSS endpoint has been validated end-to-end.
2. The Cloudflare proof Worker remains `synthetic-only`; it is not a real exchange feed.
3. No recurring zero-cost market-data provider with verified display/redistribution rights has been approved.
4. Production FastAPI ACK/receipt integration and its relationship to global outbox retention still need implementation and adversarial tests.
5. Production runtime composition, live Firebase project integration, and owner-device Android lifecycle have not been proven.
6. CI success does not prove Cloudflare account billing settings or remaining free quota.

Therefore WebSocket Production is **not 100%**, Gate 10 is **not validated**, and Stage 2 has **not started**. Synthetic test success must not be described as production market-data success.

## 5. Cost and deployment boundary
- No Vercel deployment.
- No Cloudflare Worker deployment or resource mutation in this cycle.
- Workers Paid was not enabled.
- No paid service, paid API, paid provider, trial conversion, or billing-plan change was introduced.
- The repository is public and CI used the existing GitHub Actions workflow. Remaining account-level Actions quota and unrelated billing state were not inspected.
- No alert system or APK release was created. Final APK remains reserved for Stage 6.

## 6. Next ordered work
1. Complete the independent switch behavioral matrix, including all four combinations of WebSocket Server ON/OFF and Seconds Timeframes ON/OFF, persistence/reload, active-lease release, and no network request while transport is OFF.
2. Implement production ACK/receipt semantics with connection-bound generation, monotonic delivered sequence, digest validation, idempotency and stable rejection behavior.
3. Bind durable receipts and consumer leases to global outbox retention so compaction cannot pass an active consumer's acknowledged cursor.
4. Prove source-publisher/gateway runtime composition, Redis TLS/ACL recovery and restart behavior in the actual selected topology.
5. Select a genuinely recurring-free and legally usable feed/host only after provider terms, quotas, always-on behavior, and zero-billing controls are verified. If none qualifies, keep production transport OFF rather than substituting synthetic data.
6. Complete Android device lifecycle evidence, then perform Gate 10 review. Stage 2–6 remain gated; the APK is built only in Stage 6.

**Deadline arithmetic:** 18 calendar days remained between 6 December and 24 December 2026. This is a high-risk schedule while Stage 1 is still open; no completion guarantee is made without closing the external feed, production endpoint, ACK/retention, and device-evidence gates.
