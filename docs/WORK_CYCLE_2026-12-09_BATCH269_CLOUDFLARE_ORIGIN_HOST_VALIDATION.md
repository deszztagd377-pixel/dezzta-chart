# Batch 269 — Cloudflare origin-host validation hardening and WSS evidence

**Date:** 9 December 2026  
**Branch:** `work/batch263-provider-stop-confirmation`  
**Code commit:** `e20b5f30254927160938bd984e95a55cfb0304bb`  
**Exact-head CI:** [run #48234506666](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48234506666) — SUCCESS, 52/52 steps  
**Scope:** Stage 1 — Cloudflare WebSocket production readiness only

## 1. Code change

The Cloudflare production ingress validates `PRODUCTION_ORIGIN_URL` before forwarding requests. The previous hostname checks used the raw URL hostname. DNS absolute names may end in a terminal dot, so `localhost.`, `backend.local.`, `foo.localhost.`, and `worker.workers.dev.` could bypass suffix/exact-name checks.

The Worker now lowercases the hostname and removes one terminal dot before evaluating the existing restrictions. It also rejects multiple terminal dots. The original URL object remains the upstream target; normalization is for validation, not an arbitrary destination rewrite.

Regression tests were added for the four terminal-dot forms. No deployment, production route, origin, secret, provider, or billing setting was changed.

## 2. Exact-head verification

| CI step | Result | What it verifies |
|---|---|---|
| 12 — Cloudflare production ingress proxy contract | GREEN | Node tests for route/method/query/origin policy and WebSocket proxy contract |
| 16 — synthetic Worker in local workerd | GREEN | Local Worker runtime contract |
| 25 — isolated Cloudflare Python ASGI/WebSocket runtime | GREEN | Local Python Worker toolchain/runtime preflight |
| 28 — local workerd ASGI/WebSocket contract | GREEN | FastAPI ASGI fixture: HTTP health, text/binary frames, concurrent sessions, close and unknown-route rejection |
| 30 — isolated FastAPI WebSocket POC | GREEN | Unit-level protocol and bounded-session tests |
| 34 — backend tests | GREEN | Backend regression suite |
| 39 — backend dependency audit | GREEN | Configured dependency audit step |
| 45 — secret/dependency enforcement | GREEN | Workflow enforcement step |

The full job completed 52/52 steps. These are repository and local-runtime results; they do not prove public production WSS or a real provider feed.

## 3. Ten source/evidence checks

1. **GREEN — hostname normalization:** one trailing DNS dot is removed for validation and host matching is case-insensitive.
2. **GREEN — localhost suffix guard:** `localhost.` is rejected.
3. **GREEN — local domain suffix guard:** `backend.local.` and `foo.localhost.` are rejected.
4. **GREEN — Worker-origin guard:** `worker.workers.dev.` is rejected as a configured upstream origin.
5. **GREEN — route contract:** the ingress exposes only its explicitly listed routes and methods.
6. **GREEN — WSS proxy fixture:** local workerd verifies an HTTP 101 handshake, bidirectional echo frames, upstream close code/reason propagation, and reconnect against a synthetic service-bound fixture.
7. **GREEN — ASGI feasibility proof:** isolated FastAPI on Python Workers passes local workerd WebSocket tests; this proof has no production credentials, provider, Redis, Firebase, or production storage.
8. **GREEN — paid-provider guard:** production Settings reject Databento credentials and live/historical activation; the production configuration tests exercise these paths. Databento remains unactivated.
9. **YELLOW — free-tier capacity forecast:** published Workers Free limits and reconnect scenarios are modelled below; actual production traffic is not measured because no production Worker is deployed.
10. **LOCKED — public Production WSS and Gate 10:** public hostname/TLS/origin, external HTTP 101, real approved market-data frames, provider-owner failover fencing, Firebase revocation E2E, Android lifecycle E2E, and multi-client production soak remain unverified.

## 4. Zero-cost and quota model

Cloudflare's official Workers Free limits currently list 100,000 requests/day, 10 ms CPU per invocation, and 128 MB memory. Cloudflare counts the initial WebSocket Upgrade as a Worker request; messages routed through a standard Worker do not count as additional Worker requests.

For ten clients, reconnect stress cases are:

| Reconnect interval | Handshakes/day | Share of 100,000/day |
|---:|---:|---:|
| 15 seconds | 57,600 | 57.6% |
| 10 seconds | 86,400 | 86.4% |
| 5 seconds | 172,800 | 172.8% |

The source heartbeat helper caps provider-owner revalidation at 15 seconds: 86,400 / 15 = 5,760 revalidations/day. This currently uses the Redis path. A future Durable Object coordinator would need its own request/write budget and is not integrated. If a future design sends each heartbeat through both Worker and DO, add 5,760 requests/day to each respective budget. These figures are planning scenarios, not observed usage.

Cloudflare's published Free Durable Objects limits include 100,000 requests/day, 13,000 GB-s/day, 5 million SQL rows read/day, 100,000 SQL rows written/day, and 5 GB SQLite storage. Production ingress currently has no DO binding; no DO usage is being claimed.

Official references:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/configuration/routing/workers-dev/

## 5. Production boundary and next execution sequence

The production ingress config remains `workers_dev=false`, `preview_urls=false`, with no public route and no Durable Object binding. The Python ASGI proof is local-only. Cloudflare's `workers.dev` guidance describes it as suitable for personal/hobby workloads and recommends a route or custom domain for production; no verified custom domain or public origin is available in the checkpoint.

Next sequence:
1. Resolve a zero-cost, reachable production execution/origin architecture without assuming a PC, domain purchase, paid plan, or always-on host.
2. Prove provider-owner coordination across backend/Redis failover; keep provider OFF until ownership is fenced.
3. Verify an approved real market-data source and its usage rights before enabling any feed.
4. Execute external public WSS/TLS/101, reconnect, shutdown, multi-client and Android lifecycle acceptance.
5. Only then validate Gate 10.

**Current acceptance:** Stage 1 remains 30/40 provisional (75%); Gate 10 remains 0/10 LOCKED. No Stage 1 point is awarded by this batch. No production deployment, Workers Paid activation, DO creation/binding, Vercel deployment, paid-provider activation, billing mutation, or APK release occurred. Account-wide billing remains UNVERIFIED.
