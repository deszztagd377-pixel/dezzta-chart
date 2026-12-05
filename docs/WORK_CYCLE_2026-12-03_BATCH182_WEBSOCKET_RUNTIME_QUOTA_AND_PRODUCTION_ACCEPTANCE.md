# Batch 182 — WebSocket runtime quota, five-lane production acceptance and zero-cost boundary

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
PR: #19 — OPEN / DRAFT / UNMERGED
Parent head inspected: `ff490fe5653737e996d1325a34267078e79270d7`
CI: GitHub Actions run #3069, exact parent SHA, completed / success:
https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47040606507

This is a source/configuration and official-documentation reconciliation. This batch does not deploy, activate a provider, change billing, alter account settings, modify secrets, merge the PR, or release an APK.

## Executive disposition

- Exact-parent repository CI: GREEN for the checks actually executed.
- Cloudflare Worker proxy contract: GREEN in isolated tests; not deployed.
- Backend WebSocket protocol/auth/replay: GREEN for repository test evidence; owner environment E2E not accepted.
- Public production WSS: NOT ACCEPTED; production ingress Worker is absent from the account inventory and has no configured origin.
- Real market-data provider: NOT ACCEPTED; Databento wrapper is explicitly unverified against the real SDK and paid-provider activation is blocked by ZERO MONEY.
- External durable Redis: NOT ACCEPTED; CI proves a disposable TLS/ACL/AOF fixture only.
- Firebase owner-project E2E and physical Android lifecycle: NOT ACCEPTED.
- ZERO COST: hard guard remains active; account-wide billing cannot be independently certified through the connected Cloudflare authorization because Billing Read calls previously returned 403.
- Stage 1 remains 30/40 provisional; Gate10 remains 0/10 locked; Stages 2–6 remain locked.
- From 3 December to 24 December 2026: 21 calendar days remain.

## Five work lanes

