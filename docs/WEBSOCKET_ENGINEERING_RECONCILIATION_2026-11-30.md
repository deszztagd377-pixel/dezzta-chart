# WebSocket engineering reconciliation — 30 November 2026

## Purpose

This addendum records a fresh read-only source and CI evidence check against PR #18. It corrects evidence attribution where older project notes could be read as applying to the current branch head. It does not change the production acceptance score.

## Scope and immutable reference

- Repository: `deszztagd377-pixel/dezzta-chart`
- PR: https://github.com/deszztagd377-pixel/dezzta-chart/pull/18
- Branch inspected: `work/batch134-websocket-evidence-reconciliation`
- Head SHA used for this check: `0df3d90f384a7e93fdbe85618c660db643fdfae2`
- No merge, rebase, force-push, main-branch change, deployment, Cloudflare resource mutation, or paid resource was used.

## Five independent workstreams inspected

### 1. Cloudflare Worker / Durable Object protocol

The synthetic Worker and its Miniflare test source contain a real local-workerd WebSocket path, ticket issuance, authenticated upgrade, durable event replay, ACK acceptance/rejection, duplicate/regression/digest checks, and replay/ACK race scenarios. This is stronger than a design-only document.

Boundary: this is a synthetic local runtime proof harness. It does not connect the live Firebase project, production FastAPI, a market-data provider, a public WSS hostname, or the Android application. It is not production acceptance.

### 2. Backend identity, ticket and entitlement path

Inspected backend source includes a 90-second single-use WebSocket ticket store, series identity binding, Firebase identity verification code using revocation checking, and WebSocket lifecycle/ACK/lease integration in the FastAPI entry point.

Boundary: source inspection is not owner-project Firebase end-to-end evidence. The in-memory ticket store is explicitly non-production; production acceptance still requires the configured shared Redis security client and owner-host validation.

### 3. Browser/client lifecycle and transport ownership

Inspected `CandlestickChart.tsx`, `ohlcvSeriesSupervisorRegistry.ts`, and `ohlcvStreamLifecycle.ts`. The chart acquires a shared supervisor lease keyed to the series, pauses on hidden/pagehide/offline, and resynchronizes on visible/pageshow/online. The registry shares one supervisor for a canonical series and isolates owner callbacks.

Boundary: physical Android WebView process recreation, network handover, background suspension, and real authenticated WSS reconnect have not been exercised on the owner's device. The exact transport implementation must be reviewed together with the registry's imported supervisor module before acceptance.

### 4. CI and release provenance

At the inspected head SHA `0df3d90f384a7e93fdbe85618c660db643fdfae2`, GitHub's combined commit status returned only two Vercel status entries, both labelled success. The workflow-run lookup for that exact SHA returned an empty list.

The successful GitHub Actions run `46351807715` is documented for SHA `7a040ff90eb43f0f9bb6f4512d963bcb50eb5cac`. It must not be described as a run on `0df3d90f384a7e93fdbe85618c660db643fdfae2`. A Vercel status label is not a substitute for the repository's Automated Tests, CodeQL, ARM64 and Secret Audit checks. Previous direct deployment inspection found the referenced Vercel deployments canceled; no new deployment was initiated for this audit.

**Documentation correction required:** the prior delivery specification's sentence saying run #46351807715 is attached to the exact PR #18 head is not supported by the SHA evidence above. The run remains valid evidence for its own SHA only.

### 5. Zero-cost operations and device delivery

No Vercel deployment was initiated. No Cloudflare Worker/DO was deployed or provisioned. No paid runner, domain, market-data subscription, or paid observability service was used. The Android APK workflow remains a separate manual Actions workflow; no APK build or physical-device installation is established by this audit.

## Mathematical quota note

The current synthetic ACK/heartbeat write model in the older specification states 21,600 SQL row writes/day per continuously active consumer-series, before other writes. With the published 100,000 SQL row writes/day Free allowance, the arithmetic quotient is 4.6296..., so the integer ceiling under those simplified assumptions is **4**, not 4.62 users/series as a deployable capacity claim. Four is only a mathematical upper bound, not a safe capacity target; event writes, ticket state, alarms, cleanup, compaction and other account workloads reduce headroom. Actual capacity requires measurement. Do not enable paid overages.

## Acceptance status

- Stage 1: **30/40 provisional**, unchanged by this audit.
- Outstanding Stage 1 criteria: 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39.
- Gate 10: **0/10, closed**.
- Production WebSocket acceptance: **OPEN**.
- Stage 2–6: not authorized until Stage 1 and Gate 10 acceptance sequence is complete.
- Indicator development: not in scope.

## Next engineering gates

1. Identify and review the exact imported supervisor transport module and its tests; do not infer it from the registry.
2. Run the full pinned CI suite on the exact current PR head, not a historical SHA. This connector session exposes no GitHub Actions workflow-dispatch operation; no run can be honestly claimed from this session.
3. Complete Cloudflare target-runtime proof with exact Worker/DO bindings and a reproducible test report before any deployment.
4. Integrate real Firebase revocation/entitlement semantics without weakening the current security checks.
5. Prove target-host Redis TLS/ACL, persistence, restart, backup/restore, public WSS and browser/Android E2E.
6. Keep ACK activation disabled until durable receipt/replay/reconnect and quota headroom are accepted on the real topology.

A missing run, missing owner credential, missing public endpoint, or unperformed device test remains OPEN. This addendum is evidence reconciliation, not a claim that production WebSocket is complete.
