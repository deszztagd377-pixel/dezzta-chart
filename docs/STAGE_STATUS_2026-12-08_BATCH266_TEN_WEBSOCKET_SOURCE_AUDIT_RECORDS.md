# Batch 266 — Ten WebSocket Production Source-Audit Records

Date: 8 December 2026  
Reviewed source: `7bbd4f1d3494a649417b49ce95bb3ae05c6735ee`. Fresh source change: public Redis accessor in `backend/app/main.py`.

These are ten independent source-control audit records, not ten CI passes or production acceptance gates. **GREEN means the narrow source contract was inspected or the specific source change was committed.** Exact-head CI was PENDING when recorded; no test success is asserted.

| # | Audit record | Source result | Remaining boundary |
|---:|---|---|---|
| 1 | Public Redis accessor | GREEN — fresh code change | Exact-head CI pending |
| 2 | Redis TLS transport | GREEN — source inspected | Real TLS handshake open |
| 3 | Production Redis ACL | GREEN — config guard inspected | Actual ACL/account proof open |
| 4 | Provider lease acquisition | GREEN — tokenized NX/PX | Upstream exclusivity open |
| 5 | Atomic renew/release | GREEN — token-checked Lua | Upstream fencing open |
| 6 | Independent heartbeat | GREEN — task/cadence inspected | Exact-head slow-start test pending |
| 7 | Server Master fail-closed | GREEN — shared scope guard | All-replica OFF ACK open |
| 8 | Seconds-timeframe quota guard | GREEN — OFF/empty defaults | Live seconds feed remains OFF |
| 9 | ZERO MONEY provider boundary | GREEN — production config guard | Account-wide $0 unverified |
| 10 | Stop-before-release | GREEN — lifecycle sequence inspected | Cross-replica fencing/ACK open |

## Quantitative source checks

- Provider lease TTL: **45,000 ms**.
- Heartbeat maximum interval: **15 seconds** (TTL/3 under configured cap).
- Server Master control poll: **10 seconds**; heartbeat is a separate task.
- WebSocket connection caps: **10 global / 1 per account**.
- Seconds timeframe: **OFF**, allowlist empty.
- Production Databento activation: rejected by ZERO MONEY settings guard.

## Red-team findings still open

1. Redis TTL is not an upstream fencing token; a paused process may retain a socket.
2. Server Master OFF does not prove every live replica acknowledged the same revision.
3. No accepted public WSS origin or real HTTP 101 evidence.
4. No real Firebase owner/revocation E2E.
5. No Android WebView reconnect/replay/process-restart E2E.
6. No production load/soak or Redis pool headroom evidence.
7. Billing Read is unavailable; source code cannot certify account-wide $0.

## CI and release decision

Commit `7bbd4f1d3494a649417b49ce95bb3ae05c6735ee` triggered [workflow #48014887170](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48014887170), PENDING at record time. Do not promote exact-head test status until terminal SUCCESS and relevant test logs are inspected.

Preserve these ten source-level GREEN findings. Keep WebSocket Production, cross-replica OFF ACK, upstream fencing, Gate 10 and Stage 1 closure OPEN. No provider activation, deployment, seconds timeframe enablement, Scanner Pair implementation or APK release in this batch.
