# Batch 227 — Live Cloudflare Origin Inventory and Production WSS Blocker Closure Audit

Date: 7 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
PR: #20 (OPEN / DRAFT; mergeable state previously CLEAN)  
Scope: Stage 1 WebSocket Production only. Read-only Cloudflare account inventory, source/config inspection, architecture and cost decision, adversarial review. No deployment, resource creation, billing read/write, provider activation, Vercel action, APK build, or indicator/Scanner Pair work.

## 1. Result

This batch closes an evidence gap: the Cloudflare account was inspected live through read-only API calls, not inferred from old screenshots or repository CI.

**Verified current inventory:**
- Worker scripts: exactly 2 — `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`.
- `dezzta-chart-production-ingress`: absent from the current Worker script inventory.
- Worker custom domains: 0.
- Cloudflare Tunnels: 0.
- Cloudflare Zones: 0.
- Account Workers subdomain: `deszztagd377`.
- Both existing Worker records report `routes: null`; both report `usage_model: standard`.
- The runner relay currently has query-string redaction enabled (`redact_query_string: true`), confirmed in the live Worker inventory response.

This is a completed read-only inventory task (GREEN). It is not a production WSS endpoint. The production-ingress source is present in Git but is not deployed; its Wrangler manifest enables workers.dev for a future deployment, while the Worker requires `PRODUCTION_ORIGIN_URL` and returns 503 when it is absent/invalid. No verified public HTTPS origin or backend host was found in the account inventory.

## 2. Source-to-runtime cross-check

