# DEZZTA CHART — Batch 209 Origin Claim Reconciliation and Cloudflare Free Inventory

Date: 2026-12-06 (WIB)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch202-fastapi-redis-server-time-lease`
Related PR: [#23](https://github.com/deszztagd377-pixel/dezzta-chart/pull/23)
Scope: read-only Cloudflare account inventory, source/config reconciliation, Origin acceptance boundary, zero-cost guardrails.
Change class: documentation-only; no Cloudflare resource, billing setting, secret, deployment, DNS, route, or payment setting changed.

## 1. Executive decision

The owner reports that the Origin is now successful. The connected Cloudflare account and the repository state were independently inspected on 2026-12-06. The evidence confirms that the account currently exposes Workers Free and a workers.dev subdomain, but it does **not** establish a production FastAPI origin or a deployed production-ingress Worker.

Therefore:
- Workers Free account status: GREEN (owner screenshot + read-only account metadata).
- Production Origin: YELLOW / NOT VERIFIED (no endpoint URL or external health/101 evidence in the connected account/repository).
- Production ingress Worker deployment: YELLOW / NOT DEPLOYED (the script is absent from the account's Worker inventory).
- Public WSS: YELLOW / NOT VERIFIED.
- No deployment or account mutation was attempted.

This is not a rejection of the owner's report; it is a strict distinction between owner-reported state and independently verifiable production evidence.

## 2. Read-only account evidence

Only GET operations were used through the connected Cloudflare account integration. The following inventory was returned:

| Resource | Observed value | Interpretation |
|---|---|---|
| Zones | 0 | No Cloudflare zone is available in this account context |
| Cloudflare Tunnels | 0 | No Tunnel is configured in this account context |
| Worker custom domains | 0 | No Worker custom hostname is bound |
| Worker scripts | 2 | Inventory enumerated |
| Worker subdomain | `deszztagd377.workers.dev` | Account subdomain exists |
| `dezzta-chart-runner-relay` | Present | Not the production ingress |
| `dezzta-chart-wss-lifetime-probe` | Present | Probe only; not the production ingress |
| `dezzta-chart-production-ingress` | Absent | No deployed ingress script found |
| Worker previews | Disabled on both listed scripts | No preview endpoint assumed |

The owner-provided Cloudflare dashboard screenshot shows **Workers Free — Active** and **No payment method on file**. It also displays the Workers Paid upgrade offer. This is evidence of the displayed plan state at screenshot time; it is not a billing audit, an account-wide no-charge guarantee, or proof that every other connected product/provider is free.

The Cloudflare API's per-script `usage_model: standard` field is an execution/usage-model property and must not be interpreted as proof that Workers Paid is enabled.

No billing endpoints were queried, consistent with the instruction to defer billing inspection. No secrets were read or printed.

## 3. Repository source/config reconciliation

Inspected on branch `work/batch202-fastapi-redis-server-time-lease`:

- `cloudflare/production-ingress/wrangler.jsonc`: names `dezzta-chart-production-ingress`, but this is source configuration only. It has `workers_dev: true`, `preview_urls: false`, and no origin variable binding declared.
- `cloudflare/production-ingress/worker.mjs`: reads `env.PRODUCTION_ORIGIN_URL`; invalid or absent configuration returns `503 production_origin_unavailable` before forwarding.
- The account inventory has no deployed script with that Worker name.
- The Worker source has local Node/Miniflare contract tests for routing, bounded POST bodies, header filtering, origin validation and synthetic WebSocket proxy behavior. These tests are not external DNS/TLS, public origin health, or deployed HTTP 101 evidence.
- `backend/app/config.py` requires production Redis TLS/ACL and Firebase project identity. The repository's current production policy rejects paid Databento activation.
- `backend/app/main.py` currently accepts an absent Origin header at the ticket endpoint and at the WebSocket handshake; if an Origin is present, it must match the configured allowlist. A test explicitly accepts a no-Origin non-browser WebSocket. The ingress tests allow a `client=android` query value, but the FastAPI ticket endpoint does not currently use that query value to enforce an explicit browser/native client contract.

The last point is a concrete security-policy gap to close before production acceptance. It is not evidence of an external attack; it is an ambiguity in the current client-class policy.

## 4. Origin acceptance criteria

An Origin can be marked GREEN only after all applicable items are evidenced against the exact deployed version:

1. A stable HTTPS origin hostname resolves publicly and is not a loopback, private, local, or Worker self-reference.
2. The exact origin serves the FastAPI health route from outside the repository test environment.
3. The Cloudflare production-ingress Worker exists in the account and has the origin binding configured without exposing the secret value.
4. An external request through the ingress reaches the intended origin and returns the expected health response.
5. A real WebSocket upgrade through the deployed ingress returns HTTP 101 and establishes bidirectional traffic with the intended origin (not a synthetic echo fixture).
6. A Firebase-authenticated ticket is issued and consumed once; expired, reused, wrong-subject, wrong-series and disallowed-Origin cases are rejected.
7. The browser/native Origin contract is explicit and tested on the exact app client.
8. Redis TLS/ACL, lease expiry, restart recovery, server ON/OFF and second-timeframe OFF-by-default behavior are proven against the production-equivalent host.
9. No paid plan, paid provider, auto-upgrade or deployment fallback is enabled.

A health 200 alone is not a WSS 101 proof. A WSS 101 alone is not proof of real market data. A local test or CI pass cannot replace the external checks above.

## 5. Zero-cost and quota decision

The dashboard screenshot confirms Workers Free at the time shown. Current official Cloudflare documentation lists Workers Free at 100,000 requests/day, 10 ms CPU time per HTTP request, and 128 MB memory. The account's live remaining quota was not queried in this audit.

Cloudflare documents `workers.dev` as a getting-started/personal or hobby endpoint and recommends a route or custom domain for production workloads that are business-critical. The current account has no Zone and no Worker custom domain. Therefore a workers.dev endpoint must not silently be promoted to production-grade availability.

No Durable Object per-message design is approved. No Workers Paid activation, paid service, Vercel deployment, domain purchase, Tunnel creation, DNS change, origin binding, or provider activation was performed.

Important: a Free label is not a lifetime contractual guarantee. Cloudflare product limits and terms can change; the project must re-check them before any deployment or scale change. Do not add a payment method or enable a paid plan as a fallback.

## 6. Red-team findings

| Finding | Consequence | Required control |
|---|---|---|
| Owner-reported Origin success has no endpoint evidence attached | Status could be promoted without proving the path | Require external HTTPS health and WSS 101 against deployed Worker |
| Production ingress script absent from account inventory | No active Cloudflare edge path for this service | Do not claim public ingress until deployed script is enumerated |
| `PRODUCTION_ORIGIN_URL` absent from checked source config and no ingress script exists | Worker source returns 503 when binding is absent | Configure only after origin host and TLS are independently proven |
| Browser/native missing-Origin policy is implicit | Browser-like requests without Origin are not distinguished from native clients | Add explicit client class, strict browser Origin, and native-specific tests |
| No Zone/Tunnel/custom domain in account inventory | No custom hostname or Tunnel-based origin path is evidenced | Use only an already-existing zero-cost host/path; do not buy or create resources without a separate approval |
| Free plan limits are finite | Burst or excess usage can interrupt requests | Keep second-based frames OFF by default, cap subscriptions and measure usage before enabling |

## 7. Execution order and Definition of Done

1. Reconcile the owner-reported Origin with a known hostname and exact deployment metadata, without requesting or exposing credentials.
   - DoD: hostname, provider, deployment identity and health endpoint are known.
2. Validate the origin externally over HTTPS.
   - DoD: DNS, TLS and FastAPI health response are independently observed.
3. Resolve the browser/native Origin contract.
   - DoD: browser missing/disallowed Origin rejected; exact allowlisted browser Origin accepted; native path is explicit and Firebase-authenticated; ticket Origin binding is preserved through renewals.
4. Deploy the production-ingress Worker only if the exact origin is verified and the zero-cost route is supported.
   - DoD: account inventory contains the intended Worker and the route configuration matches the accepted origin.
5. Validate public WSS and authenticated bidirectional traffic.
   - DoD: external HTTP 101, real FastAPI handshake, ticket single-use and reconnect/lease behavior.
6. Validate production Firebase/Redis and physical Android lifecycle.
   - DoD: positive and negative runtime evidence for each acceptance item.
7. Only after WebSocket Production reaches its complete acceptance boundary, reconcile the Stage 1 40/40 ledger and request Gate 10 validation.

## 8. Current project ledger (no double-counting)

| Work item | Status | Evidence boundary |
|---|---|---|
| Redis-time WebSocket lease + bounded sends | GREEN | Exact-head automated evidence on the documented source SHA |
| WebSocket Server Master ON/OFF source | GREEN | PR #20 source/lifecycle tests; production owner E2E remains separate |
| Seconds timeframe fail-closed switch + allowlist | GREEN | Source/config and automated tests; production usage proof separate |
| Cloudflare ingress source contract | GREEN | Node/Miniflare tests only |
| Workers Free account status | GREEN | Owner screenshot + read-only Cloudflare account metadata |
| Production Origin | YELLOW | Owner reports success; external endpoint proof not available in this audit |
| Production ingress deployment | YELLOW | Script absent from current account inventory |
| Browser/native Origin contract | YELLOW | Missing-Origin behavior needs explicit client-class policy |
| Production Firebase + Redis | YELLOW | No owner-host production-equivalent evidence in this audit |
| Physical Android WSS lifecycle | YELLOW | No physical-device E2E evidence in this audit |
| Stage 1 | YELLOW | Previous 30/40 provisional ledger; open criteria unchanged |
| Gate 10 | LOCKED | Do not validate before WebSocket Production completion and Stage 1 40/40 |
| Stages 2–6 | LOCKED | No stage advancement |
| Scanner Pair | DEFERRED | No implementation in this stage |
| Final APK | STAGE 6 ONLY | No release build/deployment performed |

## 9. Deadline

As of 2026-12-06, 18 calendar days remain until 2026-12-24, including 14 weekdays from 7–24 December. The deadline remains aggressive. Parallel source work can reduce implementation time, but it cannot manufacture an owner-host endpoint, production provider entitlement, Firebase project proof or physical Android device evidence.

## 10. References

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers `workers.dev`: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- Cloudflare Workers routes and domains: https://developers.cloudflare.com/workers/configuration/routing/
- Cloudflare spending limits: https://developers.cloudflare.com/workers/platform/spend-management/
- PR #20 (Server Master ON/OFF): https://github.com/deszztagd377-pixel/dezzta-chart/pull/20
- PR #23 (Redis-time lease and bounded sends): https://github.com/deszztagd377-pixel/dezzta-chart/pull/23
- Latest exact-head automated workflow referenced by Batch208: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47627749652

This document records a read-only audit and acceptance boundary. It does not claim that Origin or public WSS is complete.


## 5.1 Quantitative Workers Free request budget for the current ticket-renewal cadence

The current application source defines a 90-second WebSocket ticket TTL (`backend/app/websocket_tickets.py`) and a default 45,000 ms ticket-renewal interval (`src/services/ohlcvWebSocketClient.ts`). The supervisor obtains a fresh ticket for initial connect and renewals through the configured API base URL.

Cloudflare's official Workers pricing documentation states:
- Each inbound HTTP request to a Worker counts as a request.
- A WebSocket connection counts as one request for its initial Upgrade.
- WebSocket messages routed through a Worker do not count as additional Worker requests.
- Subrequests made by a Worker are not billed as inbound Worker requests.

If the configured API base URL routes ticket issuance through the production-ingress Worker, one continuously active stream generates:

`86,400 seconds/day ÷ 45 seconds = 1,920 ticket HTTP requests/day`

The initial WebSocket Upgrade adds approximately one more request per connection per session; reconnects add further upgrades. This table excludes reconnects, owner-control calls, health checks, unrelated Workers and any other account workloads:

| Simultaneous active stream connections | Ticket renewals/day | Approx. share of 100,000/day |
|---:|---:|---:|
| 1 | 1,920 | 1.92% |
| 5 | 9,600 | 9.60% |
| 10 | 19,200 | 19.20% |
| 25 | 48,000 | 48.00% |
| 50 | 96,000 | 96.00% |
| 52 | 99,840 | 99.84% |
| 53 | 101,760 | 101.76% |

**Decision:** do not assume the present 45-second ticket-renewal design fits Workers Free at broad pair concurrency. At 53 continuous streams, ticket renewals alone exceed the documented daily request allowance if they traverse the Worker. At 50–52 streams there is effectively no safe headroom. This is a conditional model, not measured account usage; it applies only when ticket requests are routed through the Worker.

Before enabling broad use, select and test one of these strategies:
1. Keep all API and WSS traffic behind the Worker, but enforce a conservative active-stream cap derived from the remaining daily request budget and real measured usage.
2. If an independently verified, zero-cost HTTPS FastAPI origin exists, route ticket POSTs directly to that origin while retaining Cloudflare for WSS. This reduces Worker request consumption but requires strict public-origin authentication, CORS/Origin validation, rate limiting and protection against origin bypass.
3. Re-evaluate ticket TTL/renewal cadence only after security review and replay/revocation tests; do not extend bearer-ticket lifetime merely to save requests without proving the risk trade-off.

No option is enabled by this audit. The current default second-based timeframe switch remains OFF, and no Scanner Pair fan-out is authorized in Stage 1.

Official pricing reference: https://developers.cloudflare.com/workers/platform/pricing/ (checked 2026-12-06). The pricing page distinguishes standard Worker requests from Durable Object request accounting; do not apply Durable Object message-metering rules to this stateless Worker proxy.
