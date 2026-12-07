# Batch 242 — Production Ingress Origin Port Hardening

**Date:** 7 December 2026  
**Source/test commit:** `ed62ce404b1e4c7aff020f59aa423f4c21fb9376`  
**Pull request:** [#29](https://github.com/deszztagd377-pixel/dezzta-chart/pull/29)  
**Exact-head workflow:** [Automated Tests #47767306694](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47767306694)

## Delivered source change

The production ingress origin parser now rejects any explicit non-default HTTPS port. WHATWG URL normalizes explicit `:443` to an empty `URL.port`, so the default HTTPS port remains accepted while alternate ports fail closed.

Files changed:
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`

Regression coverage includes explicit `:443` acceptance and rejection of `:80`, `:444`, `:8443`, and `:65535`. The policy reduces the chance that a mistaken origin configuration routes ingress to an unintended public service port. It is a configuration-hardening control, not a complete SSRF defense or hostname allowlist.

## Verification evidence

- Exact-head Automated Tests workflow `47767306694`: **SUCCESS, 53/53 job steps completed**.
- Production ingress Node contract suite: **11 tests passed, 0 failed**.
- Wrangler manifest Node suite: **3 tests passed, 0 failed**.
- Cloudflare production ingress proxy contract step: **SUCCESS**.
- Pinned local workerd synthetic Worker test step: **SUCCESS**.
- Local Python ASGI/WebSocket contract test step: **SUCCESS**.
- Redis TLS fixture: **1/1 dedicated test passed**; log confirms AOF data, TLS-only listener, and ACL survived container restart.
- Backend suite: **1,606 passed, 1 skipped, 6 warnings** in 77.48 seconds. The skip is the duplicate standalone Redis TLS test invocation without fixture configuration; the dedicated Redis TLS step above passed.
- Backend container smoke test: **SUCCESS**. The log confirms health, Redis ACL/AOF restart persistence, fail-closed Redis outage behavior, backend reconnection, non-root runtime identity, persistent-volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection.
- Trivy artifact `container-vulnerability-reports` was downloaded and parsed. For the CI image `dezzta-chart-backend:ci` (Alpine 3.24.4), the exported scan report contains **0 HIGH/CRITICAL OS-package findings and 0 HIGH/CRITICAL Python-package findings**. This finding count is scoped to that exact CI image and scan configuration, not all project dependencies or deployed services.
- Independent Node URL normalization check: **6/6 cases passed**, including default-port normalization and rejection of four non-default ports.

## Scope boundary

This batch does **not** prove:
- a public production HTTPS/WSS endpoint;
- an HTTP 101 handshake through the deployed Cloudflare Worker to a real origin;
- bidirectional live market-data frames from a real provider;
- production Firebase owner identity, production Redis topology, Android lifecycle, reconnect/replay or soak behavior;
- permanent account-wide zero cost.

The local workerd/ASGI tests and synthetic provider fixtures remain local synthetic evidence. They are not relabelled as live production.

## Branch and integration safety

PR #29 is a draft stacked change. Its base branch moved after the branch point: comparison against the current base tip is `diverged`, 2 commits ahead and 3 behind. It must not be merged blindly. No rebase, force-push, merge, or main-branch mutation was performed.

## Cost and operational safety

No Cloudflare deployment, Worker/DNS/tunnel creation, Workers Paid activation, Vercel deployment, paid provider activation, billing-plan change, or production secret write occurred. GitHub Actions used the repository's existing workflow and CI fixtures; this does not imply that CI has no quota cost.

## Acceptance status

- Origin-port parser hardening: **GREEN — source + exact-head tests verified**.
- Automated test workflow: **GREEN — exact source/test commit**.
- Public production WebSocket acceptance: **OPEN — not accepted**.
- Stage 1 closure / Gate 10: **OPEN — not accepted**.
- Stages 2–6 and Scanner Pair: **LOCKED** pending their stated gates.
