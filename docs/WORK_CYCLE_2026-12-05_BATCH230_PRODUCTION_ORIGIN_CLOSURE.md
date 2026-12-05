# Batch 230 — Production origin closure decision and Cloudflare-native proof plan
Date: 2026-12-05
Branch: work/batch144-fresh-trivy-container-gate
Base evidence head: 18ebdeba1ee7f105d9d10475d5c082285f36e41f

## Executive decision

The current production ingress does not have a production origin. `cloudflare/production-ingress/worker.mjs` requires `env.PRODUCTION_ORIGIN_URL` and fails closed when it is absent. The checked-in `cloudflare/production-ingress/wrangler.jsonc` has no origin variable/binding. A fabricated URL, echo endpoint, or test fixture is not a production origin and must not be used to claim WebSocket Production acceptance.

The selected next architecture experiment is a Cloudflare-native origin, but the implementation choice is not yet accepted:
- First proof: Python Workers + the official FastAPI ASGI adapter for the HTTP surface and a direct RFC 6455 WebSocket handshake test.
- If ASGI WebSocket routing is not supported or cannot be proven, use a native JavaScript Worker + Durable Object for the WebSocket edge and port only the required application contract.
- Do not deploy either candidate until local/runtime tests, dependency compatibility, free-quota arithmetic, and account-plan guardrails pass.
- Do not create a Durable Object namespace or deploy a Worker in this batch.

## Current verified state

1. PR #19 is OPEN / DRAFT / UNMERGED. Current PR head at audit time: `18ebdeba1ee7f105d9d10475d5c082285f36e41f`.
2. The current Worker proxy requires `PRODUCTION_ORIGIN_URL`; without it, it returns 503. No origin is defined in the checked-in Wrangler config.
3. The prior owner-environment audit records no custom domain, no connected Linux/Docker host, and no runnable always-on host under the one-Android-device constraint.
4. The existing FastAPI backend depends on services and runtime features that cannot be assumed available in Pyodide: threading, OS-level sockets, filesystem persistence, Redis TCP, Firebase Admin SDK, and SQLite behavior must be individually mapped.
5. Provider auto-activation remains disabled under ZERO MONEY policy. Databento is not an acceptable zero-cost source. No permanent-$0, legally usable live source for the current futures instruments has been accepted.
6. Existing CI #3199 is green on the earlier exact code head `4dbb7197d29e01b6ef5743e3618de25ea805ba73`; later PR head includes documentation updates. CI success is not an origin/WSS/provider production test.

## Official platform evidence

- Cloudflare documents FastAPI on Python Workers through `workers.asgi.entrypoint`. The published FastAPI guide demonstrates HTTP routes and static assets; it does not demonstrate an ASGI WebSocket route in the guide. Absence of an example is not proof of impossibility, so the exact WebSocket scope/handshake must be tested.
  https://developers.cloudflare.com/workers/languages/python/packages/fastapi/
- Python Workers execute on Pyodide/WebAssembly. The supported package set and runtime limitations require a dependency-by-dependency compatibility audit; native OS sockets and threading cannot be presumed equivalent to CPython on Linux.
  https://developers.cloudflare.com/workers/languages/python/
  https://developers.cloudflare.com/workers/languages/python/packages/
  https://developers.cloudflare.com/workers/languages/python/stdlib/
- Cloudflare documents native Worker WebSockets and Durable Object hibernation. Hibernation is for accepted inbound client WebSockets; outbound provider WebSockets do not hibernate. An outbound market-data connection must not be represented as free-duration hibernated work.
  https://developers.cloudflare.com/durable-objects/best-practices/websockets/
  https://developers.cloudflare.com/durable-objects/examples/websocket-hibernation-server/
- Workers Free documents 100,000 requests/day and 10 ms CPU per invocation. Workers Paid starts at $5/month. The project must remain on Free and must not enable paid or rely on automatic upgrade.
  https://developers.cloudflare.com/workers/platform/limits/
  https://developers.cloudflare.com/workers/platform/pricing/

## Architecture options

| Option | Pros | Cons / blockers | Risk (1–25) | Difficulty | Fit |
|---|---|---|---:|---|---|
| A. Existing FastAPI + Worker proxy + external origin | Minimal application rewrite; current tests and services remain relevant | No host/domain/origin exists; separate hosting and storage are not proven permanent-$0; owner has Android-only workflow | 24 | Medium | Only if a genuine always-on $0 origin becomes available and is verified |
| B. Python Worker + FastAPI ASGI | Removes separate Linux host; official FastAPI integration; static assets can share deployment | WebSocket route proof absent from guide; Pyodide package/runtime compatibility; Redis TCP, Firebase Admin, local disk and threads cannot be assumed | 18 | High | Best first feasibility experiment if all required dependencies can be replaced or proven |
| C. Native JS Worker + Durable Object | Native documented WebSocket server, hibernation for inbound clients, no separate Linux origin | DO namespace and migration needed; free quota must be proven; persistent app/auth/data logic must be ported; outbound provider socket cannot hibernate | 17 | Very high | Fallback if Python ASGI WebSocket proof fails; only if data source and storage design pass |

