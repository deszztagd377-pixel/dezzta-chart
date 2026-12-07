# Batch 259 — Current WebSocket Switch Integration Audit

**Date:** 7 December 2026  
**Audit branch:** `work/batch257-pr18-pr20-exact-head-integration`  
**Audit base SHA:** `f0e75fe981f49d77ac577e52db0ffa5dcb9f8a61`  
**Scope:** exact PR heads, source-level Server Master Switch coverage, Redis shared-state contract, ingress route, branch divergence, and test evidence.

## Result

- **GREEN — PR #37 integration baseline:** exact SHA `f0e75fe981f49d77ac577e52db0ffa5dcb9f8a61`; push/PR workflow run `47835228100` completed successfully. This is an isolated local ASGI/workerd compatibility proof, not live market-data production acceptance.
- **GREEN — PR #18 current head CI:** exact SHA `ffcfd7fbc01fa2bff9a5f99232e957809d060f8f`; push workflow `47826619223` completed successfully.
- **GREEN — PR #20 current head CI:** exact SHA `7cd1a9fa2b7c256c5d0fc222145fad20f75899b8`; push workflow `47805576140` completed successfully.
- **YELLOW — switch integration:** PR #20 contains the owner API, Firebase UID enforcement, UI control, ingress allowlist and provider lifecycle watchdog, but these are not yet wired into the PR #37/PR #18 integration baseline.
- **BLOCKED — production WSS:** no accepted public DEZZTA WSS origin plus genuine provider frames, production Firebase revocation, and target-runtime durability evidence.
- **No deployment, billing mutation, provider activation, Workers Paid activation, Vercel deployment, APK release, or Scanner Pair implementation was performed.**

## Fresh topology

| Item | Current value |
|---|---|
| PR #18 | OPEN, non-draft, head `ffcfd7fbc01fa2bff9a5f99232e957809d060f8f` |
| PR #20 | OPEN, draft, head `7cd1a9fa2b7c256c5d0fc222145fad20f75899b8` |
| PR #20 base | `work/batch134-websocket-evidence-reconciliation` at `a4f108a192ed01784fb6716c66f8889639ce70ba` |
| PR #37 integration | `work/batch257-pr18-pr20-exact-head-integration` at `f0e75fe981f49d77ac577e52db0ffa5dcb9f8a61` |
| PR #20 vs PR #37 integration | DIVERGED; PR #20 is 232 commits ahead and 39 behind; merge base `a4f108a192ed01784fb6716c66f8889639ce70ba` |
| PR #18 vs PR #37 integration | PR #18 is 7 commits ahead, 0 behind; compare reports no changed files |

Do not bulk-merge, rebase, or force-update either existing PR.

## Source findings

1. The integration baseline's `backend/app/shared_guard.py` already contains Redis-backed `ensure_websocket_server_state`, `get_websocket_server_state`, and atomic `set_websocket_server_enabled` operations. This is reusable shared-state foundation, not proof that the application exposes or enforces the owner control.
2. The integration baseline's `backend/app/main.py` has no owner-switch route, no Firebase owner UID check, and no server-control watchdog wiring. Its `backend/app/config.py` has the second-timeframe enable/allowlist but no `WEBSOCKET_SERVER_OWNER_UID`.
3. PR #20 adds the missing control path: owner routes `GET/POST /v1/owner/websocket/server`, internal operator routes, verified Firebase identity compared against server-side `WEBSOCKET_SERVER_OWNER_UID`, a shared-state polling/wakeup loop, gateway/ticket gating, and provider lifecycle reconciliation.
4. PR #20 adds `src/components/WebSocketServerControl.tsx` and its API client; the UI control is separate from the second-timeframe setting.
5. PR #20 ingress `worker.mjs` allowlists GET/POST for the owner route and does not allow query parameters for it. The inspected current Wrangler manifest has `workers_dev=false`, `preview_urls=false`, and observability disabled. No deployment is implied.
6. PR #20 provider lifecycle code retains the source handle if stop is unconfirmed and blocks restart until shutdown is confirmed. Its lifecycle tests are valuable source/fixture evidence; they are not a real provider acceptance test.

## Integration decision

**Selected approach: selective port into a fresh integration branch from the accepted PR #37/PR #18 code tree.**

Do not port the whole PR #20 history. Port in dependency order:
1. Owner UID configuration and validation.
2. Server-control response model/store adapter, reusing the existing Redis shared-state methods.
3. Owner authorization and owner API routes.
4. Startup default-OFF initialization, watchdog/wakeup and ticket/handshake gating.
5. Provider start/stop fencing and retry behavior.
6. Frontend Settings control and API client.
7. Cloudflare ingress allowlist and manifest/test parity.
8. Combined race, outage, authorization, fail-closed, second-timeframe isolation and provider-stop tests.

The PR #20 CI pass is attached to its own SHA and cannot be transferred to a new integration commit. The combined exact-head CI and behavior tests must run after the selective port.

## Red-team checks before accepting the switch

- Redis unavailable or malformed state: production must fail closed; no process-local fallback may report a shared control as authoritative.
- Server OFF while sockets exist: new tickets/handshakes are rejected and existing sessions close/reconcile; OFF must not be conflated with the second-timeframe preference.
- Second-timeframe OFF: primary stream remains connected; only second-based subscriptions are rejected/stopped.
- Concurrent ON/OFF: revision ordering and provider lifecycle serialization prevent duplicate start or stale restart.
- Stop timeout/unconfirmed upstream shutdown: retain handle, mark degraded, block restart, retry shutdown.
- Firebase owner UID absent: owner mutation unavailable; invalid token 401; authenticated non-owner 403.
- Ingress: only exact owner route and GET/POST pass; query strings and unrelated paths remain denied.
- Quota: no deployment or live load test until current account plan, product usage, origin and provider limits are independently verified.

## Production boundary and next proof

Keep production WSS OFF, second-based timeframes OFF by default, and consumer ACK disabled until target-runtime acceptance. The next source task is the selective port and combined tests; the next production task after source acceptance is independent public WSS + genuine provider + Firebase owner/revocation + reconnect/recovery acceptance.

No status in this document converts synthetic CI into production acceptance. Stage 1 remains open; Gate 10 remains locked; Stages 2–6 and final APK remain locked until their acceptance sequence is satisfied.
