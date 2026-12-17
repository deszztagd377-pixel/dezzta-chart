# Standalone live-data feasibility and deployment boundary

Date: 2026-12-11
Repository branch: `work/cloudflare-native-backend`
Audited source: `edaf39ae369114b3f696c84b1e3d3fba9b9d6fcd`
Scope: Stage 1 architecture feasibility research and non-regression design.
Status: FEASIBILITY CONFIRMED; production data path NOT ACCEPTED.
Cost: ZERO COST; read-only research and repository documentation only.

## Executive decision

A Standalone-first Android APK can receive live updates over an Internet connection without a VPS, Docker, Nginx, or an always-on server managed by the project owner. The APK can connect to a Cloudflare Worker WebSocket endpoint over WSS. The Worker can authenticate/authorize the session and route the connection to a Durable Object, which can coordinate client sessions and maintain an upstream provider connection.

This does not mean the APK is offline-live: Internet access and a permitted external market-data provider remain necessary. Cloudflare is compute/network infrastructure, not a source of market prices. A provider's credentials, contract, dataset, symbol mapping, rate limits, timestamp semantics, and redistribution rights remain independent requirements.

The selected architecture remains:

- Android APK: chart rendering, indicator calculations, drawings, analytics, local workspace, validated local history and reconnect logic.
- Cloudflare Worker: HTTPS API gateway, identity verification, entitlement checks, ticket issuance, canonical data contracts, and routing.
- Durable Objects: stateful WebSocket coordination and provider-session lifecycle.
- D1: canonical instruments, provider mappings, entitlement state, server control and short-lived ticket records.
- External provider: actual licensed market data.
- Local app storage: durable history/cache for offline viewing and replay when the source dataset supports it.

No VPS or Docker is required for the Cloudflare-native runtime. Docker/FastAPI files remain an optional legacy/container test path in the repository; this document does not delete or waive them.

## Evidence from Cloudflare documentation

1. Cloudflare Workers supports WebSocket endpoints and bidirectional real-time communication:
   https://developers.cloudflare.com/workers/runtime-apis/websockets/
   https://developers.cloudflare.com/workers/examples/websockets/

2. Durable Objects can coordinate multiple WebSocket clients and can also act as WebSocket clients to external servers. The Hibernation API is recommended for downstream client sockets. However, outgoing WebSocket connections do not support hibernation; an open outgoing connection can keep a Durable Object resident and billable. This is a material design and cost constraint for an upstream provider socket:
   https://developers.cloudflare.com/durable-objects/best-practices/websockets/
   https://developers.cloudflare.com/durable-objects/examples/websocket-hibernation-server/

3. Workers Cache does not cache WebSocket upgrade requests. Only eligible GET/HEAD HTTP responses are cached; WebSocket upgrade requests bypass cache. Therefore, a 1–5 second Workers Cache TTL cannot cache or throttle a live WebSocket stream:
   https://developers.cloudflare.com/workers/cache/
   https://developers.cloudflare.com/workers/cache/limitations/

4. Durable Objects Free-plan limits are finite. Current documentation lists daily request, compute-duration, SQLite row read/write and storage allocations; exceeding a Free limit can cause further operations of that type to fail. Zero-cost operation is therefore bounded capacity, not unlimited service:
   https://developers.cloudflare.com/durable-objects/platform/pricing/
   https://developers.cloudflare.com/durable-objects/platform/limits/

5. Capacitor Android runs in Android System WebView (with documented WebView requirements). Capacitor Preferences is for small key/value settings, not a high-volume transactional database; Capacitor's storage guide recommends SQLite for larger/high-performance local datasets:
   https://capacitorjs.com/docs/android
   https://capacitorjs.com/docs/apis/preferences
   https://capacitorjs.com/docs/v8/guides/storage

## Current deployed Cloudflare evidence (read-only inventory)

Cloudflare architecture inventory was read on 2026-12-11:

- `dezzta-chart-native-backend` is deployed with 100% traffic on its current version, workers.dev enabled, D1 binding `DB`, and Durable Object binding `QUOTE_HUB`.
- `dezzta-chart-public-wss` has a service binding to `dezzta-chart-wss-origin`; workers.dev is disabled.
- `dezzta-chart-wss-origin` receives that service binding; workers.dev is disabled.
- The native Worker is an isolated target and has not replaced the public WSS/origin production ingress or the APK's current backend endpoint.
- Direct HTTP probing of the native Worker health/readiness endpoints was not completed in this audit. Cloudflare API inventory is not a health check and does not prove an end-to-end data path.

