# Batch 195 — exact-head CI #3100 closure, ticket scope correction and production WebSocket boundary

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN / DRAFT / UNMERGED  
Reviewed source HEAD: `91e78de301e0468fd283cf4470dde0b7ccfbcf11`  
Deadline: 24 December 2026 — 21 calendar days remain from this review.

## 1. Exact-head CI #3100 — terminal evidence

Push workflow run #3100 / ID `47103673766` was fetched against the exact reviewed HEAD. GitHub returned terminal `completed / success`.

- Job: `Test and Build`, job ID `144243684908`.
- All 48 workflow steps: completed / success; 0 skipped steps and 0 failed steps.
- Run URL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47103673766
- Frontend Vitest: 36 test files, 363 tests passed.
- Backend pytest: 1,555 passed, 1 skipped, 6 warnings in 71.76 seconds.
- The skipped backend test is the Redis TLS integration test when invoked inside the broad suite without its dedicated fixture variables. The workflow separately configured the ephemeral Redis TLS CA/server/ACL fixture and ran `tests/test_shared_guard_tls_integration.py`: 1 passed.
- Cloudflare ingress Node contract suites: 16 + 3 + 38 + 11 + 6 + 5 + 1 + 4 + 27 tests passed (111 total across the reported Node/Vitest suites).
- Frontend source/bundle secret scans passed; the logged source scan checked 92 files and the production bundle scan checked 5 files.
- Frontend dependency audit: `found 0 vulnerabilities`; backend `pip-audit`: `No known vulnerabilities found`.
- Backend container image build and smoke test passed. Smoke assertions covered container health, Redis ACL authentication, AOF persistence across restart, fail-closed Redis outage behavior, backend reconnection, non-root UID/GID, mounted-volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection.
- Fresh Trivy database/report generation completed. The report matched `dezzta-chart-backend:ci`; the enforced HIGH/CRITICAL OS/library gate passed.
- The downloaded Trivy report was independently opened and parsed after CI: artifact `15718700038`, report artifact name `dezzta-chart-backend:ci`, image digest `sha256:fb419cb6f7c8386fa601ee02b5b945d85d1cba20391cd2b766720822d7a22d99`, zero HIGH/CRITICAL findings in the configured OS/library scope. This is not a claim that every severity, every runtime host, or every external service is vulnerability-free.
- Other artifacts: synthetic outbox `15718071000`, synthetic metrics collector `15717920218`, synthetic WebSocket ACK benchmark `15716911907`.

The backend test fixture correction in commit `91e78de` changes the test expectation to match the existing single-series protocol: authentication alone does not establish a series subscription, and a renewal frame sent before the required subscription is rejected. It does not weaken production authorization.

## 2. Work lanes and current status

### Lane A — Cloudflare ingress request boundary

The earlier Batch 192 source change enforces JSON media type, numeric Content-Length, a 16 KiB ticket-body cap, and an actual streamed-byte counter so missing/understated Content-Length cannot bypass the limit. The exact-head ingress contract tests passed in CI #3100.

Status: GREEN — source and CI contract scope. The production ingress Worker remains undeployed.

### Lane B — Ticket authentication and connection scope

The current source supports one-use, origin-bound connection-scoped tickets in addition to legacy series-bound tickets. The frontend exports `requestOhlcvConnectionTicket(...)`. The backend still validates instrument entitlement when the client subscribes to a series; connection authentication alone does not grant market-data access.

The latest regression test proves a connection-scoped ticket cannot be renewed before the protocol's required initial series subscription.

Status: GREEN — tested ticket groundwork. This is not multi-series WebSocket support.

### Lane C — WebSocket transport and per-series multiplex

The repository contains a real RFC 6455 WebSocket route at `/ws/market-data`, ticket authentication, bounded messages/queues, snapshot and replay, durable ACK receipts, Redis leases, Origin checks, and reconnect/resnapshot mechanisms covered by repository tests.

Critical remaining architecture gap: the current FastAPI route still accepts exactly one initial `market_data.subscribe` per WebSocket connection. The stream queue, snapshot watermark, replay cursor, entitlement recheck, ACK ledger, and ACK lease are local to that one series. The frontend client and market-data store are also currently single-series per connection/snapshot. The connection-scoped ticket work is only authentication groundwork; it has not implemented multiplexing.