Repository files inspected on this branch:
- `cloudflare/production-ingress/wrangler.jsonc`
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/production-ingress/wrangler.node-test.mjs`
- `backend/app/provider.py`
- `backend/app/websocket_server_control.py`
- `backend/tests/test_websocket_provider_lifecycle.py`

Key facts:
1. The ingress Worker has a strict route/method allowlist and rejects credential-like query parameters, duplicate or unexpected query parameters, malformed/oversized control bodies, insecure/private-looking origins, and origin loops.
2. The ingress proxy forwards the HTTPS Authorization header, strips unapproved headers, and passes through the upstream WebSocket handshake response. Its test stubs `fetch`; this is contract proof, not a real upstream handshake.
3. `wrangler.jsonc` declares `workers_dev: true`, `preview_urls: false`, observability disabled, and no routes, vars, secrets or Durable Object bindings. The source does not contain a production origin.
4. Provider shutdown retains the source handle and blocks restart when upstream stop acknowledgement is not confirmed. The stop worker is bounded by a 10-second wait; a timeout is surfaced as unconfirmed and can be retried. This is source-level behavior, not proof against a real provider SDK/session.
5. Server Master OFF is separate from the seconds-timeframe allowlist. OFF is a desired-state command; UI does not falsely present Redis persistence as proof that every replica/provider has stopped.

## 3. Multi-work lanes

### Lane 1 — Scope, dependencies, boundaries
Production path requires all of: reachable public origin, deployed ingress Worker, valid configuration/secret, authenticated ticket issuer, Redis/lease path, a licensed live source, Firebase owner/entitlement verification, and client lifecycle acceptance. Current Cloudflare inventory supplies none of the missing origin/tunnel/zone/ingress deployment evidence. Boundary checks: no origin => ingress 503; malformed/private/loop origin => fail closed; upstream fetch exception => bounded 502. Zero-client and peak-client production behavior remain unmeasured.

### Lane 2 — Architecture and options

| Option | Pros | Cons | Risk (1–25) | Difficulty | Fit |
|---|---|---|---:|---|---|
| A. Cloudflare Worker ingress → existing FastAPI origin | Preserves existing backend, auth, Redis and provider architecture; smallest application rewrite | Requires a continuously reachable HTTPS host and a secure origin path; none exists in current account; phone-only owner has no host | 8 | High | Only if a legitimate zero-cost always-on origin is independently available |
| B. Cloudflare Worker + Durable Object as the entire live service | Native inbound WebSocket support and centralized connection coordination | Does not magically provide licensed market data, Firebase/Redis parity, or a permanent zero-cost backend; DO Free quotas are finite; existing account has no DO namespace | 16 | Very high | Only after a separately validated DO design and strict measured quota budget |
| C. Client connects directly to external data provider | Fewer backend hops | Exposes provider credentials or requires a secure credential relay; provider access/licensing is not proven zero-cost; weak central entitlement and kill-switch control | 18 | Medium | Rejected for current ZERO COST and credential-isolation constraints |

Risk scores are engineering estimates, not measured probabilities. **Winning strategy: A, conditional**, because it preserves the tested application architecture. It is not executable until an actual origin host exists. Plan B trigger: if no compliant, continuously reachable origin with written free-tier/no-auto-upgrade terms is established by the next architecture gate, stop the FastAPI-proxy production path; do not substitute a paid trial or an unreliable phone-hosted service. Reassess a Worker-native design only as a separate architecture decision with source/licensing and quota evidence.

### Lane 3 — Quantitative cost/quota and operations
Cloudflare's current official Workers limits list Free at 100,000 requests/day, 10 ms CPU/invocation, 128 MB memory, and 6 simultaneous outgoing connections per request. These are hard resource constraints, not a production capacity promise. Incoming WebSocket support does not itself supply an upstream market-data service. Cloudflare recommends Workers routes/custom domains for production; workers.dev is positioned for personal/hobby projects and not business-critical service. Custom Domains require an active Cloudflare zone; current live inventory has zero zones.

The ingress Worker is absent, so current production-ingress request count is zero by deployment inventory; no workload can be inferred from that. No DO is deployed in this account inventory, so DO quotas are not currently consumed by this production ingress. Do not create a DO namespace or deploy to "measure" usage. No account-wide $0 certification is made because this batch intentionally did not inspect billing and the existing `standard` usage-model metadata remains a separate unresolved billing-plan signal.


### Additional request-budget stress model (planning only)

Cloudflare's official pricing documentation counts the initial WebSocket Upgrade as one Worker request; subsequent WebSocket messages routed through that Worker do not count as additional Worker requests. Under a hypothetical 64-client fleet where every client must establish a new connection every T seconds, the request model is:

| Reconnect interval | Upgrade requests/day | Share of 100,000/day Free limit | Remaining account allowance |
|---:|---:|---:|---:|
| 300 s | 18,432 | 18.432% | 81,568 |
| 60 s | 92,160 | 92.160% | 7,840 |
| 30 s | 184,320 | 184.320% | Exceeds by 84,320 |
| 15 s | 368,640 | 368.640% | Exceeds by 268,640 |

Formula: `R = clients × 86,400 / reconnect_interval_seconds`. This assumes synchronized full reconnects at the stated interval and excludes health checks, ticket requests, owner API calls and other account Workers; it is a stress scenario, not observed usage or a forecast. A 60-second fleet-wide reconnect cadence would leave only 7.84% of the daily account allowance for all other Worker requests. A 30-second cadence would exceed the Free request ceiling before accounting for any other traffic. Therefore reconnect jitter, exponential backoff, a bounded retry budget, and account-wide headroom are release gates—not optional tuning. Cloudflare documents that Free requests reset daily and excess requests can return Error 1027.

This does not change the decision: no endpoint is deployed, so no real request headroom has been measured. The table must not be presented as evidence of current usage.

### Lane 4 — Premortem / red-team

| Failure mode | Root cause | Early signal | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Ingress deployed without origin | Missing HTTPS origin/secret | 503 `production_origin_unavailable` | All WSS/API traffic unavailable | Require origin health proof and secret/config review before deploy | Keep ingress undeployed; no production claim |
| Origin host sleeps or disappears | Free hosting has idle/sleep/retention limits | DNS/TLS/health failures, reconnect loops | All clients stale/disconnected | Written host lifecycle terms + external uptime/soak proof | Reject host; remain fail-closed |
| Provider feed unavailable/licensing mismatch | No verified permanent zero-cost live source | No first valid event, entitlement/source errors | No real market data | Provider license and live-session acceptance before enabling | Disable provider; display no-live-data state |
| Redis/replica stop convergence lags | Shared store outage or slow SDK stop | desired OFF differs from provider state; degraded status | Provider continues or sockets linger | Confirmed stop acknowledgement, bounded retry, per-replica convergence evidence | Keep switch OFF, block restart, surface degraded state |
| Free quota exhaustion | Reconnect churn, requests, CPU or DO row writes exceed limits | 1027/429/errors, rising usage | New sessions/operations rejected | Conservative account-wide budget, headroom and hard OFF defaults | Shed optional seconds streams; do not upgrade automatically |

Adversarial correction: a `workers.dev` URL is publicly addressable when a Worker is deployed, but it is not a substitute for the missing FastAPI origin. A local mocked handshake cannot establish end-to-end WSS. A successful CI run cannot certify DNS, TLS, Firebase, provider licensing, Android lifecycle, or billing.

### Lane 5 — Ordered execution and Definition of Done

1. **Origin qualification:** identify an existing host only if it is public HTTPS, continuously reachable, supports the required ASGI/WebSocket behavior, and has explicit free-tier/no-conversion/no-auto-upgrade terms. DoD: documented terms + externally verified health/TLS + restart/idle behavior. Current: OPEN.
2. **Ingress deployment gate:** only after Step 1; verify exact Worker script, secret binding, workers.dev/custom route, no unexpected bindings and rollback version. DoD: read-back inventory and live health response. Current: BLOCKED; no deployment performed.
3. **Real authenticated WSS:** verify Firebase ID token, owner/non-owner/expired/revoked cases, ticket one-time use, handshake, subscribe, real provider event, reconnect, stale-data behavior and shutdown. DoD: external end-to-end evidence on deployed origin. Current: OPEN.
4. **Lifecycle and quota:** exercise Server Master OFF/ON separately from Seconds OFF/ON, Redis outage, slow provider stop, multi-replica convergence, reconnect storms and bounded soak. DoD: confirmed provider stop and measured headroom within published Free quotas. Current: OPEN.
5. **Android acceptance:** foreground/background, process recreation, network handover, stale clearing and cleanup on the target Android device without final release packaging. DoD: repeatable device evidence. Current: OPEN.
6. **Stage acceptance:** reconcile every Stage 1 criterion to owner-verifiable evidence; only 40/40 allows Gate 10 review. Gate 10 requires its own 10/10 evidence and explicit authorization. Current: Stage 1 30/40 provisional; Gate 10 0/10 locked.

## 4. Batch 227 status

| Item | Status | Evidence |
|---|---|---|
| Live Cloudflare Worker inventory | GREEN | Read-only API returned exact current script inventory |
| Worker custom-domain inventory | GREEN | API returned zero |
| Tunnel inventory | GREEN | API returned zero |
| Zone inventory | GREEN | API returned zero |
| Runner relay query-string redaction | GREEN | Live inventory reports true |
| Source/config-to-deployment reconciliation | GREEN | Source manifest compared against live inventory |
| Public production WSS origin | YELLOW / BLOCKED | No origin, ingress deployment, zone or tunnel |
| Production provider and licensing | YELLOW | No live licensed source acceptance |
| Firebase owner/entitlement E2E | YELLOW | No live E2E |
| Provider stop / replica convergence | YELLOW | Source tests only; no live provider |
| Android lifecycle | YELLOW | No target-device acceptance |
| Production soak / quota headroom | YELLOW | No deployed workload; no measurements |
| Account-wide ZERO COST certification | UNVERIFIED | Billing intentionally not inspected in this batch |
| Stage 1 | 30/40 provisional | Ten criteria remain open |
| Gate 10 | 0/10, locked | Not authorized |
| Stages 2–6 / Scanner / final APK | LOCKED / DEFERRED | Stage order preserved |

## 5. Zero-cost and safety boundary

No Cloudflare write API was called. No Worker, Zone, Tunnel, route, custom domain, Durable Object, secret, or DNS record was created or changed. No deployment, paid service, Workers Paid activation, billing mutation, Vercel deployment, provider activation, Scanner Pair implementation, or APK build/release occurred.

This batch provides one genuine green result: current Cloudflare deployment inventory and source/config reconciliation are complete. It does **not** turn the production WSS blocker green. Without a compliant origin and licensed source, declaring 100% would be false.

## 6. Deadline

From 7 December to 24 December 2026: 17 calendar days by date difference; 14 weekdays counting both endpoints. The full Stage 1 → Gate 10 → Stages 2–6 → final APK target is at material schedule risk. The critical path is external origin qualification, not another round of local CI. No completion guarantee is recorded.

## 7. Official Cloudflare references

- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers routes and domains: https://developers.cloudflare.com/workers/configuration/routing/
- workers.dev positioning and limitations: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- Custom Domain requirements: https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
- Workers WebSocket runtime API: https://developers.cloudflare.com/workers/runtime-apis/websockets/
- Cloudflare WebSocket network support: https://developers.cloudflare.com/network/websockets/
