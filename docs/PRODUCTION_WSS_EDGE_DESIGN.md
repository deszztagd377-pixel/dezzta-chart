# DEZZTA CHART — Production WSS Edge Transport

**Implementation state:** dormant, not deployed  
**Activation stage:** Stage 6 only  
**Contract owner:** existing FastAPI backend  
**Edge:** Cloudflare Worker pass-through  
**Cost posture:** Cloudflare Workers Free-compatible; no Durable Object, queue, paid provider, or scheduled task is introduced by this edge package.

## 1. Decision

Use a real Cloudflare Worker WebSocket pass-through to the existing FastAPI WebSocket endpoint. Do not route production traffic through the synthetic proof Worker or its synthetic Durable Object. The proof remains isolated as a test harness.

The Worker forwards only two application routes:

- `POST /v1/auth/websocket-ticket` (and CORS `OPTIONS`) to FastAPI.
- `GET /ws/market-data` with `Upgrade: websocket` to FastAPI.

The Firebase bearer token and browser `Origin` are forwarded to FastAPI. FastAPI remains authoritative for Firebase token verification/revocation, entitlement, ticket issuance/consumption, canonical series identity, Redis shared protection, replay, ACK and event delivery. The Worker does not issue tickets, invent identity, synthesize market data, or inspect WebSocket frames.

Cloudflare documents that a Worker can forward an upgraded request to an origin and receive the origin's successful `101` WebSocket response. The response's WebSocket is passed through; the Worker cannot intercept frames on that pass-through path. This is intentionally a thin edge, not a second application server.

## 2. Dormant-by-default safety

`cloudflare/production/wrangler.jsonc` has:

- `workers_dev: false`;
- `preview_urls: false`;
- `PRODUCTION_INGRESS_ENABLED: "false"`;
- no routes, no Durable Object bindings, no migration, no secret, and no provider credentials.

The Worker returns `503 production_ingress_disabled` unless the explicit flag is changed at the authorized activation stage. It also requires `BACKEND_ORIGIN` to be a bare HTTPS origin. The Worker package is not deployed by this change.

## 3. Request boundary

- Unknown paths/methods are rejected before any upstream request.
- The ticket request must be JSON and is limited to 16 KiB.
- The Firebase `Authorization` and browser `Origin` headers are preserved.
- Cookies are stripped; cookie authentication is not part of this contract.
- HTTP ticket responses are marked `no-store`; redirects are rejected. Upstream HTTP response headers are allowlisted to protocol/CORS fields, content type and retry/auth metadata; arbitrary origin diagnostics and infrastructure headers are not relayed.
- WebSocket upgrade responses are passed through only when the origin returns status `101` with a WebSocket object.
- No secrets are embedded in the frontend, URL query, or Worker source.
- The Worker does not treat `Origin` as authentication. Firebase verification and the single-use ticket remain mandatory at FastAPI.

## 4. Stage 6 activation checklist

Do not enable or deploy this Worker before all prior acceptance gates are met. At Stage 6:

1. Provision a supported HTTPS FastAPI origin with persistent storage and Redis TLS/ACL; record the actual owner-controlled service URL.
2. Verify Firebase sign-in, token revocation, entitlement, ticket issue/consume, and multi-instance ticket atomicity against the owner's Firebase project.
3. Set `BACKEND_ORIGIN` to the exact HTTPS origin and set `PRODUCTION_INGRESS_ENABLED=true` only in the Cloudflare Worker environment; do not commit values or credentials.
4. Decide the public hostname. A `workers.dev` hostname is available without an owned domain, but Cloudflare describes it as intended for personal/hobby projects, not business-critical production. A custom domain requires an active Cloudflare zone and a domain the owner controls. Do not claim business-critical production readiness while this constraint is unresolved.
5. Deploy the Worker only after configuration review. Keep preview URLs disabled.
6. Test browser WSS and Android WSS on the physical device: handshake, origin policy, auth rejection, ticket expiry/replay, reconnect, app background/foreground, process recreation, network handover, sequence continuity, and server restart recovery.
7. Confirm the actual provider is connected, legally usable at zero incremental cost, and correctly marked live by the backend. Synthetic proof data must never appear as live feed.
8. Measure request volume, backend CPU/memory, Redis commands, storage writes, reconnect storms, and free-tier headroom. Set operational thresholds before enabling broad traffic.

## 5. Known dependencies / non-claims

This edge package does not provide a backend host, Redis host, Firebase project, licensed market-data feed, domain, or APK. It does not make the FastAPI origin available by itself. The existing backend's provider is currently optional and disabled without valid provider configuration. The Cloudflare proof Worker remains synthetic-only.

`workers.dev` is a no-domain staging/hobby option, not a substitute for a business-critical owner-controlled hostname. A stable production backend and an authorized zero-cost data source remain external prerequisites.

## 6. Local test

Run:

```sh
npm run test:production-wss
```

The Node tests cover dormant mode, route/method allowlisting, HTTPS origin validation, ticket header forwarding, cookie stripping, body size and content type, WebSocket 101 pass-through, redirect rejection, and bounded upstream error responses. These tests are not a substitute for Cloudflare workerd runtime validation or owner-environment E2E.

## 7. Acceptance boundary

