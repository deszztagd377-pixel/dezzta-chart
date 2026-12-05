# DEZZTA CHART — Batch 218
## Scanner Pair bounded 50% foundation implementation and evidence ledger
Date: 2026-12-05 (last updated)
Branch: `work/batch144-fresh-trivy-container-gate`
Target PR: #19 (draft; unmerged)
Deadline: 2026-12-24 (20 calendar days from this batch date)

## 1. Scope and decision

This batch implements only the agreed Scanner Pair 50% foundation boundary. It does not add Scanner UI, ALL PAIR catalog ingestion, provider activation, notifications, trade recommendations, or APK release. Scanner Pair remains a descriptive market-observation feature; visible order-book liquidity is not proof of hidden orders or future price direction.

The required sequence is preserved:
1. Finish and verify Scanner Pair foundation at the bounded 50% acceptance boundary.
2. Pause Scanner Pair; do not expand it into its later dedicated stage.
3. Resume WebSocket lifecycle and production-readiness work to 100%.
4. Validate Gate 10 only after Stage 1 reaches 100%.
5. Complete Stages 2–6 in order; APK only in Stage 6.

## 2. Implementation record

### Existing foundation retained
- `src/services/scannerPairMath.ts`: deterministic close-to-close return, relative percentage-point comparison, canonical UUID validation, duplicate exclusion, symbol/price/timestamp/staleness/time-skew checks, deterministic sorting, and explicit exclusion reasons.
- `src/services/scannerPairMath.test.ts`: 10 existing focused tests.

### New bounded order-book foundation
- `src/services/scannerPairOrderBook.ts`: added pure order-book snapshot contract and descriptive metrics.
- `src/services/scannerPairOrderBook.test.ts`: added 10 tests covering:
  - valid spread, spread basis points, displayed-size bid/ask depth, depth imbalance, top-level size concentration;
  - malformed canonical identity, source/venue metadata, sequence, and invalid analysis options;
  - stale and future snapshots;
  - invalid, unsorted, duplicate, zero, negative and non-finite levels;
  - crossed and empty books;
  - one-sided books without fabricating a spread;
  - maximum depth-level cap, aggregate quantity overflow, and extreme-price spread stability;
  - UUID normalization and metadata trimming.

The contract requires canonical instrument identity, symbol, source ID, venue, monotonic-source sequence value, timestamp, and ordered bid/ask levels. Metrics are computed from supplied visible levels only. Depth is the sum of displayed size (contract quantity), not currency notional; concentration is the top-level size share of its side's supplied depth. Contract multipliers are not applied, so raw depth is not directly comparable across instruments with different contract specifications.

No new package, API, hosting service, Worker binding, database, paid plan, deployment, or billing setting was added or changed. An existing transitive package was safely overridden to a patched version.

## 3. Acceptance matrix — formal 50% denominator

The Scanner Pair feature is divided into ten bounded work packages. The first five are the Stage 1 foundation boundary; the remaining five belong to later integration and Scanner work. This prevents percentage inflation from counting multiple sub-metrics as separate full features.

| # | Work package | Evidence | Status |
|---:|---|---|---|
| 1 | Canonical instrument identity and normalization | UUID validation, identity consistency and normalized metadata in the pure scanner contracts | 🟢 complete |
| 2 | Descriptive price-movement metrics | Close-to-close percentage movement and relative comparison | 🟢 complete |
| 3 | Input quality, timestamp, staleness and time-skew validation | Existing scanner math checks plus order-book snapshot validation | 🟢 complete |
| 4 | Deterministic comparison, ordering and exclusion reasons | Stable sorting, duplicate exclusion and explicit reasons | 🟢 complete |
| 5 | Order-book snapshot contract and descriptive spread/depth/imbalance/concentration metrics | New pure module plus 10 focused tests | 🟢 complete |
| 6 | Trusted provider binding and sequence continuity across live updates | Requires real provider adapter, source allowlist and gap/reset detection | 🔒 deferred |
| 7 | ALL PAIR universe ingestion, paging and bounded scheduling | No live catalog ingestion added in this batch | 🔒 deferred |
| 8 | Volume delta and aggressive trade-flow analytics | Not implemented in this batch | 🔒 deferred |
| 9 | Multi-window explanation, quality annotations and cross-source corroboration | Not implemented in this batch | 🔒 deferred |
| 10 | Scanner UI, controls and end-to-end app integration | Not implemented in this batch | 🔒 deferred |

