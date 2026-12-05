# Batch 198 — terminal CI evidence, scanner foundation audit, and production acceptance boundary

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
PR: #19 — https://github.com/deszztagd377-pixel/dezzta-chart/pull/19
Workflow run: #3120 / `47112533427`
Run URL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47112533427
Deadline: 24 December 2026 — 21 calendar days remain (3 Dec to 24 Dec).

## 1. Terminal CI result — verified

The latest observed run is terminal `completed / success`. The single job `Test and Build` completed all 46/46 steps; every reported step has conclusion `success`.

Important completed checks:
- Gitleaks CLI checksum verification and full reachable Git refs/history scan.
- Work-branch Vercel deployment policy enforcement.
- Cloudflare production-ingress zero-cost exposure policy enforcement.
- Frontend dependency audit step and frontend unit tests/build.
- Cloudflare production WebSocket ingress proxy contract tests.
- Isolated synthetic Cloudflare Worker proof and pinned local workerd runtime test.
- Cloudflare Tunnel ingress Compose validation.
- Durable Object hibernation, alarms and per-series isolation tests.
- FastAPI WebSocket POC tests.
- Redis TLS CA/hostname enforcement fixture.
- Backend tests and backend dependency audit.
- Synthetic WebSocket ACK, SQLite outbox and metrics collector benchmarks.
- Backend container build and smoke test.
- Trivy container image scan and fresh vulnerability report enforcement.

This proves the configured CI checks passed for the commit/event attached to this run. It does not prove a live public WSS origin, a licensed real market-data provider, Android WebView acceptance, or account-wide lifetime zero-cost operation.

## 2. Artifact inventory — verified present

Run artifacts returned:
- `container-vulnerability-reports` — 19,090 bytes, not expired.
- `synthetic-outbox-benchmark` — 760 bytes, not expired.
- `synthetic-metrics-collector-benchmark` — 3,813 bytes, not expired.
- `synthetic-websocket-ack-benchmark` — 751 bytes, not expired.

The vulnerability-report artifact exists. Its internal findings were not decoded in this audit; therefore this document does not claim “zero vulnerabilities.” The artifact must be inspected for severity, package, fixed-version availability and scanner scope before a security acceptance decision.

## 3. Scanner Pair foundation — source audit

Reviewed:
- `src/services/scannerPairMath.ts`
- `src/services/scannerPairMath.test.ts`

The existing pure function computes close-to-close return percentage and relative difference versus a selected base instrument. It explicitly excludes malformed canonical identities, duplicate identities, invalid symbols/prices/timestamps, stale bars and excessive timestamp skew. Sorting is deterministic with stable tie-breaks.

Boundaries:
- This is a math foundation only; no live provider, order-book feed, liquidity/depth feed or scanner UI integration was evidenced by these files.
- It does not forecast future price direction or prove that a resting order will execute.
- No indicator development was performed.
- No scanner feature activation or paid service was introduced.

Decision: preserve this foundation and keep the feature disabled/unintegrated until its own stage. Any later liquidity view must label visible order-book depth as a snapshot, include timestamp/source and spread, and must not present resting orders as guaranteed demand or a reliable directional forecast.

## 4. Production WebSocket — acceptance boundary

CI verifies code contracts and isolated runtime behavior. It does not establish the owner-environment production chain. Production acceptance still requires evidence for:
1. A real backend origin/runtime reachable through a public WSS hostname.
2. Cloudflare Worker/Tunnel edge-to-origin TLS and successful real Upgrade handshake.
3. Real authenticated ticket validation (issuer, audience, signature, expiry, revocation).
4. Entitlement and canonical instrument authorization.
5. Redis TLS/ACL and ACK/replay/lease continuity across restart.
6. Foreground/background, offline/online, network handover, reconnect and renewal on Android WebView.
7. A permitted live market-data provider and its quota/redistribution terms.
8. Load/soak, request/message rate, storage growth, retention and recovery evidence.
9. Rollback and disabled-by-default production activation.

The synthetic lifetime probe and local Worker tests are not real market-data ingestion. Do not label production WSS “100%” until the origin and provider path above are evidenced.

## 5. Zero-cost controls

No Cloudflare plan, usage model, payment method, billing setting, secret, domain, Tunnel, Durable Object, provider or deployment was changed in this work cycle.

Current hard boundary:
- Do not enable Workers Paid, trial subscriptions, paid add-ons, paid storage/queues, or paid data providers.
- Do not deploy to Vercel for a test; work-branch deployment policy remains enforced by CI.
- `usage_model: standard` is not a reliable standalone proof of the account's subscription plan. Do not mutate it to an assumed `free` value.
- Billing API read scope was previously unavailable (403); therefore account-wide lifetime zero-cost certification is still not proven.

A free tier is a bounded quota, not an unlimited lifetime guarantee. Runtime limits, request count, bandwidth, storage and provider licensing must be measured before activation.

## 6. Stage governance

- Stage 1: 30/40 provisional from the last accepted checkpoint; this audit does not add points.
- Gate 10: 0/10; remains locked.
- Stage 2–6: locked until Stage 1 reaches 40/40 and the user authorizes progression.
- Scanner Pair: math foundation audited; not integrated.
- Indicators: not developed.
- Final APK: Stage 6 only.
- No merge, production deployment, account billing change or APK release occurred.

## 7. Work lanes completed in this cycle

1. CI step-by-step terminal audit: 46/46 successful.
2. Security artifact inventory: Trivy report confirmed present; contents still require review.
3. Scanner Pair source and test audit: math scope and explicit limitations recorded.
4. Zero-cost and deployment-policy review: no billable resource or deployment change.
5. Production WebSocket acceptance review: synthetic-vs-real boundary and remaining evidence listed.

## 8. Immediate next actions

1. Download and inspect the Trivy artifact; record actual findings without treating artifact existence as a clean scan.
2. Reconcile the workflow's tested SHA with the current PR head before claiming exact-head acceptance.
3. Continue backend lifecycle review for every disconnect/early-return path and lease cleanup.
4. Establish read-only proof for real origin/WSS configuration; do not deploy or enable paid services as a shortcut.
5. Obtain authoritative billing read evidence or leave zero-cost certification explicitly unverified.
6. Only after WebSocket production acceptance evidence is complete, validate Gate 10; only after Stage 1 40/40 and explicit authorization enter Stage 2.

## Conclusion

The latest CI run is fully green at 46/46 steps. The scanner math foundation is present and bounded. Production WebSocket and account-wide lifetime zero-cost status are not yet accepted because live origin/provider and billing evidence remain outstanding. This is a factual checkpoint, not a claim that Stage 1 or Gate 10 is complete.
