# Batch 182 — WebSocket Server Master ON/OFF

Date: 5 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
Base: exact PR #18 head `f2729cf7b60d025c016109cadae5e7c782ef6625`

## Purpose and distinct controls

DEZZTA CHART has three independent controls:

1. **WebSocket Server Master ON/OFF** — owner/operator control for the shared WebSocket gateway. OFF blocks new WebSocket tickets and handshakes, then drains existing sockets.
2. **Live Connection ON/OFF** — client/account lifecycle control. OFF releases only that client's subscription/lease and cancels reconnect behavior; it must not affect other clients.
3. **Second Timeframe ON/OFF** — interval allowlist control. It does not enable the server or create a provider feed.

These controls must not be represented by one UI boolean or one backend setting.

## Implementation in this batch

- Added `InMemoryWebSocketServerControl` for development/test use only.
- Added Redis-backed shared state to `RedisSharedGuard`, using one Redis hash key in the existing `{guard-ws}` cluster hash slot.
- The state contains `enabled`, monotonically increasing `revision`, and `updated_at_ms`.
- Startup initializes missing production state to OFF using `HSETNX`; it never overwrites an existing owner setting. Development's process-local store defaults ON for compatibility. Startup validates the complete record before serving.
- Production refuses to start unless the shared Redis guard exposes the shared control methods and `OPERATOR_INCIDENT_TOKEN` is configured. Production defaults OFF until the owner enables the gateway.
- Added hidden operator endpoints:
  - `GET /internal/websocket/server`
  - `POST /internal/websocket/server` with strict JSON body `{"enabled": true|false}`
- Endpoints use the existing server-side `OPERATOR_INCIDENT_TOKEN` bearer secret and shared HTTP rate limiting. The token must never be embedded in the Android APK or exposed to ordinary clients.
- Ticket issuance checks the master state before issuing a ticket.
- WebSocket handshake checks the master state before reserving/accepting a connection.
- A single watchdog per backend process checks the shared state every 10 seconds and closes local active sockets when OFF or when the shared control store becomes unavailable. The operator endpoint closes sockets on its own process immediately; other instances reconcile within at most one polling interval. This avoids one Redis read per connected client per second.
- Active sockets are removed from the local registry during their normal cleanup path.

## Exact behavior and boundaries

**OFF guarantees at the application gateway:**
- no new authenticated WebSocket tickets are issued;
- no new market-data WebSocket sessions are accepted;
- existing local sessions are closed by the process watchdog, on the operator-requesting instance immediately and on other instances within approximately 10 seconds plus scheduling/close time;
- if shared control state cannot be read, the gateway fails closed and active local sockets are closed.

**OFF does not mean:**
- the ASGI server process is stopped;
- the Cloudflare Worker is undeployed or disabled;
- an upstream provider connection is stopped;
- Redis or other hosting resources stop accruing any baseline usage.

This batch deliberately does not claim provider shutdown. The current production configuration still has no accepted real provider/origin path, and provider lifecycle must later be connected to a cross-instance, reference-counted demand owner before it can safely be stopped. Closing client sockets is not proof that an upstream provider socket has stopped.

## Cost and quota reasoning

The watchdog performs one shared-state read per backend process every 10 seconds, independent of the number of connected clients. At 1 backend process, this is approximately 8,640 state reads/day; at 2 processes, approximately 17,280/day. This is not a free operation and must be included in the actual Redis quota budget. The previous per-client polling design was rejected because it would scale as:

`reads/day = connected_clients × 86,400`

The per-process watchdog changes that to:

`reads/day = backend_processes × 8,640`

The next optimization, if quota measurements require it, is a shared Pub/Sub notification with a bounded reconciliation poll. Pub/Sub alone is not authoritative; every new handshake still reads the shared state.

No Cloudflare resource, paid plan, deployment, Vercel deployment or billing setting was changed.

## Security / race handling

- The owner token is server-side only; no APK secret.
- Strict boolean payload; unknown JSON fields rejected.
- Redis Lua increments revision and updates state atomically. The production Redis ACL must allow `HSETNX`, `HMGET`, `HINCRBY`, and `HSET` in addition to the existing shared-guard commands.
- Startup uses create-if-absent semantics so restarts do not reset OFF to ON.
- Concurrent operator writes are last-writer-wins; returned status is re-read from authoritative shared state.
- Redis read/write failure fails closed for ticket issuance, handshakes and existing local sockets.
- The switch endpoint is hidden from public OpenAPI schema and protected by bearer authentication plus shared HTTP rate limits.
- No client-supplied owner ID or owner role is trusted.

## Verification required before acceptance

- [ ] Exact-head CI terminal success, including backend unit tests and Redis integration tests.
- [ ] Redis integration confirms two independent guard clients observe the same state and revision.
- [ ] API test confirms missing/wrong operator token is rejected.
- [ ] API test confirms strict boolean body and unknown fields are rejected.
- [ ] Ticket issuance returns 503 while OFF.
- [ ] New WebSocket handshake is rejected while OFF.
- [ ] Existing active socket is closed after OFF by the watchdog.
- [ ] Redis outage closes existing local sockets and rejects new ones.
- [ ] Restart preserves OFF state.
- [ ] Multi-process test confirms every process drains its own active sockets after shared OFF.
- [ ] Measured state-read rate and Redis quota headroom are accepted.
- [ ] Provider lifecycle is integrated separately before claiming upstream quota shutdown.

## Current acceptance statement

This batch implements the **shared gateway master switch** and its source-level control path. It is not yet a complete production control panel and does not prove a live public WSS endpoint or upstream provider lifecycle. The switch is not exposed in the APK because an owner credential must not be shipped in a client application. A secure owner identity/control UI requires a separate authenticated owner-claim design.

Stage 1 and Gate 10 remain under their existing acceptance rules. No stage score is increased by source implementation alone.


## Batch 184 addendum — provider lifecycle integration

As of commit `2b84756aa8cf99e42bd882f96a662a658539c47f`, the shared master state also gates the source-role `ProviderManager`: OFF at startup prevents provider startup; a later OFF transition invokes `stop()`; a later ON transition invokes `start()`. The transition is serialized per process and the watchdog waits for source/replica bootstrap before reconciling. See `docs/WEBSOCKET_PROVIDER_LIFECYCLE_BATCH184.md`.

The addendum narrows the earlier statement that provider lifecycle was not yet connected. It does not mean all upstream/provider billing or all background work is stopped: the ASGI process, Cloudflare Worker, Redis, publisher loop, replica consumer and hosting baseline are separate lifecycles. Public WSS and a real zero-cost provider remain unverified.
