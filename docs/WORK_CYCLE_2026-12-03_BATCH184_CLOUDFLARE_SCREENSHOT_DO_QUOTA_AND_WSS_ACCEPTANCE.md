# Batch 184 — Cloudflare screenshot evidence, Workers Free quota model, and exact-head WebSocket disposition

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
Parent head: `c9672994b82c96302a76d6d7b49ba2a4dd2039cc`
PR #19 remains OPEN / DRAFT / UNMERGED.

## Executive disposition

- Exact-head CI #3071 at parent head `c9672994b82c96302a76d6d7b49ba2a4dd2039cc`: terminal SUCCESS, all 46 workflow steps completed successfully.
- Five Cloudflare dashboard screenshots attached to the current project conversation were inspected directly. They show Workers Free — Active, no payment method on file, no invoices, Billable Usage displaying “No data”, and Spend Limits history displaying “No activity yet” at capture time.
- Cloudflare production ingress is still absent from account inventory. No public WSS endpoint or approved HTTPS origin exists in the account evidence.
- API Worker metadata still reports `usage_model: standard` for the two existing scripts. Official pricing documentation associates Standard usage model with Workers Paid. This metadata is not sufficient to overrule the dashboard subscription view, but the discrepancy is unresolved because Billing Read API requests return 403.
- Durable Objects with SQLite are available on Workers Free under published daily quotas. This is a possible Cloudflare-native architecture direction, not an accepted or deployed replacement for the current Redis-backed backend. It is not an unlimited service and must be load-modelled before selection.
- No application source/configuration, Cloudflare account setting, billing plan, usage model, payment method, secret, provider, or deployment was changed by this batch.

## Lane 1 — Exact-head CI, with purpose-level interpretation

Run #3071: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47043477524

- Tested SHA: `c9672994b82c96302a76d6d7b49ba2a4dd2039cc`
- Workflow result: completed / success.
- Job `Test and Build`: completed / success.
- All 46 workflow steps: completed / success.

The workflow included:
- full reachable Git-ref/history secret scan;
- work-branch deployment exclusion and Cloudflare production-ingress exposure guard;
- frontend dependency audit, unit tests, secret scan and build;
- Cloudflare ingress proxy contract tests and isolated synthetic Worker runtime;
- Tunnel Compose validation;
- Android host preflight and immutable preview publisher checks;
- FastAPI WebSocket proof-of-concept tests;
- Redis TLS CA/hostname fixture;
- backend test suite;
- synthetic ACK/outbox/metrics benchmarks;
- backend container build and smoke test;
- container vulnerability report and final enforcement gates.

Interpretation: CI establishes that these repository checks and isolated fixtures passed on this exact SHA. It does not create a public Worker, configure a real origin, connect owner Firebase or external Redis, activate a market-data source, or test a physical Android device. The commit for this batch is documentation-only; no new application test is claimed.

## Lane 2 — Direct inspection of five Cloudflare screenshots

The following image files were attached in this project conversation and inspected:

1. `Screenshot_20261203-120533.jpg`
   - Subscriptions view shows the product row `Workers Free` with status `Active`.
   - The same screen shows `No payment method on file`.
   - The page also displays an offer to upgrade to Workers Paid for $5/month plus usage. No upgrade was selected.

2. `Screenshot_20261203-120608.jpg`
   - Billing view with the Billable Usage tab selected.
   - This image is a navigation/context view; it is not itself a numeric usage statement.

3. `Screenshot_20261203-120611.jpg`
   - Billable Usage, current month, daily view displays `No data`.

4. `Screenshot_20261203-120619.jpg`
   - Spend Limits history displays `No activity yet`.

5. `Screenshot_20261203-120625.jpg`
   - Invoices view displays `No invoices` and states the account currently has no invoices.

These images establish what the dashboard displayed at the time of capture. They do not establish a lifetime guarantee, exclude every separately billed Cloudflare product, or guarantee that future usage will always remain inside free allowances.

Cloudflare's documentation says Billable Usage is available to Pay-as-you-go accounts and shows usage-based overages, not fixed-fee subscriptions. Therefore the “No data” view must be interpreted narrowly: it is evidence of no billable usage data shown in that dashboard view at capture time, not a universal proof of zero possible future charges.

## Lane 3 — Billing/API discrepancy and safe interpretation

Read-only account inventory currently lists:
- `dezzta-chart-runner-relay`
- `dezzta-chart-wss-lifetime-probe`

It does not list `dezzta-chart-production-ingress`.

The two listed Worker script records contain `usage_model: standard`. Cloudflare's official pricing documentation states that users on Workers Paid have access to the Standard usage model. The owner-provided dashboard screenshots, however, show Workers Free — Active and an upgrade offer.

Read-only requests to billing profile, billing history, billable usage and subscriptions returned HTTP 403 because this connection lacks Billing Read. No permission change was attempted.

Decision:
- Treat the dashboard screenshots as positive evidence that the account subscription screen displayed Workers Free — Active at capture time.
- Treat `usage_model: standard` as an unresolved Worker metadata discrepancy, not as conclusive proof that the account has a Paid subscription.
- Do not change the usage model or plan to investigate.
- Do not deploy production ingress until the plan/usage-model discrepancy and the exact billing state can be reconciled through authorized read-only evidence.
- No billing setting, payment method, subscription or account permission was changed.

## Lane 4 — Cloudflare Free capacity model, including Durable Objects

