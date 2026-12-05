# Batch 184 — WebSocket Server Master Switch Controls Upstream Provider Lifecycle

Date: 5 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
Previous head: `a354996fe88147a35ef3a42654614b20c7b2aa28`

## Change

The shared WebSocket Server Master state now also gates the source-role `ProviderManager` lifecycle:

- At startup, the source role reads the authoritative shared state before starting the provider. OFF does not briefly start the upstream feed.
- When the shared state changes to OFF, the source role calls `ProviderManager.stop()` and marks its local lifecycle stopped only after the source adapter's stop call returns successfully.
- If source shutdown raises or times out, the provider remains `degraded` with `source_stop_unconfirmed`; the source handle is retained, restart is blocked, and later watchdog ticks retry shutdown. The Databento adapter also retains its SDK client handle until `client.stop()` returns successfully.
- Process teardown still closes the shared Redis guard even when upstream stop cannot be confirmed; the shutdown uncertainty is logged without falsely reporting the provider as stopped.
- When the state changes to ON, the source role calls `ProviderManager.start()` once.
- A per-process async lock serializes start/stop transitions and prevents duplicate concurrent lifecycle operations.
- A Redis/control-store read failure is treated as OFF for provider lifecycle and the existing client gateway.
- Gateway replica roles do not start a second upstream provider; they retain their separate replica-worker lifecycle.
- The watchdog interval remains 10 seconds in production. The test interval is monkeypatched only in isolated tests; production configuration is unchanged.

## Cost / quota calculation

At the production polling interval:

`state reads/day/process = 86,400 / 10 = 8,640`

For N source/gateway backend processes sharing the state key:

`total reads/day = 8,640 × N`

This is a bounded Redis read cost, not zero usage. OFF stops the configured source provider manager after the next successful control-state poll, but does not stop the ASGI process, Cloudflare Worker, Redis, hosting baseline, or independent publisher/replica processes. Those resource lifecycles remain separate and must not be described as stopped by this switch.

No Cloudflare resources, Workers Paid, paid services, Vercel deployments, billing settings, provider credentials, or APK release artifacts were changed.

## Tests added

- Server ON at startup starts the provider exactly once.
- Switching OFF stops the provider.
- Switching ON restarts the provider exactly once.
- OFF before lifespan startup does not briefly start the provider.
- The production polling interval remains 10 seconds; tests use a short isolated interval to avoid slow CI.

## Acceptance boundary

This is source-level lifecycle integration with deterministic fake-provider tests. It does not prove a live production provider feed, public WSS origin, Firebase production authentication, cross-process deployment behavior, Redis quota headroom, or a permanent zero-cost CME futures feed. It does not close the remaining production-readiness gates by itself.
