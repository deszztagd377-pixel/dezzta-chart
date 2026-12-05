# Batch 169 — PR head, production-ingress contract, and release-evidence audit

Date: 2 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN, DRAFT, UNMERGED  
Parent PR #18 base: `8ed2ad904e9f09530cb885ab2951e9722acd84e9`  
Current PR head: `077d84a66cd71bbd01a4b20c1e952b03fe532f0c`

Scope: read-only multi-lane engineering audit and evidence reconciliation. No source runtime, Cloudflare account, billing configuration, deployment, provider credential, production endpoint, or customer data was changed.

## 1. Executive disposition

The current PR #19 head is nine commits ahead of its declared PR #18 base and zero commits behind. The PR remains draft and unmerged. Its last source/workflow validation is run #46900579272 on commit `6e4bd3a7190c26f653a282141322ffdc5cd9b0a1`; the current PR head `077d84a...` is documentation-only beyond that tested code/workflow revision. A fresh run lookup for the current head returned no PR-triggered workflow runs, so this audit does not claim a new exact-head CI run.

The Cloudflare production-ingress Worker is a repository implementation and its Node contract tests are present. It is not deployed evidence. The connected Cloudflare inventory recorded in Batch 163/168 still does not establish a deployed `dezzta-chart-production-ingress` Worker, public WSS endpoint, owner-controlled origin, or real provider feed.

## 2. Five parallel audit lanes

### Lane A — PR and branch integrity

Verified using GitHub PR metadata and compare API:
- PR #19: OPEN, DRAFT, UNMERGED; mergeable metadata currently true.
- Base: `work/batch134-websocket-evidence-reconciliation`, base SHA `8ed2ad904e9f09530cb885ab2951e9722acd84e9`.
- Head: `work/batch144-fresh-trivy-container-gate`, head SHA `077d84a66cd71bbd01a4b20c1e952b03fe532f0c`.
- Compare against the PR base: 9 commits ahead, 0 behind.
- Changed files in this PR: CI workflow, backend Dockerfile, and four evidence documents (Batch 144, 165, 167, 168).
- Do not compare this feature branch to repository `main` as though it were a normal short-lived patch: the repository's main branch is thousands of commits divergent from the project branch. The correct governance comparison for PR #19 is its declared PR #18 base.

No merge or rebase was performed.

### Lane B — CI and container-security evidence

Verified PR body and recorded workflow evidence:
- Run #46900579272: terminal SUCCESS on `6e4bd3a7190c26f653a282141322ffdc5cd9b0a1`.
- The PR records 40 substantive job steps completed.
- Retained Trivy JSON artifact identifies `dezzta-chart-backend:ci`, Alpine 3.24.4, with zero HIGH/CRITICAL OS/library findings under the configured filter.
- The PR's current head is documentation-only beyond the tested code/workflow SHA.
- A workflow-run lookup for current head `077d84a...` returned an empty list. This is not a substitute for an exact-head run; the documented source/workflow commit remains the tested revision.

Acceptance boundary: CI verifies repository code, fixtures, build, and configured scan. It does not prove owner-host deployment, public ingress, live provider data, Firebase production identity, Android physical-device lifecycle, or production load.

### Lane C — Cloudflare production-ingress code contract

Inspected `cloudflare/production-ingress/worker.mjs` and `worker.node-test.mjs`.

Source-level controls present:
- Explicit route/method allowlist: GET `/health`, POST `/v1/auth/websocket-ticket`, GET `/ws/market-data`.
- WebSocket route requires an Upgrade header; HTTP routes reject protocol upgrades.
- Query parameters are route-specific, duplicates are rejected, and credential-like query keys are rejected.
- Configured upstream origin must be HTTPS, DNS-based, pathless, and not localhost/private/IP/Workers.dev.
- Self-forwarding to the configured origin is blocked.
- Only an explicit upstream header allowlist is forwarded; spoofable forwarding headers are stripped.
- Redirect handling is manual; upstream exceptions return a bounded 502 response without exposing internal exception details.
- Node contract tests cover route/method restrictions, malformed/private origins, credential query rejection, proxy-header stripping, handshake pass-through, and unavailable-origin behavior.

Evidence boundary: these are local contract tests, not a live Cloudflare edge handshake. A Worker proxy cannot supply a backend origin by itself; the owner must provide a reachable, authenticated HTTPS origin and verify its TLS/WSS behavior. Do not claim this lane as deployed production WSS.

### Lane D — Zero-cost and deployment controls

Batch 168's owner screenshot is direct evidence that the Workers Free subscription row is displayed Active and no payment method is on file. The earlier API observations of `standard` account/per-Worker usage model and Billing Read HTTP 403 remain unresolved. This batch performed no billing writes or test traffic.

Cost controls remain:
- No Cloudflare upgrade, trial, payment method, usage-model write, Worker deployment, route, custom domain, Tunnel, or Durable Object creation.
- No Vercel deployment or build-test loop.
- No synthetic soak or Worker invocation to infer billing.
- No provider credentials or live source activation.
- Second-based server feature remains default OFF with empty allowlist.

