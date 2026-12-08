# Work Cycle 2026-11-29 — Batch 120: WebSocket contract audit and checkpoint reconciliation

## Verified repository state

- Repository: `deszztagd377-pixel/dezzta-chart`
- PR #13: OPEN, unmerged; GitHub reports `mergeable=false`.
- Branch: `work/batch95-websocket-ack-protocol`
- Latest PR head at audit: `439bb12bfe33bf831fa69b8c4cd851a05d039567`.
- Base: `phase-2/market-data-foundation`; base tip: `106082a92b1876125ccdf24065b751c000f1de8a`.
- Merge base: `4979bd4a69dfd37b4571a125790150931c4154ee`.
- Compare: 261 ahead / 16 behind. No merge, rebase, force-push, or retarget was performed.

## Five parallel engineering workstreams

1. **Backend WebSocket contract audit.** Re-read the current PR and base versions of `backend/app/main.py`. Preserve ticket renewal, periodic identity/entitlement revalidation, shared connection lease refresh, ACK lease refresh, durable SQLite receipt commit followed by token-checked lease renewal before ACK confirmation, queue-overflow resnapshot, and cleanup. PR source blob: `e5f7e7d11638b0d2e268b57b84e652e17ae5a8d8`; base blob differs: `0891621a27e39549187bae2accc754e301f9f94a`. The files are not interchangeable; no wholesale replacement was made.
2. **Browser WebSocket contract audit.** Re-read the PR/base versions of `src/services/ohlcvWebSocketClient.ts` and its tests. Preserve stable installation consumer identity, fail-closed behavior when persistent storage is unavailable, bounded ACK batching, replay checkpoint deferral, sequence/digest/receipt validation, cursor advancement only after chart callback acceptance and durable ACK confirmation, plus ticket renewal. PR source/test blobs: `a9993608be735d393139aff2a19913ed21c0726a` / `18e745bd8e6db974111f9eadd2187757080e7d82`. Base versions differ. No wholesale replacement was made.
3. **Security workflow policy.** Both PR workflows include the working branch and use `cancel-in-progress: false`. This retains active security scans to terminal completion. Base versions use `true` and omit the working branch from push coverage. PR policy retained; no schedule was claimed or invented.
4. **Status and acceptance evidence.** Reconciled the top checkpoint in `PROJECT_STATUS.md` and `docs/STAGE_1_ACCEPTANCE_MATRIX.md` to the verified current head, source/config CI SHA, branch divergence, deadline, and acceptance boundaries. Older batch records remain historical evidence and are not rewritten.
5. **CI and repository governance.** Read back the latest 12 branch workflow runs. Four workflows at source/config SHA `875e1bf25bd0a4647afd78b41272dcbf827c3108` are terminal SUCCESS: Automated Tests `46226005967`, CodeQL `46226005960`, OCI ARM64 `46226005982`, Secret Audit `46226005963`. No active run was present in the returned latest-run page. These runs do not test later documentation-only commits and do not prove owner-host production acceptance.

## WebSocket acceptance boundary

**Repository-level implementation:** durable ACK receipt/fencing, Redis token-checked lease ownership, browser ACK/cursor protections, replay handling, and synthetic TLS/WSS integration are present in the PR source and tests.

**Not yet accepted:** live Cloudflare Tunnel/public WSS, owner DNS zone and host, Firebase signed-ticket and entitlement E2E, owner-host Redis TLS/ACL and SQLite durability/restore, browser plus Android WebView lifecycle E2E, production load/retention/quota measurements, and exact accepted-head APK/device verification.

The connected Cloudflare account inventory previously showed zero DNS zones and zero named Tunnels; the repository Tunnel Compose/runbook is configuration, not a live endpoint. Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false`. No production resource was created.

## Stage, scope, cost, deadline

- Stage 1: 30/40 provisional (75%); no new acceptance credit awarded by this audit.
- WebSocket production acceptance: not 100%.
- Gate 10: 0/10; do not validate until WebSocket acceptance is 100% evidenced and the owner explicitly authorizes it.
- Stage 2: not authorized. Indicator feature implementation remains out of scope; foundations only.
- Deadline: 24 December 2026; 25 calendar days remain by date difference from 29 November.
- Zero-cost controls: no paid services, no Vercel deployment, no Cloudflare resource creation, and no production deployment.
- Android: no final APK artifact or installed-device acceptance is claimed.

## Decision

Keep the PR branch unmerged while the 7 divergent paths are semantically reconciled. Preserve the more complete PR ACK/client protections and all backend ticket/entitlement controls. Do not weaken security workflow concurrency. The next source changes must be narrowly scoped, covered by focused regression tests, and followed by exact-head CI to terminal status. Owner-side dependencies remain external acceptance prerequisites; repository changes alone cannot honestly close them.
