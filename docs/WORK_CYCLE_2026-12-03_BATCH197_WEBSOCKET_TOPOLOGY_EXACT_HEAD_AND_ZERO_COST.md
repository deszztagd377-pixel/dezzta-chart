# Batch 197 — WebSocket topology correction, exact-head reconciliation, and zero-cost work lanes

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN / DRAFT / UNMERGED  
PR head at audit: `45d15da6993d575c6d197195f2c2361ebe8fbae9`  
Latest terminal CI observed: run #3104 / `47107158829`, tested SHA `44352e9621449d646f91f2a67a272d5b53a46239`  
Deadline: 24 December 2026 — 21 calendar days remain.

## 1. Exact-head evidence reconciliation

Run #3104 is terminal SUCCESS (48/48 job steps, no non-success step). Its run metadata identifies tested SHA `44352e9621449d646f91f2a67a272d5b53a46239`.

The PR #19 head at this audit is `45d15da6993d575c6d197195f2c2361ebe8fbae9`, exactly one commit ahead of the tested SHA and zero commits behind. The intervening commit modifies:
- `src/services/marketDataStore.ts`
- `src/services/marketDataStore.test.ts`

Therefore run #3104 is a successful run for its tested SHA, but it is not exact-head evidence for the current PR head. A fresh workflow run must test the current head before claiming exact-head CI acceptance.

Run URL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47107158829

## 2. Corrected WebSocket topology

The previous Batch 196 statement that the frontend series-keyed registry still needed to be implemented was too broad and is superseded by this audit.

Verified source:
- `src/services/ohlcvSeriesSupervisorRegistry.ts`
- `src/services/ohlcvSeriesSupervisorRegistry.test.ts`
- `src/services/ohlcvWebSocketClient.ts`
- `src/services/ohlcvStreamSupervisor.ts`
- `backend/app/ohlcv_stream.py`
- `backend/app/main.py`

The frontend registry already:
1. Keys supervisors by canonical market-series identity.
2. Runs distinct series concurrently using distinct authenticated WebSocket connections.
3. Shares one connection between multiple panels subscribing to the same exact series.
4. Reference-counts owners and closes the transport only after the final owner releases it.
5. Rejects conflicting endpoint or canonical-instrument mappings.
6. Enforces a configurable active-series cap (default 32).
7. Has tests for concurrent ES/NQ series isolation, same-series sharing, owner release and capacity behavior.

The backend route currently accepts one initial `market_data.subscribe` request per WebSocket connection. The backend stream hub itself maintains independent subscriptions keyed by the full canonical series identity, with separate stream IDs and bounded queues. This is a valid per-series-isolated topology; it is not a single-connection multiplex protocol.

Decision: do not rewrite this to one-socket multiplex merely to call it “multiplex.” Retain per-series socket isolation unless measured connection/request pressure proves that a multiplex protocol is required. A multiplex rewrite would enlarge the protocol, ACK/replay and failure-isolation surface and requires a separate ADR plus migration tests.

## 3. Five independent engineering lanes

### Lane A — Frontend stream ownership and lifecycle
Evidence: series supervisor registry and tests, stream client, supervisor and keyed series store.  
Status: GREEN — source-level multi-series ownership exists and its focused tests are present.  
Remaining acceptance: current exact-head CI; application-level chart lifecycle and Android WebView acceptance.

### Lane B — Backend stream isolation and durable delivery
Evidence: `OhlcvStreamHub` keys fan-out by provider, dataset, publisher, instrument, series type, symbol, timeframe, bucket policy and calendar release. Each subscription has an independent queue, watermark, durable cursor, snapshot cursor and overflow/closed state. Route authorization, ticket identity, replay and ACK lease paths are series-bound.  
Status: GREEN — source-level per-series isolation architecture exists.  
Remaining acceptance: full multi-connection authorization/ACK/replay/reconnect tests against the exact current head and actual shared runtime restart conditions.

### Lane C — Cloudflare ingress and production origin
Evidence: `cloudflare/production-ingress/worker.mjs` validates route/method/query, rejects credential query parameters, bounds ticket request bodies, filters upstream headers and requires a WebSocket Upgrade on the WSS route.  
Status: GREEN — ingress contract source exists.  
Remaining acceptance: deployed Worker, configured real origin, public WSS TLS/upgrade and edge-to-origin handshake. No deployment or origin binding is evidenced here.

