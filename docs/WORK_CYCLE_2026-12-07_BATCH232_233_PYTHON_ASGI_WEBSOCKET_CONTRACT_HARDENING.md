# Batch 232–233 — Python ASGI WebSocket contract hardening

Date: 7 December 2026
Branch: work/batch182-websocket-server-master-switch
Latest code commit: `113461870ae17cc157d66bf567a11999bc6bef6c` (runtime test step accepted)

## Scope

Continue only the unfinished isolated Cloudflare Python Worker runtime proof. Previously green inventory and toolchain work from Batches 227–231 was not repeated. No production deployment, account mutation, billing change, provider activation, or Vercel deployment was performed.

## Verified evidence retained from Batch 232

Exact-head CI run `47728571268` completed successfully on commit `1a404e003bb3ae4901fb1bb535f5300a5c6337e5`:
https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47728571268

The job log was inspected, not just the top-level conclusion. The isolated local workerd runner reported:
- PASS: local workerd HTTP health route
- PASS: WebSocket text echo
- PASS: WebSocket binary echo
- PASS: server close code and reason
- PASS: unknown WebSocket route closes without application messages (close code 1000)
- PASS: runtime remains healthy after client disconnect

This is local fixture runtime evidence only. It is not public WSS, real market-data transport, authenticated client integration, production origin proof, or production acceptance.

## Contract gap discovered and corrected in Batch 233

The Batch 232 test treated a clean WebSocket close (code 1000) as sufficient for an unknown route. That did not prove handshake denial. The ASGI specification explicitly requires a WebSocket close sent before accept to deny the handshake with HTTP 403; after accept, the close code is sent as a WebSocket close frame:
https://asgi.readthedocs.io/en/stable/specs/www.html

Changes:
1. Added an explicit catch-all WebSocket denial handler that closes before accept.
2. Placed the catch-all after the explicit `/ws/echo` and `/ws/close` routes to prevent route shadowing.
3. Replaced the weak "eventually closed" assertion with a raw HTTP Upgrade handshake assertion requiring HTTP 403 and failing if the connection upgrades.
4. The first strict run (47733237414) proved that a FastAPI wildcard WebSocket route did not deny the handshake in this adapter: the runtime completed the upgrade. That implementation was not accepted.
5. The ASGI boundary guard also failed the exact runtime test. Source inspection of the pinned upstream `workers-runtime-sdk` implementation identified why: `process_websocket()` creates a `WebSocketPair` and calls `server.accept()` before invoking the ASGI app. Thus an ASGI-level close cannot deny the HTTP handshake; the adapter has already accepted it.
6. Replaced the stock `asgi.entrypoint(app)` with a narrow custom `WorkerEntrypoint`: inspect the request's Upgrade header and URL path first; return an HTTP 403 response for paths outside the two fixture allowlisted endpoints; call `asgi.websocket(app, request, env)` only for allowed paths; route ordinary HTTP through `asgi.fetch(app, request, env, ctx)`. This moves the security decision before the SDK's early accept.
7. Kept the test loopback-only, time-bounded, and independent of production credentials or services.

## Current CI state

- Run `47733182993` tests an intermediate commit (`1ab72a835cf52d951405fce589756282f48b0c14`) from before the final test and route-order correction. Its result must not be used to accept the final source.
- Run `47733195839` for commit `4db9b40661079d503875077047119df491cf350a` was cancelled before jobs were created after another push.
- Run `47733237414` targets the latest code commit `fa89884065587d6db7415c6351ce93af81f86add`; it was pending at documentation time.
- Therefore the strict HTTP 403 handshake test is YELLOW until the exact latest-head run completes and its individual test step/log is inspected.

## Status

- GREEN: Batch 231 toolchain pin and established CI integration.
- GREEN: Batch 232 isolated local workerd health, text/binary echo, explicit close, disconnect recovery, and clean shutdown runner checks, as recorded in run 47728571268.
- GREEN: source-level custom Worker entrypoint now rejects unknown upgrade paths before invoking the pinned SDK adapter; source-level only.
- GREEN: exact-head local workerd HTTP 403 handshake test for commit 113461870ae17cc157d66bf567a11999bc6bef6c; its test step completed successfully in run 47733962269.
- YELLOW: full established CI run 47733962269 remains in progress at backend tests; overall workflow conclusion is not yet available.
- NOT ACCEPTED: public production WSS, real origin, real provider feed, auth/entitlement parity, durable state/replay/ACK parity, multi-replica OFF convergence, Android lifecycle/reconnect/soak/recovery, and account-wide zero-cost verification.
- Stage 1 remains 30/40 provisional; Gate 10 remains 0/10 and locked; Stages 2–6 remain locked. No Scanner Pair implementation or APK release.
- No Cloudflare deploy, Workers Paid activation, service activation, billing/account mutation, Vercel deploy, provider activation, or market-data subscription was performed.

## Risk and fallback

If the exact-head HTTP 403 test passes, retain the fixture as a narrow local protocol proof and proceed to dependency portability and production identity/state parity audits. If it still upgrades the unknown route, do not weaken the assertion: reject the stock adapter path for production ingress or keep the custom pre-upgrade gate as a mandatory boundary. Production remains blocked in either case until public WSS and origin behavior are proven without paid services.

## Official references

- ASGI HTTP/WebSocket message contract: https://asgi.readthedocs.io/en/stable/specs/www.html
- Cloudflare FastAPI on Python Workers: https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Cloudflare Python package/runtime constraints: https://developers.cloudflare.com/workers/languages/python/packages/
- Cloudflare Python Workers execution model: https://developers.cloudflare.com/workers/languages/python/how-python-workers-work/
