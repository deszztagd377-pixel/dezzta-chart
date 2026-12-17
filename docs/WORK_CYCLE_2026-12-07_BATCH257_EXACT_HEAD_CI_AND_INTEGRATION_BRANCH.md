# Batch 257 — Exact-head CI acceptance and PR integration branch

**Date:** 7 December 2026  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Integration branch:** `work/batch257-pr18-pr20-exact-head-integration`  
**Integration branch parent:** PR #18 HEAD `ffcfd7fbc01fa2bff9a5f99232e957809d060f8f`

## 1. Verified outcomes

- **GREEN — PR #18 exact-head workflow:** commit `ffcfd7fbc01fa2bff9a5f99232e957809d060f8f`, workflow run `47826619223`, job `Test and Build`, terminal conclusion `success`.
- **GREEN — PR #20 exact-head workflow:** commit `7cd1a9fa2b7c256c5d0fc222145fad20f75899b8`, workflow run `47805576140`, job `Test and Build`, terminal conclusion `success`.
- **GREEN — all recorded steps in both jobs:** each step returned `completed/success`; job inspection was performed after the run lookup.
- **GREEN — integration branch created from the exact PR #18 HEAD:** branch creation returned `work/batch257-pr18-pr20-exact-head-integration`.
- **AMBER — source integration:** not yet performed. The two PRs remain open and unmerged; PR #20 remains draft and GitHub reports it non-mergeable.
- **NOT ACCEPTED — WebSocket Production:** no public origin, externally reachable WSS 101, genuine licensed provider frames, production owner/revocation proof, Android reconnect/soak evidence, or live quota acceptance is established by these CI runs.

## 2. What the CI jobs actually verified

### PR #18 exact-head run 47826619223

The inspected job steps include:
- pinned Gitleaks history scan;
- frontend dependency installation and audit;
- Cloudflare production ingress proxy contract;
- isolated synthetic Worker and pinned local workerd tests;
- Durable Object hibernation, alarms, and per-series isolation tests;
- frontend unit tests and production build;
- Android host preflight and immutable preview publisher contract;
- isolated FastAPI WebSocket proof;
- Redis TLS CA/hostname enforcement fixture;
- backend test suite and synthetic SQLite/ACK/metrics benchmarks;
- backend dependency audit, Docker image build and smoke test;
- Trivy HIGH/CRITICAL image scan;
- final enforcement of secret and dependency audit outcomes.

### PR #20 exact-head run 47805576140

The inspected job steps include the PR #18 coverage above plus:
- Gitleaks `generic-api-key` positive control;
- pinned Pywrangler toolchain installation and dependency resolution;
- isolated Cloudflare Python ASGI/WebSocket runtime verification under local workerd;
- local ASGI/WebSocket contract tests;
- backend tests, Redis TLS/ACL fixture, Docker smoke test, dependency audit, and image scan.

These are repository CI results. Synthetic fixtures and local workerd tests are not live exchange data or public production service tests.

## 3. Fresh live topology

| Item | PR #18 | PR #20 |
|---|---|---|
| State | OPEN, unmerged | OPEN, unmerged |
| Draft | No | Yes |
| Head branch | `work/batch134-websocket-evidence-reconciliation` | `work/batch182-websocket-server-master-switch` |
| Exact head | `ffcfd7fbc01fa2bff9a5f99232e957809d060f8f` | `7cd1a9fa2b7c256c5d0fc222145fad20f75899b8` |
| Mergeable | true | false |
| Workflow run inspected | `47826619223` | `47805576140` |

A fresh compare of PR #18 HEAD to PR #20 HEAD reports **diverged**, with PR #20 **232 commits ahead and 32 commits behind**, merge base `a4f108a192ed01784fb6716c66f8889639ce70ba`. The changed-file comparison contains extensive shared runtime surfaces. Do not merge or rebase blindly.

## 4. Correction to the previous Batch 252 policy note