### Lane D — Scanner Pair descriptive foundation
Evidence: `src/services/scannerPairMath.ts` and `src/services/scannerPairMath.test.ts`. The isolated function compares close-to-close percentage return against a base series, rejects malformed identity/price/time, stale bars and time-skewed samples, and deterministically orders descriptive relative-performance rows.  
Status: GREEN — isolated descriptive mathematics foundation exists.  
Feature status: OFF / NOT INTEGRATED. It has no live provider, order-book/depth, liquidity, volume or UI integration. Do not present the current math as a liquidity scanner or a price-direction forecast. No indicator development is authorized.

### Lane E — CI, supply chain and cost controls
Evidence: run #3104 terminal success for 48/48 steps on SHA `44352e9...`; CI includes Gitleaks, dependency checks, build/tests, container build/smoke and fresh Trivy report enforcement.  
Status: GREEN — run #3104 passed its configured checks on its tested SHA.  
Remaining acceptance: fresh run on PR head `45d15da...`; inspect the Trivy artifact itself and preserve its scan scope. A green workflow is not a universal security certification.

## 4. Zero-cost and billing controls

Cloudflare account evidence remains unreconciled:
- Owner dashboard screenshots at capture time showed Workers Free active, no payment method and no invoices.
- Read-only Worker metadata reports `usage_model=standard`.
- Billing Profile/History API calls are blocked with HTTP 403 because Billing Read scope is unavailable.
- Existing inventory showed two Worker scripts, zero Durable Object namespaces and zero custom Worker domains.

No plan, usage model, payment method, billing setting, secret, domain, Tunnel, Durable Object, provider or deployment was changed in this audit.

Decision: do not attempt to set a fictional `free` usage-model enum; do not change `standard`; do not enable Paid, trial or any billable feature. Dashboard evidence is useful but does not reconcile the Worker metadata. Account-wide lifetime zero-cost status remains NOT CERTIFIED until authoritative read-only billing evidence and runtime cost bounds agree.

Cloudflare references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/network/websockets/

## 5. Production WebSocket acceptance — remaining evidence

Repository implementation is not equivalent to production readiness. The following owner-environment facts remain unproven:
1. Continuously available backend origin/runtime with durable storage and shared Redis topology.
2. Real public WSS hostname and Cloudflare edge-to-origin TLS/upgrade.
3. Real Firebase project issuer, audience, signature, expiry and revocation checks.
4. Actual account entitlement and canonical instrument mapping.
5. Redis TLS/ACL, ticket single-use, lease/fencing and receipt continuity across process restart.
6. Browser and Android WebView foreground/background, offline/online, network handover, renewal and reconnect.
7. Provider rights, data provenance and quota. No permanent zero-cost licensed live source is accepted.
8. Load/soak, request counts, message rate, storage growth, retention, backup and restore.
9. A documented rollback and safe disabled-by-default activation plan.

The synthetic Worker lifetime probe is not market-data ingestion. The current Worker inventory does not prove a public WSS market-data endpoint.

## 6. Stage and release governance

- Stage 1: 30/40 provisional; no points added by this audit.
- Gate 10: 0/10; locked.
- Stage 2–6: locked pending Stage 1 40/40 and explicit authorization.
- Indicators: no development.
- Scanner Pair: foundation only; feature remains OFF and unintegrated.
- Final APK: Stage 6 only.
- No deployment, merge, plan change, APK release or production activation was performed.
- The 10-minute automation remains cancelled.

## 7. Immediate execution sequence

1. Run CI on exact PR head `45d15da...` and inspect the actual Trivy report artifact.
2. Preserve per-series socket isolation; expand tests around simultaneous series, entitlement revocation, duplicate owner lifecycle, reconnect, replay and ACK fencing.
3. Audit the entire backend WebSocket route cleanup path for every early return and disconnect, including subscription, provider-demand, Redis ACK lease and shared connection lease release.
4. Validate the Cloudflare Worker-to-origin request path and WebSocket Upgrade behavior without deploying or changing account resources.
5. Reconcile billing through read-only evidence only; do not request Billing Write.
6. Close owner-environment production acceptance prerequisites before any Stage 1 score increase or Gate 10 validation.

## 8. Conclusion

This batch corrects the topology record: the app already has frontend multi-series ownership using isolated per-series WebSocket connections, while the backend accepts one series per socket. The architecture should be completed and accepted rather than replaced with an unproven multiplex rewrite. The latest CI is successful for SHA `44352e9...`, but the current PR head is `45d15da...` and requires a fresh exact-head run. Stage 1 remains 30/40 provisional; Gate 10 remains 0/10. Production WSS and account-wide zero-cost certification are not accepted.
