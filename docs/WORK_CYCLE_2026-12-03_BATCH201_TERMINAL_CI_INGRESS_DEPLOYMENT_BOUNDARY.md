# Batch 201 — terminal CI purpose review and Cloudflare ingress deployment boundary

Date: 3 December 2026
Branch: work/batch144-fresh-trivy-container-gate
PR: #19 — OPEN / DRAFT / UNMERGED
Source branch HEAD at inspection: 58ceba532e29f7f005722743955f34cd218c9a68

## Lane A — terminal CI evidence

Run #3116: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47117396686
- Run ID: 47117396686; run number 3116.
- Tested SHA: 969df73f2b46b8c506c71a044660e352ac53a1b8.
- Terminal state observed 3 December 2026: COMPLETED / SUCCESS.
- All 48 job steps completed successfully.
- Purpose-level coverage includes: full reachable Git refs secret scan; no-deployment work-branch policy; Cloudflare ingress exposure policy; frontend dependency audit, tests and build; ingress proxy contract; isolated synthetic Worker/workerd proof; Tunnel Compose validation; Durable Object hibernation/alarms/per-series isolation; Android host preflight and immutable preview publisher tests; FastAPI WebSocket POC; Redis TLS CA/hostname fixture; backend tests; bounded synthetic outbox and metrics benchmarks; dependency audit; container build/smoke; Trivy scan and fresh report enforcement.
- Interpretation: this is terminal CI success for the tested SHA and listed test purposes. It is not production WSS acceptance, public-origin reachability, real provider data acceptance, Android physical-device E2E, or account billing certification.

Run #3117: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47118400270
- Run ID 47118400270; run number 3117.
- Tested SHA: 58ceba532e29f7f005722743955f34cd218c9a68 (exact HEAD at inspection).
- Latest observation: IN_PROGRESS; 27/46 job steps complete, Redis TLS fixture active, 18 pending, no failed completed steps.
- Do not claim terminal success until GitHub reports completed/conclusion.

## Lane B — Cloudflare ingress deployment configuration

Inspected cloudflare/production-ingress/wrangler.jsonc:
- Worker name: dezzta-chart-production-ingress.
- Entry point: worker.mjs.
- Compatibility date: 2026-12-01.
- workers_dev=true; preview_urls=false; observability.enabled=false.
- This configuration permits a workers.dev hostname to be assigned when the Worker is deployed. It does not prove the Worker is deployed, the hostname exists, a public route is reachable, or the upstream origin is operational.
- The ingress worker source validates the configured upstream origin as HTTPS and rejects workers.dev upstream hostnames, local/private address patterns, credentials, query, fragment, and non-root paths. This is a proxy-origin guard, not proof of a real origin.
- The origin WebSocket fixture is explicitly synthetic: it accepts only synthetic:DEMO:WSS:1m and a test-only bearer value, then echoes messages. It is suitable for contract testing only and must not be represented as market data.
- No deployment was executed; no Cloudflare resource, DNS, Tunnel, secret, billing setting, usage model, or Vercel project was changed.

## Lane C — production acceptance and physical-device boundary

The production acceptance runbook requires owner-controlled public HTTPS/WSS health and handshake, correct route/origin TLS, reconnect, edge/origin logs, owner Firebase entitlement E2E, Redis TLS/ACL on target host, Android WebView lifecycle on a physical device, backup/restore, soak/load, rollback, and exact-SHA evidence. CI fixtures do not satisfy these owner-environment gates.
- Public WSS origin and real provider feed remain NOT ACCEPTED.
- Redis production TLS/ACL remains NOT ACCEPTED; CI only validates an isolated fixture.
- Android physical-device lifecycle E2E remains NOT RUN.
- No APK was generated; APK remains Stage 6 only.

## Lane D — Scanner Pair boundary

Existing scannerPairMath.ts and scannerPairMath.test.ts remain a deterministic, descriptive close-to-close comparison foundation. Tests cover percentage return, missing/duplicate/invalid base, invalid prices, stale/future/reversed/skewed timestamps, malformed identity, UUID case normalization and stable sorting.
- No order-book depth, spread, executed-volume, liquidity provider, live feed or Scanner UI integration was found in this module.
- Resting displayed orders are not proof of future price movement. Scanner output must be descriptive and source/timestamp/freshness-aware, not predictive or a trade recommendation.
- No indicator development or trading signal implementation was performed.

## Lane E — zero-cost and release controls

- CI enforces no-deployment policy on this work branch and Cloudflare ingress exposure policy.
- No production deployment, Vercel deployment, paid plan, trial, billing write, usage-model write, secret change, DNS/Tunnel/DO creation or provider subscription was performed.
- Cloudflare Free account-wide lifetime zero-cost remains UNVERIFIED. Existing dashboard evidence and API usage_model=standard metadata are not equivalent; Billing API reads previously returned 403. No account-level lifetime cost guarantee can be inferred.
- Workers Free and other provider free tiers have quotas; zero-cost feasibility requires a compatible, legally usable data provider and runtime within quotas. No such real market-data provider has been accepted yet.

## Lane F — stage control and deadline

- 3 December 2026 to 24 December 2026: 21 calendar days.
- Stage 1: 30/40 provisional; this batch grants no new acceptance credit.
- Gate 10: 0/10, locked.
- Stage 2–6: locked pending Stage 1 40/40, Gate 10 validation and explicit owner authorization.
- PR #19 remains OPEN / DRAFT / UNMERGED.
- Production WebSocket: NOT ACCEPTED.
- Scanner Pair: foundation only.
- Final APK: not generated; Stage 6 only.

## Next evidence-driven work

1. Poll Run #3117 to terminal and inspect every completed step plus conclusion.
2. Determine a real, no-cost Cloudflare workers.dev ingress route without deploying or consuming production quota; require proof of a live upstream origin before any activation.
3. Resolve backend hosting feasibility on a phone-only workflow and verify provider compatibility/licensing and permanent zero-cost terms before choosing a source.
4. Reconcile current Cloudflare plan, subscriptions and billable usage through authorized read-only evidence; never infer from usage_model alone.
5. Keep production activation, Gate 10 and Stage 2 locked until their acceptance evidence exists.
