# Batch 198 — Terminal CI, direct Trivy artifact review, and production WebSocket acceptance

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
PR: #19 — OPEN / DRAFT / UNMERGED  
PR branch: `work/batch144-fresh-trivy-container-gate`  
PR HEAD: `1cfda10865badcd3a78ef74c4ec2fbc506c32b4d`  
Code commit tested by CI: `f162932057a9aafe56cbccc8769cea4951c9cb1b`  
Workflow run: #3106 / `47108517979`  
Deadline: 24 December 2026 — 21 calendar days remain.

## 1. Terminal CI result — verified

Run #3106 completed with conclusion SUCCESS. Its single job contains 46 steps; all 46 completed successfully. The run metadata identifies tested SHA `f162932057a9aafe56cbccc8769cea4951c9cb1b`.

The PR HEAD is `1cfda10865badcd3a78ef74c4ec2fbc506c32b4d`. GitHub compare confirms the PR HEAD is exactly one commit ahead and zero commits behind the tested code SHA. The only intervening commit adds this documentation file:
- `docs/WORK_CYCLE_2026-12-03_BATCH197_WEBSOCKET_TOPOLOGY_EXACT_HEAD_AND_ZERO_COST.md`

Therefore:
- CI is GREEN for code SHA `f162932...`.
- The only PR-HEAD delta after that tested SHA is documentation.
- This is not described as a CI run whose head SHA exactly equals the PR HEAD.

Run URL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47108517979  
PR URL: https://github.com/deszztagd377-pixel/dezzta-chart/pull/19

## 2. Trivy report — artifact downloaded and inspected

Artifact:
- Name: `container-vulnerability-reports`
- Artifact ID: `15720934881`
- Report: `trivy-current.json`
- Trivy: `0.76.2`
- Report timestamp: `2026-12-03T12:48:25.839506749Z`
- Image: `dezzta-chart-backend:ci`
- Image digest: `sha256:5c9585ed8aa06ab70b6e224afd1ad19b515bd6610985e5b02be551b17789f094`
- Image platform: Alpine 3.24.4
- Image size: 589,576,704 bytes.

Direct JSON inspection found:
- OS package results: 0 vulnerabilities in the report.
- Python package results: 0 vulnerabilities in the report.
- The workflow command scans HIGH and CRITICAL severities for OS and library package types and fails if any are present.
- The report and workflow gate both passed.

Scope qualification: this proves no HIGH/CRITICAL OS/library vulnerability was reported for this specific CI image and scan database at that timestamp. It is not a guarantee of zero vulnerabilities, does not certify the frontend/browser runtime, and does not replace ongoing rescans.

## 3. Independent engineering lanes

### Lane A — Frontend series ownership
Status: GREEN — source and CI-backed tests.
- `OhlcvSeriesSupervisorRegistry` keys supervisors by canonical series identity.
- Multiple owners of the same series share one supervisor/transport.
- Different series remain isolated.
- Owner release is reference-counted; final owner release stops the series supervisor.
- The supervisor registry default active-series capacity is 5 (verified in `src/services/ohlcvSeriesSupervisorRegistry.ts`); the separate keyed snapshot store has a capacity of 32 entries. These are different limits and must not be conflated.
- Focused frontend tests and complete frontend build passed in run #3106.

Remaining production acceptance: Android WebView lifecycle and live public endpoint acceptance.

### Lane B — Backend WebSocket isolation and cleanup
Status: GREEN — source-level lifecycle and CI-backed backend tests.
- Backend route: `/ws/market-data`.
- Authenticated session and per-account connection guard are present.
- Canonical series identity is validated before subscription.
- ACK lease uses Redis ownership/fencing when enabled.
- Provider-demand lease is released with bounded retry.
- Stream subscription is unsubscribed in the inner `finally`.
- ACK lease and provider-demand lease have explicit cleanup paths.
- Shared connection lease is released in the outer `finally`.
- Redis lease TTL is the documented fallback when explicit release cannot be confirmed.

