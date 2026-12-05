# Batch 200 — exact-head CI, ingress source and Scanner Pair foundation checkpoint

Date: 3 December 2026 (UTC)
Branch: work/batch144-fresh-trivy-container-gate
PR: #19 — OPEN / DRAFT / UNMERGED
Audited head: 969df73f2b46b8c506c71a044660e352ac53a1b8

## Scope and safety boundary

Read-only source and CI inspection. No Cloudflare resource, domain, Tunnel, Durable Object, deployment, billing setting, usage model, payment method, secret, provider credential, or Vercel deployment was changed. No APK was produced. Stage 2–6 remain locked pending Stage 1 40/40 and explicit owner authorization.

## Lane A — exact-head CI purpose-level verification

Workflow run #3116: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47117396686
- Run ID: 47117396686
- Event: push
- Tested SHA: 969df73f2b46b8c506c71a044660e352ac53a1b8 (exact audited head)
- Latest observation: IN_PROGRESS; 16 of 45 job steps completed, active step "Test Durable Object hibernation, alarms and per-series isolation", 28 pending.
- Completed steps observed successful include secret-history scan, zero-deployment policy, Cloudflare ingress exposure policy, frontend dependency audit, ingress proxy contract, synthetic Worker proof, production Tunnel Compose validation, and pinned local workerd test.
- This is not terminal CI success. No all-green claim is made.

## Lane B — Cloudflare production ingress source review

Inspected cloudflare/production-ingress/worker.mjs at the audited branch:
- Only /health GET, /v1/auth/websocket-ticket POST, and /ws/market-data GET are exposed.
- Market-data route requires Upgrade: websocket.
- Configured origin must be HTTPS, syntactically valid, non-local/private, and not a workers.dev hostname; ingress-loop guard is present.
- Query parameters are route-allowlisted; credential-like query keys and duplicate/unexpected parameters are rejected.
- Ticket POST requires JSON and is streamed with a 16 KiB maximum body.
- Upstream headers are allowlisted; redirects are rejected to avoid exposing the origin hostname.
- Source-level checks and local contract tests do not prove that a deployed public hostname resolves, that the origin is reachable, or that a real provider-backed WSS handshake succeeds. Those remain NOT ACCEPTED pending live evidence.

## Lane C — Scanner Pair foundation audit (partial work permitted)

Inspected src/services/scannerPairMath.ts:
- Existing pure deterministic calculation compares close-to-close return percentage against a selected base instrument.
- It validates canonical UUID identity, duplicates, symbol, positive finite prices, timestamp ordering, staleness and latest-time skew.
- It sorts deterministically and explicitly reports excluded rows.
- The module itself states it does not infer liquidity, predict direction, or emit trade signals.
- It does not ingest a live provider, order book, executed-volume feed, liquidity/depth data, or expose an integrated Scanner UI. Therefore Scanner Pair is a mathematical foundation only, not a completed feature.
- Future scanner output must remain descriptive: source, timestamp, freshness, spread, visible depth, executed volume and data quality. Resting order-book quantity is not evidence that price will rise/fall; no directional prediction or trade signal is in scope.

## Lane D — WebSocket and lifecycle boundary

Prior source audit remains applicable: frontend multi-series registry, per-series isolation, queue/watermark/cursor/replay controls, authenticated ticket and origin checks exist in source. Existing Worker names found in the Cloudflare inventory are a GitHub workflow relay and synthetic lifetime probe, not an accepted live market-data origin. No public production WSS hostname, real provider feed, production Redis TLS/ACL proof, or physical Android lifecycle E2E has been accepted.

## Lane E — zero-cost / billing controls

No billing or usage configuration was changed. Prior evidence remains mixed: dashboard screenshots showed Workers Free Active, no payment method and no invoices; API Worker metadata reports usage_model standard and Billing API reads return 403. The standard usage_model field alone does not establish Free or Paid. Account-wide lifetime zero-cost cannot be certified from these records. Cloudflare Free quotas are bounded and do not establish unlimited free service; upstream provider, Redis, storage, DNS/domain and hosting costs require separate verification.

## Lane F — deadline and gate control

As of 3 December 2026, 21 calendar days remain until 24 December 2026.
- Stage 1: 30/40 provisional (unchanged; this audit does not claim new acceptance credit).
- Gate 10: 0/10, locked.
- Stage 2–6: locked.
- Final APK: Stage 6 only; no APK generated.
- Production WebSocket: NOT ACCEPTED.
- Scanner Pair: foundation audited; implementation/integration incomplete.
- PR #19: OPEN / DRAFT / UNMERGED. No merge or deployment authorized.

## Next acceptance evidence required

1. Finish exact-head CI run #3116 and inspect each test purpose plus terminal conclusion.
2. Establish a real public WSS hostname and reachable HTTPS origin without creating paid resources; prove handshake and reconnect against an actual origin.
3. Verify a real data source's licensing and permanent zero-cost terms before integration. Do not substitute synthetic data.
4. Prove Redis TLS/ACL, authentication, entitlement, replay, per-series isolation, bounded queues and cleanup end-to-end.
5. Run Android lifecycle E2E using the phone-only workflow in the permitted later stage; do not claim physical-device acceptance from CI.
6. Reconcile Cloudflare Free dashboard and API billing discrepancy with read-only evidence; do not write usage_model or select a plan.

This batch is a documentation checkpoint only and does not change Stage 1 score or gate status.
