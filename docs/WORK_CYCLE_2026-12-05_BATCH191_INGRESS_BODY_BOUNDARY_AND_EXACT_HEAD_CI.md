# Batch 191 — Cloudflare Ingress Body-Boundary Closure and Exact-Head CI

Date: 5 December 2026  
PR #20: OPEN / DRAFT / NOT MERGED  
Branch: `work/batch182-websocket-server-master-switch`  
Exact tested source SHA: `d1f7a947f7fffe4997e419cf92473654041b94ad`  
CI: [47536022545](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47536022545)  
Prior superseded run: [47535896301](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47535896301)  
Deadline: 24 December 2026 — 19 calendar days remain from this checkpoint.

## 1. Work completed in this batch

Cloudflare production-ingress now enforces a hard 16 KiB maximum request-body size for POST control endpoints before forwarding to the configured origin.

Implementation:
- `MAX_CONTROL_BODY_BYTES = 16 * 1024`.
- Rejects malformed `Content-Length` syntax with HTTP 400.
- Rejects declared bodies above 16 KiB with HTTP 413.
- Reads streaming bodies incrementally and stops once the observed body exceeds 16 KiB. This also covers requests without a declared `Content-Length`.
- Cancels the over-limit reader and does not forward the oversized body to the origin.
- Returns HTTP 400 if the body stream cannot be read.
- Exactly 16 KiB remains accepted.

