# Work Cycle 2026-11-29 — Batch 118: CI closure and Android provenance

## Scope
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch95-websocket-ack-protocol`
PR: #13, base `phase-2/market-data-foundation`
Verified PR head at start of this cycle: `875e1bf25bd0a4647afd78b41272dcbf827c3108`.

## 1. GitHub Actions terminal verification
All four workflows for the exact same head SHA reached terminal `completed / success`:
- Automated Tests: [run 46226005967](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46226005967)
- CodeQL: [run 46226005960](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46226005960)
- OCI ARM64: [run 46226005982](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46226005982)
- Secret Audit: [run 46226005963](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46226005963)

Automated Tests job `141231106765` was read after completion and reported `completed / success`; its steps list contained no unfinished or non-success step. This closes the specific pending run from the prior checkpoint. It does not establish production acceptance or Stage 1 completion.

## 2. Android workflow hardening
The latest branch commit changed `.github/workflows/android-apk.yml`:
- Node runtime aligned to Node 22, matching the frontend CI runtime.
- Added a build provenance manifest containing source SHA, source ref, workflow run ID, package ID `com.dezzta.chart`, artifact type `debug`, and APK SHA-256.
- Corrected manifest newline formatting and ensured `build-provenance.txt` is included in the uploaded artifact paths.
- Read-back verified the workflow text after the correction.

No Android workflow dispatch was performed in this cycle. Therefore no APK artifact was built or accepted. The workflow remains a manual debug wrapper, not final release packaging or installed-device acceptance.

## 3. Pull request and integration state
PR #13 remains OPEN and unmerged. GitHub reports `mergeable=false`. The branch comparison snapshot recorded at the prior checkpoint was 257 commits ahead / 16 behind. Among 15 paths changed on both sides, 8 had identical blob content and 7 differed and require semantic reconciliation. These figures are branch-history/overlap observations, not a count of source conflicts.

The seven divergent paths identified for review:
- `backend/app/main.py`
- `src/services/ohlcvWebSocketClient.ts`
- `src/services/ohlcvWebSocketClient.test.ts`
- `PROJECT_STATUS.md`
- `docs/STAGE_1_ACCEPTANCE_MATRIX.md`
- `.github/workflows/codeql.yml`
- `.github/workflows/secret-history-audit.yml`

No merge, rebase, force-push, retarget, or automated conflict resolution was performed. Preserve the PR-side ACK lease/receipt and durable cursor protections during any future semantic reconciliation.

## 4. WebSocket acceptance boundary
The repository implementation and synthetic tests cover ACK receipt durability, Redis token/fence lease checks, browser cursor advancement after chart callback acceptance, replay handling, TLS Redis fixture behavior, and synthetic WSS integration. The benchmark evidence is synthetic SQLite+Redis and is not public provider-ingestion or production-host evidence.

Production ACK remains disabled:
`WEBSOCKET_CONSUMER_ACK_ENABLED=false`.

Still required for full WebSocket acceptance:
1. Owner-controlled Linux/Docker host and Cloudflare-managed zone with an active named Tunnel.
2. Public HTTPS/WSS handshake and Origin-policy validation.
3. Firebase signed-ticket/entitlement E2E in the owner environment.
4. Redis TLS/ACL plus durable receipt/fence backup and restore.
5. Browser and Android WebView reconnect, restart, network handover, replay, lease-takeover, and slow-consumer E2E.
6. Owner-host load, p95/p99 latency, retention, and quota-headroom evidence.
7. Exact accepted-head Android APK and installed-device verification.

Cloudflare Tunnel configuration/runbook exists in the repository; no live public WSS endpoint or Cloudflare production resource is claimed.

## 5. Stage accounting and deadline
- Stage 1: 30/40 provisional (75%) — unchanged; CI success does not add acceptance credit.
- Gate 10: 0/10 validated; remains closed pending 100% WebSocket evidence and explicit owner authorization.
- Stage 2: not authorized.
- Deadline: 24 December 2026. From 29 November 2026, 25 calendar days remained.
- Final six-stage delivery and APK are not yet evidenced.

## 6. Cost and change control
No paid service, Vercel deployment, Cloudflare resource creation, production deployment, Android artifact publication, or indicator feature implementation was performed. No Stage 2 work was started. Indicator foundations only remain in scope.

## 7. Next engineering priorities
1. Produce a path-by-path semantic reconciliation plan for the seven divergent files without merging/rebasing.
2. Verify exact-head source/test CI after any source changes; documentation-only commits do not substitute for source/test CI.
3. Execute owner-side Cloudflare/Firebase/Redis/browser/Android acceptance only when required owner-controlled infrastructure and credentials are available.
4. Keep production ACK disabled until those acceptance checks are complete.