Remaining production acceptance: validate these paths against a real deployed shared Redis/origin runtime, forced process termination, network interruption, and real reconnect/renewal.

### Lane C — Cloudflare ingress contract
Status: GREEN — source and synthetic contract tests; NOT production-connected.
- Worker validates configured HTTPS origin, route, method, query allowlist, duplicate query keys, bounded ticket body, and WebSocket Upgrade.
- It strips unapproved upstream headers and rejects redirects.
- CI validates Wrangler config, worker syntax, Node contract tests, local workerd proof, and Tunnel Compose model.
- CI policy checks require workers.dev enabled, preview URLs disabled, observability disabled, and no DO/KV/R2/D1/Queues/Hyperdrive bindings in this ingress worker config.

Remaining production acceptance: an actual configured production origin, deployed Worker route, public WSS DNS/TLS, edge-to-origin Upgrade, and a successful authenticated handshake. The tests do not establish those owner-environment facts.

### Lane D — Scanner Pair foundation
Status: GREEN — existing isolated descriptive math only; feature remains OFF / NOT INTEGRATED.
- Existing math foundation can compare validated relative returns and reject stale, malformed, identity-mismatched or time-skewed samples.
- No new indicator development was performed.
- No live order-book/depth feed, liquidity feed, execution-volume feed, UI scanner or production provider integration is certified by this batch.
- Visible resting orders are descriptive snapshots, not reliable evidence that price will move in a particular direction.

The scanner remains deferred as an integrated feature until WebSocket Stage 1 acceptance and the relevant later stage authorization.

### Lane E — CI, supply chain and container scan
Status: GREEN — run #3106.
- Gitleaks history scan passed.
- Frontend dependency audit gate passed.
- Frontend tests and build passed.
- Backend tests passed.
- Redis TLS CA/hostname enforcement fixture passed.
- Backend container build and smoke test passed.
- Fresh Trivy report was produced, uploaded, parsed and enforced.
- Zero-deployment work-branch policy and Cloudflare ingress cost-exposure policy checks passed.

A successful CI run is evidence for its configured checks and tested SHA, not universal security certification.

### Lane F — Billing and zero-cost account posture
Status: AMBER — static repository guardrails pass; account-wide billing certification remains unverified.
- CI confirms the ingress worker config has no declared DO/KV/R2/D1/Queues/Hyperdrive bindings, disables observability and preview URLs, and uses workers.dev.
- This does not prove all account resources or all future traffic are free.
- Prior read-only billing API requests were blocked because Billing Read scope was unavailable.
- Prior dashboard screenshots showed Workers Free active, no payment method and no invoices at capture time; this does not reconcile the API's `usage_model=standard` metadata.
- No Paid plan, trial, billable product, payment method, domain, Durable Object, Tunnel, deployment, or usage-model change was made in this batch.

Do not set a fictional `free` usage-model enum, and do not upgrade or activate billable services. Account-wide lifetime zero-cost status is not certified until authoritative billing read access and resource inventory are reconciled.

## 4. Production WebSocket — remaining acceptance gates

A production WebSocket is not merely a socket implementation. The following remain unproven:
1. A continuously available backend origin with persistent storage and shared Redis configured.
2. A real public WSS hostname, DNS/TLS and Cloudflare edge-to-origin Upgrade.
3. Production Firebase issuer/audience/signature/expiry/revocation validation with real project configuration.
4. Real account entitlements and canonical instrument mapping.
5. Real provider ingestion, legal data rights, provenance, quota and sustainable zero-cost availability.
6. Multi-series soak/load behavior, reconnect, replay, ACK fencing and process restart against the deployed runtime.
7. Android WebView foreground/background, network handover, offline/online and renewal acceptance.
8. Storage growth, retention, backup/restore and operational rollback.
9. Account billing evidence and measured request/egress/resource ceilings.

Current CI fixtures include synthetic Worker and synthetic benchmarks. They are not real market-data ingestion and must not be represented as production feed proof.

## 5. Stage governance

