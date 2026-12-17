# Batch 159 — WebSocket Origin, Cloudflare ingress and production-boundary audit
Date: 2 December 2026
Branch: `work/batch134-websocket-evidence-reconciliation`
Reviewed baseline: `4fc9c9dbeacb76d403fcc5180a1a46a8f708be19`
Scope: source review and CI-evidence reconciliation. No deployment, billing change, production credential, paid resource, provider activation, APK release, or merge.

## Executive result
No production-readiness claim is made. The owner screenshot confirms the Cloudflare Workers plan selector displayed Free — $0 at capture time. It does not prove account-wide absence of paid Cloudflare products or invoices.

## Five independent engineering tracks

### 1. Cloudflare ingress — 🟢 source-reviewed; 🟢🟡 fixture-only runtime evidence
Reviewed `cloudflare/production-ingress/worker.mjs`, Node tests, Miniflare tests and the synthetic upstream fixture.
Verified: explicit route/method allowlist; WebSocket Upgrade requirement; credential-bearing query rejection; HTTPS/DNS/pathless upstream validation; stripping of untrusted forwarding, cookie and internal headers; Workerd fixture proves bidirectional frames, upstream close-code/reason propagation and reconnection after origin restart.
Boundary: fixture upstream is a synthetic Worker echo, not FastAPI or a live market-data provider. Public WSS hostname, production route and certificate were not verified.

### 2. Origin and ticket binding — 🟢 source-reviewed; 🟢🟡 owner E2E pending
Reviewed `backend/app/main.py`, `backend/app/websocket_tickets.py`, and documentation-contract tests.
Verified: supplied non-allowlisted Origin is rejected at ticket issuance and WebSocket handshake; tickets are bound to the exact Origin and checked at consumption/renewal; tickets are single-use with 90-second TTL; Firebase identity is required for ticket issuance; production settings require Firebase project ID and Redis URL.
Important boundary: backend currently permits a missing Origin header. This preserves compatibility with native clients that may omit browser Origin. It is not the same as browser Origin validation. Do not tighten this until the actual Android WebView/native handshake contract is tested.

### 3. Browser transport — 🟢 source-reviewed; 🟢🟡 physical Android acceptance pending
Reviewed `src/services/ohlcvWebSocketClient.ts`, `src/services/ohlcvWebSocketTicket.ts`, stream lifecycle and supervisor.
Verified: production WSS selection from HTTPS; Firebase ID token exchanged over HTTPS for a short-lived ticket; credentials are not placed in the WSS URL; bounded handshake, heartbeat/pong timeout, ticket renewal, bounded reconnect/backoff, sequence validation and resnapshot behavior are implemented in source.
Boundary: fake-socket/unit tests do not prove Android OS suspension, process recreation, mobile-network handover or public edge interoperability.

### 4. Backend stream and persistence — 🟢 source-reviewed; 🟢🟡 owner-host evidence pending
Reviewed `backend/app/ohlcv_stream.py`, `backend/app/ohlcv_redis_config.py`, and `backend/app/main.py`.
Verified: in-memory fan-out has bounded queues (default 256) and exact series identity; Redis relay is separately configured and deliberately not wired before snapshot transport and owner-controlled ACL credentials are ready; production settings require Redis and Firebase configuration; durable ACK is disabled by default and requires Redis-backed lease and receipt paths.
Boundary: CI Redis TLS fixtures and container smoke tests do not prove owner-controlled Redis durability, AOF restart, backup/restore, cross-host failover or production load.

### 5. Provider and ZERO COST — 🟢 policy enforced in source; 🟢🟡 real feed unavailable
Production config rejects Databento credentials and live/historical provider activation under the ZERO MONEY policy. The active offline adapter is limited to the explicitly named offline fixture. No genuine external live market-data source is connected to the production WebSocket path.
Decision: do not substitute synthetic candles for real data or activate a paid feed. A real feed requires a documented free entitlement, quota ceiling and redistribution permission before integration.

## Exact CI scope
Run [46849630475](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46849630475) completed SUCCESS on source commit `72b9721494480bdbf01944ba00a4dba053ec096f`. The Test and Build job reports all listed steps completed, including Cloudflare ingress contract tests, synthetic Worker and workerd tests, Durable Object isolation/hibernation tests, frontend tests/build, FastAPI WebSocket POC, Redis TLS CA/hostname fixture, backend tests, synthetic outbox/metrics benchmarks, dependency audits and backend container build/smoke/image scan.
Exact-head qualification: current PR head `4fc9c9dbeacb76d403fcc5180a1a46a8f708be19` is a documentation-only descendant of the tested source commit. PR-head workflow lookup and combined status returned no run/status for `4fc9c9dbeacb76d403fcc5180a1a46a8f708be19`. Thus the run proves its tested source commit, not an exact-head run for the documentation descendant and not production WSS acceptance.

## Cost evidence
- Workers plan selector: 🟢 Free — $0 visually confirmed by screenshot.
- Account-wide subscriptions/add-ons/invoices: 🟢🟡 not established by screenshot.
- Earlier API `usage_model: standard`: unresolved against screenshot; read-only reconciliation only.
- No deployment, Worker setting change, resource creation, paid product or billing activation in this batch.

## Stage and gate ledger
- Stage 1: **30/40 (75%) provisional**, unchanged; this source review closes no owner-environment acceptance point.
- Gate 10: **0/10 formally closed**, locked.
- Stages 2–6 remain locked pending Stage 1 40/40 and explicit approval.
- WebSocket production acceptance is not 100%; source and CI fixtures are not production runtime acceptance.
- APK final release remains Stage 6 only. No indicator or Scanner Pair work.

## Next acceptance work
1. Read-only reconcile Worker `usage_model` against Dashboard and billing records.
2. Prove a real owner-controlled HTTPS/WSS origin and Worker-to-FastAPI path without paid resources.
3. Test Firebase revocation, entitlement changes, ticket expiry/replay and Origin binding against the owner project.
4. Identify a real market-data source with explicit free quota and redistribution terms; otherwise keep live-feed activation disabled.
5. Prove Redis TLS/ACL, persistence, restart, restore, fencing and ACK on the actual owner-controlled host.
6. Run physical Android E2E for Origin, foreground/background, process recreation and network handover.
7. Re-score Stage 1 only from accepted owner-environment evidence; Gate 10 remains locked until 40/40 and explicit approval.

No source code changed. No indicator, Scanner Pair, deployment, paid service, APK final release, PR merge or `main` modification.
