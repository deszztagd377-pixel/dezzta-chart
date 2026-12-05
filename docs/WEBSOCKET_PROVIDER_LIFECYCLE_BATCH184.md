# Batch 184 — WebSocket Server Master Switch Controls Upstream Provider Lifecycle

Date: 5 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
Previous head: `a354996fe881`
Owner-control API follow-up: `a2665971d15d`

## Change

The shared WebSocket Server Master state now also gates the source-role `ProviderManager` lifecycle:

- At startup, the source role reads the authoritative shared state before starting the provider. OFF does not briefly start the upstream feed.
- When the shared state changes to OFF, the source role calls `ProviderManager.stop()` and marks its local lifecycle stopped only after the source adapter's stop call returns successfully.
- If source shutdown raises or times out, the provider remains `degraded` with `source_stop_unconfirmed`; the source handle is retained, restart is blocked, and later watchdog ticks retry shutdown. The Databento adapter retains its SDK client handle until the SDK close watcher confirms session closure. It first requests graceful `Live.stop()`; if the close watcher does not confirm within the bounded deadline, it uses documented `Live.terminate()` and still requires close confirmation. If watcher startup did not complete, bounded `block_for_close(timeout=...)` is the fallback. Neither shutdown request alone is treated as proof that the transport has closed.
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

## Additional lifecycle hardening

- The provider reconnect supervisor now cancels and awaits both first-record/session-close event waiters in its finally block. This covers cancellation during the FIRST_COMPLETED wait and prevents orphan event tasks from accumulating across repeated Server Master ON/OFF cycles.
- A regression test captures the supervisor's event waiters, cancels the provider during connection establishment, and asserts every waiter is completed.
- Synchronous SDK start runs in a retained task protected from supervisor cancellation. Shutdown waits up to 10 seconds for that exact start operation to settle before invoking SDK stop, preventing a start/stop race that could leave an upstream session active after OFF.
- A blocking-start regression test proves stop is not invoked while the SDK start worker is still executing.

## Tests added

- Server ON at startup starts the provider exactly once.
- Switching OFF stops the provider.
- Switching ON restarts the provider exactly once.
- OFF before lifespan startup does not briefly start the provider.
- The production polling interval remains 10 seconds; tests use a short isolated interval to avoid slow CI.

## Acceptance boundary

This is source-level lifecycle integration with deterministic fake-provider tests. It does not prove a live production provider feed, public WSS origin, Firebase production authentication, cross-process deployment behavior, Redis quota headroom, or a permanent zero-cost CME futures feed. It does not close the remaining production-readiness gates by itself.


## Firebase owner-control API follow-up

The backend now exposes a separate owner-authenticated control surface:

- `GET /v1/owner/websocket/server`
- `POST /v1/owner/websocket/server` with strict `{"enabled": true|false}`
- The deployment must set the exact Firebase UID in server-only `WEBSOCKET_SERVER_OWNER_UID`. If absent, the endpoints fail closed with HTTP 503.
- Requests carry the signed Firebase ID token as a Bearer token. Firebase Admin verifies signature, issuer, audience, expiry and revocation; the backend compares the verified UID with the configured owner UID.
- Invalid/missing identity is HTTP 401; a verified non-owner is HTTP 403. No client-supplied UID is trusted.
- The Firebase UID and `OPERATOR_INCIDENT_TOKEN` must never be embedded in the APK. The APK can send its normal Firebase ID token after sign-in.
- The API has not yet been connected to an APK control screen. No owner UID is configured or assumed by this code change.

Tests cover owner read/write, missing owner configuration, non-owner rejection, identity-provider unavailability, invalid token handling, strict boolean payloads, and unauthenticated access. These are API-level tests, not a live Firebase production identity proof.