**Scanner Pair foundation: 5/10 work packages = 50% — certified for the bounded Stage 1 foundation.** This is not a claim that the full ALL PAIR Scanner is complete or live. Packages 6–10 remain explicitly deferred. The feature stays descriptive: visible order-book imbalance and concentration do not prove future price direction, hidden liquidity, or guaranteed movement.

Required sequence remains:
1. Freeze Scanner Pair at the 50% foundation boundary.
2. Resume WebSocket lifecycle and production-readiness work to 100%.
3. Validate Gate 10 only after Stage 1 reaches 100%.
4. Complete Stages 2–6 in order; APK only in Stage 6.

## 4. CI association and exact-head proof

- Current tested branch HEAD: `3134220ac7effc0f51edd3a70919c27a0e2af616`.
- GitHub Actions run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47454750919
- Result: **completed success, 48/48 steps successful**, with zero failed or cancelled steps.
- Frontend Vitest: **37/37 test files passed, 379/379 tests passed**. This includes:
  - `scannerPairMath.test.ts`: 10/10 passed.
  - `scannerPairOrderBook.test.ts`: 10/10 passed.
- Cloudflare production ingress proxy contract tests, pinned local workerd runtime tests, Durable Object hibernation tests, isolated FastAPI WebSocket POC, Redis TLS guard, backend tests, SQLite outbox and metrics benchmarks all completed successfully in this run.
- Frontend npm audit: **0 vulnerabilities**. Backend dependency audit completed successfully.
- Fresh Trivy backend image report: generated and checked; **no HIGH/CRITICAL OS or library vulnerabilities** were reported.
- Frontend source and built bundle secret scans passed; backend container build and smoke test passed.

The earlier exact-head run `47364804394` did not pass because of the midpoint declaration defect. That defect was corrected, and the corrected run above is the evidence used for this acceptance. The later dependency advisory for `websocket-driver` was also corrected by pinning `0.8.3`; the final run above confirms clean npm audit and successful runtime tests.

A successful CI run proves the checks it actually executed. It does not prove a live market-data provider, a deployed production WebSocket origin, billing-plan state, or end-to-end market-data availability.

## 5. Independent cost and operational research

### Cloudflare Workers Free
Official documentation currently lists Workers Free at 100,000 requests/day, 10 ms CPU per invocation, 128 MB memory, 50 external subrequests per invocation, and six simultaneous outgoing connections while awaiting response headers. These are limits, not a production capacity guarantee:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/

Cloudflare documents that a proxied WebSocket connection is counted as one initial HTTP Upgrade request; subsequent WebSocket messages do not each count as HTTP requests. Outbound bandwidth is still measured, and runtime updates can disconnect long-lived sockets:
- https://developers.cloudflare.com/network/websockets/
- https://developers.cloudflare.com/workers/runtime-apis/websockets/

Quota arithmetic: 100,000 requests/day averages about 1.157 requests/second over 24 hours. One continuously connected client reconnecting every 60 seconds creates 1,440 WebSocket Upgrade requests/day. If each reconnect also obtains one short-lived ticket, that becomes up to 2,880 Worker requests/day/client; 34 such clients use 97,920 requests/day and 35 exceed the 100,000/day cap before health checks or other routes. If ticket issuance is not repeated per reconnect, the upgrade-only ceiling is 69 clients at 99,360 requests/day. These are arithmetic ceilings, not safe capacity targets. Real headroom must be reserved for reconnect storms, health checks, auth/ticket routes and unrelated Worker traffic. Never design to consume 100% of the daily cap.

### Fresh Cloudflare account API read (2026-12-05)
- Read-only Worker usage-model GETs succeeded for `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`; both returned `usage_model: standard`.
- Cloudflare's current pricing documentation says Standard usage model is available to Workers Paid users, while Workers Free is separately described as 100,000 requests/day with 10 ms CPU per invocation. This creates a material discrepancy with the previously observed dashboard evidence showing Workers Free.
- Read-only account billing spend-policy and subscription GETs returned HTTP 403 because this connection lacks an accepted billing scope. No billing setting was modified.
- Do not infer that the account is definitely paid or free from either evidence alone. Treat the plan state as unresolved; no deployment or usage-model mutation is authorized until an account-owner dashboard review or correctly scoped billing read reconciles it.
- Official reference: https://developers.cloudflare.com/workers/platform/pricing/

