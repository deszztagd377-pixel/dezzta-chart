# Batch 211 — Exact-head ingress regression, Scanner Pair math, and zero-cost reconciliation

Date: 4 December 2026  
Target deadline: 24 December 2026 (**20 calendar days remain by date difference**)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR: [#19](https://github.com/deszztagd377-pixel/dezzta-chart/pull/19) — keep OPEN / DRAFT / UNMERGED.

## Executive result

- **Repository CI on code/test SHA `9735c7333452660bb6605593d84185d3c1b10a97`: GREEN.** Automated Tests run [#3137](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47236720689), run ID `47236720689`, terminal conclusion `success`.
- The production-ingress Node test command reported **18/18 passed**; Wrangler manifest tests **3/3 passed**; Cloudflare runtime Vitest **36 test files passed**; frontend test suite **36 files passed**; backend **1,555 passed, 1 skipped, 6 warnings**.
- The numeric private/loopback-origin regression test appeared twice under the same title. A cleanup-only commit `a3341b6bd0dc1a812e17c13902f3e4674e577f77` removed the duplicate; the exact branch file now contains the regression once. No runtime source was changed by that cleanup. At the time of this report, GitHub Actions exposes **no run** for `a3341b6...`; therefore run #3137 is attributed to `9735c733...`, not to the cleanup commit.
- **Production WSS is not accepted as live/100%.** The repository contains a real proxy Worker implementation and real upstream handshake forwarding code, but no verified owner-controlled public origin, no public application WSS endpoint, no deployed application ingress, and no live provider/Firebase/owner-Redis E2E evidence.
- **Stage 1 remains 30/40 provisional; Gate 10 remains 0/10 locked.** No score increase is claimed. Stages 2–6 remain gated. Final APK remains Stage 6 only.

## Workstreams reviewed

### 1. Cloudflare ingress and origin validation

Files reviewed:
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/production-ingress/wrangler.jsonc`

Validated in run #3137:
- `node --check cloudflare/production-ingress/worker.mjs`
- `node --test cloudflare/production-ingress/worker.node-test.mjs` — **18/18 passed**.
- `node --test cloudflare/production-ingress/wrangler.node-test.mjs` — **3/3 passed**.
- Origin test covers browser-WHATWG-normalized numeric IPv4 forms (decimal, hexadecimal, octal), loopback/private IPv4, IPv6 loopback, IPv6 unique-local and link-local forms. The exact-head file was read back at SHA `9735c733...`; after cleanup it contains the regression exactly once.
- Other ingress checks cover route/method allowlists, actual WebSocket upgrade requirement, query allowlists, credential query rejection, body limits, header filtering, exact Origin forwarding, authenticated WebSocket handshake forwarding, redirects rejected, bounded origin-unavailable response, URL/query bounds, and ingress-loop rejection.

Interpretation: strong repository-level proxy contract coverage. It is not a live public-origin or external network test.

### 2. WebSocket runtime and protocol proof

Validated in run #3137:
- Isolated synthetic Worker Node tests.
- Pinned local workerd/Miniflare test file: **1 test file passed**.
- Cloudflare Vitest runtime suite: **36 test files passed**, including local Worker/DO runtime fixtures.
- The proxy Worker preserves the upstream 101 handshake response and forwards the authenticated upgrade to the configured origin in tests.

Boundary:
- Synthetic Worker and DO fixtures are local CI runtime proof, not a deployed market-data service.
- No public WSS endpoint was contacted; no live provider stream was accepted.
- No owner-host WebSocket soak, reconnect under real network handover, real Firebase revocation/entitlement, or production Redis lease/replay acceptance was established.

### 3. Backend authentication, Redis and persistence

Run #3137 backend suite: **1,555 passed, 1 skipped, 6 warnings** in 81.11 seconds. The dedicated Redis TLS CA/hostname fixture is a separate CI step; the aggregate skip is not evidence of a live owner Redis deployment.

This is repository and ephemeral-container evidence. Owner-managed Redis TLS/ACL, AOF/persistence, failover, backup/restore and recovery remain owner-environment acceptance items.

### 4. Frontend, Android and client lifecycle

Run #3137:
- Frontend: **36 test files passed**.
- Frontend source/bundle credential scans passed (92 source files and 5 bundle files reported in logs).
- Android host preflight and release-publisher tooling are part of the CI workflow.

Boundary:
- No physical Android handset lifecycle/network-handover acceptance occurred.
- No final APK was produced or released. This is correct: final APK belongs to Stage 6.
- The project owner uses one Android phone; repository CI does not replace physical-device acceptance.

### 5. Scanner Pair math foundation

Files reviewed:
- `src/services/scannerPairMath.test.ts`
- The current test additions cover arithmetic overflow exclusion and valid negative relative returns as descriptive observations.

Run #3137 frontend suite passed on `9735c733...`, including the Scanner Pair test file. No indicator was developed, no live scanner feed was added, no liquidity/order-book inference was implemented, and no prediction or directional trading recommendation is part of this foundation. Scanner Pair remains descriptive-only and must not imply that visible order concentration predicts future price movement.

### 6. Zero-cost, supply-chain and deployment controls

Run #3137 evidence:
- Zero-deployment policy check passed.
- Cloudflare ingress exposure policy check passed.
- Frontend dependency audit reported **0 vulnerabilities** for the audited dependency snapshot.
- Backend dependency audit reported **No known vulnerabilities found** for its audited snapshot.
- Fresh Trivy artifact was retained: artifact ID `15790090687`, SHA-256 `f337be705897ff6e9ec046694643810cdcf5dd2a5c2e66816eafda0e4b20ec0a`. CI log reports zero HIGH/CRITICAL OS/library findings for the configured scan scope; this is not an all-severity or all-environment security guarantee.
- Synthetic artifacts:
  - WebSocket ACK benchmark: `15789202507`, SHA-256 `16be725d01ca83f52520f48ff0bcb3437cab47aa0da7c1fa95f8d13e9683db1f`.
  - SQLite outbox benchmark: `15789975465`, SHA-256 `3a301255aee208b63f4d2d83a61801dee7f34a5c0919cb8a88404eeaf799af2e`.
  - Metrics collector benchmark: `15788279031`, SHA-256 `4c0185db28ca123278e2133cdae51df4136f237a35781db4c6a2e56622c53d4d`.

No production deployment, Cloudflare resource creation, billing/plan/usage-model mutation, DNS/Tunnel mutation, paid provider, Vercel deployment, or secret rotation was performed in this batch.

**Important account-cost boundary:** repository policy and CI do not prove the user's Cloudflare account is globally zero-cost. Prior read-only evidence conflicts: dashboard showed Workers Free while Worker metadata reported `standard`; Billing Read was unavailable (403). Treat account-wide zero-cost as **UNVERIFIED**. Do not deploy or change usage model until that discrepancy can be proven resolved without charge.

## Status matrix

| Area | Status | Evidence / remaining acceptance |
|---|---|---|
| Exact-head Automated Tests on `9735c733...` | 🟢 GREEN | Run #3137 terminal SUCCESS |
| Production ingress contract tests | 🟢 GREEN | 18/18 Node tests |
| Wrangler ingress manifest tests | 🟢 GREEN | 3/3 tests |
| Local workerd / Cloudflare runtime tests | 🟢 GREEN | 1 runtime file + 36 Cloudflare Vitest files |
| Frontend tests/build and credential scans | 🟢 GREEN | 36 test files; scans passed |
| Backend suite | 🟢 GREEN | 1,555 passed; 1 skipped; 6 warnings |
| Duplicate test cleanup commit `a3341b6...` | 🟡 NEAR-GREEN | File read-back confirms one copy; no Actions run exposed yet |
| Proxy Worker source contract | 🟢 GREEN | Test-level handshake/header/origin behavior |
| Public owner-controlled WSS | 🟡 OPEN | No verified public origin/deployed application ingress |
| Live market-data provider | 🟡 OPEN | No approved permanent zero-cost feed/credential/session |
| Firebase real identity/revocation/entitlement E2E | 🟡 OPEN | Owner project/device E2E not present |
| Owner Redis TLS/ACL/persistence/failover | 🟡 OPEN | CI fixture is not owner-host acceptance |
| Android physical lifecycle/network handover | 🟡 OPEN | No handset acceptance run |
| Account-wide zero-cost certification | 🟡 OPEN | Billing API 403; usage-model evidence conflict |
| Stage 1 | 🟡 30/40 provisional | Criteria 8, 20, 25, 30, 31, 34, 35, 36, 38, 39 remain open |
| Gate 10 | 🔒 0/10 | Locked; do not run before Stage 1 40/40 |
| Stages 2–6 | 🔒 LOCKED | Await Gate 10 and explicit owner authorization |
| Final APK | 🔒 Stage 6 only | Not built/released in this batch |

## Schedule and decision

From 4 December to 24 December 2026 is **20 calendar days**. The target remains the user's requested date, but it cannot be responsibly guaranteed while ten Stage 1 owner-environment criteria remain open and the public WSS origin/account billing state are not verified.

Next engineering order:
1. Keep current proxy Worker and WebSocket protocol source unchanged unless a specific test-backed defect is identified.
2. Obtain a CI run on cleanup commit `a3341b6...` if GitHub creates one naturally; do not manually dispatch or create extra deployment/preview usage just to manufacture a green badge.
3. Continue source-only work on owner-independent Stage 1 evidence: auth/series binding, reconnect/resume semantics, bounded queues, quota guards, secret exposure, and operational runbooks.
4. Do not deploy Cloudflare/Vercel or activate a provider until cost, billing, origin ownership, provider rights, and quotas are independently verified.
5. Stage 1 must reach 40/40 before Gate 10; Gate 10 must pass before Stage 2; APK remains Stage 6.

## Evidence links

- Exact-head run #3137: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47236720689
- PR #19: https://github.com/deszztagd377-pixel/dezzta-chart/pull/19
- Code/test commit: https://github.com/deszztagd377-pixel/dezzta-chart/commit/9735c7333452660bb6605593d84185d3c1b10a97
- Duplicate-cleanup commit: https://github.com/deszztagd377-pixel/dezzta-chart/commit/a3341b6bd0dc1a812e17c13902f3e4674e577f77
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Cloudflare WebSockets: https://developers.cloudflare.com/network/websockets/
