# Batch 208 — exact-head CI, 16-process metrics contention, WSS boundary, and zero-cost audit

**Date:** 4 December 2026  
**Branch:** `work/batch144-fresh-trivy-container-gate`  
**PR:** #19 — open, draft, unmerged  
**Exact verified head:** `6cd492fd18fdd812573e503df67deba81bff80eb`  
**Exact-head CI:** [Run #47230979839](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47230979839) — terminal SUCCESS, 48/48 steps successful  
**Previous exact-head CI:** [Run #47230975718](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47230975718) — terminal SUCCESS, 48/48 steps successful on the benchmark implementation commit  
**Deadline:** 24 December 2026 — 20 calendar days remaining as of this review.

## 1. Executive result

Batch 208 extends the metrics benchmark to test the production first-flush staggering policy across independent operating-system processes, not only threads. The exact PR head passed all 48 workflow steps. The backend suite reported 1,555 passed, 1 skipped, and 6 warnings; the skipped Redis TLS integration case was executed separately against the isolated TLS fixture and passed (1 passed in 0.09s).

The exact-head container report contains zero HIGH/CRITICAL findings in the scanned Alpine OS-package and Python-package result groups. The frontend and backend npm audit steps reported zero vulnerabilities. These results are bounded to the scanned artifacts and package scopes; they do not prove that every vulnerability class or every future runtime is free of risk.

This batch does **not** establish public production WSS, a real market-data provider, an owner-host Redis/Firebase end-to-end session, account-wide zero-billing proof, physical Android-device acceptance, or Stage 1 completion.

## 2. Exact-head source and CI evidence

- Exact PR head: `6cd492fd18fdd812573e503df67deba81bff80eb`
- PR #19 remains OPEN / DRAFT / UNMERGED.
- Base branch head at review: `8ed2ad904e9f09530cb885ab2951e9722acd84e9`.
- CI Run #47230979839: **48/48 steps successful**, no non-success step.
- Backend suite: **1,555 passed, 1 skipped, 6 warnings in 88.77 seconds**.
- Dedicated Redis TLS CA/hostname/ACL integration fixture: **1 passed in 0.09 seconds**.
- Fresh Trivy report: zero HIGH/CRITICAL findings in the Alpine OS and Python package result groups.
- npm audit: zero vulnerabilities in the frontend audit and temporary test-dependency audit steps.

### What the CI steps actually prove

| Lane | CI operation | Evidence boundary |
|---|---|---|
| Source integrity | Pinned Gitleaks scan over reachable refs and commit history | Scanned repository history; not a guarantee against future secret exposure |
| Deployment governance | Work-branch zero-deployment guard | Confirms this CI path did not deploy the work branch |
| Cloudflare ingress policy | Static zero-cost/exposure guard | Configuration contract only; no Cloudflare resource was deployed |
| Cloudflare Worker | Route, method, query, body-size, header filtering, redirect and fail-closed tests | Local Worker contract |
| Cloudflare runtime | Pinned workerd/Miniflare handshake and bidirectional WebSocket frame tests | Real local runtime transport with a synthetic origin fixture |
| Durable Objects | Hibernation, alarm, persistence, per-series isolation and lifecycle tests | Local synthetic DO runtime; not connected to live provider or app identity |
| Frontend | Unit tests, production build and bundle secret scans | Build and static bundle checks |
| Android | Read-only host preflight and preview-publisher contract tests | No APK dispatch and no physical phone acceptance |
| FastAPI WSS | Isolated FastAPI WebSocket POC | Isolated backend protocol test |
| Redis security | Ephemeral Redis TLS+ACL fixture, CA and hostname enforcement, restart persistence | CI fixture only; not owner-host Redis |
| Backend | Full backend test suite | Repository test coverage, not external production acceptance |
| Durable delivery | Synthetic ACK benchmark and receipt/fence checks | Synthetic test data; not production Redis or live feed |
| Persistence | SQLite outbox benchmark | Local synthetic persistence/replay baseline |
| Metrics | Full-cardinality metrics benchmark with thread and OS-process concurrency | CI runner measurements; not a production capacity SLA |
| Container | Backend image build, shared-guard/persistent-volume smoke and fresh Trivy scan | Built CI image and tested ephemeral container environment |
| Dependency policy | Frontend/backend audit and fail-closed report enforcement | Audited dependency snapshot, not future dependency updates |

## 3. Metrics collector — process-staggered benchmark

The benchmark now covers 899 logical metric series and 32 flushes per worker. It runs three thread cases (1, 4, 16 workers), a 16-process simultaneous-start case, a 16-process production-phase-staggered case, and the existing 16-thread staggered case.

The production app's first metrics flush is phase-shifted by the first eight hexadecimal characters of its worker UUID modulo 15 seconds. Subsequent flushes use a 15-second interval. The new process benchmark mirrors that policy with scaled wall-clock sleeps while preserving the logical 15-second timestamps.

### Exact-head artifact — Run #47230979839

| 16 OS-process scenario | Flushes | Lock retries | Flush p95 | Flush p99 | SQLite integrity |
|---|---:|---:|---:|---:|---|
| Simultaneous start | 512 | 98 | 397.55 ms | 767.89 ms | `ok` |
| Production-style stagger | 512 | 3 | 113.19 ms | 260.96 ms | `ok` |

Compared with simultaneous start, the staggered process case reduced lock retries by **96.9%** (98 to 3) and p95 flush latency by **71.5%** (397.55 ms to 113.19 ms) in this CI run. The p99 remains materially higher than p95, indicating scheduling/contention outliers. Do not convert these runner-specific measurements into a production SLA.

The two exact CI runs also show runner variability. In Run #47230975718, the staggered process case measured 7 retries, p95 32.21 ms and p99 268.62 ms. Therefore the robust conclusion is that phase staggering materially reduces simultaneous writer contention; the precise latency is environment-dependent.

No production metrics collector logic was changed in this batch. The existing best-effort collector remains bounded, same-host SQLite telemetry. Metrics collection must not block chart or market-data request paths.

## 4. WebSocket — what is real and what is not

### A. Real protocol transport in local runtime

The Cloudflare ingress Worker forwards the allowed `/ws/market-data` route to a configured HTTPS origin, requires a WebSocket upgrade, restricts query parameters, strips untrusted proxy headers, rejects redirects, and fails closed when the origin is unavailable.

The local workerd test performs an actual WebSocket handshake and exchanges bidirectional frames through a service-bound origin fixture. This is a real WebSocket protocol/runtime test; the origin service is still a synthetic fixture. It is not a public production handshake.

### B. FastAPI application lifecycle

The FastAPI WebSocket endpoint has origin enforcement, short-lived ticket authentication, canonical series identity checks, Firebase-derived principal/entitlement enforcement, replay cursor handling, queue-overflow reconnect/resnapshot behavior, periodic authorization checks, shared connection lease renewal, and cleanup of stream/lease state.

CI validates isolated protocol and contract behavior. It does not prove an authenticated Android client session against the owner's Firebase project and production infrastructure.

### C. Durable Objects proof

The repository's `cloudflare/proof` Worker/DO implementation is explicitly synthetic-only. It tests hashed single-use tickets, durable cursors/receipts, replay, hibernation and per-series isolation. It is not wired to FastAPI, Firebase, a live provider, or the application UI.

### D. Production origin is still absent

The production ingress Worker configuration has `workers_dev=true`, `preview_urls=false`, and no production origin binding in the checked-in Wrangler file. `workers_dev=true` permits a hostname; it is not deployment evidence. No Worker deployment, DNS zone, named Tunnel, or public origin handshake was performed in this batch.

The named-Tunnel Compose path requires an owner-controlled Linux/Docker host and owner-controlled DNS zone. The current owner constraint is Android phone only, with no PC/server host and no active domain/zone verified for this project. Do not execute that runbook or purchase a domain to force a green status.

### E. Provider and live feed

Live and historical provider feature flags remain disabled. The transport can be developed independently, but no real live market-data source has been authenticated and exercised. Synthetic fixtures must remain visibly marked synthetic and must never be presented as real-time market data.

**WSS status:** local transport/protocol contracts are green; public production WSS is not accepted. Do not call the full WebSocket production path 100% complete yet.

## 5. Zero-cost and billing guard

Official Cloudflare documentation reviewed for this batch:

- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) — Workers Free lists 100,000 requests/day, 10 ms CPU per invocation and 128 MB memory.
- [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/) — SQLite-backed Durable Objects have Free-plan account/storage limits; Workers limits also apply.
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) — Durable Objects are available on Free and Paid plans; usage above Free limits is rejected on Free, while Paid plans have billable compute/storage dimensions.
- [WebSocket Hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) — hibernation can reduce duration charges for eligible server-side WebSocket connections; outgoing WebSockets do not hibernate.

