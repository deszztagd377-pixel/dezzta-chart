# Batch 117 — PR #13 Parallel Integration and Conflict-Aware Reconciliation

Date: 29 November 2026
Branch inspected: `work/batch95-websocket-ack-protocol`
PR: #13 → `phase-2/market-data-foundation`
Inspected branch tip: `6ca86813af5cd7661cd2a243ce23a68f6ffb10e0`
Merge base: `4979bd4a69dfd37b4571a125790150931c4154ee`

## Executive result

The compare endpoint reports PR #13 as `diverged`, 254 commits ahead and 16 behind. This is not equivalent to 16 source conflicts. Comparing the 15 paths changed on both sides by their Git blob SHA shows 8 identical blobs and 7 divergent blobs. The PR must remain unmerged until the seven divergent files receive semantic reconciliation and exact-head CI is run.

No merge, rebase, force-push, retarget, production deployment, Cloudflare resource creation, or ACK activation was performed.

## Parallel workstream findings

### 1. Git topology and changed-file overlap

The base has 16 commits after merge base `4979bd4a69dfd37b4571a125790150931c4154ee`; the PR head has 254 commits after the same merge base. The PR's net compare is 254 ahead / 16 behind.

Paths changed on both sides and blob comparison:

| Path | Blob comparison | Required treatment |
|---|---|---|
| `backend/app/ohlcv_stream.py` | Identical: `bbf9772beb9670001ed446445c51a55b6db761df` | Preserve; no content reconciliation |
| `backend/tests/test_ohlcv_stream.py` | Identical: `d2ddc85495a1c90bec6b47c6411841b07aaa2639` | Preserve; no content reconciliation |
| `cloudflare/proof/worker.mjs` | Identical: `43dbff1a66d297ff4b0e68d6fa4a5bc61b9d663b` | Preserve; synthetic-only proof |
| `cloudflare/proof/worker.durable-object.runtime.mjs` | Identical: `54b113e79c3420a3443c6f6fc84c622db86d9e29` | Preserve |
| `cloudflare/proof/worker.miniflare-test.mjs` | Identical: `05e0da1d3dae877e7e4a20264499b7fa04a52fa9` | Preserve |
| `cloudflare/proof/worker.node-test.mjs` | Identical: `262b1886bd04aa6c6f5e67aa676a97f396d7ca04` | Preserve |
| `src/services/ohlcvStreamProtocol.ts` | Identical: `b9480658058a2630b9401918caf452825bf1ec7a` | Preserve |
| `src/services/ohlcvStreamProtocol.test.ts` | Identical: `0e8579d251e544be555e6a06bc013fcc8874efdb` | Preserve |
| `backend/app/main.py` | Divergent; base `0891621a27e39549187bae2accc754e301f9f94a`, PR `e5f7e7d11638b0d2e268b57b84e652e17ae5a8d8` | Preserve base's later non-ACK route work and PR ACK integration; manually reconcile |
| `src/services/ohlcvWebSocketClient.ts` | Divergent; base `611c2ddc88002bef4723a74175b48bddc11b4a0d`, PR `a9993608be735d393139aff2a19913ed21c0726a` | Preserve PR stable consumer ID, digest verification, durable ACK and cursor gating; merge any base-only changes |
| `src/services/ohlcvWebSocketClient.test.ts` | Divergent; base `7260f7dfafef8e33ef9fe18e62f592b22568b4bb`, PR `18e745bd8e6db974111f9eadd2187757080e7d82` | Combine base and PR regression coverage; rerun frontend suite |
| `PROJECT_STATUS.md` | Divergent; base `6f3992b5cc18070fd246d1978dba2c06567553f3`, PR `aa8104bd73c646494e307877ade5203cf2dafff7` | Consolidate authoritative checkpoint; retain dated history but remove contradictory active claims |
| `docs/STAGE_1_ACCEPTANCE_MATRIX.md` | Divergent; base `9120380e69850a726d2b9f7c0ef235fc91354fb1`, PR `e82590f2567ece45c7f2c4fbc70c12cab58dad82` | Reconcile evidence and criteria without increasing stage score absent new evidence |
| `.github/workflows/codeql.yml` | Divergent; base `002a32ea8ae2e27e7342fe6e5c5029164ff9e7ae`, PR `9bae2c6463654f15b85b74f957878796c8cfac9c` | Preserve PR branch trigger and non-cancelling concurrency; review scheduled scan policy before finalizing |
| `.github/workflows/secret-history-audit.yml` | Divergent; base `15c73ac08081bbda0bc980361bd11ee42ef88cc6`, PR `4f1cadaf2d9669eb062e18aae90f70a115eda800` | Preserve PR branch trigger and concurrency; review scheduled scan policy before finalizing |