The 16-test Node suite proves the Worker handler's behavior against mocked upstream responses. In addition to dormant-mode, route/method allowlisting, HTTPS-origin validation, ticket header forwarding, cookie stripping, body-size/content-type enforcement, redirect rejection, response-header allowlisting, and successful 101 pass-through, it covers ticket-route CORS preflight, malformed/oversized declared Content-Length, the exact 16 KiB boundary, invalid WebSocket method/Upgrade combinations, a 101 response without a WebSocket object, and sanitized upstream WebSocket transport exceptions. It does not prove Cloudflare's deployed edge behavior, a reachable FastAPI origin, Firebase owner-project revocation, a licensed live feed, or Android device lifecycle behavior. Those are separate owner-environment acceptance items and must remain unclaimed until their evidence exists.

The Scanner Pair request is recorded as a deferred product requirement. No scanner implementation or indicator development is part of this WSS package. Scanner work begins only after the WebSocket acceptance checklist is complete and the relevant feature stage is authorized.
## 8. Cloudflare synthetic lifetime probe — accepted evidence

The dedicated Cloudflare Worker `dezzta-chart-wss-lifetime-probe` was deployed separately from the dormant production pass-through Worker. The owner-provided Android browser result records:

- One WebSocket remained open for **270,167 ms** (target: at least 270,000 ms).
- **28** heartbeat pong responses were received; the last ping sequence was 28.
- The probe closed the same connection normally after reaching the target.
- The browser reported `PASS: same socket >=270000ms; normal close`.

**Acceptance:** the Cloudflare `workers.dev` synthetic WebSocket lifetime probe is **PASS** for a single connection at the tested time. No repeat of this 270-second synthetic test is required for this acceptance item.

**Scope boundary:** this result proves the deployed synthetic probe's connection lifetime and heartbeat path only. It does not prove the separate production pass-through Worker, FastAPI origin reachability, Firebase authorization/revocation, Redis persistence/recovery, licensed live data, Android background/foreground recovery, or production WSS readiness. Keep production ingress dormant and all higher-stage gates closed until their own evidence is available.

## 9. Exact-head CI verification — 2026-11-30

GitHub Actions run **46420520607** executed against commit **027f283bafb79a5f02bee9151039ae331b390de8** on branch `work/production-wss-edge-proxy`. The `Test and Build` job completed successfully.

Verified job evidence:

- Production WSS pass-through handler: **16/16 Node tests passed** (`npm run test:production-wss`); upstream responses are mocked.
- Synthetic Cloudflare proof Worker Node contract: **38/38 passed**.
- Local workerd WebSocket/Durable Object runtime: **1/1 passed**.
- Frontend unit tests: **35 test files passed**.
- Backend suite: **1,522 passed, 1 skipped, 6 pytest warnings**.
- A separate isolated Redis TLS integration step ran the real TLS/ACL/CA/hostname integration test and reported **1 passed in 0.07s**. The later broad backend suite reports the same test as skipped because the temporary TLS fixture is deliberately scoped to and removed at the end of the earlier step. Therefore, the one skip in the aggregate suite is a duplicate invocation without its fixture, not evidence that the dedicated TLS integration check was never run. Keep both facts visible; do not count the skipped duplicate as a pass.
- The isolated Redis TLS step also verified TLS-only listener + ACL and AOF value survival after a real Redis container restart. Container smoke checks covered ACL boundaries, backend health, fail-closed outage response, reconnection, non-root identity, volume ownership, SQLite integrity/persistence and HTTP rate-limit rejection.

### Warning and skip triage

**The one skipped test:** `tests/test_shared_guard_tls_integration.py` is skipped in the broad backend suite because `REDIS_TLS_TEST_URL`, `REDIS_TLS_TEST_CA`, and `REDIS_TLS_TEST_WRONG_CA` are not present in that later step. The exact test was run earlier in the dedicated fixture step and passed. This is a CI reporting/duplication quirk; the workflow could be cleaned up so the aggregate suite does not show a misleading skipped duplicate.

**The six pytest warnings:** they are emitted by the real-TLS WebSocket API test and concern deprecated interfaces in the installed `websockets` / Uvicorn stack: the legacy websockets package, Uvicorn's `websockets` protocol implementation (which has a future default change), and the legacy server handler signature. They do not make this run fail, but they are maintenance work: migrate to the supported `websockets` sans-I/O path / current handler API and rerun the WebSocket tests before declaring dependency modernization complete.

**Other CI log warnings, separate from pytest's six-warning count:**
- npm reports deprecated `whatwg-encoding@3.1.1` in the frontend dependency tree.
- React tests emit the `ReactDOMTestUtils.act` deprecation twice; migrate imports to `act` from `react`.
- pip warns that the container image build installs packages as root; this is a build-image hygiene warning, not an application runtime result.
- The ephemeral Redis service logs warn that host `vm.overcommit_memory` is disabled and that Redis started without an explicit config file. The fixture's ACL/TLS/AOF checks still pass, but the CI host setting and explicit fixture config should be addressed for cleaner operational evidence.

**CI acceptance:** PASS for the exact commit above, with the warnings and skipped duplicate disclosed. The warning items are not silently reclassified as successes.

**Boundary:** CI does not establish a reachable owner-controlled FastAPI origin, live Firebase project revocation/entitlement, owner-host Redis TLS/ACL, a live licensed feed, deployed production Cloudflare pass-through, or Android background/reconnect E2E. The Cloudflare production pass-through Worker remains intentionally dormant. No Vercel deployment was triggered by this verification.
