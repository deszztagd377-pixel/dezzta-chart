# Batch 250 — Zero-Cost Provider Compatibility and WSS Critical-Path Decision

**Date:** 7 December 2026  
**Repository:** `deszztagd377-pixel/dezzta-chart`  
**Target branch:** `work/batch182-websocket-server-master-switch`  
**PR:** #20 (OPEN / DRAFT / unmerged at audit time)  
**Starting HEAD:** `8d5fca43c785f32854dda9620d80cfaa8112e980`

## 1. Scope and non-regression

This batch performs a new provider-compatibility and zero-cost eligibility audit. It does not repeat the already-recorded WebSocket Server Master or second-timeframe switch implementation review.

No runtime source was changed. No Worker, Durable Object, DNS, route, billing, plan, Vercel deployment, provider activation, branch merge/rebase, Scanner Pair feature, or APK release was performed. Live WSS remains OFF.

## 2. Direct source evidence

Fetched from the PR #20 starting HEAD:

| File | Blob SHA | Evidence |
|---|---|---|
| `backend/app/provider_catalog.py` | `1cb631d828a5dd9612a162ba8491ac28c70cfcab` | Provider eligibility requires recurring-free cost AND approved display/redistribution rights AND documented quota/scope |
| `backend/tests/test_provider_catalog.py` | `[verified file at same HEAD]` | Test asserts every current candidate is ineligible for zero-cost production baseline |
| `backend/app/config.py` | `a5d92700d03bddacb9c4db87482d9eb7f7812b02` | Databento key/live/historical use is rejected in production by ZERO MONEY policy; both seconds switch and allowlist default OFF |
| `backend/app/provider.py` | `94cb23d66659126c9c1227c0c59f529ff7aca65b` | Current runtime provider manager is Databento-specific and requires explicit live symbols |

The current configured market-data scope is CME futures-oriented: default dataset `GLBX.MDP3`, allowed roots `ES,NQ,GC`, with explicit raw contract symbols. It is not a generic all-exchange crypto-pair feed.

### Provider catalog result

The catalog deliberately records candidates, not approvals:

- **Databento:** finite introductory credits; live access is subscription-metered. Trial credits are not recurring $0. Production config explicitly rejects Databento credentials and provider enablement.
- **CME real-time:** classified as paid/restricted. It cannot enter the project's zero-cost baseline.
- **CME delayed website quotes:** at least 10-minute delayed, not a machine-readable WebSocket feed, and reuse/display rights are not approved.
- **Binance / Kraken public crypto spot:** public market-data endpoints exist, but they are exchange-specific crypto spot, not the current CME futures universe; rights for app display/redistribution remain unknown.
- **Alpaca Basic:** IEX-only real-time equity coverage with a 30-symbol WebSocket limit in the catalog; not consolidated all-US-venue coverage and not CME futures.
- **CoinGecko Demo / Alpha Vantage / Twelve Data:** data families, freshness, rate/credit ceilings, or display terms do not satisfy the current full live trades + quotes + order-book + OHLCV requirement.

The provider model fails closed whenever pricing is not recurring-free or intended-use rights are not approved. The catalog test asserts that **zero current candidates** are eligible for the $0 production baseline.

**Provider compatibility result: GREEN — candidate inventory and fail-closed eligibility logic audited.**  
**Live provider acceptance: BLOCKED — no current candidate satisfies the complete asset-scope, live-data, recurring-$0, quota, and display-rights requirements.**

## 3. Technical implication

A genuine WSS transport alone is not a market-data product. Production acceptance requires a real provider adapter, an instrument universe compatible with the chart, documented event semantics, legal display rights, quota headroom, reconnect/replay, and a reachable origin/runtime.

The current Databento adapter cannot be activated in production under the project's zero-money constraint. The crypto spot candidates cannot be silently substituted for the existing CME futures instrument set. The delayed CME website is not a valid WSS source. Therefore, wiring any of these candidates into production now would either violate the cost boundary, change the product's data scope, or rely on unapproved rights.

## 4. Architecture options

| Option | Pros | Cons | Risk (1–25) | Difficulty | Fit |
|---|---|---|---:|---|---|
| A. Keep existing FastAPI provider path and supply a verified public HTTPS origin | Preserves current backend, Firebase, Redis and instrument semantics | No owner-controlled origin is evidenced; current provider is blocked by $0 policy | 24 | Medium-high | Only if a compatible recurring-free provider and origin are both proven |
| B. Cloudflare-native Worker/DO gateway with an independently approved provider | Native edge WebSocket server; can isolate fan-out and bounded queues | No DO namespace exists; outbound provider WebSockets do not hibernate; quotas and provider rights remain unresolved | 17 | High | Architecture investigation only; no deployment yet |
| C. Replace the current futures universe with exchange-specific public crypto spot | Public WSS market data exists and avoids paid API credentials for some public streams | Changes the product scope; symbol coverage, connection caps, terms and redistribution rights still need review; not a drop-in replacement | 20 | High | Only after explicit product-scope decision and rights/quota approval |
| D. Keep live WSS OFF and preserve non-live app operation | No new runtime consumption; preserves $0 boundary and current product scope | Does not deliver production live data | 4 | Low | Safest operating mode until A or B meets every gate |

**Selected strategy:** D for current operation; B remains the preferred technical investigation if a fully approved recurring-free provider and quota-safe topology are proven. Do not deploy or change market scope by assumption.

## 5. Quota and cost boundaries

