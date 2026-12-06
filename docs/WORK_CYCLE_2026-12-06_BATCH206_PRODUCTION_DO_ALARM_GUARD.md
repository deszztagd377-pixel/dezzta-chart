# DEZZTA CHART — Batch206 Production Durable Object Alarm Guard

Date: 2026-12-06  
PR: [#25](https://github.com/deszztagd377-pixel/dezzta-chart/pull/25)  
Source/test HEAD: `5cdefa7ec8d6c06dc6f4d43e7a6ae48be510de25`  
Exact-head push CI: [run #47611753719](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47611753719)  
Branch: `work/batch205-production-do-alarm-guard`  
Base: `work/batch202-fastapi-redis-server-time-lease`

## 1. Result

**Exact-head Automated Tests: SUCCESS, 47/47 workflow steps.**

The production alarm guard, its focused tests, frontend/backend suites, synthetic Cloudflare runtime checks, Redis TLS fixture, backend container smoke test, dependency audits, and configured container vulnerability scan all completed successfully on the exact source/test HEAD above.

This is repository/CI evidence. It does not prove that a production Worker is deployed, that public WSS is reachable, or that a real provider is delivering market data.

## 2. Changes in this batch

1. Added `scripts/check-production-no-do-alarms.mjs`.
   - Scans only `cloudflare/production-ingress/worker.mjs`.
   - Rejects references to `setAlarm`, `deleteAlarm`, and `alarm()`.
   - Detects direct, optional-call, aliased, and statically computed property references covered by the focused tests.
   - Fails closed if the configured production entrypoint cannot be read.

2. Added `scripts/check-production-no-do-alarms.node-test.mjs`.
   - Positive test for ordinary ingress code.
   - Negative tests for `setAlarm`, `deleteAlarm`, `alarm()`, optional-call syntax, aliases, and computed string property references.

3. Updated `.github/workflows/ci.yml`.
   - Runs the guard's Node tests and the guard itself in the existing Cloudflare ingress contract step.
   - Added the current branch to the push-trigger allowlist so source changes on this branch receive CI.
   - Removed a duplicate branch entry.

4. Updated `.gitleaks.toml`.
   - The first CI pass surfaced one historical documentation false positive: a sentence describing Firebase token acceptance was classified as a generic API key.
   - Added a narrowly scoped exception tied to the historical commit, exact documentation path, and that specific prose.
   - No detector rule was disabled and no global path exclusion was added.
   - The subsequent full-history scan passed.

## 3. Exact-head CI evidence

Run [#47611753719](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47611753719): terminal SUCCESS; 47/47 steps successful.

- Gitleaks: 3,838 commits scanned; no leaks found.
- Frontend dependency audit: 0 vulnerabilities reported by `npm audit`.
- Frontend: 36 test files, 362 tests passed.
- Frontend production build: passed; Vite transformed 1,535 modules.
- Frontend source credential scan: 94 files checked; passed.
- Cloudflare ingress guard: `Production Durable Object alarm guard: PASS (production ingress entrypoint only)`.
- Synthetic Durable Object runtime: 27 tests passed.
- Redis TLS CA/hostname fixture: dedicated integration invocation passed (1 test).
- Backend suite: 1,600 passed, 1 skipped, 6 warnings, 69.36 seconds.
- The one skipped test is the general-suite invocation of `tests/test_shared_guard_tls_integration.py`, because that invocation did not receive the isolated TLS fixture variables. The dedicated TLS fixture step ran that test separately and passed.
- Backend dependency audit: `pip-audit` reported no known vulnerabilities.
- Backend container build and Redis/volume smoke test: passed.
- Trivy scan: passed with the workflow's configured HIGH/CRITICAL OS/library scan scope. This is not a claim that every severity or every runtime/application risk is absent.
- Synthetic Worker, Durable Object, Tunnel Compose, outbox/metrics benchmarks, secret scans, and cleanup steps: passed.

The six pytest warnings remain visible and are not suppressed. They are deprecation warnings associated with the WebSocket/Uvicorn compatibility layer.

## 4. Architecture and threat boundary

The production ingress entrypoint remains a Cloudflare Worker proxy to a separately configured origin. The static guard prevents the currently inspected production ingress file from acquiring Durable Object Alarm API references. The synthetic proof Worker remains outside the production scan scope so its alarm/hibernation tests can continue to test the synthetic runtime.

This guard is intentionally narrow. It is not a JavaScript semantic proof and cannot guarantee detection of every possible indirect runtime dispatch, dynamically assembled property name, generated module, or future production entrypoint. Any new production entrypoint must be added explicitly to the scan list and covered by tests.

No Cloudflare Worker, Durable Object, DNS record, Tunnel, production origin, provider, secret, billing setting, Vercel resource, or APK was created or changed by this batch.

## 5. Options reviewed

| Option | Advantages | Disadvantages / constraints | Risk (1–25) | Decision |
|---|---|---|---:|---|
| Keep the static production-entrypoint guard in CI | Low complexity; no runtime cost; prevents accidental Alarm API use in the currently scanned entrypoint | Scope is explicit and must be extended when production entrypoints are added | 6 | Selected |
| Depend only on human code review | No additional CI logic | Easy to regress; no repeatable machine check | 15 | Rejected |
| Scan every Cloudflare file indiscriminately | Wider coverage | Would incorrectly flag synthetic proof code where alarms are intentional and tested | 18 | Rejected |

## 6. Stage and production acceptance

- Stage 1 remains active; this batch adds no Stage 1 acceptance points.
- Prior ledger remains 30/40 provisional; this batch is a source/CI guard only.
- Gate 10 remains locked and is not validated by this batch.
- Stage 2–6 remain unauthorized; no indicator or Scanner Pair implementation was added.
- WebSocket Server Master remains a separate control from the seconds-timeframe switch; both remain OFF for release.
- No public production WSS, real provider feed, production Firebase owner identity, production Redis quota/headroom, or Android physical-device E2E is established by this CI run.
- No final APK was produced or released.

## 7. Deadline and zero-cost controls

As of 2026-12-06, 18 calendar days remain until the 2026-12-24 target. The target is not a guarantee: production origin, provider eligibility, production identity, quota headroom, and Android E2E are still unproven.

The repository is public and this workflow uses the standard GitHub-hosted `ubuntu-latest` runner. GitHub documents standard GitHub-hosted runner usage as free for public repositories:
https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/choose-the-runner-for-a-job

No paid provider, paid hosting, Workers Paid activation, Vercel deployment, Cloudflare resource deployment, billing mutation, or APK release was performed.

## 8. PR integration boundary

PR #25 remains OPEN and DRAFT. Its base branch is one commit ahead of the PR merge base; the compare is diverged (13 commits ahead, 1 behind) and GitHub reports it as not mergeable. No rebase, force-push, retarget, or merge was performed. Do not integrate until the base divergence is reviewed and resolved without overwriting either branch's work.

## 9. Definition of done for Batch206

- [x] Guard source added.
- [x] Positive/negative guard tests added.
- [x] CI invokes the tests and the guard.
- [x] Gitleaks false positive isolated to one historical line/commit/path.
- [x] Exact source/test HEAD CI terminal SUCCESS, 47/47.
- [x] Full-history secret scan reports no leaks.
- [x] No production deployment, paid activation, billing mutation, or APK release.
- [ ] PR integration/rebase: intentionally pending; branch is diverged and no merge was authorized.
- [ ] Production WSS acceptance: separate Stage 1 work; not covered by Batch206.

## 10. External zero-cost boundary — official platform limits

These are platform-wide documented constraints, not a read of the user's billing account:

- Cloudflare Workers Free currently documents 100,000 requests/day and 10 ms CPU time per HTTP request. Exceeding the daily request limit returns Error 1027. See https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Durable Objects spending limits are not a guaranteed maximum invoice: enforcement/reporting can lag, already-running requests can continue accruing duration, messages on already-open WebSockets are not blocked, and stored data can continue accruing storage charges. See https://developers.cloudflare.com/durable-objects/platform/spend-management/
- Therefore, a configured spending limit is not sufficient to prove "zero cost forever". The safe rule for this project remains: no production deployment or resource activation until every product's pricing, quota, overage behavior, and shutdown semantics are reviewed; do not enable Workers Paid or any paid add-on.
- GitHub states standard GitHub-hosted runner usage is free for public repositories. This CI used the public repository's standard runner; see https://docs.github.com/en/actions/concepts/billing-and-usage.

No billing API was queried and no account billing setting was changed.
