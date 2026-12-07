# Batch 239 — Exact Parent-SHA Reconciliation, Ingress Exposure Decision, and Rebase Readiness

Date: 7 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
PR #18: OPEN / unmerged  
PR #20: OPEN / DRAFT / unmerged  
Scope: correct the stale PR base-SHA record, reconcile the exact commit graph, inspect the six base-side files, resolve the workers.dev policy decision, quantify free-tier exposure, and define a safe integration procedure.

No merge, rebase, force-push, deployment, Cloudflare write, billing mutation, provider activation, Vercel deployment, Scanner Pair implementation, or APK release was performed.

## 1. Executive decision

The Batch 238 description of PR #18 as PR #20's dependency was directionally correct, but its exact base-SHA statement was inaccurate. PR #20 was opened against base SHA `a4f108a192ed01784fb6716c66f8889639ce70ba`; the base branch later advanced to PR #18 head `7a9dd5bf341f910677b38eaafcc76a53c2faf3c8`. Those 18 intervening commits are the source of the current 18-commit behind count.

Fresh metadata at this audit:
- PR #18: OPEN, unmerged, mergeable=true; head `7a9dd5bf341f910677b38eaafcc76a53c2faf3c8`; base `work/batch133-b-e-acceptance-separation`.
- PR #20: OPEN, DRAFT, unmerged, mergeable=false; head `176daa44d86fd2c4c8d21741fa90618a0d56a2ad`; base `work/batch134-websocket-evidence-reconciliation`; recorded base SHA `a4f108a192ed01784fb6716c66f8889639ce70ba`.
- Comparing old PR #20 base SHA to current PR #18 head: exactly 18 commits ahead, 0 behind; six changed files.
- Comparing old PR #20 base SHA to PR #20 head: 212 commits ahead, 0 behind.
- Comparing current base branch to PR #20 head: diverged, 212 ahead / 18 behind.

The current PR #20 branch therefore contains the old base plus its own 212 commits; it does not contain the 18 later parent commits. This is a parent-line rebase/reconstruction requirement, not a reason to merge PR #20 immediately.

## 2. Lane 01 — Exact scope and dependency graph

The six files changed by the 18 parent-side commits are:
1. `.gitleaks.toml`
2. `backend/app/main.py`
3. `backend/tests/test_api.py`
4. `cloudflare/production-ingress/worker.node-test.mjs`
5. `cloudflare/production-ingress/wrangler.jsonc`
6. `cloudflare/production-ingress/wrangler.node-test.mjs`

