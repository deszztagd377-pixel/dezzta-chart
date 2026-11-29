# Work Cycle 2026-11-29 — Batch 119: PR divergence and WebSocket semantic reconciliation

## Verified snapshot
Repository: `deszztagd377-pixel/dezzta-chart`
PR: #13
Base: `phase-2/market-data-foundation`
Head: `work/batch95-websocket-ack-protocol`
PR head at inspection: `e32138b446c3386b22e9990d0573cf5aaf3e6793`
PR base SHA at inspection: `4979bd4a69dfd37b4571a125790150931c4154ee`
Current compare merge-base: `4979bd4a69dfd37b4571a125790150931c4154ee`
Current base tip from compare: `106082a92b1876125ccdf24065b751c000f1de8a`

GitHub compare reports 258 commits ahead / 16 behind; PR remains OPEN, unmerged, and `mergeable=false`. The earlier 257/16 snapshot is superseded. No merge, rebase, force-push, branch retarget, or ref update was performed.

## Path overlap audit
The base branch has 18 changed paths since the merge base; 15 of those paths are also changed on the PR branch. Git tree blob SHA comparison (complete, non-truncated trees) shows:
- 8/15 overlapping paths are byte-identical.
- 7/15 overlapping paths differ and require semantic review.

Byte-identical paths:
- `backend/app/ohlcv_stream.py`
- `backend/tests/test_ohlcv_stream.py`
- `cloudflare/proof/worker.durable-object.runtime.mjs`
- `cloudflare/proof/worker.miniflare-test.mjs`
- `cloudflare/proof/worker.mjs`
- `cloudflare/proof/worker.node-test.mjs`
- `src/services/ohlcvStreamProtocol.test.ts`
- `src/services/ohlcvStreamProtocol.ts`

Divergent paths:
- `.github/workflows/codeql.yml`
- `.github/workflows/secret-history-audit.yml`
- `PROJECT_STATUS.md`
- `backend/app/main.py`
- `docs/STAGE_1_ACCEPTANCE_MATRIX.md`
- `src/services/ohlcvWebSocketClient.test.ts`
- `src/services/ohlcvWebSocketClient.ts`

Two additional base-only paths are outside the PR overlap and must be considered when preparing any future integration: `docs/WORK_CYCLE_2026-11-28_BATCH98_CI_AND_BRANCH_AUDIT.md` and `docs/WORK_CYCLE_2026-11-28_BATCH99_PRODUCTION_WEBSOCKET_ACK_GAP_AUDIT.md`; `docs/roadmap/volume-profile-indicators.md` is also present in the base-side change set and must remain subject to the project rule that indicator implementation is not authorized in Stage 1.

## Semantic findings
### WebSocket client
The PR branch contains the more complete durable ACK client path: stable per-installation consumer identity, SQLite signed-range cursor validation, ACK-only durable cursor advancement, replay checkpoint deferral until receipt acknowledgement, and ACK sequence/receipt validation. The base-side client version contains older ACK handling and weaker cursor/acknowledgement checks. Do not replace the PR implementation with the base file wholesale.

### Backend WebSocket route
The PR branch contains the durable ACK session ledger, Redis exclusive lease/fencing, SQLite receipt commit, and post-commit lease renewal before sending `market_data.acknowledged`. The base route contains ticket renewal and periodic entitlement revalidation. The PR route also contains the ticket-renewal control path; retain it alongside the ACK lease refresh and durable receipt ordering. Do not replace either route wholesale. Any future edit must explicitly preserve:
1. ticket renewal for ticket-authenticated sockets;
2. periodic identity/entitlement revalidation;
3. shared connection lease refresh;
4. ACK lease refresh;
5. durable receipt commit followed by lease revalidation/renewal before ACK confirmation;
6. queue overflow close/resnapshot behavior and cleanup.

### Security workflow policy
The base workflows use `cancel-in-progress: true`. The PR branch deliberately uses `false` so an active security scan is not canceled by a newer run, and adds its own branch to push coverage. This is a defensible project policy and aligns with the owner's explicit request to let running workflows reach terminal status. Retain `false` unless a documented concurrency analysis justifies a change. No weekly schedule is present in either inspected version; do not claim that this PR removed a schedule.

### Status and acceptance documents
Both branches contain newer status material with different scopes and dates. Do not concatenate entire files or blindly select the longer document. Reconcile by preserving one authoritative top checkpoint, exact SHA-to-CI evidence binding, Stage 1 30/40 provisional status, Gate 10 0/10, Stage 2 unauthorized, production ACK disabled, and owner-side acceptance dependencies. Avoid contradictory historical snapshots in the top section.

## CI evidence boundary
The four workflows on source/config head `875e1bf25bd0a4647afd78b41272dcbf827c3108` reached terminal SUCCESS:
- Automated Tests: [46226005967](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46226005967)
- CodeQL: [46226005960](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46226005960)
- OCI ARM64: [46226005982](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46226005982)
- Secret Audit: [46226005963](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46226005963)

The later PR head `e32138b446c3386b22e9990d0573cf5aaf3e6793` is a documentation-only Batch 118 commit. The above source/config CI is not represented as testing the documentation commit itself.

## Acceptance and stage controls
- Stage 1: 30/40 provisional (75%); unchanged.
- WebSocket production acceptance: not 100% accepted.
- Gate 10: 0/10; not validated.
- Stage 2: not authorized.
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false` remains mandatory until owner-controlled acceptance.
- Cloudflare Tunnel compose/runbook exists; no live public Tunnel or WSS origin is claimed.
- No production deployment, paid service, Vercel deployment, APK publication, or indicator implementation was performed.
- 24 December 2026 deadline: 25 calendar days remained on 29 November 2026.

## Next safe work
1. Prepare a minimal semantic integration patch for the 7 divergent paths; do not perform branch integration yet.
2. Preserve the PR ACK and ticket-renewal behaviors in backend/client source.
3. Keep non-canceling CI semantics for active security scans.
4. Reconcile the status and acceptance docs without rewriting historical evidence.
5. Run exact-head source/test CI after any source changes and wait for terminal results.
6. Keep production ACK disabled until the owner environment, Cloudflare zone/Tunnel, Firebase, Redis TLS/ACL, browser/Android WebView, load, and APK evidence are accepted.