The D1 database schema exists. Current row counts and provider activation remain separately gated; do not seed synthetic rows or fabricated prices.

## What is already implemented versus what is not

The native Worker source currently includes Firebase token verification, canonical BIQUOTE instrument catalogue access, short-lived entitlement-bound WebSocket tickets, a D1-backed Server Master defaulting OFF, and a Durable Object quote hub. The quote hub uses an outbound BIQUOTE SignalR WebSocket and downstream client WebSockets.

The implemented BIQUOTE contract is explicitly `INDICATIVE` bid/ask/mid. It does not provide exchange-traded volume or OHLCV in this route. Never convert indicative bid/ask ticks into fabricated candle volume, trade prints, or Footprint order-flow data.

The following are not accepted as production-ready:

- Provider terms/owner approval and production credentials.
- Non-empty production instrument and entitlement catalogue.
- Real authenticated provider connection through the deployed Worker to the APK.
- A complete multi-asset OHLCV history/snapshot API on the Cloudflare-native path.
- A provider-backed OHLCV WebSocket route with cursor/replay semantics equivalent to the existing frontend contract.
- Android device evidence for background/foreground, process death, network loss, reconnect, stale data and offline cache.
- Public production WSS ingress and operational/usage evidence.

## Critical design corrections

### Live stream versus cache

- Keep live WSS as a streaming path. Do not attempt to cache a WebSocket upgrade or tick stream in Workers Cache.
- Use HTTP caching only for cacheable, reusable historical/snapshot GETs whose data rights and freshness permit it.
- Do not shared-cache authenticated or per-entitlement responses. Authorization-bearing requests are normally bypassed by Workers Cache.
- The APK must maintain its own bounded local history cache and mark provider time, receive time, dataset, freshness and source identity.

### Durable Object upstream socket

The current quote hub's downstream client sockets can use the Hibernation API, but the outbound provider socket cannot hibernate. Do not assume that an always-open provider socket is free. Before enabling it, measure actual billable duration, request/message counts, idle behavior, reconnect behavior, and enforce the Server Master OFF/drain path. Preserve the default OFF state.

### Local storage

- Preferences/localStorage remain appropriate for small UI settings, not OHLCV series.
- The Android package currently generates a temporary Capacitor wrapper; it has no maintained native SQLite/Room persistence layer.
- Select one storage engine only after a small compatibility spike on the exact Capacitor/WebView target. Evaluate the maintained SQLite plugin/native bridge against IndexedDB-in-WebView with actual Android process-restart and storage-pressure tests.
- Required store semantics: canonical series key (provider, dataset, instrument, venue, interval, session/calendar), monotonic time ordering, deduplication, source and timestamp provenance, schema version, bounded retention, atomic batch writes, indexed range reads, migration, corruption recovery and restore tests.
- Keep a single repository abstraction so chart, indicators and replay consume the same validated series contract from local and remote adapters.

## Non-regression requirements

- No feature removal or downgrade of chart, timeframe, indicators, drawing tools, footprint/profile, replay, analytics or workspace.
- No synthetic/demo production candles or invented trade volume.
- Never label indicative, delayed, cached, stale or missing data as live.
- Do not place provider secrets or Firebase service credentials in the APK.
- Do not enable BIQUOTE or bootstrap real D1 entitlements without explicit owner authorization after reviewing provider terms.
- No paid resources, no Docker deployment, no VPS, no production ingress cutover, no main-branch mutation.

## Stage governance and next work

This is a Stage 1 architecture feasibility record, not a new project stage and not a stage-completion claim.

The six-stage roadmap and Stage 1 gate remain unchanged. Stage 1 stays provisional 30/40 and Gate 10 stays 0/10 until each red criterion has its own required evidence. Stage 2 remains unauthorized.

Next sequential Stage 1 work:
1. Define and test the local/remote capability boundary without changing existing chart contracts.
2. Finalize one Android durable-storage choice through a compatibility spike.
3. Implement the local series repository and its tests.
4. Wire the existing chart/indicator/replay consumers to that repository through non-breaking adapters.
5. Prove offline, process-restart, network-recovery and live reconnect on a physical Android device.
6. In a separate gated lane, finish provider/Cloudflare identity, entitlement, WSS and real OHLCV acceptance.

A CI debug APK build is not device acceptance. A successful Worker deployment is not market-data acceptance. A provider smoke test is not APK end-to-end acceptance.
