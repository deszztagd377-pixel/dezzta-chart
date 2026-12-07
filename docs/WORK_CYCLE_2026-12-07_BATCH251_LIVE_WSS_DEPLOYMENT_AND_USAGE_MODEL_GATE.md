# Batch 251 — Live WSS Deployment and Usage-Model Gate
Date: 2026-12-07
Branch: work/batch182-websocket-server-master-switch
Audit ref: a576b01123af9c1f8cec7e278751eda2e897a265
Scope: read-only source, GitHub topology, and Cloudflare account inventory. No runtime source, deployment, route, billing, secret, or account mutation was performed.

## Executive decision
Production WSS is NOT accepted. The repository contains a hardened ingress implementation and distinct UI controls, but the live Cloudflare account does not currently show a deployed production-ingress Worker, an attached zone route, or a confirmed production origin. The backend provider runtime remains Databento-specific while production policy disables Databento. The zero-cost provider catalog currently has no candidate approved for the complete required market-data scope and rights.

Keep all live market-data switches OFF. Do not deploy, create a Durable Object, change usage model, enable a paid plan, or activate a provider until the zero-cost and origin gates are independently proven.

## Lane 1 — Scope, boundaries, and state
1. WebSocket Server Master is a global gateway control.
2. Seconds Timeframe is a separate opt-in setting. Source inspection confirms the SettingsPanel has a separate second-interval checkbox and mounts WebSocketServerControl as a separate component. The control component explicitly says it is independent from second-timeframe permissions.
3. Backend Settings defaults seconds-based timeframes OFF and requires both an explicit enable boolean and a non-empty allowlist. Production server control requires the Redis-backed shared store; process-local control is not accepted in production.
4. Provider runtime in the audited head is Databento-specific. Production config rejects Databento credentials and provider activation under ZERO MONEY policy.
5. Cloudflare account inventory returned two scripts only: dezzta-chart-runner-relay and dezzta-chart-wss-lifetime-probe; Durable Object namespace count is zero; account zone list is empty.
6. The synthetic probe Worker has workers.dev subdomain enabled=false. The runner relay has workers.dev subdomain enabled=true. Runner relay is a GitHub workflow-dispatch relay, not market-data ingress.
7. The production-ingress Worker exists in source only. It is not present in the live two-script inventory. No production zone route is visible in the account inventory.
8. The Cloudflare Worker usage-model endpoint returned usage_model=standard for both deployed scripts. This is a billing-critical signal, not proof of a Free-only setup. Cloudflare's official pricing documentation describes Standard as the usage model available to Workers Paid customers. Account subscription/billing status was not audited in this batch by design; therefore the zero-cost account condition is NOT certified.

## Lane 2 — Technical options and comparison
Risk score is 1 (low) to 25 (critical), based on cost exposure, scope mismatch, production dependencies, and operational complexity.

| Option | Pros | Cons | Risk | Difficulty | Fit |
|---|---|---|---:|---|---|
| A. Deploy current ingress immediately | Reuses existing allowlist, body bounds, origin checks, and WSS proxy code | No verified production origin, no live ingress script/route, and usage-model signal unresolved | 22/25 | Medium | Reject until origin and Free-plan entitlement are proven |
| B. Create a Durable Object WSS hub | Stateful coordination and per-object lifecycle control | Zero namespaces exist; DO has separate product billing and additional operational limits; unnecessary before a valid upstream feed exists | 23/25 | High | Reject under strict $0 requirement |
| C. Keep ingress/provider disabled; close source and deployment gates first | No new billing exposure; prevents synthetic probe being mistaken for production; preserves reversible state | Does not yet deliver public live market data | 5/25 | Medium | Selected now |
| D. Replace market-data scope with a public crypto feed | Could avoid Databento and CME licensing mismatch for some public endpoints | Changes the agreed instrument universe; rights/redistribution, all-pair coverage, rate limits, and feed semantics still require approval | 18/25 | High | Only after explicit scope authorization and documented rights |

