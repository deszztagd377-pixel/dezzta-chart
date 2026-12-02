# ADR: Permanent-Zero-Cost, Local-First Runtime Architecture

- Date: 2026-12-02
- Status: PROPOSED — design record only; not yet implemented or accepted
- Baseline: `work/batch134-websocket-evidence-reconciliation` at `3f9f16ac350e063004cc175a9baecba6946f1b8c`
- Scope: runtime architecture, market-data transport, persistence, build/distribution, cost controls
- Non-goals: indicator implementation, Scanner Pair, broker connectivity, auto-trading, production deployment, final APK

## 1. Decision objective

Keep DEZZTA's essential charting workflow usable without a DEZZTA-operated paid server, paid database, paid relay, paid domain, subscription, trial conversion, or automatic plan upgrade. The app must fail closed when a free upstream quota or policy changes; it must never silently switch to a paid service.

"Permanent zero cost" is an engineering constraint on DEZZTA-controlled infrastructure, not a guarantee about third-party providers, mobile data, electricity, or future pricing decisions. No external provider can be contractually guaranteed free forever. Provider access is therefore replaceable and optional.

## 2. Proposed architecture

Use an Android local-first runtime with direct, provider-specific public market-data WebSocket connections:

1. Android app owns the connection lifecycle and subscribes only to user-enabled instruments.
2. Provider adapters normalize exchange messages into a provider-neutral event model.
3. A local market-data engine validates timestamps, sequence/order where supplied, instrument identity, session rules, and candle boundaries.
4. SQLite stores local metadata, user preferences, and bounded historical/cache data.
5. The chart consumes validated local events; no cloud service is required to render cached charts or operate local UI.
6. Provider adapters are isolated behind interfaces so an upstream can be disabled or replaced without changing chart rendering.

No DEZZTA-operated always-on FastAPI origin, Redis, cloud database, or relay is required for the core single-device workflow.

## 3. Cloudflare position

Cloudflare remains an optional edge/integration capability, not a mandatory market-data hop.

- Do not create a DNS zone, Tunnel, Worker, Durable Object, or other resource for this ADR.
- Do not deploy the existing production-ingress Worker until its account usage model, quotas, origin, and zero-charge behavior are verified.
- A Cloudflare Tunnel only connects to an existing origin; it does not provide an always-on FastAPI origin.
- The currently observed account setting `default_usage_model=standard` is not sufficient evidence of a free-only configuration. Treat Cloudflare production deployment as blocked until authoritative billing/plan evidence confirms no charge exposure.
- If Cloudflare cannot be used under a confirmed free-only configuration, direct provider WSS remains the core route; do not buy a domain or change plans to preserve a Cloudflare dependency.

## 4. Provider and data policy

- Use only official public market-data endpoints whose current terms permit the intended use.
- Do not embed provider secrets in the APK, frontend bundle, repository, or URL query strings.
- Public market data is not equivalent to unrestricted historical data, licensed futures data, or all-market coverage.
- Maintain provider-specific symbol maps, rate limits, stream limits, heartbeat rules, reconnect windows, and maintenance behavior.
- A provider's free access is conditional and may change. When limits or terms change, disable that provider or reduce subscriptions; never enable a paid fallback automatically.
- Display source, last update time, connection state, and stale-data state. Never fabricate candles or fill missing events with synthetic market prices.
- No promise of CME/futures real-time data unless a lawful zero-cost source is verified for the exact dataset and use.

## 5. Pair subscription and device resource controls

The subscription manager is local to the app and must implement the already specified Stage 2 semantics when that stage is authorized:

- OFF ALL: global OFF and clear ON exceptions.
- ON ALL: global ON while preserving explicit individual OFF exceptions.
- OFF THIS PAIR: pair override OFF.
- ON THIS PAIR: pair override ON even when global default is OFF.
- Effective state: pair override, otherwise global default.
- Reference-count subscriptions so multiple chart panels share one upstream stream.
- Stop streams when the last lease is released; retain an explicit retry/recovery state if shutdown is not confirmed.
- Persist user intent locally; use bounded leases/TTL for process death and force-stop recovery.
- Respect per-provider connection/subscription ceilings and Android memory/network budgets.
- Do not implement the Stage 2 feature before explicit stage authorization. This ADR defines its future constraints only.

