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


## 12. Cloudflare-native WSS alternative — researched 2026-12-02

The initial local-first proposal omitted an important Cloudflare option. Cloudflare Workers can accept browser/mobile WebSocket connections, and the Workers WebSocket API documentation also describes a Worker opening an outbound WebSocket to a remote server. A SQLite-backed Durable Object can coordinate client sockets, persist bounded state, and fan out provider events. This creates a possible Cloudflare-native design without a FastAPI origin or Cloudflare Tunnel.

### Candidate topology

`Android app → Cloudflare Worker (HTTPS/WSS) → one provider Durable Object (SQLite)`

- Worker validates a short-lived app credential and routes the WebSocket upgrade to a Durable Object.
- A provider-scoped Durable Object owns one upstream public provider WebSocket, a shared subscription set, and downstream client sockets.
- Pair subscriptions are reference-counted; one upstream stream is shared across local clients.
- The Durable Object stores only bounded replay/cursor metadata and verified event state required by the acceptance contract.
- The client still persists chart history locally in SQLite.
- Cloudflare Tunnel and a user-owned always-on origin are not needed in this topology.
- This is a candidate to investigate, not a deployed or accepted replacement for the existing FastAPI/Redis design.

### Free-plan quota model (not an unlimited service)

Cloudflare's current documentation lists Workers Free at 100,000 requests/day and 10 ms CPU per invocation. SQLite-backed Durable Objects are available on Workers Free and list 100,000 requests/day, 13,000 GB-seconds/day, 5 million row reads/day, 100,000 row writes/day, and 5 GB stored data. Durable Object incoming WebSocket messages count at a 20:1 ratio for request billing; outgoing WebSocket messages and protocol ping frames are not charged as requests. WebSocket connection establishment is a request. Exceeding a free-tier Durable Object limit causes further operations of that type to fail until the daily reset.

The quota arithmetic is material:
- A single continuously active 128 MiB Durable Object would consume approximately 10,800 GB-seconds/day (0.125 GiB × 86,400 seconds), leaving about 2,200 GB-seconds/day before the published 13,000 GB-seconds/day free allocation. This is a theoretical upper-bound estimate, not a measured runtime result.
- If the provider sends one inbound one-second candle message per subscribed instrument per second, one instrument produces 86,400 inbound messages/day, or approximately 4,320 request-equivalents at the 20:1 rule. Twenty such instruments produce approximately 86,400 request-equivalents/day before client upgrades, control messages, alarms, or other account usage. This leaves little headroom. Thirty instruments would be approximately 129,600 request-equivalents/day and exceed the 100,000/day allocation before overhead.
- Real trade streams can be much more frequent than one candle message per second. They must not be assumed to fit this budget.
- Multiple always-active provider Durable Objects multiply duration consumption. A design that keeps several provider sockets permanently connected may exceed the free allocation even if request counts are low.

Therefore any Cloudflare-native implementation must enforce hard global quotas, per-provider subscription caps, per-user connection caps, bounded writes, backpressure, stale-state disclosure, and a fail-closed quota mode. No automatic paid overage or plan upgrade is permitted.

### Account-level billing gate

Cloudflare documentation says Workers Standard usage model is available to Workers Paid plans, while the Free plan has separate limits. The currently inspected account/Worker inventory reported `usage_model=standard`, while the dashboard previously displayed “Workers Free — Active”. These signals conflict and billing endpoints were not readable through the connected account integration. The account's effective billing state is therefore NOT VERIFIED.

No Durable Object namespace, Worker, domain, DNS zone, Tunnel, or deployment may be created until the account's actual Workers plan and usage model are reconciled with authoritative billing evidence and a zero-charge configuration is confirmed. Do not change the usage model, enable billing, or add a payment method as a workaround.

### Technical acceptance tests required before selection