Winning strategy: C. It is the only option consistent with the current evidence and the hard zero-cost constraint. This is a safety/architecture decision, not a claim that Production WSS is complete.

## Lane 3 — Quantitative quota and cost model
Official Cloudflare Workers pricing page (updated 2026-12-03):
- Workers Free: 100,000 requests/day and 10 ms CPU per invocation.
- Workers Standard: 10 million requests/month included, then $0.30 per additional million requests; 30 million CPU-ms included, then $0.02 per additional million CPU-ms; Workers Paid has a $5/month minimum subscription.
- A WebSocket connection counts as one request at the initial Upgrade handshake; routed WebSocket messages are not individually counted as requests.
- Standard usage model is documented for Workers Paid customers. The observed script metadata says standard, so it must not be treated as proof of Free plan.

Simple handshake arithmetic (not a forecast):
- 500 clients reconnecting once/day = 500 handshakes/day.
- 500 clients reconnecting every 30 minutes = 24,000 handshakes/day.
- 500 clients reconnecting every 5 minutes = 144,000 handshakes/day, exceeding the documented Free daily request allowance before health checks or other Worker traffic.
- Heartbeat messages do not create new handshakes; reconnect storms do. The app must therefore bound reconnect attempts and use exponential backoff with jitter before any production enablement.

No free-quota budget can be certified from the current inventory alone because account-wide usage, current plan entitlement, and other Workers/services were not reconciled in this batch. The observed Standard usage-model value is an unresolved billing gate. No spending limit is treated as a hard $0 guarantee: Cloudflare documents that limits exclude subscription fees, other products have separate charges, and blocking may lag usage.

## Lane 4 — Adversarial pre-mortem
| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Unexpected Cloudflare charge | Standard usage model or Paid subscription is active; request/CPU usage exceeds included allowance | Usage-model=standard; account billing entitlement unresolved | Account-wide charges across Workers | Keep live ingress disabled; do not deploy or switch plan; verify plan before activation | Remove production Worker dependency and keep local/offline mode |
| WSS endpoint returns 503/502 | No verified production origin or origin unreachable | Missing PRODUCTION_ORIGIN_URL; origin health unavailable | All WSS clients fail to connect | Require origin TLS, health, route, and WebSocket upgrade proof before DNS/route activation | Keep gateway OFF; do not route clients to a placeholder |
| Synthetic feed mistaken for real market data | Probe/echo path confused with provider stream | Frames contain heartbeat/echo only, no exchange timestamp/trade identity | False educational display and invalid analytics | Tag data provenance; reject synthetic frames in production data contracts | Disable live panel until genuine source contract passes |
| Provider activates with paid credentials | Runtime still Databento-specific while zero-cost policy blocks Databento | Databento config/key appears in production env | Paid usage and prohibited data path | Production config fail-closed; keep credentials absent; test startup rejection | No live market feed until approved recurring-free provider exists |
| Reconnect storm consumes quota | Client reconnect loops or mobile network churn | Rising handshake count, synchronized retries | Free quota exhaustion or paid overage under Standard | Exponential backoff, jitter, max attempts, per-account caps, server admission control | Global Server OFF; serve cached/offline educational state |

Red-team corrections:
- A passing CI job is not evidence of a deployed Worker, working DNS/route, a public WSS 101 response, a verified origin, or real exchange frames.
- A disabled workers.dev subdomain on the synthetic probe does not remove the script itself; it only closes that public subdomain path. Keep its disabled state verified.
- An empty zone inventory means no custom-zone Worker route can be demonstrated from this account snapshot.
- An app-level switch cannot stop account-level billing if another service or Worker is independently active.
- A Worker usage model string is not a complete account billing statement; reconcile account plan/subscription before claiming $0.

