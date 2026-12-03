# Batch 207 — 16-process metrics benchmark, Cloudflare WSS feasibility, and zero-cost audit

**Date:** 3 December 2026  
**Branch:** `work/batch144-fresh-trivy-container-gate`  
**PR:** #19 (open, draft, unmerged)  
**Exact verified head:** `b2ace1be93d7acb69bb6365a09fc62a3178e36f2`  
**CI:** [Run #3127](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47134531386) — completed successfully, 48/48 workflow steps successful  
**Prior checkpoint:** [Batch 206](WORK_CYCLE_2026-12-03_BATCH206_MULTILANE_RUNTIME_ZERO_COST_RECONCILIATION.md)  
**Deadline:** 24 December 2026 — 21 calendar days remaining as of this review.

## 1. Batch outcome

This batch contains one verified benchmark expansion and five parallel engineering reviews. It does not claim public production WebSocket readiness, a live data source, account-wide zero-billing proof, physical Android-device acceptance, or Stage 1 completion.

### Implemented and verified

- Expanded the SQLite metrics collector's separate-OS-process benchmark from 4 to 16 processes, matching `MAX_LIVE_WORKERS = 16`.
- Updated benchmark assertions to validate all 512 process flush samples (16 processes × 32 flushes), 899 logical metric series, aggregation totals, and SQLite integrity.
- Full backend test suite: **1,555 passed, 1 skipped**, 6 warnings.
- CI workflow: **48/48 steps successful**.
- Fresh Trivy report: **0 HIGH/CRITICAL findings** in the scanned Alpine OS-package and Python-package result groups. This is not a claim that every vulnerability category or every runtime environment is free of vulnerabilities.

### Exact change

- Commit: `b2ace1be93d7acb69bb6365a09fc62a3178e36f2`
- Benchmark source: `backend/scripts/benchmark_metrics_collector.py`
- Regression test: `backend/tests/test_metrics_collector_benchmark.py`
- No production deployment, merge, paid-plan activation, DNS change, Tunnel creation, Worker resource creation, secret update, or account billing change occurred.

## 2. Metrics collector — measured results

The new benchmark uses the full declared 899-series metrics envelope and 32 flushes per worker. It runs on a GitHub-hosted Linux CI runner with a local temporary SQLite database.

| Scenario | Flushes | Lock retries | Flush p95 | Flush p99 | SQLite integrity |
|---|---:|---:|---:|---:|---|
| 1 thread | 32 | 0 | 24.47 ms | 35.04 ms | `ok` |
| 4 threads | 128 | 0 | 186.71 ms | 258.97 ms | `ok` |
| 16 threads | 512 | 111 | 544.18 ms | 823.42 ms | `ok` |
| 16 OS processes, simultaneous start | 512 | 84 | 322.77 ms | 585.93 ms | `ok` |
| 16 threads, production-style stagger | 512 | 0 | 64.64 ms | 239.20 ms | `ok` |

The 16-process result verifies that every flush completed and all 899 logical series were retained. It also exposes meaningful SQLite writer-lock contention: 84 retries, with p95 flush latency of 322.77 ms and p99 of 585.93 ms. This is a diagnostic benchmark, not a production SLA.

The production application already staggers each worker's first metrics flush using its worker UUID prefix modulo 15 seconds, then uses a 15-second cadence. The zero-retry staggered result is currently a thread-based simulation. A dedicated 16-process staggered benchmark remains a useful next validation because it would combine production phase offsets with independent OS processes. Do not infer that the thread simulation proves multi-process production behavior.

The benchmark's local post-checkpoint database size was 1,126,400 bytes for the 16-process case. This does not establish the size of a production persistent volume, long-term growth, or multi-host support.

## 3. WebSocket and Cloudflare ingress — five separate boundaries

### A. Application WebSocket lifecycle

Existing source contracts cover short-lived tickets, origin checks, reconnect cursor handling, replay, sequence-gap recovery, queue limits, and lease cleanup. CI's isolated FastAPI WebSocket POC and frontend supervisor tests passed in Run #3127.

**Not proven:** a public production hostname, real external origin handshake, real provider stream, production Redis, or end-to-end authenticated Android session.

### B. Cloudflare production ingress Worker

The ingress Worker exposes only the health, ticket-issuance, and market-data WebSocket routes. It validates method, query parameters, body size and upgrade headers; strips untrusted proxy headers; blocks redirects; and fails closed if the origin is unavailable.

The local `workerd`/Miniflare tests passed, including a WebSocket handshake and bidirectional frame exchange with a test-only origin fixture. This is a real runtime-level transport test, but the origin fixture is synthetic. It is not a public production handshake.

The Worker configuration permits a `workers.dev` hostname, but no production deployment was performed. `workers_dev=true` is a configuration capability, not deployment evidence.

### C. Cloudflare Python Workers ASGI WebSocket feasibility

Official Cloudflare runtime source confirms that its ASGI adapter has a dedicated WebSocket path (`process_websocket`) and maps connect, text/binary frames, disconnect, and close events. The upstream runtime SDK also contains workerd tests for ASGI WebSocket text/binary frames and client disconnect delivery.

Sources:
- [Cloudflare FastAPI on Python Workers](https://developers.cloudflare.com/workers/languages/python/packages/fastapi/)
- [Cloudflare Python Workers ASGI adapter source](https://github.com/cloudflare/workers-py/blob/e1dd7f2a4918f300fbfcca123e2ef061af73f038/packages/runtime-sdk/src/workers/asgi.py)
- [Cloudflare ASGI WebSocket disconnect tests](https://github.com/cloudflare/workers-py/blob/e1dd7f2a4918f300fbfcca123e2ef061af73f038/packages/runtime-sdk/tests/workerd-test/asgi-ws-disconnect/tests/test_ws_disconnect.py)

This makes a minimal FastAPI-on-Workers WSS proof technically credible. It does not prove that the complete DEZZTA backend can be ported unchanged. Firebase Admin, Redis TCP clients, local-file SQLite, native wheels, provider SDKs, and revocation semantics each require a compatibility review and isolated proof. No port or deployment is claimed in this batch.

### D. Named Tunnel and owner-host path

The current named-Tunnel Compose route requires an active DNS zone, a named Tunnel, and an owner-controlled Linux/Docker host. The current project constraint is one Android phone and no owner PC/server host. The runbook therefore remains blocked and must not be executed or used as a reason to purchase a domain.

### E. Provider and data source

The backend remains fail-closed with live and historical provider access disabled. The WebSocket transport can be implemented independently, but a live market-data feed cannot be claimed without a compatible, authorized, technically tested source. Synthetic fixtures do not count as a live feed.

## 4. Zero-cost and billing boundary — updated official Cloudflare limits

Current Cloudflare documentation distinguishes Workers Free from Workers Paid and makes clear that Durable Objects can incur compute and storage charges on a Paid plan.

Workers Free documentation lists:
- 100,000 Worker requests per day.
- 10 ms CPU per invocation.
- 128 MB memory.

Durable Objects Free documentation lists:
- 100,000 requests per day, including HTTP requests, RPC sessions, WebSocket messages and alarms.
- 13,000 GB-s of duration per day.
- 5 million SQL rows read per day.
- 100,000 SQL rows written per day.
- 5 GB total SQLite storage per account.

On the Free plan, exceeding a free-tier limit causes further operations of that type to be rejected until the applicable reset; it does not create unlimited free capacity. On a Paid plan, Durable Objects have billable overage dimensions. A WebSocket that is accepted but not eligible for hibernation can continue accruing duration usage; hibernation is therefore a design requirement for a long-lived low-traffic connection.

Official sources:
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Durable Objects spending limits](https://developers.cloudflare.com/durable-objects/platform/spend-management/)

**Account-level limitation:** the connected Cloudflare billing/subscription API scopes were previously denied. The account's current plan and account-wide billing state therefore remain unverified. The field `usage_model: "standard"` is not proof of a Free plan. Do not deploy Durable Objects or any billable resource until plan state and cost controls can be verified through an authorized account surface. No lifetime-zero-cost guarantee is technically possible; the enforceable target is no paid resource activation, no paid-plan selection, fail-closed quota behavior where available, and no deployment while account billing state is unknown.

## 5. Android and release workflow

The Android workflow is designed for a phone-only owner:
- Builds a debug APK on GitHub-hosted CI after frontend tests and build.
- Verifies package ID, APK signature, and SHA-256.
- Writes a provenance manifest tying the artifact to an exact source commit.
- Keeps preview publication opt-in and distinct from final release.
- Uses a 7-day artifact retention period.

Run #3127 passed the read-only Android host preflight and preview-publisher tests. The Android APK workflow itself was not manually dispatched in this batch, and no physical Android device test occurred. No final APK was created; the final APK remains reserved for Stage 6.

## 6. Parallel workstream status

| Workstream | Status | Evidence / boundary |
|---|---|---|
| 16-process metrics benchmark | 🟢 | 512/512 flushes; 899 series; SQLite integrity `ok`; full CI success |
| Frontend/backend WebSocket contracts | 🟢 | Existing tests and isolated FastAPI WSS POC pass; local contract only |
| Cloudflare ingress Worker | 🟢 | Local workerd route and WebSocket proxy contract pass; not deployed |
| Cloudflare Python ASGI WSS feasibility | 🟢 research | Official adapter source and upstream tests confirm ASGI WebSocket handling; app-specific POC still needed |
| Android phone-only CI path | 🟢 | Workflow and read-only host preflight pass; no physical device test |
| 16-process SQLite contention | 🟠 | All flushes complete, but 84 lock retries and p95 322.77 ms; process-staggered validation still open |
| Production WSS public origin | 🟠 | No verified public production hostname or public handshake |
| Live provider integration | 🟠 | Provider disabled; no real source execution |
| Production Redis/Firebase end-to-end | 🟠 | Test fixtures and local contracts only |
| Account-wide zero-billing proof | 🟠 | Billing scopes denied; account plan not proven |
| Stage 1 acceptance | 🟠 | Provisional 30/40 from prior checkpoint; not independently rescored here |
| Gate 10 | 🔒 | 0/10; not run; Stage 2–6 remain locked |

## 7. Next engineering order

1. Add a minimal FastAPI ASGI WebSocket proof under Cloudflare Python Workers and exercise a real local workerd WSS handshake, bidirectional frames, disconnect, and reconnect. Keep it isolated from production account resources.
2. Audit backend dependencies and Firebase token/revocation semantics for Pyodide/Workers compatibility. Do not weaken authentication to make a port pass.
3. Extend the 16-process metrics benchmark to include production-style per-process startup staggering, then decide whether the current SQLite best-effort collector needs tuning.
4. Continue public-origin and production Redis/Firebase proof only when a no-paid-resource architecture and account plan can be verified.
5. Reconcile Stage 1's 40 acceptance criteria against current evidence. Gate 10 stays closed until 40/40 is independently proven and the user explicitly authorizes Gate 10.

No Stage 2 work, indicator development, predictive scanner output, production deployment, or final APK release is authorized by this batch.