1. Confirm the actual account plan and that deploying SQLite-backed Durable Objects cannot trigger paid Workers Standard usage.
2. Build an isolated local Miniflare/workerd proof with a mock provider WebSocket; do not connect a production account.
3. Verify outbound upstream WebSocket lifecycle, 24-hour provider reconnect, DO eviction/restart, client hibernation behavior, and recovery when the upstream socket closes.
4. Measure GB-seconds, incoming message request-equivalents, SQLite rows read/written, CPU time, memory, and connection counts under a bounded instrument matrix.
5. Prove one upstream subscription per instrument across multiple downstream clients, lease release, backpressure, duplicate/gap detection, bounded replay, and stale-data behavior.
6. Set conservative limits well below every free quota and prove that the app remains local/offline when the quota guard closes new subscriptions.
7. Only after all of the above, compare the Cloudflare-native candidate against Android direct-to-provider WSS. Choose the simpler architecture that meets the user's required data coverage and verified free-tier budget.

### Updated architectural conclusion

Cloudflare remains an explicit preferred platform direction, but a Cloudflare Tunnel is not the right zero-origin primitive for this project because Tunnel requires an existing server/network origin. A Worker + SQLite-backed Durable Object is the Cloudflare-native candidate worth proving locally. Android direct-to-provider WSS remains the fallback if Cloudflare account billing or DO quota economics cannot be verified. Neither option is accepted as production-ready today.

## 13. Correction: outbound WebSocket lifecycle in Durable Objects — verified 2026-12-02

A second pass against the current Cloudflare Durable Objects WebSocket documentation changes the recommendation in Section 12.

Cloudflare documents that **outbound WebSockets do not hibernate**. Hibernation applies when the Durable Object acts as a WebSocket server for downstream clients. An active outbound connection can prevent eviction, but only for a maximum of **15 minutes per connection**. After that window, normal eviction rules resume even if the outbound connection itself remains open. The Durable Object can therefore be evicted while the provider socket is still open; code must not assume that an always-open provider socket guarantees a permanently resident coordinator.

Official evidence:
- Durable Objects WebSocket best practices: https://developers.cloudflare.com/durable-objects/best-practices/websockets/ — explicitly states that outbound WebSockets do not hibernate and that an outbound connection prevents eviction for up to 15 minutes.
- Cloudflare changelog, 19 June 2026: https://developers.cloudflare.com/changelog/post/2026-06-19-outbound-connections-keep-dos-alive/ — confirms the 15-minute maximum after which standard eviction rules resume.

### Engineering consequence

The Section 12 topology, `Worker → provider-scoped Durable Object → persistent provider WSS`, is **not accepted as a 24/7 zero-cost production design**. The prior GB-second estimate was only a theoretical duration calculation and did not account for the non-hibernatable outbound socket lifecycle. It must not be used as proof of continuous availability or zero cost.

Do not attempt to defeat this lifecycle with a permanent alarm, timer, or periodic keepalive. Such a mechanism would keep the object active, consume duration, add operational complexity, and still would not establish an unlimited free service.

### Revised candidate order

1. **Stateless Cloudflare Worker WebSocket proxy:** one downstream app connection maps to one outbound provider WebSocket within the same Worker request lifecycle; no Durable Object is assumed. This is only a candidate. It requires a pinned local workerd/Miniflare proof of outbound connection, bidirectional frame forwarding, close propagation, reconnect behavior, runtime updates, and CPU/quota measurements before any production consideration.
2. **Android direct-to-provider WSS:** fallback if the Worker proxy cannot meet the lifecycle or free-quota requirements. Only public, documented, lawful data access may be considered. Private provider credentials must never be embedded in the APK.
3. **Durable Object:** retain only for bounded coordination and downstream client hibernation where no permanently open outbound provider socket is required. Do not use it as the assumed owner of a continuous provider connection.

### Gate and deployment controls

- No Cloudflare resource, namespace, Worker route, DNS record, Tunnel, billing setting, or deployment is changed by this correction.
- No production WebSocket acceptance is awarded. A local mock proves runtime mechanics only; a real provider connection and physical Android acceptance are separate requirements.
- Account billing remains NOT VERIFIED while the observed `usage_model=standard` and dashboard Free label remain unreconciled.
- The exact Worker outbound-WebSocket behavior must be tested in the repository's pinned local runtime. Documentation support alone is not a runtime test.
- Stage 1 remains subject to its 40/40 acceptance matrix. Gate 10 and Stages 2–6 remain locked pending their defined approvals.
