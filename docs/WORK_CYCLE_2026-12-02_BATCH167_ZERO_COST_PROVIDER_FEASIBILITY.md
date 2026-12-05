# Batch 167 — Zero-cost provider feasibility and WebSocket production boundary

Date: 2 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN, DRAFT, UNMERGED  
Scope: source inspection and public documentation review only. No source runtime, provider credential, Cloudflare resource, billing setting, deployment, or production data was changed.

## 1. Decision summary

**Do not replace the current market-data API key with a guessed "free forever" provider.** The inspected application is configured around CME-style futures roots `ES`, `NQ`, and `GC`, and the current backend's production configuration explicitly refuses Databento credentials or live/historical enable flags under the ZERO MONEY policy. The available official sources reviewed do not establish a permanently free, no-card, no-expiry, real-time CME futures feed with redistribution rights for this app.

A public WebSocket feed for a different asset class is not a drop-in replacement for the current futures contract catalog. Changing asset classes, symbols, exchange semantics, market hours, licensing, and UI identity would be a product decision, not a safe key substitution. No provider was selected or connected.

## 2. Source inspection — existing backend

Inspected `backend/app/config.py` and `backend/app/main.py` on `work/batch134-websocket-evidence-reconciliation`.

Verified source facts:
- Provider implementation imports Databento live and historical adapters.
- Provider access is optional and disabled unless explicitly configured.
- Production configuration rejects a Databento API key or live/historical enable flags with the ZERO MONEY policy.
- The default instrument roots are `ES,NQ,GC`.
- The backend can start without a provider and report provider disconnected.
- Authenticated WebSocket subscribers can receive bars only when validated bars enter the OHLCV pipeline.
- The local offline provider adapter is explicitly fixture-only; it is not a real feed.

Implication: the authenticated WebSocket transport and OHLCV pipeline do not themselves create market data. A genuine feed requires a compatible, permitted source adapter and a separately verified production ingress.

## 3. Provider cost/licensing evidence

### Databento

Official pricing page:
https://databento.com/pricing

The page states:
- New accounts receive USD 125 in free credits.
- Historical data has usage-based pricing.
- Live data is included in Standard/Plus/Unlimited subscription tiers.
- Standard is displayed at USD 199/month.
- Credits expire after six months according to the pricing page.

Therefore free credits are a time-limited trial/credit, not a permanent zero-cost live feed. Do not configure it for production under this project policy.

Official service comparison:
https://databento.com/docs/quickstart/choose-service

It distinguishes historical usage-based data from live data with monthly license fees.

### CME Group

Official market-data API pages:
- https://www.cmegroup.com/market-data/market-data-api.html
- https://www.cmegroup.com/tools-information/webhelp/data-services-portal/Content/GettingStarted.html

CME describes real-time futures/options WebSocket APIs and a data-services portal for licensing and subscriptions. The reviewed pages do not establish a permanent free production entitlement for the required futures data. A low-cost or self-service API is not equivalent to a zero-cost license.

### Scope boundary

A provider that publishes a public feed for another asset class may be useful for a separate chart-demo profile, but it does not automatically supply CME futures data or grant redistribution rights. No such provider was selected in this batch. Any future source must pass all of:
1. Explicit permanent no-cost terms, not expiring credits or a trial.
2. No mandatory card, paid plan, minimum spend, or automatic renewal.
3. Instrument and venue compatibility with the app's approved catalog.
4. Explicit personal-use and redistribution/display rights appropriate to the app.
5. Published connection, subscription, and rate limits compatible with Cloudflare Workers Free.
6. Stable reconnect, heartbeat, snapshot/replay, sequence-gap and stale-data behavior.
7. No credentials embedded in the Android/frontend bundle.
8. A source-specific integration test and end-to-end acceptance before enabling live data.

If any item is undocumented, treat the source as NOT APPROVED and leave live feed disabled.

## 4. Cloudflare Free capacity — bounded, not unlimited

Official limits:
https://developers.cloudflare.com/workers/platform/limits/

Workers Free documents 100,000 requests/day and 10 ms CPU per invocation. This is an ingress/runtime allowance, not a market-data entitlement. A Free Worker cannot manufacture a market feed, remove exchange licensing, or guarantee unlimited persistent connection capacity. WebSocket upgrade requests, reconnection frequency, number of subscribers, message fan-out, CPU and egress must be measured against the actual workload.

Cost-control rules:
- Keep second-based timeframes OFF and the allowlist empty.
- Do not invoke Workers as a synthetic soak test.
- Do not deploy a new ingress until the complete route, request budget, CPU budget, origin/auth policy, and rollback plan are reviewed.
- Do not create paid subscriptions, trials, payment methods, top-ups, or paid hosting.
- Keep Vercel deployment out of test loops; use existing GitHub Actions allowances.

## 5. WebSocket acceptance checklist

| Area | Status | Evidence / next proof |
|---|---|---|
| Authenticated backend WebSocket transport | GREEN — source/CI tested | Existing backend tests; not public ingress acceptance |
| Origin allowlist and ticket binding | GREEN — source/CI tested | Exact-origin and auth tests; still require external E2E |
| Second-timeframe quota guard | GREEN — implemented, default OFF | Empty production allowlist; no live seconds feed |
| Client visibility/online lifecycle | GREEN — source/CI tested | Pause/reacquire behavior; physical Android network handover remains open |
| OHLCV persistence/outbox/replica components | GREEN — source/CI tested | Synthetic/local fixtures; owner-host persistence/recovery remains open |
| Cloudflare Worker inventory | GREEN — read-only inventory | Only relay and lifetime-probe Workers; no custom domain/DO namespace observed |
| Synthetic lifetime probe | GREEN — synthetic proof only | Must never be described or routed as market data |
| Real provider source compatible with ES/NQ/GC | AMBER — not approved | No permanent zero-cost entitlement established |
| Public DEZZTA HTTPS/WSS ingress | AMBER — not accepted | Owner-controlled endpoint and browser/Android E2E evidence absent |
| Owner Firebase and entitlement E2E | AMBER — owner evidence absent | Sign-in, expiry, revocation, denial, ticket and reconnect |
| Owner Redis TLS/ACL/persistence | AMBER — owner evidence absent | Real owner-host acceptance required |
| Android physical-device lifecycle | AMBER — owner evidence absent | Background/foreground, Wi-Fi/mobile handover, offline recovery |
| Production load/soak and quota | AMBER — not run | Must have approved source and bounded test budget first |

## 6. Stage and governance

- Stage 1 remains 30/40 provisional; owner-environment criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 remain outstanding.
- Gate 10 remains 0/10 and locked.
- Stages 2–6 remain locked pending Stage 1 acceptance and explicit owner authorization.
- Final APK remains Stage 6 only.
- No indicator development or Scanner Pair work.
- No production WSS activation, deployment, provider connection, or Cloudflare mutation occurred in this batch.
- The project has one-phone constraints; GitHub Actions can verify repository behavior, but it cannot substitute for owner-host or physical Android evidence.

## 7. Final engineering disposition

The safe zero-cost action is to keep the existing provider disabled, preserve the authenticated WebSocket/OHLCV architecture, retain the second-timeframe guard OFF, and reject expiring credits or paid live-data subscriptions. Do not label production WebSocket complete until a compatible source with explicit perpetual zero-cost terms and lawful display rights is accepted, then verified through the actual public ingress and Android client.

This batch is an engineering feasibility decision, not a Stage 1 score increase.