A Free quota is finite capacity, not unlimited hosting. Exceeding a Free quota may reject operations; a Paid plan can create billable usage. Hibernation is a cost-control requirement for eligible long-lived DO server sockets, not a blanket guarantee of zero cost.

**Account-level proof remains unavailable:** prior Cloudflare billing/subscription API scopes were denied. The account's actual plan and account-wide billing state are not proven by the repository or by `usage_model: "standard"`. No paid plan, resource, deployment, DNS zone, Tunnel, secret, or billing setting was activated or changed in this batch. Do not deploy a DO/Worker resource while the account plan/billing state remains unknown. Lifetime zero-cost cannot be guaranteed against provider policy changes; the enforceable rule is no paid-plan selection and no billable resource activation.

## 6. Android phone-only delivery path

The manual Android workflow:
- runs frontend tests and builds the web bundle on GitHub-hosted CI;
- generates a temporary Capacitor Android wrapper;
- assembles a debug APK;
- verifies package identity, APK signature and SHA-256;
- writes exact-source provenance;
- uploads a short-lived artifact (7-day retention);
- makes preview release publication opt-in.

The workflow was inspected but not manually dispatched in this batch. No APK was generated here, no physical Android installation was performed, and no final APK was created. Final APK remains reserved for Stage 6.