- Cloudflare account inventory at this audit: 2 Worker scripts, 0 Durable Object namespaces, 0 production-ingress Worker scripts.
- Workers Free has finite documented request and CPU limits. Durable Objects have separate request and duration allowances; neither is unlimited or a lifetime guarantee.
- Cloudflare documents that Durable Object WebSocket hibernation applies to server-side accepted sockets, not outgoing WebSockets. An active outbound connection changes the object's eviction behavior and must be included in duration/quota modelling.
- Binance's official Spot WebSocket documentation states a 24-hour connection lifetime, server ping/pong requirements, a 5 incoming-message/second control limit, up to 1,024 streams per connection, and 300 connection attempts per 5 minutes per IP. These are provider transport constraints, not a guarantee that every DEZZTA pair can be covered or that redistribution is permitted.
- No measured DEZZTA event rate, fan-out, provider message rate, active connection duration, CPU/event, or account quota consumption exists. A safe concurrency number cannot be calculated from source code alone.

No deployment is justified while the origin, approved provider, and measured quota headroom are absent.

## 6. Red-team premortem

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Paid feed accidentally activated | Trial credit mistaken for recurring-free service | API key or subscription-only setting appears in production config | Cost exposure and provider shutdown | Production config rejects paid/trial provider credentials; no plan mutation | Keep live provider OFF |
| Wrong market universe displayed | Crypto spot feed substituted for CME futures | Symbols/contract definitions do not match canonical instrument registry | Misleading charts and derived metrics | Enforce asset-class and instrument-identity compatibility | Retain current non-live universe |
| Unauthorized redistribution | Public endpoint assumed to grant app display rights | Rights status remains UNKNOWN | Legal/account access risk | Require written/official rights evidence before activation | Do not display that source |
| WSS quota exhaustion | Unbounded outbound provider socket or fan-out | Requests, CPU, GB-s or active duration rises toward limits | Live service interruption and cost exposure | Bounded queues, connection caps, load model, telemetry, and OFF switch | Fail closed and keep live path disabled |
| False production acceptance | CI fixture or synthetic probe mistaken for provider E2E | No real provider provenance, sequence or public WSS 101 | Users see synthetic/stale data as live | Require provider frame provenance + public handshake + reconnect/soak evidence | Reject production acceptance |

## 7. Exact execution sequence and Definition of Done

1. **Provider rights and scope:** DoD = one candidate matches the existing asset universe, required data families, recurring $0 cost, quotas, and app display rights. Test = official terms and API docs reviewed; candidate passes `zero_cost_activation_blockers`.
2. **Origin/runtime:** DoD = reachable public HTTPS origin and WSS-capable runtime are evidenced. Test = TLS/health check and public WSS 101 followed by controlled close.
3. **Provider adapter:** DoD = real provider frames are parsed with timestamp, symbol identity, sequence/replay semantics and reconnect behavior. Test = malformed frames, disconnect, server shutdown, duplicate/out-of-order sequence and backpressure.
4. **Cost envelope:** DoD = measured worst-case traffic retains a documented safety margin under verified Free limits. Test = bounded soak, event/fan-out arithmetic and quota telemetry; no speculative deployment.
5. **Production lifecycle:** DoD = owner authentication/revocation, Redis/DO durability, multi-replica OFF convergence, recovery and rollback are proven. Test = stale token, Redis outage, split revision, provider stop acknowledgement and restart.
6. **Acceptance:** DoD = public WSS 101 + genuine provider frames + Android physical-device E2E + reconnect/soak + quota evidence. Both server master and second-timeframe switches remain OFF by default.
7. **Stage gate:** Only after WebSocket production acceptance reaches 100% may Gate 10 be validated. Stages 2–6 remain locked until Stage 1 and Gate 10 are accepted. APK release remains Stage 6.

**Plan B trigger:** if no provider/origin/persistence combination passes the $0, data-scope, rights, security and quota gates, keep live WSS disabled and preserve non-live operation. Do not upgrade, use a paid trial, or silently substitute another market universe.

## 8. Deadline arithmetic and risk

From 7 December to 24 December 2026 there are **17 calendar days**. The current blocker is not a missing toggle: it is the absence of a compatible, approved recurring-free provider and reachable production origin. Stage 1 cannot be honestly marked complete until the actual production acceptance evidence exists. The date remains the project target, but it cannot be promised as a guaranteed outcome while these external prerequisites are unresolved.

## 9. External technical references

- Binance official Spot WebSocket Streams: https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md
- Cloudflare Durable Object WebSocket hibernation and outbound socket behavior: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Cloudflare outbound connections lifecycle: https://developers.cloudflare.com/changelog/post/2026-06-19-outbound-connections-keep-dos-alive/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- CME Group Market Data Fee List (effective 2026-06-01): https://www.cmegroup.com/market-data/files/june-2026-market-data-fee-list.pdf

## 10. Status

- Provider catalog and zero-cost eligibility logic: **GREEN — source/test-contract scope**.
- Existing WebSocket Server Master and seconds switch separation: **GREEN — source-contract scope only; not repeated as new work**.
- Compatible recurring-$0 live provider: **BLOCKED — no candidate currently passes**.
- Public HTTPS/WSS production origin: **BLOCKED — not evidenced/deployed**.
- Cloudflare production ingress/DO topology: **BLOCKED — no ingress Worker and no DO namespace**.
- Public WSS + genuine provider E2E: **NOT ACCEPTED**.
- Gate 10: **LOCKED**.
- Stages 2–6 / APK release: **LOCKED**.
- Scanner Pair: **DEFERRED until WSS 100%; no implementation started**.
- Zero-cost guardrails: **PRESERVED — no plan, billing, deployment, provider or resource mutation**.