Four files overlap with PR #20's changed-file set:
- `backend/app/main.py`
- `backend/tests/test_api.py`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/production-ingress/wrangler.jsonc`

The two additional files, `.gitleaks.toml` and `wrangler.node-test.mjs`, still need to be retained from the updated parent. An overlap is not automatically a textual conflict; it is a mandatory semantic review point.

### Exact configuration conflict

The old base and PR #20 tree have `workers_dev: true`. PR #18 changed it to `false` and updated the Wrangler tests to expect false. PR #20's current ingress tests and Wrangler manifest expect true. This is a real policy contradiction, not a harmless formatting difference.

Observed file snapshots:
- Old base `wrangler.jsonc` blob: `7230d9a4f09fe4b99093d1756807412a5eb314d9`, 12 lines, workers_dev=true.
- PR #18 head `wrangler.jsonc` blob: `cea4a69515deaad771aea1c94324a2a4827bb762`, 12 lines, workers_dev=false.
- PR #20 head `wrangler.jsonc` blob: `7230d9a4f09fe4b99093d1756807412a5eb314d9`, workers_dev=true.
- PR #18 `wrangler.node-test.mjs` asserts workers_dev=false.
- PR #20 `worker.node-test.mjs` asserts workers_dev=true and observability.enabled=false.
- PR #20's `wrangler.node-test.mjs` still reflects the old base expectation of workers_dev=true.

This means a naïve parent update can make configuration and test expectations disagree even if GitHub reports no textual conflict.

## 3. Lane 02 — Research, architecture, security and cost

### Official Cloudflare facts

Cloudflare documents that:
- An account's workers.dev subdomain is available without onboarding a custom domain. The route is public when enabled, and Cloudflare positions it for personal/hobby use rather than business-critical production: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- `workers_dev: false` disables the workers.dev route on a subsequent deployment. It does not itself disable Version URLs or Preview URLs; those are separately configured: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- `preview_urls: false` explicitly disables preview URLs: https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/
- Workers Free currently lists 100,000 requests/day, 10 ms CPU per invocation, 128 MB memory, 50 subrequests/request and 6 simultaneous outgoing connections/request: https://developers.cloudflare.com/workers/platform/limits/
- Persisted Worker observability logs are configurable through `observability.enabled`; leaving it false avoids opting into persisted logs: https://developers.cloudflare.com/workers/wrangler/configuration/

These are published platform limits, not an account-specific billing guarantee. The project must remain on Workers Free; do not enable a paid plan or create paid fallbacks.

### Options compared

Risk scores are engineering estimates from 1 (low) to 25 (very high), not measured probabilities.

| Option | Pros | Cons | Risk / 25 | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Keep workers.dev disabled | Small public attack surface; no accidental public ingress | No public Cloudflare WSS route without a separately owned custom domain/route; does not meet current no-domain WSS path | 16 | Low | No public WSS is required |
| B. Enable workers.dev with strict ingress and deployment gate | No custom-domain purchase; public WSS route possible; previews and persisted observability remain explicitly disabled | Public hostname is reachable; abuse can consume Free quota; Cloudflare describes workers.dev as non-business-critical | 12 | Medium | Zero-cost personal project with strict route controls and limited traffic |
| C. Keep deployment disabled now; configure workers.dev=true only in the eventual production ingress manifest, with previews/logging false and deployment blocked until origin acceptance | No public traffic or quota consumption before origin/auth tests; preserves no-domain endpoint path for later | Requires disciplined release gate; config still needs exact-head tests | 8 | Medium | Current project state: origin and production acceptance are not ready |

### Winning strategy

Select Option C. Preserve the public workers.dev path as the planned no-custom-domain ingress mechanism, but do not deploy it until the HTTPS origin, owner auth, quota controls, and WSS handshake are accepted. Keep `preview_urls=false` and `observability.enabled=false`. The manifest's `workers_dev=true` is not permission to deploy; deployment remains a separately gated operation.

The exact current PR #20 tree already expresses the intended true/false/false configuration. The integration should preserve this policy and update all parent-side Wrangler tests to assert the same contract. Do not silently adopt PR #18's workers_dev=false test expectation without documenting that it removes the selected public WSS route.

## 4. Lane 03 — Quantitative quota and premortem

### Free request budget arithmetic

Published Free limit: 100,000 requests/day.

A conservative planning ceiling at 50% of the published daily limit:
- Budget: 50,000 requests/day.
- Uniform average: 50,000 / 86,400 = 0.5787 requests/second.
- Full published limit uniform average: 100,000 / 86,400 = 1.1574 requests/second.

This is a daily-average planning reserve only. It is not a burst/concurrency guarantee, and it does not imply that each WebSocket frame is billed as an independent HTTP request. WebSocket upgrade and subsequent message accounting must be verified against Cloudflare's current product rules before live traffic. No load test or deployment is authorized merely by this calculation.

### Five premortem cases

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Parent update drops newer ingress policy | Six parent-side files not reconciled | Config/test expectations disagree | Ingress deployability and route exposure | Review all six files; assert one manifest contract in both Node tests | Keep PR #20 draft and old tested branch |
| workers.dev is public before origin is ready | Config is mistaken for deployment approval | DNS hostname responds while origin returns 503 | Public endpoint consumes quota and creates a misleading readiness signal | No deployment until origin/auth/WSS acceptance; keep provider and server OFF | Disable route in config and do not deploy |
| Public endpoint quota is consumed by abuse | workers.dev is publicly reachable | Request volume approaches 50k/day reserve | Free service becomes unavailable for legitimate users | Strict allowlist, no query credentials, bounded body, owner auth, ticket checks, per-client/global guards, no optional polling | Keep Server Master OFF; stop ingress exposure |
| Test suite gives contradictory security evidence | Old parent Wrangler test expects false while PR #20 test expects true | Exact-head test fails or one test omitted | Incorrect config accepted | One explicit contract test for workers_dev=true, preview_urls=false, observability=false | Revert integration branch only; preserve both source branches |
| Branch graph is rewritten without a tested merge tree | Force update or ad hoc cherry-pick | Commit ancestry no longer matches PR metadata | Loss of changes and difficult rollback | Use a separate integration branch and exact compare/CI before moving PR head | Leave PR #20 draft; no deployment |

## 5. Lane 04 — Red-team corrections

1. A green `mergeable=true` on PR #18 does not imply PR #20 can merge.
2. PR #20's `mergeable=false` is consistent with a stale base and overlapping file changes; it must not be treated as a mere UI delay.
3. `workers_dev=true` is a public route when deployed. It is not private merely because the project is small.
4. `preview_urls=false` does not disable the production workers.dev route; these controls are separate.
5. `observability.enabled=false` does not prove that every Cloudflare product in the account is free; it only records this Worker manifest's observability setting.
6. A 50% request reserve is a planning guard, not a guarantee against burst abuse or account-wide quota consumption.
7. No CI success was produced by this documentation audit. No code was changed and no new workflow was triggered.

## 6. Lane 05 — Execution order and proof gates

| Order | Work | Definition of done | Concrete verification |
|---:|---|---|---|
| 1 | Create isolated integration branch from PR #18 head | Parent baseline is immutable and PR #18 remains untouched | Branch head equals `7a9dd5bf341f910677b38eaafcc76a53c2faf3c8` |
| 2 | Reconstruct PR #20 changes onto that baseline | All PR #20 intended changes retained; six parent files reconciled | Full file inventory and three-way semantic review |
| 3 | Resolve Wrangler contract | Manifest and both Wrangler tests consistently assert workers_dev=true, preview_urls=false, observability=false | Node test files pass on exact integration SHA |
| 4 | Resolve backend overlaps | PR #18 lease/ticket changes and PR #20 Server Master/provider lifecycle both remain | Backend tests plus source review of state transitions |
| 5 | Run exact-head CI | Required workflow is terminal-success on integration SHA | Inspect job purposes, outcomes, artifacts, and SHA |
| 6 | Public origin proof | Exact HTTPS origin reachable and correct | TLS verification, health response, expected WebSocket HTTP 101 |
| 7 | Production WSS proof | Real provider feed, owner auth, Redis shared state, stop ACK, reconnect/replay, Android lifecycle accepted | End-to-end evidence; no synthetic-only substitution |
| 8 | Gate 10 | All 10 criteria accepted with evidence | Gate checklist 10/10 |
| 9 | Stages 2–6 | Stage-specific acceptance; Scanner Pair only in its authorized stage | Stage acceptance records; APK only at Stage 6 |

### Exact Plan B trigger

If the isolated integration branch cannot retain all six parent-side changes and all PR #20 behavior with passing exact-head CI, do not force-push or merge. Keep PR #20 as DRAFT, preserve the current tested branch, and rebuild from the latest PR #18 head in smaller reviewed commits. If workers.dev public exposure cannot remain within the Free quota reserve or ingress abuse controls cannot be demonstrated, keep the route undeployed and WebSocket Server Master OFF; do not switch to a paid domain, Workers Paid, or paid provider.

## 7. Status after Batch 239

| Item | Status | Evidence scope |
|---|---|---|
| Exact PR #18/PR #20 parent SHA relationship | GREEN | GitHub PR metadata and exact SHA comparisons |
| Six parent-side files identified | GREEN | Exact compare old base to current parent |
| Four overlapping files identified | GREEN | Changed-file set intersection |
| Wrangler public-route policy contradiction | GREEN — DIAGNOSIS | Direct file snapshots and tests at all three SHAs |
| Chosen no-domain / zero-cost ingress policy | GREEN — ARCHITECTURE DECISION | Official Cloudflare docs + quota arithmetic |
| PR #20 integration | OPEN / BLOCKING | No rebase or merge performed |
| Public HTTPS origin and WSS | NOT ACCEPTED | No public origin/HTTP 101 proof |
| Production Firebase, Redis, provider, Android | NOT ACCEPTED | No production E2E |
| Gate 10 | LOCKED | Stage 1 not accepted at 100% |
| Stages 2–6 / APK | LOCKED | Release only in Stage 6 |

## 8. Change and cost boundary

This batch changed documentation only. No code files were changed. No CI run is claimed. No Cloudflare writes, Worker deployment, DNS/Tunnel/resource creation, Workers Paid activation, billing mutation, Vercel deployment, provider activation, PR merge, branch force-update, Scanner Pair implementation, or APK release occurred.

Target date remains 24 December 2026: 17 calendar days remain from 7 December 2026. This is a schedule constraint, not a reason to bypass the production acceptance gates.