## 6. Local storage, security, and offline behavior

- SQLite is the default local persistence layer.
- Keep cache retention bounded and configurable; expose cache size and last successful update.
- Use Android Keystore-backed key material for secrets that genuinely need local persistence.
- Do not require Firebase, Redis, or cloud identity for the basic chart to open and display locally cached data.
- If cross-device identity is added later, it must remain optional and have a documented free-quota ceiling and a no-cloud fallback.
- On loss of connectivity, preserve last verified candles and clearly mark data stale; do not imply that stale data is live.
- Backup/export is user-controlled and must not silently upload private data.

## 7. Build, update, and distribution

- Build APKs using existing GitHub Actions capacity only when within the applicable free allowance. Do not assume private-repository Actions are unlimited.
- Prefer tagged GitHub Releases for APK distribution; do not deploy Vercel merely to test the app.
- Keep update checks informational and user-initiated/consented. Android installation still requires the platform's normal user approval.
- Use signed releases, checksums, version compatibility checks, and a tested database migration path.
- Pin dependencies and use scheduled security/update review that creates reviewable changes; do not auto-merge or auto-deploy unreviewed dependency updates.
- If free CI quota is exhausted, pause nonessential builds rather than upgrade or incur charges.

## 8. Cost guardrails

The following are prohibited without a new explicit user authorization that also confirms a zero-charge plan:

- paid plans, trials that convert to paid, paid domains, paid data feeds, paid APIs, paid database tiers, paid build minutes, paid storage, paid egress, paid observability, and paid marketplace add-ons;
- automatic plan upgrades, paid fallback providers, billing activation, resource creation with uncertain pricing, or deployment intended only to see whether a build succeeds.

Before any cloud operation, record: current plan, usage model, free quota, current consumption, operation's expected request/build/storage/egress impact, overage behavior, and rollback. If any of these cannot be verified, do not perform the operation.

The app must have a quota-exhaustion mode: stop or reduce cloud/provider requests, retain local data, disclose stale/offline status, and wait for a deliberate user action. Never purchase more capacity.

## 9. Acceptance gates for this ADR

This document alone awards no Stage 1 points and does not close WebSocket production acceptance.

Before implementation approval:
- map the existing FastAPI, ProviderManager, Redis, Firebase, ticket, and ACK responsibilities to local equivalents or explicitly optional features;
- define the security boundary for direct provider connections and verify each provider's terms;
- update the architecture diagram, threat model, data-retention policy, and Stage 1 acceptance matrix only after the new boundary is agreed;
- preserve Stage 1's 40/40 gate and do not enter Stage 2 without explicit authorization.

Before any claim of real WebSocket acceptance:
- connect the Android app to an official provider's actual public WSS endpoint;
- verify subscribe/unsubscribe, heartbeat, disconnect, reconnect, stale-data handling, and sequence/candle integrity on-device;
- capture reproducible evidence including provider, instrument, timeframe, timestamps, app version, and test conditions;
- verify that no DEZZTA relay or synthetic fixture is carrying the purported live feed.

## 10. Current implementation boundary

This ADR is a proposal only. It does not change runtime code, the existing Stage 1 acceptance matrix, Gate 10, feature flags, provider configuration, Cloudflare resources, Vercel deployments, or release artifacts. Existing production WebSocket architecture must not be described as replaced until a separately reviewed implementation and migration are complete.

## 11. Reference documentation

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Tunnel architecture: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/
- GitHub Actions billing: https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions
- GitHub Actions usage limits: https://docs.github.com/en/actions/reference/limits
- Binance Spot WebSocket streams: https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md
- Kraken WebSocket API: https://docs.kraken.com/api/docs/websocket-v2/
- Android Keystore: https://developer.android.com/privacy-and-security/keystore