Required implementation before any multiplex acceptance:
1. Per-connection subscription registry with a strict maximum and idempotent subscribe/unsubscribe semantics.
2. Independent per-series snapshot watermark, replay cursor, bounded queue, overflow state and cleanup.
3. Independent per-series ACK ledger, receipt key, Redis lease and fencing token; no cross-series ACK acceptance.
4. Entitlement and instrument identity checks for every subscription and periodic revalidation for every active series.
5. Frontend store keyed by canonical series identity and one socket client that restores each active subscription after reconnect.
6. Tests for two or more concurrent series, cross-series isolation, partial unsubscribe, duplicate subscribe, maximum subscriptions, queue overflow, replay gaps, ACK isolation, revocation and reconnect.

Status: OPEN — single-series source and tests are established; multiplex is not implemented or accepted.

### Lane D — Scanner Pair foundation

`src/services/scannerPairMath.ts` and its tests provide descriptive close-to-close relative-performance comparison:
- Return = `(latestClose / previousClose - 1) * 100`.
- Relative delta is measured in percentage points against a selected base series.
- Invalid identity, duplicate identity, invalid symbol/price/timestamp, stale bars and time-skewed bars are explicitly excluded.
- Results are sorted deterministically.
- No price forecast, trade signal, liquidity claim, order-book inference or accumulation detection is emitted.

This is a partial foundation only. It is not wired to a live provider, WebSocket multiplex, UI or order-book feed. OHLCV alone cannot prove that orders are accumulating or that a pair will move sharply.

Status: GREEN — math module and CI tests only; feature remains incomplete and OFF.

### Lane E — Container, dependency and secret controls

CI #3100 passed frontend and backend dependency audits, Gitleaks history scan, frontend secret scans, backend container build/smoke, and fresh Trivy HIGH/CRITICAL OS/library enforcement. The report was independently inspected after download.

Status: GREEN — exact repository/image scope. Not a production-host certification.

### Lane F — Zero-cost, production origin and data source

No Cloudflare production ingress Worker is deployed, no production origin URL is configured, and no public edge-to-origin WebSocket handshake has been observed. No permanent zero-cost live ES/NQ/GC provider with documented redistribution/display rights has been accepted. The connected Cloudflare session still lacks Billing Read, while the previously supplied dashboard Free evidence conflicts with `usage_model: standard` metadata. No billing write, plan change, paid resource, secret change, Vercel deployment or production deployment was performed.

Status: OPEN — account-wide permanent ZERO COST and production runtime are not certified.

## 3. Stage and deadline governance

- Stage 1: 30/40 provisional; no score increase is claimed from CI alone.
- Gate 10: 0/10, locked.
- Stages 2–6: locked pending Stage 1 40/40 and the owner's explicit transition authorization.
- Final APK: Stage 6 only; no APK was generated or released.
- Indicators: not developed.
- Scanner Pair: math foundation only, not enabled.
- PR #19 remains OPEN / DRAFT / UNMERGED.

There are 21 calendar days from 3 December to 24 December 2026. Completing all six stages and a tested APK by that date is not currently a verified schedule commitment. The largest critical-path dependencies are the multiplex refactor, accepted permanent-free hosting/persistence, production Origin/client compatibility, a lawful free data source, owner-account billing reconciliation, and physical Android lifecycle tests.

## 4. Next engineering sequence

1. Implement and test backend per-connection multi-series session management without weakening the existing single-series route until the new path passes isolation tests.
2. Refactor the frontend market-data store and WebSocket client to key all state, cursors and ACKs by canonical series identity.
3. Add full two-series and N-series test matrices, including queue/lease/replay/ACK/revocation/reconnect boundaries.
4. Complete proxy-aware HTTP rate-limit identity without trusting caller-supplied forwarding headers.
5. Resolve Cloudflare Free/Standard account evidence using authoritative read-only account billing/plan evidence; do not change billing settings.
6. Prove a permanent-free production host, Redis/persistence, ingress and live data rights before deployment. No trial-to-paid offer or paid provider is acceptable.
7. Keep Gate 10, Stages 2–6 and APK locked until their separate acceptance conditions are met.

**Conclusion:** CI #3100 is fully green for its 48 executed workflow steps, and the fresh backend image report contains zero HIGH/CRITICAL OS/library findings in the configured scan scope. The WebSocket source is real, but it is still one-series-per-connection and is not publicly production-connected. Scanner Pair is only a tested math foundation. Permanent account-wide zero cost, production origin, lawful live feed and physical Android acceptance remain open.