A Workers Free subscription screenshot is not a blanket guarantee that every product, provider, host, storage service, or external account is permanently free. The provider feasibility decision in Batch 167 remains unchanged: no compatible perpetual zero-cost live source with documented display/redistribution rights has been approved for the app's current instrument scope.

### Lane E — Stage, Android, and acceptance-gate integrity

Authoritative Stage 1 score remains 30/40 provisional. This audit awards no Stage 1 points. Outstanding owner-environment criteria remain:
- 8 — owner-host secret injection, permissions, runtime exposure, rotation.
- 20 — real Firebase sign-in, expiry/revocation, entitlement denial, ticket exchange, browser/Android reconnect.
- 25 — owner-host Redis TLS, ACL, private binding, persistence, recovery.
- 30 — restore actual application DB to fresh destination and verify records.
- 31 — encrypted off-host backup, separate key custody, successful key recovery restore.
- 34 — owner-host persistent volume, restart durability, disk pressure, recovery.
- 35 — backend runtime on existing owner hardware with health and secret-injection evidence.
- 36 — authenticated public HTTPS/WSS through owner ingress with browser and physical Android E2E.
- 38 — durable metrics, retention, dashboard, independent alert, recovery evidence.
- 39 — delivered alert, acknowledgement, escalation, incident-recovery drill.

Gate 10 remains 0/10 and locked. Stages 2–6 remain locked. Final APK remains Stage 6 only. The Android workflow's frontend debug APK is not an integrated production release.

## 3. Production WebSocket acceptance sequence

The transport can be considered production-ready only after the following evidence exists, in order:

1. **Origin and hosting:** identify an owner-controlled backend origin on existing hardware or another explicitly approved permanent no-cost runtime; prove HTTPS reachability and certificate validity.
2. **Cloudflare edge:** deploy the reviewed Worker only after a no-cost/billing budget check and explicit approval; verify the actual Worker name, route, environment binding, and rollback path.
3. **Identity and ticket:** exercise real Firebase issuer/audience/signature/expiry/revocation and entitlement checks; ensure tickets are short-lived, single-purpose, and never exposed in URLs/logs.
4. **WebSocket handshake:** test real browser handshake through Cloudflare to origin, including exact Origin allowlist, authentication, unauthorized denial, reconnect, and origin outage.
5. **Durability and fan-out:** validate Redis TLS/ACL/private binding, durable ACK/replay/lease behavior, restart recovery, bounded queues, and per-account connection limits on owner infrastructure.
6. **Android:** test the actual installed app through background/foreground, process recreation, Wi-Fi/mobile transition, offline/online recovery, and authentication renewal.
7. **Data source:** approve a real source only when permanent zero-cost entitlement, instrument compatibility, and display/redistribution rights are documented. Synthetic fixtures remain labelled synthetic.
8. **Bounded operations:** only after all prior gates, conduct a measured, explicitly budgeted soak and alert/recovery drill. Do not use unbounded traffic as a test.

No step above is represented as completed by this documentation batch.

## 4. Updated status ledger

| Workstream | Status | Evidence |
|---|---|---|
| PR #19 branch integrity | GREEN | 9 ahead / 0 behind its declared PR base; draft/unmerged |
| Container scan gate | GREEN — scoped | Run #46900579272 and retained JSON; filter limited to HIGH/CRITICAL OS/library |
| Production-ingress route/auth proxy contract | GREEN — source tests | Worker and Node contract tests exist; not live deployment |
| Workers Free subscription row | GREEN | Owner screenshot: Workers Free Active |
| No payment method shown | GREEN | Owner screenshot |
| Complete Cloudflare billing reconciliation | AMBER | Usage-model mismatch; Billing Read API 403 |
| Public production WSS | AMBER — not accepted | No deployed DEZZTA ingress and owner-origin E2E evidence |
| Real compatible permanent free provider | AMBER — not approved | Batch 167 feasibility evidence; no eligible source established |
| Stage 1 | AMBER — 30/40 provisional | Ten owner-environment criteria remain |
| Gate 10 | LOCKED — 0/10 | Must follow Stage 1 40/40 |
| Stages 2–6 / final APK | LOCKED | Stage gate and explicit owner authorization |

## 5. Next engineering actions

Repository-controlled work can continue from the phone through GitHub and CI. Owner-environment acceptance cannot be manufactured from CI or inferred from a synthetic Worker. Prioritize:
1. Keep PR #19 draft; preserve its tested source/workflow SHA and avoid unrelated merges.
2. Continue read-only Cloudflare account reconciliation; never change usage model or plan to resolve ambiguity.
3. Review and harden the production-ingress Worker contract with tests before any deployment is considered.
4. Prepare reproducible owner-host runbooks and evidence capture for criteria 8, 20, 25, 30, 31, 34, 35, 36, 38, 39.
5. Recalculate the 24 December schedule after each verified owner-evidence closure; do not bypass Stage 1 or Gate 10 to meet the date.

## 6. Governance and cost statement

No code, account setting, secret, deployment, provider, production data, plan, subscription, payment method, or Cloudflare resource was changed in Batch 169. No Vercel deployment was made. No interval automation was created. Scanner Pair and indicator feature development remain deferred. The current evidence does not support claiming production WebSocket 100%, Stage 1 40/40, Gate 10 success, or final APK readiness.