Risk score is a comparative engineering assessment, not a measured probability.

## Quota arithmetic and guardrails

Workers Free request allowance: 100,000/day. If one user session causes one ticket request and one WebSocket upgrade, request load is:

`R = N × (1440 / T) × 2`

where N is concurrent users and T is reconnect interval in minutes.

Examples:
- 10 clients reconnecting every 10 minutes: 2,880 requests/day.
- 50 clients reconnecting every 2 minutes: 72,000 requests/day.
- 50 clients reconnecting every minute: 144,000 requests/day, above the Free daily allowance before other API calls.

These are request-count estimates only. They do not include CPU, storage, bandwidth, provider quotas, DO-specific charges, or other products. They are not a guarantee of remaining free. The safest initial proof is local-only and uses no account deployment, no namespace creation, and no production traffic.

## Six-lane red-team / premortem

| Failure mode | Root cause | Early warning | Blast radius | Prevention | Fallback |
|---|---|---|---|---|---|
| ASGI accepts HTTP but not WebSocket | ASGI adapter WebSocket scope unsupported or incomplete | Upgrade rejected; no 101; route never receives websocket scope | All live chart sessions | Dedicated real handshake test, authenticated frame, close and reconnect | Native JS Worker + DO transport |
| Backend imports do not run on Pyodide | Native extensions, threads, sockets or unsupported packages | Import/build failures or runtime exceptions | Backend API and auth | Static import inventory plus minimal import probes | Port only narrow API contracts to JS/Workers bindings |
| No durable state | Local SQLite/filesystem assumptions | State lost after isolate restart | Auth/session/market snapshots | Explicit D1/DO storage design and restart tests | Keep ephemeral state only where safe; do not claim persistence |
| Free quota exceeded | Reconnect storms or excess request fanout | Daily request burn rate approaches 100k | All Worker endpoints may be limited | Exponential backoff, jitter, one shared connection, request budget and fail-closed limits | Disable live stream and retain cached/sample mode |
| No legal permanent-$0 market feed | Futures exchange data is licensed or paid | No written terms proving redistribution and no-cost use | Market-data product cannot go live | Provider legal/cost gate before integration | Keep live provider disabled; do not fake data |

## Execution order and definition of done

1. **Dependency inventory** — enumerate every imported backend package and every OS capability used by startup, auth, persistence, WebSocket and provider code. Done only when each item is classified: supported, replaceable, or blocking.
2. **ASGI WebSocket proof** — minimal Python Worker with FastAPI route; test HTTP health, real 101 upgrade, authenticated first message, server-to-client message, client close, server close, disconnect and reconnect. Done only with runtime logs and deterministic assertions; an echo-only demonstration is transport proof, not market-data proof.
3. **State/auth proof** — prove token validation, revocation behavior, durable session state and restart recovery without relying on unavailable services. Done only after negative/expired/revoked-token cases and restart tests.
4. **Quota proof** — calculate requests, CPU, DO duration/messages and storage against Free limits with a safety reserve. Done only when normal and reconnect-storm scenarios stay under a predeclared budget.
5. **Provider legality and availability** — obtain official terms that explicitly permit the required real-time instruments, personal display/redistribution as applicable, and permanent $0 use. Done only with a documented source; free trial/credits do not qualify.
6. **Deployment approval gate** — no deployment until steps 1–5 pass and configuration is checked for paid-plan activation, billable bindings, fallback billing, secrets, and quota controls. A deployment is not part of this proof batch.
7. **End-to-end production acceptance** — only after a real origin/endpoint and legal feed exist: verify public DNS/TLS, 101 handshake, authenticated data frames, sequence continuity, stale-data behavior, reconnect/replay, two-panel shared upstream lease, seconds toggle isolation, mobile lifecycle and measured quota.

## Stage and governance impact

- WebSocket Production: NOT 100%; production origin and real market feed are absent.
- Stage 1: remains 30/40 provisional; this architecture audit earns no Stage 1 points by itself.
- Gate 10: 0/10, locked.
- Stages 2–6: locked until Stage 1 is 40/40 and the owner authorizes the gate sequence.
- Scanner Pair: remains frozen; no implementation in this batch.
- Indicators: no indicator development.
- No Cloudflare deployment, DO namespace, DNS/domain, Tunnel, paid plan, billing read/write, Vercel deployment, secret change, or APK release occurred.

## Deadline reality

From 5 December 2026 to 24 December 2026: 19 calendar days. The six-stage APK deadline is at high schedule risk while Stage 1 remains 30/40 provisional and the production origin/provider are not established. Do not compress acceptance criteria or convert unverified work to green to make the date.

## Winning strategy and Plan B trigger

Winning strategy: run the Python Workers + FastAPI ASGI feasibility proof first because it preserves the largest part of the existing backend while potentially removing the external host. It remains an experiment, not the production decision.

Switch to Plan B (native JS Worker + Durable Object transport) only if the ASGI proof cannot complete the required WebSocket handshake/close/reconnect tests, or a mandatory backend dependency cannot be supported or replaced within the schedule. If neither architecture can satisfy the zero-cost quota and legal-feed gates, keep production live data disabled rather than deploying a synthetic or billable substitute.