### Vercel Hobby
Official plan documentation states Hobby is for personal/non-commercial projects and included usage is capped; exceeding limits can pause affected capabilities. The terms allow plan features and limits to change and permit suspension of Hobby projects:
- https://vercel.com/docs/plans/hobby
- https://vercel.com/docs/limits
- https://vercel.com/legal/terms

Therefore, zero-dollar today is not equivalent to a perpetual zero-cost guarantee. No deployment was performed in this batch.

### Market-data licensing
A zero-cost endpoint is not automatically licensed for redistribution or for derived chart/analytics output. CME's June 2026 Information License Agreement restricts redistribution and certain derived uses unless covered by the relevant license:
- https://www.cmegroup.com/market-data/files/information-license-agreement-june-2026.pdf

No permanent-zero-cost, license-compatible real-time market-data source has been accepted in this batch. This remains a WebSocket production blocker; do not bypass it with scraped, synthetic, or unlicensed data.

## 6. Red-team review and remaining limits

1. A valid local snapshot contract does not prove the upstream feed is authentic. Production integration must bind source ID and venue to a trusted provider configuration, not client-supplied claims.
2. A valid sequence integer does not by itself prove sequence continuity. Provider adapter must detect gaps, duplicates, resets and out-of-order updates.
3. Visible depth can be cancelled or changed. Concentration and imbalance describe only the received snapshot and must be timestamped and source-attributed.
4. Displayed-size depth is not currency notional and is not directly comparable across instruments with different contract specifications. UI labels must preserve quantity units and must not imply USD value.
5. A one-sided book is retained as partial evidence; spread is null, not zero.
6. Arithmetic overflow, crossed books, stale snapshots and malformed levels are explicitly excluded. Further integration tests must cover feed gaps and sequence resets.
7. No real market data was fetched or used by these tests; all tests are synthetic fixtures.
8. No provider credentials, live feed, Worker, Vercel deployment, account plan, or billing setting was modified.

## 7. WebSocket continuation — resume after Scanner 50% certification

Scanner 50% is now certified. Resume the WebSocket critical path next:
- Separate pipeline initialization from live source startup.
- Connect the authorized subscriber lease to the actual live provider lifecycle, not only the offline fixture.
- Ensure multiple timeframes share the same upstream one-second feed lease; one panel turning OFF must not stop a feed still needed by another.
- Confirm a real owner-controlled WSS origin and end-to-end bidirectional handshake.
- Confirm a real market-data source with explicit licensing and zero-cost terms.
- Test auth, reconnect/backoff, cancellation, last-subscriber shutdown, stale data, sequence gaps, rate limits, origin restrictions, and runtime restarts.
- Reconcile deprecated Worker usage-model metadata with current account billing evidence before any deployment or account mutation.
- Keep live source OFF by default until every production and cost gate passes.

## 8. Change and deployment record

- Application source changed: yes, two new pure TypeScript files plus corrections to `scannerPairOrderBook.ts`.
- Security dependency files changed: `package.json` and `package-lock.json` now override and lock `websocket-driver` at patched `0.8.3`.
- Tests added: 10 focused order-book tests; exact-head frontend suite passed 379 tests across 37 files, including 10/10 order-book tests and 10/10 scanner-math tests.
- Local test execution: not performed in this environment; exact-head CI ran the complete frontend, backend, container and security checks.
- Exact-head GitHub Actions: success, 48/48 steps, run `47454750919` on code HEAD `3134220ac7effc0f51edd3a70919c27a0e2af616`.
- Cloudflare deployment/settings write: none.
- Vercel deployment: none.
- Paid plan/trial activation: none.
- New paid dependency/service: none.
- APK build/release: none.

## 9. Final status at this checkpoint

Scanner Pair foundation is certified at 50% (5/10 bounded work packages) and is frozen at that boundary. WebSocket production readiness remains incomplete; its lifecycle work resumes next. Stage 1 remains below acceptance at the previously recorded provisional 30/40; Gate 10 stays locked. No WebSocket percentage is increased by the Scanner CI result.