Batch 252 recorded older head SHAs (`16c4181…` and `b4a1f75…`) and stated that PR #20 expected `workers_dev=true`. That statement is stale relative to the currently inspected PR #20 branch.

Fresh source inspection at the current PR branches found:
- PR #18 `cloudflare/production-ingress/wrangler.jsonc`: `workers_dev=false`;
- PR #20 `cloudflare/production-ingress/wrangler.jsonc`: `workers_dev=false`;
- PR #20 `worker.node-test.mjs` contains the corresponding `workers_dev, false` assertion.

Therefore the prior claim of a current PR #18/PR #20 Wrangler boolean conflict is **not supported by the current branch files**. This does not prove the entire ingress configuration is equivalent; all related Worker, test, route, origin and auth behavior still requires an exact diff review.

## 5. Integration execution decision

The dedicated integration branch is anchored to the verified PR #18 HEAD. PR #18 and PR #20 are intentionally unchanged.

Next code work must selectively port the WebSocket Server Master feature and lifecycle behavior from PR #20, preserving PR #18's newer lease/receipt/readiness work. Before changing shared runtime files:
1. compare the exact current source files and tests, not historical checkpoint descriptions;
2. map the full PR #20 feature dependency set, including Redis control state, backend routes/lifespan, frontend service/component, and lifecycle tests;
3. preserve strict boolean validation, owner-only authorization, shared-state production requirement, OFF-at-start behavior, stop retry, fail-closed behavior, socket draining, and race handling;
4. add combined integration tests for the merged code path;
5. run the established exact-head CI once the integrated code is ready and inspect job steps/logs.

No blind merge, rebase, force-push, PR merge, deployment, Cloudflare account mutation, usage-model change, Workers Paid activation, Vercel deployment, provider activation, or APK build was performed in this batch.

## 6. Zero-cost and production gates

- Keep WebSocket Server Master OFF until Stage 6 release authorization.
- Keep the seconds timeframe switch separate and OFF by default.
- No live Worker deployment or paid product activation is part of this integration branch.
- A successful CI run does not certify account-wide Free entitlement, invoice state, current usage, or permanent zero cost.
- Do not activate any market-data provider until a genuinely free source with compatible rights, pair coverage, rate limits, and operational semantics is proven.
- Scanner Pair remains deferred until WebSocket Production is accepted at 100%; it must be implemented inside DEZZTA CHART, all-pair, educational, and zero-cost.

## 7. Stage status

| Workstream | Status | Evidence |
|---|---|---|
| PR #18 exact-head CI | GREEN | Run 47826619223; all job steps successful |
| PR #20 exact-head CI | GREEN | Run 47805576140; all job steps successful |
| Integration branch anchor | GREEN | Branch created from exact PR #18 HEAD |
| PR #18/#20 integration | AMBER | Branch topology diverged; source port not yet done |
| WebSocket Server Master lifecycle source/tests | GREEN within PR #20 CI scope | PR #20 exact-head backend tests and local source tests |
| Combined PR #18 + PR #20 lifecycle | NOT ACCEPTED | Integration tests do not exist/run on combined branch yet |
| Cloudflare public WSS origin | NOT ACCEPTED | Live origin/route not proven |
| Genuine production provider frames | NOT ACCEPTED | No licensed zero-cost provider accepted |
| Production owner/revocation and multi-instance convergence | NOT ACCEPTED | Live production evidence absent |
| Account-wide zero-cost certification | UNVERIFIED | Billing/usage access not fully reconciled |
| Stage 1 | 30/40 provisional; no points awarded by Batch 257 | Stage acceptance ledger unchanged |
| Gate 10 | 0/10; locked | Requires WebSocket Production acceptance |
| Stages 2–6 / APK | LOCKED | Stage 1 gate not passed |
| Scanner Pair | DEFERRED | Must wait for WebSocket Production 100% |

## 8. Deadline

From 7 December to 24 December 2026, **17 calendar days** remain by date difference. This checkpoint records verified progress but does not claim the target is guaranteed. Production, security, licensing, and zero-cost acceptance cannot be waived to satisfy the date.
