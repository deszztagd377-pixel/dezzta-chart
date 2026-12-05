# Batch 202 — exact-head CI reconciliation and source audit
Date: 2026-12-03
Branch: work/batch144-fresh-trivy-container-gate
PR: #19 (OPEN / DRAFT / UNMERGED)
Repository head at audit start: a375c21ff94a81c625db125411fcf530693d81c2

## Lane A — terminal CI reconciliation

- Run #3117, run ID 47118400270, tested commit 58ceba532e29f7f005722743955f34cd218c9a68: terminal COMPLETED / SUCCESS.
- Its Test and Build job ID is 144299202393. All 42 substantive steps completed successfully; post-job cleanup steps 80–85 also completed successfully.
- Artifacts retained by run #3117:
  - container-vulnerability-reports, artifact ID 15731085096, SHA-256 1ae647d0550b9a6c1d9318e176a6bba566fd68180e6722ba19cc75d38b7a410c
  - synthetic-websocket-ack-benchmark, artifact ID 15729690361
  - synthetic-outbox-benchmark, artifact ID 15729125907
  - synthetic-metrics-collector-benchmark, artifact ID 15727772003
- Run #3118, run ID 47119797250, tested commit a375c21ff94a81c625db125411fcf530693d81c2: NOT TERMINAL at audit capture. Job ID 144302466195 was in progress; 26/46 steps completed, with backend dependency installation active. Redis TLS integration, backend tests, benchmarks, image build/scan and final audit steps were pending.
- Run #3118 must not be described as successful until GitHub reports terminal COMPLETED / SUCCESS.

## Lane B — Cloudflare ingress request-boundary source review

Reviewed cloudflare/production-ingress/worker.mjs at the exact repository head.

Verified in source:
- Only GET /health, POST /v1/auth/websocket-ticket and GET /ws/market-data are routed.
- Credential-like query parameters, unknown query parameters, duplicates, control characters and overlong query values are rejected.
- Ticket requests require application/json.
- Ticket request bodies are streamed and capped at 16 KiB by readBoundedBody, including when Content-Length is absent or inaccurate; the caller-supplied Content-Length is removed before constructing the upstream request.
- Upstream request headers are allowlisted; redirects are rejected to avoid disclosing the origin through redirect responses.
- Origin configuration rejects non-HTTPS, credentials, non-root paths, non-default ports, localhost/private-address patterns, workers.dev and malformed hostnames.

Boundary: source review and CI contract tests do not prove that the Worker is deployed, publicly reachable, correctly bound to a real origin, or completing a production WSS handshake. No deployment or Cloudflare resource change was made.

## Lane C — Scanner Pair math audit

Reviewed src/services/scannerPairMath.ts and its test file at the exact repository head.

Verified current behavior:
- Computes descriptive close-to-close percentage return and difference from a selected base in percentage points.
- Normalizes canonical UUID case before duplicate detection and base lookup.
- Excludes invalid identity, duplicate identity, invalid symbol, invalid price, invalid timestamp, stale bars and latest-timestamp skew.
- Produces deterministic sorting by absolute difference, symbol and canonical identity.
- Tests cover normal arithmetic, missing/duplicate/invalid base, non-positive and non-finite prices, stale/future/reversed/skewed timestamps, malformed identity, UUID case normalization and stable ordering.

Not implemented in this module: live market-data ingestion, order-book depth, spread, executed volume, liquidity measurement, source-quality scoring, UI integration or predictive output. Keep results descriptive and timestamp/freshness-aware; do not infer future movement or issue trading recommendations.

## Lane D — Android and production runtime evidence

The current CI workflow includes a read-only Android host preflight test and immutable preview-release publisher tests. These are automation tests, not proof of a successful build on the owner's Android phone, WebView lifecycle acceptance, signed release artifact or installed APK.

Production public WSS, real provider ingestion, owner Firebase entitlement E2E, production Redis TLS/ACL endpoint and physical Android lifecycle E2E remain NOT ACCEPTED / NOT RUN. No APK was generated; APK remains Stage 6 only.

## Lane E — zero-cost and release governance

- Run #3117 completed repository CI and produced synthetic benchmark artifacts. Synthetic measurements are not production capacity or market-data evidence.
- No Cloudflare deployment, DNS/Tunnel/DO creation, secret change, billing write, usage-model write, paid subscription, provider subscription, Vercel deployment or PR merge was performed.
- Cloudflare account-wide lifetime zero-cost status remains UNVERIFIED. Existing dashboard screenshots and API usage_model=standard metadata are not sufficient to certify every account charge.
- PR #19 remains OPEN / DRAFT / UNMERGED. No automatic merge or deployment is authorized.
- Stage 1 remains 30/40 provisional. Gate 10 remains 0/10 and locked. Stages 2–6 remain locked pending Stage 1 40/40, Gate 10 validation and explicit owner authorization.

## Evidence links

- Run #3117: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47118400270
- Run #3118: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47119797250
- PR #19: https://github.com/deszztagd377-pixel/dezzta-chart/pull/19
- Scanner Pair source: https://github.com/deszztagd377-pixel/dezzta-chart/blob/a375c21ff94a81c625db125411fcf530693d81c2/src/services/scannerPairMath.ts
- Ingress Worker source: https://github.com/deszztagd377-pixel/dezzta-chart/blob/a375c21ff94a81c625db125411fcf530693d81c2/cloudflare/production-ingress/worker.mjs

This document records source-level and CI evidence only. It does not promote any owner-environment acceptance gate or claim production readiness.