The eight identical blobs were verified by fetching both refs and comparing the returned blob SHA, not inferred from filenames.

### 2. Backend ACK protocol

The PR's `backend/app/main.py` adds feature-gated ACK v1 integration: authenticated stable consumer identity, Redis exclusive lease, SQLite fencing token/receipt, event ledger, and token-checked lease renewal before ACK confirmation. The PR version must not be replaced wholesale by base. The base has later changes in the same route file, so a semantic merge is required. Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until owner-host acceptance.

### 3. Browser WebSocket client

The PR client contains stable browser consumer identity, digest verification, bounded ACK batching, durable receipt confirmation, and cursor persistence only after chart callback acceptance / durable ACK confirmation. The base and PR files differ. A three-way semantic merge must preserve those safety properties and all base-only fixes. The matching protocol parser and its tests are byte-identical across refs.

### 4. Cloudflare synthetic proof

The four shared Cloudflare proof files are byte-identical between base and PR. This is synthetic-only Durable Object proof; it is not the production FastAPI, Firebase, provider-ingestion or chart-UI path. Do not count it as live public WSS acceptance.

### 5. CI and security workflows

The PR CI workflow includes branch push coverage, Compose validation, Redis ACL scope for ACK lease keys, and a synthetic ACK benchmark. Its current branch tip has no workflow runs returned by the commit-associated PR-run query. Therefore there is no exact-tip CI evidence for `6ca86813af5cd7661cd2a243ce23a68f6ffb10e0`.

The base and PR CodeQL/secret-audit workflow files differ. The PR version removes the weekly scheduled triggers while adding branch coverage and allowing active runs to finish. Before accepting this workflow change, decide explicitly whether scheduled security scanning is required; do not silently lose the schedule.

### 6. Android packaging

The PR Android workflow is manual-dispatch only and creates a frontend-only Capacitor debug wrapper. It verifies package identity, debug signature and checksum and uploads a short-lived artifact. It does not establish installed-device WebView E2E, real backend endpoint connectivity, release signing, or final APK acceptance. No APK workflow run is claimed for the inspected tip.

## Required reconciliation sequence

1. Create an isolated integration candidate from the current base, not by moving the existing PR branch.
2. Bring over only reviewed PR changes; preserve all eight identical blobs as already present.
3. Manually reconcile the seven divergent paths, starting with backend `main.py`, browser client/tests, then status/matrix and security workflow policy.
4. Run complete frontend/backend suites, Worker Node/workerd suites, CI workflow validation, CodeQL, secret-history audit and OCI ARM64 checks on the exact candidate SHA.
5. Build a traceable debug APK from that exact accepted candidate and verify package/checksum/signature; separately require installed-device WebView E2E.
6. Keep production ACK disabled until owner-host Redis TLS/ACL, durable SQLite topology, Firebase identity, public WSS, reconnect/takeover and load/retention evidence are accepted.
7. Only after review and explicit authorization should PR target/integration or Gate 10 be reconsidered.

## Current governance

- Stage 1: 30/40 provisional (75%), unchanged.
- Gate 10: 0/10 formally validated.
- Stage 2: not authorized.
- ACK production flag: OFF.
- Zero-cost controls preserved.
- PR #13 remains OPEN and unmerged; no merge/rebase/force-push.
- No claim that WebSocket is 100% or that final APK/device acceptance exists.

## Evidence links

- PR #13: https://github.com/deszztagd377-pixel/dezzta-chart/pull/13
- Compare base...PR: https://github.com/deszztagd377-pixel/dezzta-chart/compare/phase-2/market-data-foundation...work/batch95-websocket-ack-protocol
- Last recorded source/test CI baseline: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46220985391
- Current inspected PR tip: https://github.com/deszztagd377-pixel/dezzta-chart/commit/6ca86813af5cd7661cd2a243ce23a68f6ffb10e0