- Stage 1: remains 30/40 provisional; this batch does not add stage points.
- WebSocket production readiness: implementation and test foundation advanced; public origin/provider acceptance remains open.
- Gate 10: 0/10; not opened.
- Stage 2–6: locked pending Stage 1 40/40 and explicit authorization.
- Scanner Pair: foundation only; integration deferred.
- Indicator development: not started.
- Final APK: Stage 6 only; no APK release in this batch.
- PR #19 remains draft, open and unmerged.
- No deployment, account setting change, plan change, or production activation was performed.
- The 10-minute automation remains cancelled.

## 6. Next execution sequence

1. Reconcile read-only Cloudflare billing and resource inventory; no write scopes or plan changes.
2. Complete exact live-origin readiness evidence without deploying or activating billable resources.
3. Expand integration tests for reconnect/replay/ACK fencing and cleanup under forced disconnect and runtime restart.
4. Confirm actual provider rights and zero-cost viability before enabling live ingestion.
5. Only after the above evidence is complete, re-score Stage 1 and assess Gate 10.

## 7. Conclusion

Run #3106 is terminal SUCCESS with 46/46 successful steps on code SHA `f162932...`. The downloaded Trivy report for that exact CI-built backend image contains zero reported OS and Python package vulnerabilities in the scanned report scope. Source-level WebSocket ownership, isolation and cleanup paths are present and CI-tested.

Production WebSocket readiness is not yet accepted because the public origin, deployed Cloudflare edge-to-origin handshake, real licensed feed and owner-environment runtime acceptance are not evidenced. Account-wide lifetime zero-cost status is also not certified. Stage 1 remains 30/40 provisional; Gate 10 remains locked at 0/10.


## Correction addendum — exact limits and second-timeframe control (3 December 2026)

This addendum supersedes any ambiguous interpretation of the capacity and toggle statements above.

### Distinct capacity limits

- `OhlcvSeriesSupervisorRegistry`: default maximum of **5 concurrently active series** (`DEFAULT_MAX_ACTIVE_OHLCV_SERIES = 5`).
- `MarketDataSeriesStore`: default maximum of **32 retained keyed snapshot entries**.
- These limits govern different resources. The 32-entry cache does not mean 32 active WebSocket streams. The supervisor registry's five-series cap is the active transport limit at this layer.

### Second-based timeframe toggle — current actual behavior

Source inspection of `src/App.tsx`, `src/components/SettingsPanel.tsx`, `src/components/TimeframeSelector.tsx`, and `src/utils/preferences.ts` establishes:
- The settings checkbox is persisted in localStorage and defaults OFF.
- Disabling it resets a selected second-based chart interval to `1d`.
- The preference is passed to `TimeframeSelector`.
- The selector's `verifiedLiveSecondTimeframes` set is currently empty. Therefore no second interval can be selected, even after the user opts in.
- The backend independently defaults `WEBSOCKET_LIVE_SECOND_TIMEFRAMES_ENABLED=false` and has a server-side allowlist for `1s, 5s, 15s, 30s, 45s`.

Important limitation: the current checkbox is an opt-in preference gate, not yet a proven live-provider demand switch. Since there is no verified live second-resolution source, it cannot currently reduce actual second-timeframe provider traffic. It does prevent the UI from offering those unavailable intervals and preserves an explicit default-off policy.

### Required completion before claiming second-timeframe quota control

1. Define a single client/server capability contract that reports whether the selected instrument and timeframe have an eligible source.
2. Make OFF close/release the relevant per-series WebSocket lease and provider demand, not merely hide or disable UI choices.
3. Make ON request only allowlisted intervals after server-side entitlement and provider capability checks.
4. Verify no second-timeframe subscriptions remain after OFF, including navigation, app backgrounding, sign-out, reconnect and process restart.
5. Test that unsupported or unverified intervals remain unavailable regardless of a locally stored ON preference.
6. Measure actual provider subscription count and message/egress rate before and after toggling. No estimate is to be represented as measured savings.

Until those conditions pass, label the checkbox as an opt-in preference and do not claim it is an effective provider quota switch.