## 7. Scanner Pair boundary

The existing Scanner Pair foundation remains descriptive math only. It does not connect to a live feed or order book and does not forecast that a pair will rise or fall. If developed later, any order-book display must state that it is a timestamped visible snapshot, not proof of future price direction; liquidity, spread, depth and volume should be displayed as measurements with source and freshness metadata. No indicator development was performed in this batch.

## 8. Stage accounting and status

| Area | Status | Current evidence |
|---|---|---|
| Exact-head CI | 🟢 | Run #47230979839, 48/48 successful |
| Backend tests | 🟢 | 1,555 passed; dedicated Redis TLS fixture passed separately |
| Frontend build and tests | 🟢 | Tests/build and bundle scans successful |
| Cloudflare Worker local ingress | 🟢 | Local workerd WebSocket handshake and frame exchange passed |
| Synthetic Durable Object lifecycle | 🟢 | Local hibernation/alarms/isolation tests passed |
| Metrics process staggering | 🟢 | 512/512 flushes; SQLite integrity `ok`; lower contention in staggered run |
| Trivy scanned OS/Python package groups | 🟢 | 0 HIGH/CRITICAL findings in exact-head report |
| Public production WSS | 🟠 | No deployed origin/public handshake |
| Real provider ingestion | 🟠 | Live/historical flags disabled; no real provider session |
| Owner Firebase + production Redis E2E | 🟠 | CI fixtures only; no owner environment proof |
| Account-wide billing proof | 🟠 | Billing scopes denied; actual account plan unverified |
| Physical Android acceptance | 🟠 | No device run; Android workflow not dispatched |
| Stage 1 | 🟠 | 30/40 provisional from prior acceptance record; not independently rescored in this batch |
| Gate 10 | 🔒 | 0/10 formally closed; not run |
| Stage 2–6 | 🔒 | Not authorized; final APK reserved for Stage 6 |

No Stage 1 criterion is added solely because a CI run or documentation batch succeeded. The ten external acceptance criteria remain 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39. Gate 10 stays closed until Stage 1 reaches 40/40 and the owner explicitly authorizes validation.

## 9. Next engineering order

1. Keep the process-staggered benchmark as a regression guard; do not tune production telemetry based on one runner's p95.
2. Continue WSS production feasibility work without deploying: map the FastAPI ticket/identity/entitlement requirements to a Cloudflare-compatible runtime and prove compatibility one dependency at a time.
3. Keep the production ingress origin fail-closed until a valid owner-controlled origin and billing plan can be verified.
4. Continue static security, dependency, Android packaging and recovery-path audits in parallel.
5. Keep Scanner Pair limited to descriptive foundations; do not add indicators or predictive rise/fall claims in Stage 1.

No deployment, merge, paid resource, Vercel deployment, domain purchase, indicator implementation, or final APK was performed. No autonomous background work or 10-minute schedule is enabled.
