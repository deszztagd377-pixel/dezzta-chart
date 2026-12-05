# Batch 173 — WebSocket zero-money guard and CI verification

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN, DRAFT, UNMERGED  
Code commit: `e971800bbc63e8ba8aca6b4df209a1b15d135f05`  
CI run: [#47005979498](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47005979498)  
CI result: **SUCCESS**, job `Test and Build`, all 46/46 steps completed.

## 1. Scope and change made

This batch adds explicit regression coverage for the production ZERO MONEY provider gate in `backend/tests/test_config.py`.

The new tests verify:
- Production settings reject a non-empty paid-provider credential.
- Production settings reject live-provider activation.
- Production settings reject historical-provider activation.
- Production settings remain valid with the provider unconfigured and disconnected, provided the required production identity and Redis TLS configuration are present.

No provider was enabled. No credential was added. No account, billing, Worker, deployment, DNS, Tunnel, Redis, Firebase, Vercel, or payment setting was changed.

## 2. CI evidence — exact commit

Run [#47005979498](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47005979498):
- Head SHA: `e971800bbc63e8ba8aca6b4df209a1b15d135f05`
- Run number: `3052`
- Terminal status: `completed`
- Conclusion: `success`
- Job: `Test and Build`
- Steps: 46/46 completed
- Steps with a non-success conclusion: 0

The run includes repository secret scanning, Cloudflare ingress contract tests, local workerd runtime tests, Durable Object tests, frontend unit tests/build, Android host-preflight tests, FastAPI WebSocket POC tests, Redis TLS fixture tests, backend tests, container build/smoke test, dependency audit and Trivy container scan.

**Scope qualification:** this is repository/CI evidence. It does not prove public production WSS, a real provider session, owner Firebase/Redis acceptance, or a physical Android lifecycle test.

## 3. Five WebSocket workstreams

| Workstream | Status | Evidence / remaining acceptance |
|---|---|---|
| Client transport and lifecycle | GREEN — repository tested | Authenticated ticket flow, heartbeat, renewal, sequence/cursor validation, reconnect and snapshot recovery are present in source and covered by repository tests. Physical Android acceptance remains open. |
| Backend ticket/authentication and OHLCV pipeline | GREEN — repository tested | Backend WebSocket and provider lifecycle suites pass in CI. Owner Firebase identity, entitlement, revocation and public-origin E2E remain open. |
| Cloudflare ingress | GREEN — isolated runtime tested | Exact route/method/query allowlist, HTTPS origin validation, credential-query rejection, header filtering and WebSocket handshake/frame proxy are tested in Node/workerd. Public ingress has not been deployed or accepted. |
| Provider and real market-data ingestion | AMBER — production source not accepted | Provider-neutral lifecycle and ingestion interfaces exist. Current external provider integration is not approved under ZERO MONEY; no permanent zero-cost source compatible with the approved ES/NQ/GC futures scope has been accepted. No synthetic feed may be labelled as real market data. |
| Zero-cost, quota and billing guard | GREEN — repository guard tested; account certification open | Production rejects paid-provider credentials/flags; second-based intervals remain OFF by default with an empty allowlist. Account-wide Cloudflare billing reconciliation remains unavailable through the current read-only connector. The owner-provided Workers Free screenshot is still separate evidence and can be appended when supplied. |

## 4. Important distinction: real WebSocket vs real market data

The repository contains a real WebSocket transport implementation and a Cloudflare ingress proxy contract. The isolated workerd test also verifies bidirectional WebSocket frames through a test origin.

That does **not** mean the application currently receives a real production market-data feed. The local echo fixture is a transport test only. A production feed still requires:
1. A provider with documented permanent zero-cost terms and suitable display/redistribution rights.
2. Compatibility with the approved instrument catalog and OHLCV normalization.
3. A real provider handshake and first validated bar.
4. Public HTTPS/WSS ingress connected to the real backend.
5. Firebase authentication, entitlement and Redis durability verified end-to-end.
6. Reconnect, gap recovery, stale-data and Android network-lifecycle acceptance.

No provider subscription, paid trial, payment method, or deployment is authorized by this batch.

## 5. Cloudflare Free capacity and runtime lifecycle

Official Cloudflare documentation:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers WebSocket runtime: https://developers.cloudflare.com/workers/runtime-apis/websockets/
- Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/

The current Workers Free limits page documents 100,000 requests/day and 10 ms CPU per invocation. Cloudflare also documents that WebSocket connections can be interrupted during runtime updates or process shutdown; clients must reconnect and restore state. This supports a bounded architecture, not an unlimited-uptime promise.

The app must retain:
- reconnect with bounded backoff and jitter;
- fresh authentication ticket on reconnect;
- validated snapshot/watermark before accepting incremental updates;
- cursor-based replay and gap-triggered resnapshot;
- second-based timeframes OFF until a source and quota budget are explicitly approved.

A Worker spending limit is not represented as a guaranteed hard invoice cap. No usage-model, plan, spend policy or billing setting was changed.

## 6. Stage governance and deadline

- Date reviewed: 3 December 2026.
- Target: 24 December 2026.
- Calendar time remaining: 21 days.
- Stage 1: **30/40 provisional**; this batch does not award additional Stage 1 points.
- Gate 10: **0/10, locked**.
- Stages 2–6: locked pending Stage 1 acceptance at 40/40 and explicit owner authorization.
- Final APK: Stage 6 only.
- Indicators: no development.
- Scanner Pair: not started; remains deferred. No directional market prediction or trading signal is included in this batch.
- No Vercel deployment, Cloudflare deployment, provider activation, paid subscription, trial, payment method, account setting change or PR merge occurred.

## 7. Next execution order

1. Keep the production provider gate closed while no permanently zero-cost, rights-compatible feed is accepted.
2. Complete source-level contract checks for the real provider adapter without enabling paid credentials or synthetic data.
3. Keep Cloudflare ingress configuration and deployment untouched until the Workers Free evidence and request/CPU budget are reconciled.
4. Prepare a public-ingress E2E acceptance package that can be run only after an approved origin and zero-cost route exist.
5. Validate owner Firebase/Redis and Android evidence before claiming production readiness.
6. Only after the WebSocket acceptance checklist is genuinely complete, proceed to Gate 10 review; do not award Stage 1 points from CI alone.

**Final disposition:** the new ZERO MONEY regression tests are committed and the exact code SHA is CI-green. WebSocket source/CI readiness is materially stronger, but production WebSocket is not yet 100% accepted because a permitted real provider, public WSS endpoint and owner-environment E2E evidence are still absent.