| Lane | Source and test evidence | Acceptance status |
|---|---|---|
| 1. Cloudflare ingress / WSS | Strict route, method, query and header allowlists; HTTPS origin validation; loop prevention; Origin and Authorization preservation; WebSocket handshake pass-through; oversized URL/query limits. Worker and Wrangler contract tests passed in CI #3069. | GREEN — repository contract. AMBER — public deployment/origin handshake not accepted. |
| 2. Backend identity / ticket / authorization | Firebase verifier calls Admin verification with `check_revoked=True`; short-lived single-use WebSocket ticket (90 seconds); ticket can bind exact Origin and canonical series; subscription rechecks instrument mapping, calendar identity and entitlement; second-based intervals fail closed. | GREEN — source contract. AMBER — owner Firebase project issuance/expiry/revocation E2E not run. |
| 3. Stream / durability / reconnect | Snapshot, durable cursor, replay boundary, bounded queues, overflow-to-resnapshot, ACK lease/fencing and Redis TLS/ACL/AOF test fixture exist. | GREEN — isolated CI fixtures. AMBER — owner-hosted durable Redis replay/reconnect and cross-process acceptance absent. |
| 4. Real upstream data | Provider adapter module explicitly labels its real SDK behavior UNVERIFIED; current adapter tests inject a fake SDK. Production configuration rejects Databento key/live/historical activation. No replacement feed has been accepted for exact instrument coverage, operating cost and display/redistribution rights. | AMBER — no real provider handshake or first validated production bar. |
| 5. Cost / Android / release | Production ingress observability is disabled; no Worker vars/secrets/DO bindings in the production ingress manifest; seconds OFF with empty allowlist; work/* Vercel deployment guard exists; no deploy or APK release. | GREEN — repository safety defaults. AMBER — account billing reconciliation and physical Android lifecycle acceptance absent. |

## Important Cloudflare quota correction

Official Cloudflare documentation states:

1. WebSockets are supported on all Cloudflare plans.
2. One WebSocket connection counts as one HTTP request at its initial upgrade. Messages exchanged over that established connection are not each counted as new HTTP requests.
3. Outbound data from Cloudflare to the client contributes to bandwidth measurement.
4. Workers Free currently lists 100,000 requests/day and 10 ms CPU per HTTP request.
5. HTTP-triggered Workers have no hard wall-time limit while the client remains connected, but runtime updates can terminate existing connections after a grace period of up to 20 minutes; crashes or shutdowns can interrupt sooner. Clients must reconnect and restore state.

Implication for DEZZTA CHART:
- A 1s/5s/15s stream does not create one new Worker HTTP request for every market-data message.
- Faster intervals do increase message volume, backend processing, upstream/provider consumption and outbound bandwidth.
- Reconnects create new upgrade requests and must use bounded exponential backoff with jitter.
- Do not force a reconnect every 20 minutes. The documented 20-minute period is a maximum runtime-update grace period, not a periodic connection TTL.
- The existing seconds switch is still a valid provider/backend throughput guard, but it is not a direct per-message Workers request quota switch.

Official references:
- https://developers.cloudflare.com/network/websockets/ (request and bandwidth measurement; WebSockets available on all plans)
- https://developers.cloudflare.com/workers/platform/limits/ (Free request/CPU limits; runtime update grace period)
- https://developers.cloudflare.com/workers/runtime-apis/websockets/ (WebSocket lifecycle and reconnect guidance)

## Exact production ingress inspection

At the parent head:
- `cloudflare/production-ingress/wrangler.jsonc` names `dezzta-chart-production-ingress`.
- `workers_dev: true`; `preview_urls: false`.
- `observability.enabled: false`.
- No `vars`, `secrets`, `routes`, or Durable Object bindings are configured.
- `worker.mjs` returns HTTP 503 `production_origin_unavailable` if `PRODUCTION_ORIGIN_URL` is absent or invalid.
- Prior read-only account inventory listed `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`, but not `dezzta-chart-production-ingress`.

This is deliberately fail-closed. Do not invent an origin, deploy the Worker, or activate a tunnel to manufacture a green status. The user has stated a new Workers Free screenshot will be supplied when upload limits permit; no re-upload is requested in this batch. Earlier Batch179 documentation records the dashboard's Workers Free Active label, but API billing reconciliation remains unresolved.

## ZERO COST / billing audit boundary

Inspected dependency manifests at the exact parent head:
- Frontend runtime dependencies: Firebase client SDK, lightweight-charts, Lucide, React and React DOM.
- Backend dependencies: FastAPI, Uvicorn, Databento SDK, Firebase Admin, Redis client and cryptography.
- No checkout/payment provider dependency is declared in these manifests. This is a manifest-level check, not proof that no billing-related logic exists anywhere in all source files or Git history.
- Databento remains disabled for production by the zero-money configuration guard.
- No payment method, plan, trial, billing profile, usage model or subscription was changed.

Cloudflare account Billing Read endpoints previously returned 403. Observability zero-event data is not a substitute for invoice/subscription access. A Workers Free label is evidence of the displayed plan at capture time, not a lifetime cost guarantee. Free quotas and provider terms can change. Do not activate any paid product, auto-converting trial, or payment path.

## Test interpretation

Run #3069 completed successfully at exact parent SHA `ff490fe5653737e996d1325a34267078e79270d7`. It includes repository tests for:
- Cloudflare production ingress proxy contract and isolated Worker runtime;
- backend tests and FastAPI WebSocket POC;
- Redis TLS/CA/hostname/ACL/AOF fixture;
- synthetic ACK/outbox/metrics benchmarks;
- container build/smoke and fresh Trivy report enforcement;
- secret scanning and deployment policy.

Synthetic fixtures prove deterministic code contracts only. They are not a live provider, public production WSS, owner Firebase, external Redis, or physical Android test.

## Next execution order

1. Keep current CI-green exact head and preserve the source/zero-cost guard.
2. Close any remaining repository-side ticket-renewal, Origin and reconnect tests only where a concrete missing contract is identified.
3. Select an infrastructure design that remains within verified free quotas without adding an external paid backend or Redis. Do not activate Upstash or another provider merely because a free tier exists; its free limits, persistence, SLA and upgrade path must be assessed before use.
4. Confirm a data source is compatible with the current instrument universe and documented display/redistribution rights before writing an adapter. Do not replace real data with synthetic payloads.
5. Owner Firebase, external persistence and public WSS acceptance must be scheduled for the permitted activation window; no deployment is made in this batch.
6. Prepare phone-only Android lifecycle checks (foreground/background, network loss, reconnect, process restart, fresh snapshot) for the user's single Android device. No PC/laptop is assumed.
7. Close WebSocket acceptance only when all required evidence is available. Then evaluate Gate10; no automatic transition to Stage 2.

## Non-actions

No Cloudflare deployment, Worker creation, DNS/route mutation, tunnel activation, Vercel deployment, provider activation, paid trial, payment method, billing permission change, secret read/write, PR merge, Gate10 validation, Stage transition, indicator development, Scanner Pair implementation, or APK release.

**Final disposition: exact-parent CI GREEN; source contracts substantially implemented; production WSS remains NOT ACCEPTED. No Stage 1 points awarded by this batch.**
