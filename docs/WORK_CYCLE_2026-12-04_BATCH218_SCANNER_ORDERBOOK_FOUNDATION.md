# DEZZTA CHART — Batch 218
## Scanner Pair bounded 50% foundation implementation and evidence ledger
Date: 2026-12-04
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

No external package, API, hosting service, Worker binding, database, paid plan, deployment, or billing setting was added or changed.

## 3. Acceptance matrix

| Work package | Current evidence | Status |
|---|---|---|
| 1. Canonical identity and deterministic normalization | Existing source and tests | 🟢 implementation present |
| 2. Relative comparison, stable sorting, explicit exclusions | Existing source and 10 tests | 🟢 implementation present |
| 3. Order-book snapshot contract: identity/source/venue/sequence/freshness | New source and focused tests | 🟠 awaiting exact-HEAD CI |
| 4. Spread/depth/imbalance/concentration metrics | New pure functions and focused tests | 🟠 awaiting exact-HEAD CI |
| Scanner Pair 50% acceptance | All four packages must pass CI and code review | 🟠 not yet certified |
| ALL PAIR catalog ingestion | Explicitly deferred | 🔒 later Scanner stage |
| Volume delta/aggressive flow/multi-window confirmation | Explicitly deferred | 🔒 later Scanner stage |
| Scanner UI/notifications/app activation | Explicitly deferred | 🔒 later Scanner stage |

The 50% label must not be applied until the CI run for the exact branch head succeeds and the acceptance record is reviewed. The new test files have been committed, but this document does not claim their CI run has passed.

## 4. CI association

- Source implementation commit: `81872c4d6fd4e2027e8fd96cbcc181eea8bbac7c`.
- Test commit and current exact CI head at documentation time: `4bac5973e7c888c6ffa3862c0d7cbdaf2f11b972`.
- GitHub Actions run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47364167841
- Observed run state at documentation time: pending; no conclusion yet.
- The workflow's `npm test` step runs the frontend Vitest suite, including the new order-book tests. The full CI also checks Cloudflare contracts, backend tests, build, secret scanning, container scanning and deployment-policy guards.

A pending run is not a pass. Do not increase the Scanner percentage until the exact-head result is successful and the new test file is included in the executed test suite.

## 5. Independent cost and operational research

### Cloudflare Workers Free
Official documentation currently lists Workers Free at 100,000 requests/day, 10 ms CPU per invocation, 128 MB memory, 50 external subrequests per invocation, and six simultaneous outgoing connections while awaiting response headers. These are limits, not a production capacity guarantee:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/

Cloudflare documents that a proxied WebSocket connection is counted as one initial HTTP Upgrade request; subsequent WebSocket messages do not each count as HTTP requests. Outbound bandwidth is still measured, and runtime updates can disconnect long-lived sockets:
- https://developers.cloudflare.com/network/websockets/
- https://developers.cloudflare.com/workers/runtime-apis/websockets/

Simple quota arithmetic: 100,000 initial upgrades/day averages about 1.157 upgrades/second over 24 hours. If a client reconnects every 60 seconds, one continuously connected client creates up to 1,440 upgrades/day; 69 such clients would create 99,360 upgrades/day before ticket, health, or other requests. This is a conservative illustrative ceiling, not a safe target. Real headroom must be reserved for reconnect storms, ticket issuance, health checks, and unrelated Worker traffic. Never design to consume 100% of the daily cap.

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

## 7. WebSocket continuation — held until Scanner 50% proof

After Scanner acceptance, return immediately to the WebSocket critical path:
- Separate pipeline initialization from live source startup.
- Connect the authorized subscriber lease to the actual live provider lifecycle, not only the offline fixture.
- Ensure multiple timeframes share the same upstream one-second feed lease; one panel turning OFF must not stop a feed still needed by another.
- Confirm a real owner-controlled WSS origin and end-to-end bidirectional handshake.
- Confirm a real market-data source with explicit licensing and zero-cost terms.
- Test auth, reconnect/backoff, cancellation, last-subscriber shutdown, stale data, sequence gaps, rate limits, origin restrictions, and runtime restarts.
- Reconcile deprecated Worker usage-model metadata with current account billing evidence before any deployment or account mutation.
- Keep live source OFF by default until every production and cost gate passes.

## 8. Change and deployment record

- Application source changed: yes, two new pure TypeScript files only.
- Existing source file modified: `scannerPairOrderBook.ts` was corrected to use displayed-size depth and a valid midpoint declaration.
- Tests added: yes, 10 focused order-book tests.
- Local test execution: not performed in this environment.
- Exact-head GitHub Actions: pending at documentation time.
- Cloudflare deployment/settings write: none.
- Vercel deployment: none.
- Paid plan/trial activation: none.
- New paid dependency/service: none.
- APK build/release: none.

## 9. Final status at this checkpoint

Scanner Pair has advanced in implementation, but the 50% milestone is not yet certified. WebSocket production readiness remains incomplete and is deliberately not resumed until the Scanner boundary is verified. Stage 1 remains below acceptance; Gate 10 stays locked. No progress percentage is increased on the basis of pending CI or source presence alone.
