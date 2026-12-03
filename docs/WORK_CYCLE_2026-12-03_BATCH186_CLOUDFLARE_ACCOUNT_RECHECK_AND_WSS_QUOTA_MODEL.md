# Batch 186 — Cloudflare account read-only recheck and WebSocket quota model

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
Parent: Batch 185, commit `70db2862efad3a35b48d3c379ab6131668942871`
PR #19 remains OPEN / DRAFT / UNMERGED.

## Executive result

This batch closes five distinct inspection lanes and adds a quantitative Cloudflare Free-plan capacity model. It does not claim public production WSS acceptance.

- Exact-head repository CI on Batch 185: GREEN (run #3073, 48/48 returned job steps).
- Production ingress Worker in the connected Cloudflare account: NOT PRESENT (read-only API inventory returned 404 for its settings/deployments).
- Cloudflare billing profile/subscriptions/history API: NOT READABLE by the current connection (HTTP 403; Billing Read scope absent).
- Existing Worker settings: both listed scripts report `usage_model: standard`. Cloudflare's current pricing documentation says Standard is available to Workers Paid accounts. This conflicts with the owner-provided dashboard screenshot showing Workers Free — Active; it remains unresolved and must not be interpreted as proof of a free account or as proof of an invoice.
- No Cloudflare/Vercel deployment, subscription mutation, usage-model change, payment change, secret read, provider activation, merge, or APK release was performed.

## Lane 1 — Live account inventory and billing read

Read-only Cloudflare API inspection:

1. `GET /accounts/{account_id}/workers/scripts` succeeded and returned exactly two scripts:
   - `dezzta-chart-runner-relay`
   - `dezzta-chart-wss-lifetime-probe`
2. `dezzta-chart-production-ingress` does not exist in the account inventory. Its settings and deployments endpoints returned 404.
3. Both existing Worker `/settings` responses report `usage_model: standard`.
4. The runner relay settings report observability enabled and two secret bindings by name. Secret values were not requested, retrieved, or printed.
5. The WSS lifetime probe settings have no bindings. It remains a probe, not the production ingress or a provider data feed.
6. Billing profile, account subscriptions, and billing history endpoints returned HTTP 403 with the explicit message that the connected authorization lacks Billing Read.

No write endpoint was called.

### Interpretation of the Free / Standard discrepancy

Cloudflare's official Workers pricing page says the Free plan is the default, Workers Paid has a minimum $5/month subscription, and the Standard usage model is available to Workers Paid users. Therefore the screenshot and API metadata conflict. The screenshot is valid evidence of what the dashboard displayed at capture time; the API result is valid evidence of the two script settings. Neither evidence source can be silently discarded.

Until Cloudflare Billing Read evidence or a fresh account dashboard view reconciles this, account-wide zero-cost certification remains NOT COMPLETE. Do not change usage model, plan, subscription, or payment method to try to resolve it.

## Lane 2 — Worker ingress contract and runtime evidence

Source inspection at the parent SHA confirms:

- Only `GET /health`, `POST /v1/auth/websocket-ticket`, and `GET /ws/market-data` are exposed.
- Route methods, query keys, duplicate parameters, credential-like query keys, URL length, query value length, and WebSocket Upgrade are checked.
- The configured upstream must be HTTPS and pass hostname/path/credential restrictions.
- The proxy removes untrusted forwarding headers and cookies, preserves browser Origin and the Authorization/WebSocket handshake headers needed by the backend, and uses manual redirect handling.
- Missing origin returns HTTP 503; upstream connection exceptions return a generic HTTP 502 without exposing internal details.
- The Wrangler manifest uses workers.dev, disables preview URLs and observability, and declares no DO/KV/R2/D1/Queue/Hyperdrive bindings.

The repository's existing Miniflare test exercises the proxy inside the local workerd runtime, including HTTP forwarding, header filtering, WebSocket handshake, bidirectional echo, upstream close propagation, and a fresh connection after origin restart. CI #3073 ran the pinned workerd test script successfully. This is stronger than a pure mocked unit test, but the origin used by that test is a local synthetic fixture, not the public production backend.

## Lane 3 — Client lifecycle and seconds toggle

Source inspection confirms the seconds toggle is a local persisted preference and is OFF by default. Opting in does not provision a provider or create a production data entitlement. The verified-live seconds timeframe allowlist remains empty, so an unverified seconds feed cannot be selected.

The chart lifecycle supervisor responds to page visibility, pagehide/pageshow, online/offline, and active chart tab state. It releases the stream when inactive/background/offline and reacquires through the authenticated supervisor when foreground/online. Existing lifecycle tests exercise these browser events and retained verified bars.

These are source and automated browser-test findings. Physical Android acceptance remains open.

## Lane 4 — Cloudflare quota arithmetic for a DO-backed WebSocket alternative

Cloudflare's published Workers Free and SQLite-backed Durable Objects allowances currently include:

- Workers Free: 100,000 inbound Worker requests/day and 10 ms CPU per invocation.
- Durable Objects Free: 100,000 DO requests/day, 13,000 GB-s/day, 5 GB total SQLite storage, 5 million SQL rows read/day, and 100,000 SQL rows written/day.
- DO WebSocket billing: connection creation is a request; outgoing WebSocket messages and protocol pings are not charged as requests; incoming WebSocket application messages use a 20:1 ratio for request billing.
- DO duration is based on active JavaScript execution and non-hibernatable idle time. WebSocket Hibernation can reduce idle duration, but active event handlers still consume duration.

### Simplified incoming-message budget

Assumption: each continuously connected client sends one application-level inbound message/ACK every second; ignore ticket, reconnect, snapshot, SQL, alarms, and other requests. This isolates only the message component, so real capacity is lower.

Formula:

`DO request units per client per day = inbound messages per day / 20`

| Active window | Inbound messages/client/day | DO request units/client/day | 100,000-unit theoretical client ceiling |
|---|---:|---:|---:|
| 8 hours/day | 28,800 | 1,440 | 69 |
| 24 hours/day | 86,400 | 4,320 | 23 |

For a one-minute ACK cadence:

- 8 hours/day: 480 incoming messages/day = 24 request units/client/day; theoretical ceiling 4,166 clients.
- 24 hours/day: 1,440 incoming messages/day = 72 request units/client/day; theoretical ceiling 1,388 clients.

These are mathematical ceilings, not safe capacity targets. Real limits must reserve budget for connection creation, ticket/snapshot/subscribe RPC or HTTP calls, replay, retries, persistence writes, and other DO operations. A 1-second timeframe with per-update client ACK is especially quota-intensive. Server-to-client outbound market-data frames alone do not create the same 20:1 DO request charge; client-originated application messages do.

### Duration cross-check

At 128 MiB (0.125 GiB) allocated per active DO, the 13,000 GB-s/day allowance corresponds to 104,000 aggregate active DO-seconds/day, before accounting for actual execution and hibernation behavior. One continuously active DO would consume 10,800 GB-s/day; two such continuously active DOs would exceed 13,000 GB-s/day. This is a deliberately conservative continuous-activity illustration, not a claim that a correctly hibernating DO remains active for the full socket lifetime.

### Decision

Do NOT migrate production tickets/replay to Durable Objects merely because SQLite DOs are available on Free. A DO-based design is technically possible but its request, duration, SQL-write, storage, and hibernation budgets need a measured load model and an explicit quota stop policy. The current FastAPI/Redis architecture is not a drop-in DO replacement. No migration or binding was added in this batch.

## Lane 5 — Billing guard and zero-cost acceptance

Cloudflare documentation clarifies:

- The Billable Usage dashboard is only available to Pay-as-you-go accounts with Billing Read permission. Its “No data” state is not universal proof of no charges for every account type.
- The Workers Paid plan has a $5/month minimum.
- Workers Free over-limit behavior is bounded by published free quotas; do not infer that a spend limit is a guaranteed invoice cap.
- The existing runner relay's observability setting is enabled. It is not the production ingress Worker. No settings were changed.

The user-provided screenshots from Batch 184 remain capture-time evidence: Workers Free — Active, no payment method shown, no invoices shown, Billable Usage “No data”, and Spend Limits “No activity yet”. They do not resolve the current API Standard usage-model discrepancy.

## Production WebSocket acceptance

Public production WSS remains NOT ACCEPTED until all of the following are proven against a real public origin and owner-controlled production dependencies:

1. Resolve the Cloudflare Free versus Standard usage-model discrepancy with authorized billing evidence.
2. Select a permanent no-cost runtime and persistence design; verify quotas and a fail-closed stop condition.
3. Configure a real HTTPS origin and deploy the ingress only after the zero-cost gate is satisfied.
4. Complete public WSS handshake and bidirectional frame tests against that origin.
5. Verify owner Firebase identity, ticket expiry, one-time use, entitlement, and revocation end-to-end.
6. Verify persistent replay, ACK, cursor-gap recovery, restart, and reconnect on the selected production persistence.
7. Approve a data source with documented free-use and redistribution/display rights.
8. Complete physical Android foreground/background/network lifecycle acceptance.

No production URL or provider feed is claimed.

## Stage and deadline control

- Stage 1: 30/40 provisional; Batch 186 adds no score credit.
- Gate10: 0/10, locked.
- Stages 2–6: locked until Stage 1 reaches 40/40 and owner authorization is explicit.
- Indicators and Scanner Pair: deferred.
- APK release: Stage 6 only.
- No deployment, billing change, paid trial, provider activation, secret handling, merge, or release.
- 21 calendar days remain from 3 December to 24 December 2026.

## Official references

- Workers pricing and usage models: https://developers.cloudflare.com/workers/platform/pricing/
- Workers limits and runtime restart behavior: https://developers.cloudflare.com/workers/platform/limits/
- Durable Objects pricing and WebSocket message accounting: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Billable Usage dashboard eligibility and scope: https://developers.cloudflare.com/billing/manage/billable-usage/

## Final disposition

**Batch 185 exact-head CI: GREEN. Batch 186 is documentation-only. Cloudflare account-wide zero-cost certification: NOT COMPLETE. Public production WSS: NOT ACCEPTED. Stage 1: 30/40 provisional. Gate10: locked.**

The key engineering conclusion is that Cloudflare Free can support a bounded Worker ingress, but a continuously ACKed seconds-level WebSocket workload can consume the DO free request budget quickly. The current architecture must not be represented as production-ready until its public origin, billing state, persistence, identity, and provider data source are independently verified.
