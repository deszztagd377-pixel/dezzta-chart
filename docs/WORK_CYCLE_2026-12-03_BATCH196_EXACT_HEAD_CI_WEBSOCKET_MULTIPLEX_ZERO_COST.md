# Batch 196 — exact-head CI #3103 and WebSocket production boundary

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN / DRAFT / UNMERGED  
Exact source HEAD: `315beff99c221330b4519f13481b3f93a8ab8d4a`  
Deadline: 24 December 2026 — 21 calendar days remain.

## 1. Exact-head CI evidence

GitHub Actions run #3103 / ID `47106035206` was fetched for the exact HEAD above.

- Run status: `completed`; conclusion: `success`.
- Job `Test and Build`, ID `144251995014`: terminal success.
- All 42 substantive workflow steps and all post-job/cleanup steps are completed successfully.
- Run URL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47106035206
- Purpose-level coverage includes full reachable-ref Gitleaks scan, zero-deployment branch policy, Cloudflare ingress exposure policy, frontend dependency audit/tests/build/secret scan, WebSocket ingress contract tests, synthetic Worker tests in pinned workerd, DO hibernation/isolation tests, Android host preflight and preview publisher tests, isolated FastAPI WebSocket POC, Redis TLS CA/hostname fixture, backend tests, bounded SQLite outbox/metrics benchmarks, backend container build/smoke, fresh Trivy report generation/enforcement.
- The CI success is exact repository automation evidence. It does not establish public production WSS, real provider ingestion, production origin reachability, account billing state, or physical Android lifecycle acceptance.

## 2. Six parallel work lanes — exact state

### Lane A — WebSocket protocol and authorization
The latest source adds an origin-bound connection-scoped ticket path. A connection ticket authenticates the socket only; each series subscription still requires server-side canonical identity and entitlement checks. Production mode now rejects a missing Origin at ticket issuance and WebSocket handshake.

Status: GREEN for the scoped source and CI checks. Production runtime is not accepted.

### Lane B — WebSocket multiplex and durable per-series isolation
The source still uses one initial series subscription per connection. Connection-scoped tickets do not constitute multiplex. The implementation still needs a per-connection subscription registry; independent per-series queues, snapshot watermarks, replay cursors, ACK receipts and Redis leases; per-subscription entitlement checks; frontend series-keyed state; and two-series/N-series race, unsubscribe, overflow, replay, ACK and reconnect tests.

Status: OPEN — critical Stage 1 engineering work remains.

### Lane C — Cloudflare ingress and origin
The repository has a production-ingress Worker implementation and passing contract tests for URL/query/body validation and bounded ticket request bodies. No production Worker deployment, production Origin binding or public edge-to-origin WSS handshake is evidenced by this run.

Status: GREEN for contract code/tests; OPEN for deployed production acceptance.

### Lane D — Scanner Pair foundation
`src/services/scannerPairMath.ts` and its tests provide deterministic close-to-close relative-performance comparison against a selected base series. They validate canonical UUIDs, duplicates, symbols, positive finite prices, timestamps, staleness and time skew; invalid series are excluded with explicit reasons.

This is data-quality/relative-performance groundwork only. It is not connected to a live feed, order book, liquidity data, UI or WebSocket multiplex. It does not forecast direction or issue trading signals. Keep the feature OFF and do not expand it into predictive or buy/sell functionality.

Status: GREEN for the isolated math module and CI tests; feature incomplete and disabled.

### Lane E — supply-chain and container security
The exact-head workflow completed Gitleaks, dependency audits, frontend secret scans, backend image build/smoke and fresh Trivy report enforcement. The configured Trivy gate is limited to HIGH/CRITICAL OS/library findings for the CI image; it is not a universal security certification.

Status: GREEN within the executed repository/image scope.

### Lane F — zero-cost, billing, provider and Android
Cloudflare dashboard evidence previously supplied by the owner showed Workers Free active, no payment method and no invoices at screenshot capture time. The connected API session still cannot read Billing Profile/History because Billing Read is not granted; Worker metadata reports `usage_model: standard`. These facts remain unreconciled. Do not write a usage model, change plans, add payment methods, deploy, or enable billable services to resolve the discrepancy.

No permanent zero-cost, rights-compatible live data source for the configured market instruments has been accepted. No production origin or public WSS endpoint has been proven. The Android workflow can build a debug APK in GitHub Actions, but no APK was generated in this run and no physical-device lifecycle test is evidenced.

Status: OPEN — permanent account-wide zero-cost certification, live data, public WSS and device acceptance remain outstanding.

## 3. Stage governance

- Stage 1: 30/40 provisional; this exact-head CI run does not automatically close any additional acceptance criterion.
- Gate 10: 0/10 formally closed and remains locked.
- Stages 2–6: locked pending Stage 1 40/40 and explicit transition authorization.
- Final APK: Stage 6 only.
- Indicator development: not authorized.
- Scanner Pair: isolated mathematical foundation only; feature remains OFF.
- No Cloudflare billing/plan/usage-model changes, production deployment, Vercel deployment, or APK release was performed.

## 4. Next critical-path execution order

1. Implement backend per-connection subscription registry while preserving the existing single-series path until replacement tests pass.
2. Add independent per-series queues, watermarks, replay, ACK receipts, leases/fencing and bounded cleanup.
3. Refactor frontend stream client/store to key state by canonical series identity and restore all active subscriptions after reconnect.
4. Add two-series and N-series tests for authorization isolation, duplicate subscribe, partial unsubscribe, limits, overflow, replay gaps, ACK isolation, revocation and reconnect.
5. Complete proxy-aware rate-limit identity and production Origin configuration without trusting client-supplied forwarding headers.
6. Reconcile Cloudflare Free/Standard evidence using read-only authoritative account evidence; no billing writes.
7. Establish permanent-free hosting/persistence and a legally compatible data source before any production deployment.
8. Complete public WSS, browser and physical Android lifecycle acceptance before Stage 1 closure and Gate 10 validation.

**Conclusion:** CI #3103 is terminal success for its executed checks on exact HEAD `315beff99c221330b4519f13481b3f93a8ab8d4a`. WebSocket authentication and ingress groundwork are stronger, but the live production path and multi-series multiplex are not accepted. Scanner Pair remains a disabled descriptive math foundation. Stage 1 remains 30/40 provisional; Gate 10 remains 0/10.