## Lane 5 — Exact implementation and proof sequence
1. **Freeze live activation.** DoD: server master OFF, second intervals OFF, provider credentials absent, synthetic probe workers.dev disabled. Proof: read back control/config and Cloudflare subdomain state.
2. **Resolve the billing entitlement gate.** DoD: account is demonstrably on Workers Free, no Workers Paid subscription, and no paid product is required. Proof: official account subscription/plan and product billing inventory. Until this proof exists, do not deploy.
3. **Resolve production origin.** DoD: stable HTTPS origin, valid certificate, production health endpoint, Redis-backed shared state, Firebase identity verification, and documented zero-cost recurring entitlement. Proof: external TLS/health tests and production startup contract.
4. **Deploy ingress only after steps 2–3.** DoD: exact deployed Worker version matches reviewed source; route/subdomain explicitly known; environment secrets verified by names only; no secrets in query strings/logs. Proof: deployment metadata and read-only route/subdomain readback.
5. **Prove transport.** DoD: public WSS Upgrade returns 101 through Cloudflare to the canonical origin; authenticated ticket is single-use/short-lived; origin, replay, expiry, revocation, malformed frames, and disconnect cases are tested. Proof: external end-to-end test against deployed version.
6. **Prove genuine provider frames.** DoD: frames carry provider identity, canonical instrument identity, exchange timestamps, sequence/gap handling, and provenance; synthetic probe traffic is rejected. Proof: provider contract tests and captured sanitized frame evidence.
7. **Soak and quota acceptance.** DoD: reconnect, idle, max-concurrency, and network-churn tests remain within a conservative account-wide quota budget. Proof: 24-hour soak plus Cloudflare usage readback.
8. **Only then validate Gate 10.** Stage 2 remains locked until Stage 1 reaches 100% under the project's acceptance criteria.

## Current status — exact evidence boundary
- GREEN: synthetic probe public workers.dev subdomain is disabled by live Cloudflare readback.
- GREEN: source/UI separation of WebSocket Server Master and Seconds Timeframe controls is confirmed by exact source inspection.
- YELLOW: source-level server lifecycle and ingress security implementation exists; its test definitions exist, but this batch did not execute them.
- YELLOW: Cloudflare runner relay is deployed and its workers.dev subdomain is enabled; it is a CI dispatch relay, not market-data ingress.
- RED/BLOCKED: production ingress deployment and route are absent from live inventory.
- RED/BLOCKED: production origin is not verified.
- RED/BLOCKED: no eligible provider is approved for the complete required market-data scope under recurring $0 and approved rights.
- RED/BLOCKED: usage_model=standard observed for both Workers; Free-only account billing state is not certified.
- RED/BLOCKED: public WSS 101, genuine provider frames, production Redis/Firebase E2E, reconnect soak, and quota acceptance are not proven.
- Stage 1 remains provisional; Gate 10 is not validated; Stages 2–6 remain locked.

## Branch integration topology
At the common merge base a4f108a192ed01784fb6716c66f8889639ce70ba:
- PR18 head 16c41817a2af3a2602560ba394bc82a987973d8d: 21 commits ahead, 10 changed files.
- PR20 head a576b01123af9c1f8cec7e278751eda2e897a265: 227 commits ahead, 76 changed files.
- Seven changed files overlap: .gitleaks.toml, PROJECT_STATUS.md, backend/app/main.py, backend/app/ohlcv_consumer_receipts.py, backend/tests/test_api.py, backend/tests/test_websocket_documentation_contract.py, cloudflare/production-ingress/worker.node-test.mjs.
Do not merge blindly. Reconcile those seven files against the common ancestor and preserve PR18-only changes before retargeting or merging.

## Verification and mutation record
- Read-only GitHub compare, exact-head source fetches, workflow-run lookup, Cloudflare Worker inventory, namespace inventory, zone inventory, Worker subdomain readbacks, and usage-model readbacks were performed.
- No pull-request merge/rebase, runtime source change, deployment, route change, secret change, billing change, provider activation, or APK release was performed.
- No workflow run was returned for the documentation commit head in the queried pull_request event.
- No test execution is claimed by this batch.

## Official references
- Cloudflare Workers Pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Workers Limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers Spending Limits: https://developers.cloudflare.com/workers/platform/spend-management/
- Cloudflare Durable Objects WebSocket best practices: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Binance Spot WebSocket stream contract (candidate reference only; not an approved provider): https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md