Source files:
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.miniflare-test.mjs`

Commits:
- `460e354c52016e946caaee1b174420cc4ac5734f` — bounded control request bodies.
- `f26913249a872180366f3a9e0a54f39d809974d3` — boundary test.
- `d1f7a947f7fffe4997e419cf92473654041b94ad` — chunked/no-Content-Length test.

## 2. Exact-head test evidence

The latest workflow completed with conclusion **success** on the exact source SHA `d1f7a947f7fffe4997e419cf92473654041b94ad`. The single Test and Build job completed, including cleanup.

Specific ingress body-boundary assertions in the tested source:
1. Exactly 16 KiB POST body returns 200 and reaches the origin.
2. 16 KiB + 1 byte with ordinary request body returns 413.
3. Chunked ReadableStream body with no Content-Length and size 16 KiB + 1 returns 413.
4. The origin's recorded forwarded-body lengths remain exactly `[16384]`; neither oversized body reaches the origin.

Other CI evidence from this exact run:
- Backend: **1,593 passed, 1 skipped, 6 warnings** in 62.47 seconds.
- The one broad-suite skip is the Redis TLS integration test because that broad process does not inherit the dedicated fixture. The dedicated isolated Redis TLS fixture step is separately run in the workflow.
- Frontend: **36 test files passed**.
- Gitleaks: **3,716 commits scanned; no leaks found**.
- Backend dependency audit: “No known vulnerabilities found.”
- Frontend source/bundle secret scans passed (94 source files and 5 bundle files).
- Cloudflare ingress proxy contract, isolated synthetic Worker proof, pinned local `workerd` proof, and Tunnel Compose validation completed successfully.
- Container smoke checks completed for health, persisted Redis ACL/AOF behavior, fail-closed API outage response, backend reconnection, non-root identity, volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection.
- Trivy was configured for `HIGH,CRITICAL` only. This is not a claim that LOW/MEDIUM findings are absent.

The prior run `47535896301` on `460e354c...` also completed successfully, but it is superseded. The authoritative run for the chunked-body test is `47536022545` on `d1f7a947...`.

## 3. What this closes — and what it does not

**Closed at source/CI level**
- Bounded request-body memory exposure for the ingress POST control paths, including unknown-length streaming input.
- Exact boundary behavior is covered by local Miniflare/workerd integration tests.
- The latest source head is CI-green.

**Still not production evidence**
- The Worker is not deployed.
- No public production hostname, public TLS endpoint, configured reachable origin, named Tunnel, or external HTTP 101 handshake exists in the evidence set.
- No real provider session, provider licensing/redistribution approval, or production feed soak has been proven.
- Synthetic service-bound origin tests do not represent a public origin or a live market provider.
- This batch does not prove account-wide billing status or permanent zero-cost operation.

## 4. Red-team review and remaining hard boundary

A body cap prevents unbounded control-request buffering at this ingress boundary; it does not replace authentication, per-identity rate limits, ticket replay protection, origin availability, or provider-side subscription budgets.

The existing proxy remains fail-closed when `PRODUCTION_ORIGIN_URL` is absent or invalid. Do not remove that guard or point it at a synthetic endpoint to manufacture production readiness.

The no-domain/no-PC/no-laptop constraint remains decisive for the previously documented Worker → Tunnel → FastAPI topology. The Cloudflare-native Worker + SQLite Durable Object route remains an isolated feasibility candidate only; it must prove authentication/entitlement parity and free-tier headroom before it can be considered. No Cloudflare resource creation, deployment, billing modification, Workers Paid activation, Vercel deployment, or provider activation was performed.

## 5. Updated status board

| Workstream | Status | Evidence / boundary |
|---|---|---|
| Ingress POST body cap (16 KiB) | 🟢 | Source change + exact 16 KiB boundary test |
| Unknown-length/chunked body cap | 🟢 | Exact-head Miniflare test returns 413; origin receives no oversized body |
| Exact-head CI for `d1f7a947...` | 🟢 | Run 47536022545 completed successfully |
| Backend regression suite | 🟢 | 1,593 passed; 1 disclosed skip; 6 warnings |
| Frontend test files | 🟢 | 36 test files passed |
| Secret/dependency checks | 🟢 | Gitleaks 3,716 commits; no leaks; backend audit clean |
| Public production WSS | 🟡🟢 | Still lacks deployed endpoint, public TLS/101, and reachable origin |
| Real zero-cost provider | 🟡 | No real accepted provider session or verified permanent-free redistribution source |
| Free-tier capacity proof | 🟡🟢 | Quota math documented; live workload/headroom not measured |
| Stage 1 | 🟡🟢 | Active; do not mark complete from CI alone |
| Gate 10 | ⏸️ | Locked until WebSocket Production is 100% evidenced |
| Stage 2–6 | ⏸️ | Not started |
| Scanner Pair | ⏸️ | Deferred until WebSocket Production is accepted; educational and ALL PAIR scope preserved |
| Final APK | ⏸️ | Stage 6 only |

## 6. Next execution sequence

1. Audit the current Cloudflare-native Worker/SQLite DO proof surface against the FastAPI ticket, Firebase identity, entitlement, owner-control, replay, and rate-limit contracts. Definition of done: a written parity matrix tied to executable tests; no production deploy.
2. Measure the actual worst-case DO message/duration budget using conservative feed-rate scenarios, including outbound provider connection time. Definition of done: a workload table with safety margin and an enforced fail-closed ceiling.
3. Prove the Seconds Timeframe switch is independent from Server Master and defaults OFF. Definition of done: tests demonstrate Server Master OFF, Seconds OFF, and their independent transitions without accidental provider activation.
4. Identify a lawful, permanently no-cost market-data source that permits the intended display/redistribution. Definition of done: official source terms, actual unauthenticated/free session test, reconnect and rate measurements. If none qualifies, keep live provider activation disabled; do not silently substitute a paid source.
5. Only after those proofs, reassess the no-origin architecture. Public WSS acceptance still requires a genuine public TLS handshake and real origin/provider evidence.
6. Only after WebSocket Production is fully evidenced may Gate 10 validation begin. Scanner implementation remains out of scope until that point.

## 7. Cost and deadline guardrails

No paid plan, trial that converts to paid, paid provider, domain purchase, Vercel deployment, Cloudflare resource creation, or billing change was made in this batch. The CI ran in the existing GitHub workflow; this is not evidence that all future usage is cost-free.

From 5 December to 24 December 2026: **19 calendar days**. The deadline is a target, not permission to bypass a production proof gate. If the public origin/provider prerequisite cannot be met with the already available no-cost resources, report that blocker explicitly rather than claim a false 100%.

## 8. Final decision

The ingress body-boundary issue is closed at source and exact-head CI level. The next highest-value work is authentication/entitlement parity and quota-safe feasibility for the no-origin Cloudflare-native path, while preserving the FastAPI implementation as the reference. WebSocket Production remains below 100%; Gate 10 stays locked.