Official documentation currently lists the following Workers Free limits:
- 100,000 Worker requests per day.
- 10 ms CPU time per invocation.
- 128 MB memory.
- 50 subrequests per invocation.

For a standard Worker proxy, the initial WebSocket upgrade is one HTTP request. Messages on an already-established Worker-proxied WebSocket do not each count as new Worker HTTP requests. Outbound data transfer still matters to application capacity and provider/network constraints.

Cloudflare Durable Objects are separately metered, but SQLite-backed Durable Objects are available on Workers Free. Published Free allowances include:
- 100,000 Durable Object requests per day, including HTTP, RPC, WebSocket messages and alarms.
- Incoming WebSocket messages use a 20:1 request-counting ratio for compute request billing.
- 13,000 GB-seconds of duration per day.
- 5 million SQLite row reads per day.
- 100,000 SQLite row writes per day.
- 5 GB total SQLite stored data.

On Workers Free, exceeding a free allowance causes further operations of that type to stop until the allowance resets; this is not a reason to upgrade. A Durable Object that cannot hibernate can consume duration while idle. Hibernation is required for an economical long-lived socket design, but does not remove request, row-write, storage, or active-handler CPU limits.

A simplified upper-bound request calculation illustrates why the seconds toggle remains useful:
- One inbound message per second for one continuously connected client is 86,400 messages/day.
- At the documented 20:1 Durable Object message ratio, that is 4,320 request-equivalents/day, before connection setup, RPC, HTTP and alarm traffic.
- 20 such clients at one inbound message/second would be 86,400 request-equivalents/day before overhead.
- 24 such clients would exceed 100,000 request-equivalents/day before overhead.

This is a deliberately conservative planning illustration, not a capacity promise. Actual DO message direction, event-handler execution time, number of objects, connection count, SQLite writes and hibernation behavior must be measured against the implemented design. Outbound WebSocket messages are not charged as incoming messages under the cited DO pricing rule, but the server still has execution and bandwidth constraints.

Architecture decision: SQLite-backed Durable Objects are a potential zero-plan-cost Cloudflare-native path for a future DO-based transport/store. They are not a drop-in replacement for the existing FastAPI + Redis architecture. Replacing Redis with DO would require a separate migration, protocol compatibility, transactional replay/ACK design, and exact runtime E2E. No namespace or Worker was created, and no architecture migration was made in this batch.

## Lane 5 — Source, protocol and client acceptance boundary

The exact-head source audit confirms:
- Cloudflare ingress source has exact route/method/query allowlists, rejects credential-like query parameters, requires an HTTPS public-looking origin, filters forwarded headers, preserves the authorization and browser Origin headers, and passes through the upstream WebSocket handshake.
- The configured origin is absent; the Worker fails closed with 503 until it is supplied.
- The checked-in Wrangler manifest has `workers_dev: true`, `preview_urls: false`, and observability disabled. This is source configuration, not deployment evidence.
- Backend source includes ticket identity, Redis shared guard, canonical OHLCV stream, bounded replay, cursor continuity, snapshot receipt, ACK lease and reconnect/resnapshot paths.
- CI Redis TLS evidence uses an isolated fixture, not an owner-controlled persistent Redis host.
- Seconds-based timeframes remain OFF by default with an empty verified-live allowlist.
- Existing synthetic Worker/echo tests validate transport contracts only; they do not establish live market data.
- Databento adapter remains explicitly unverified against the real SDK and blocked by ZERO MONEY production configuration.
- No permanent-zero-cost market-data source with approved display/redistribution rights has been accepted.
- No physical Android foreground/background, network handover, process restart or resnapshot acceptance has been recorded.

## Production WSS acceptance — not yet complete

The following evidence is still required before claiming WebSocket Production 100%:
1. Confirmed no-cost Cloudflare account and Worker usage model, with no Paid subscription or auto-converting trial.
2. A selected zero-cost runtime and persistent state arrangement whose quotas and terms have been checked. If considering Durable Objects, first complete a DO-vs-Redis migration proof without creating production resources.
3. A real HTTPS origin and a public WSS handshake against the actual origin.
4. Owner Firebase identity, ticket expiry, one-time use, entitlement and revocation E2E.
5. Persistent state restart, replay, ACK, cursor-gap, retention-floor and reconnect E2E on the selected production persistence layer.
6. A real market-data source with documented free-use and redistribution/display rights, and a validated provider SDK handshake.
7. Android physical-device lifecycle acceptance.
8. Quota/load/retention tests with an enforced stop-before-paid policy.

## Stage and deadline governance

- Stage 1 remains 30/40 provisional; this batch awards no Stage 1 points.
- Gate 10 remains 0/10 and locked.
- Stages 2–6 remain locked until Stage 1 reaches 40/40 and the owner explicitly authorizes the transition.
- Indicators and Scanner Pair remain deferred.
- Final APK remains Stage 6 only.
- No Cloudflare/Vercel deployment, no merge, no resource creation, no provider activation, no billing mutation, no paid trial, and no secret access.
- From 3 December 2026 to 24 December 2026: 21 calendar days remain.

## Final disposition

**Repository CI: GREEN for its 46 executed workflow steps. Dashboard Workers Free label: CONFIRMED from the five attached screenshots at capture time. Account-wide zero-cost certification: NOT COMPLETE because the Worker usage-model metadata and Billing Read evidence remain unresolved. Public production WSS: NOT ACCEPTED.**

This report deliberately separates dashboard evidence, repository evidence, source-level readiness and owner-environment production acceptance.
