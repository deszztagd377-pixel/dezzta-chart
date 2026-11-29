# WORK CYCLE 2026-11-29 — BATCH 114
## Parallel Stage 1 engineering audit and exact-head evidence read-back

**Date:** 29 November 2026  
**Branch reviewed:** `work/batch95-websocket-ack-protocol`  
**PR:** [#13](https://github.com/deszztagd377-pixel/dezzta-chart/pull/13) — OPEN, unmerged  
**Latest verified source/config/test HEAD:** `83d4fab35e86fd2e6bb652a65bd986d92ceb0550`  
**Deadline:** 24 December 2026 — 25 calendar days remain by date difference.  
**Cost:** ZERO COST; read-only repository review and documentation-only checkpoint. No deployment, paid service, or Cloudflare resource creation.

## Executive result

Batch 114 completed six independent read-back tracks in parallel. The existing WebSocket client and backend ACK ordering are internally consistent in the reviewed paths; exact-source CI evidence was read back from GitHub and all four workflows are terminal SUCCESS. The audit does **not** establish production WebSocket acceptance: the connected Cloudflare account has no DNS zone or named Tunnel, no owner host is evidenced, and the Android workflow is manual and has not produced a verified exact-head APK in this checkpoint.

No source or test file was modified in this batch. This is deliberate: no isolated source change was justified without first establishing a reproducible failing invariant and exact-head runtime validation. No stage percentage is increased.

## Six parallel workstreams

| Workstream | Status | Evidence / boundary |
|---|---|---|
| 1. Browser WebSocket client | 🟩 reviewed / 🟨 production E2E pending | Read `src/services/ohlcvWebSocketClient.ts`, `ohlcvStreamProtocol.ts`, and `ohlcvStreamSupervisor.ts`. Snapshot cursor advances only after snapshot callback returns; ordinary non-ACK cursor advances after chart update callback; ACK-mode cursor advances only after server durable receipt confirmation. Replay ACK waits for `replay_complete`. |
| 2. Backend durable ACK and fencing | 🟩 reviewed / 🟨 owner-host proof pending | Read `ohlcv_ack_session.py`, `ohlcv_consumer_receipts.py`, `ohlcv_redis_ack_lease.py`, and route path in `main.py`. ACK is resolved against sent-event ledger, lease ownership checked, SQLite receipt committed, lease renewed after the DB commit, then in-memory ledger advances and confirmation is sent. |
| 3. Exact-head CI evidence | 🟩 4/4 terminal SUCCESS | Automated Tests run 46220985391: 43/43 steps SUCCESS; CodeQL 46220985370: both language jobs SUCCESS; OCI ARM64 46220985380: SUCCESS; Full Git History Secret Audit 46220985385: SUCCESS. Jobs were read back from GitHub, not inferred from the PR description. |
| 4. Android packaging path | 🟨 manual build / final release not accepted | `.github/workflows/android-apk.yml` is a manual debug APK wrapper. It runs frontend tests/build and packages a temporary Capacitor shell. No exact-head APK artifact, installed-device WebView E2E, production API endpoint, or release-signing evidence was verified in this batch. |
| 5. Cloudflare ingress and host readiness | 🟩 repository integration / 🟨 live origin pending | `cloudflare/tunnel/compose.yaml` and README read back. Compose keeps backend internal, uses a local Docker secret token file, and leaves provider access and consumer ACK disabled. Account inventory: one runner-relay Worker, zero DNS zones, zero named Tunnels. No owner Linux/Docker host is evidenced. |
| 6. Git integration and release governance | 🟨 integration review pending | PR #13 remains open and unmerged. Compare with `phase-2/market-data-foundation` is `diverged`: 250 commits ahead and 16 behind. No merge, rebase, force-push, or branch retarget was performed. |

## Technical checks

### Browser checkpoint ordering
- Snapshot: `onSnapshot` runs before the snapshot cursor callback.
- Incremental event without durable ACK: chart callback runs before cursor persistence.
- Incremental event with durable ACK: cursor is not advanced from the event frame; it advances on `market_data.acknowledged` only.
- Replay: cumulative ACK is flushed after the server confirms the replay range and event count.

### Backend ACK ordering
- A WebSocket ACK must resolve to an event previously sent on that socket.
- Redis lease ownership is checked before durable receipt commit.
- SQLite receipt commit is followed by a token-checked lease renewal.
- In-memory ACK ledger advancement and `market_data.acknowledged` follow the durable commit/renewal path.
- Production ACK remains disabled by default in the Tunnel Compose stack.

These are source-level observations backed by the existing test suite; they are not a substitute for Firebase-authenticated public WSS and owner-host restart/recovery tests.

## Schedule and stage controls

- Stage 1: **30/40 provisional (75%)**, unchanged.
- Gate 10: **0/10 formally validated**, remains closed.
- Stage 2: **not authorized**; indicator feature development remains out of scope.
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false` remains mandatory until production evidence and owner authorization exist.
- No final APK is claimed.
- 25 calendar days remain until 24 December 2026. Completing all six stages and a final APK in that window is a **high schedule risk**, not a verified delivery forecast. Parallel reviews reduce discovery latency but cannot replace missing owner infrastructure, device testing, and stage acceptance evidence.

## Next ordered execution

1. Resolve the PR integration topology safely. The 248-ahead / 16-behind divergence must be reviewed before any integration; do not auto-merge, rebase, or force-push.
2. Complete the remaining Stage 1 WebSocket evidence on an owner-controlled host: Firebase identity/ticket, Redis TLS/ACL, SQLite persistence/restore, public WSS, browser and Android reconnect/replay/ACK takeover.
3. Trigger the Android debug workflow only against the accepted source commit and verify the artifact SHA, package identity, signature, and install/device behavior. Debug artifact is not a final signed release.
4. Re-score Stage 1 only against the acceptance matrix. Gate 10 stays closed until WebSocket is 100% accepted and the owner explicitly authorizes validation.
5. Enter Stage 2 only after that authorization; do not develop indicators early.

## Decision

Batch 114 provides a verified repository/CI checkpoint, not a production completion claim. All status remains evidence-based; no progress credit is awarded for source inspection alone. ZERO COST, branch isolation, disabled 10-minute automation, no Vercel deployment, and no Cloudflare resource creation are preserved.
