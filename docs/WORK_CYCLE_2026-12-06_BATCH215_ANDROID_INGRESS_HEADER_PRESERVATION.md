# DEZZTA CHART — Batch 215 Android Header Preservation & WSS Ingress Source Fix

Date: 2026-12-06 (WIB)  
Branch: `work/batch202-fastapi-redis-server-time-lease`  
Scope: targeted Cloudflare ingress source correction, paired regression assertions, Cloudflare runtime/cost review.  
No production deployment, DNS change, billing change, Workers plan change, Vercel deployment, or provider activation was performed.

## 1. Concrete source finding

Batch210 established this backend ticket-origin policy:

- Browser ticket requests must carry an exact allowlisted Origin.
- A production native Android request may omit Origin only when it includes `X-Dezzta-Client: android`.
- The Android marker is only a client-class marker. It is not authentication; the FastAPI route must still verify the Firebase Bearer identity.
- A foreign Origin remains rejected even if the Android marker is present.

The Cloudflare production-ingress Worker had an upstream request-header allowlist that forwarded `authorization` and `origin`, but omitted `x-dezzta-client`. The Worker therefore stripped the marker before the Android ticket request reached FastAPI. This created a concrete mismatch between the Batch210 backend policy and the Cloudflare ingress path.

## 2. Implemented correction

### Source file

`cloudflare/production-ingress/worker.mjs`

Added `x-dezzta-client` to the upstream header allowlist, with an inline comment clarifying that it is only a client-class marker and that FastAPI remains responsible for Firebase Bearer verification.

The change does not:
- accept an unauthenticated request;
- mint or validate Firebase tokens in the Worker;
- weaken the backend Origin policy;
- place credentials in URLs;
- add a new external service, Durable Object, database, queue, or paid binding.

### Regression coverage

`cloudflare/production-ingress/worker.node-test.mjs`

Added a dedicated ticket-route assertion proving that the Worker forwards:
- `Authorization: Bearer ...`;
- `X-Dezzta-Client: android`;
- the JSON ticket request body;
- the expected `/v1/auth/websocket-ticket?client=android` target.

`cloudflare/production-ingress/worker.miniflare-test.mjs`

Extended the service-bound Miniflare test so the local workerd-origin fixture asserts the Android marker arrives alongside the Firebase Bearer header and ticket payload.

These tests prove header forwarding at the Worker boundary. They do not prove that a production Firebase token is valid, that the real FastAPI origin is reachable, or that an Android device has completed a production WSS session.

## 3. Verification evidence and status

| Item | Status | Evidence / boundary |
|---|---|---|
| Root cause identified | GREEN | Source comparison: Batch210 backend policy vs Worker header allowlist |
| Worker allowlist correction committed | GREEN | `worker.mjs`, blob `81dbe9eace2e4d118c385ffda69ccaaed14db164` |
| Node regression assertion committed | GREEN — test source added | Dedicated Android ticket-route test; blob `8fa1b2ccefbaa172548200fbfc947b088e08138d` |
| Miniflare regression assertion committed | GREEN — test source added | Service-bound origin fixture checks forwarded marker; blob `1e28d12dded40bb72ddb0f88a9b25939a82a202a` |
| Exact-head GitHub CI | PENDING | Run `47633572826`, head `2b7ab789aa528057a1e3f842ccf4aa9eca2d1880`; no jobs were visible at the last read |
| Real FastAPI ticket issuance through deployed Worker | [PERLU VERIFIKASI] | No live request performed |
| Public WSS HTTP 101 through deployed ingress | [PERLU VERIFIKASI] | No production handshake performed |
| Real market-data event through ingress | [PERLU VERIFIKASI] | No provider event evidenced |
| Android device runtime | [PERLU VERIFIKASI] | No APK/device test performed |
| WSS Production 100% | LOCKED | This correction closes one source gap only |

CI is not counted as acceptance by itself. The purpose of the regression assertion is specifically to prevent the ingress from silently stripping the Android client marker while preserving the independent Firebase identity header.

## 4. Architecture and security boundaries

The intended request path remains:

1. Android client sends a Firebase Bearer token and the explicit Android client marker to the ticket endpoint.
2. Cloudflare ingress forwards the allowlisted headers and bounded request body to the configured HTTPS FastAPI origin.
3. FastAPI validates the Firebase identity and applies the production Origin/native-client policy.
4. FastAPI issues a short-lived, single-use, subject- and series-bound WebSocket ticket.
5. The Android client presents the ticket on the WSS endpoint.
6. FastAPI remains the authority for ticket consumption, authorization, replay protection, and WebSocket session policy.

The Android marker is not a secret and is spoofable. It must never replace Firebase identity verification or ticket validation. The Worker is a constrained transport gateway, not an identity provider.

## 5. Cloudflare runtime and cost review

Official references:
- Workers WebSockets: https://developers.cloudflare.com/workers/runtime-apis/websockets/
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- WebSocket proxying and close behavior: https://developers.cloudflare.com/workers/examples/websockets/

Relevant engineering facts:
- The production-ingress Wrangler file has no Durable Object, KV, D1, R2, or Queue binding. The Worker source forwards requests to the configured HTTPS origin and does not issue per-market-update Durable Object operations.
- The ingress Wrangler file sets `workers_dev: true`, disables preview URLs, and disables observability. This is repository configuration only; it does not mean the Worker is deployed.
- The checked Wrangler file does not define `PRODUCTION_ORIGIN_URL`. The Worker fails closed with 503 if that setting is absent or invalid. A production deployment must receive the verified origin through an explicitly controlled configuration mechanism; do not commit origin credentials or secrets.
- Cloudflare documents Workers Free limits of 100,000 requests/day and 10 ms CPU per invocation. That is a bounded allowance, not an unlimited service or a perpetual zero-cost guarantee.
- Cloudflare runtime updates can disconnect long-lived WebSockets after the documented grace period. Client reconnect and state recovery are mandatory.
- Durable Objects have separate usage accounting. This ingress design currently has no Durable Object binding, so do not introduce one for every market update.
- Account inventory previously showed the deployed scripts using usage model `standard`. That does not prove Free-tier entitlement. This batch did not alter the account usage model or billing.

### Quota model

Let:
- (U) = daily new or re-established client WebSocket sessions;
- (T) = daily ticket POST requests;
- (A) = daily owner-control HTTP requests;
- (H) = other health and permitted API requests.

Then the first-order Worker invocation budget is approximately:

`R_day = U + T + A + H`

A new session normally needs a ticket request and a separate WebSocket upgrade request, so ticket and upgrade traffic must both be counted. Reconnect storms increase (U) and (T) together. The 100,000/day Free limit is shared across the account's Workers usage and must not be treated as a dedicated DEZZTA CHART allowance.

No traffic volume, average payload, or client concurrency is invented in this batch. The exact budget requires measured client counts and reconnect frequency.

## 6. Red-team findings and premortem

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Android ticket rejected behind ingress | Native marker stripped by header allowlist | Backend sees no Origin and no Android marker | Android cannot obtain ticket | Keep dedicated regression assertion on ticket route | Keep server master OFF until path is corrected |
| Marker mistaken for authentication | Treating a spoofable header as identity | Ticket route accepts marker without valid Firebase principal | Unauthorized ticket issuance | Require Firebase verification and single-use ticket independently | Reject request; do not weaken backend policy |
| Origin missing at deployment | `PRODUCTION_ORIGIN_URL` absent or malformed | Ingress returns 503 | All proxied API/WSS paths unavailable | Fail-closed origin validation and deployment preflight | Do not deploy; retain existing route state |
| Runtime update interrupts sessions | Worker runtime process is replaced | Abnormal close / reconnect burst | Temporary chart stream interruption | Exponential backoff, jitter, replay cursor, stale-state label | Reconnect and resnapshot; never display stale data as live |
| Free quota exhausted | Reconnect storm or excessive per-client sessions | Rising request count, 429/limit response | New sessions cannot connect | Multiplex upstream demand, cap subscriptions, disable seconds by default, maintain separate server/timeframe switches | Master OFF and wait for quota reset; no paid upgrade |

Additional unclosed source-review item: the current Worker calls upstream `fetch()` without an explicit application-level timeout. A bounded timeout must be designed carefully so that it limits the handshake/control request without terminating a successfully upgraded long-lived WebSocket. This batch does not add an unverified timeout implementation.

## 7. Options and selected strategy

| Option | Pros | Cons | Risk (1–25) | Difficulty | Fit |
|---|---|---|---:|---|---|
| A. Keep marker stripped and ask Android to change behavior | No Worker source change | Contradicts the documented backend contract; hides the actual integration gap | 18 | Low | Reject |
| B. Forward marker through allowlist and retain Firebase verification at FastAPI | Minimal patch; consistent with Batch210; testable at Worker boundary | Still needs production end-to-end proof | 6 | Low | Selected |
| C. Trust marker as authentication at Cloudflare | Superficially simple | Marker is spoofable; bypasses identity boundary | 25 | Low | Reject |

Selected strategy: Option B. It changes only the transport allowlist and tests; it does not change authentication authority or introduce a new paid resource.

## 8. Execution order and definition of done

1. **Regression tests:** run the exact-head Node and Miniflare tests. Done when both prove the Android marker and Firebase Bearer are forwarded together on the ticket route.
2. **Backend parity:** verify the production ticket route still rejects missing/invalid Firebase identity and foreign Origin. Done when the policy tests and route-level tests prove both conditions.
3. **Origin configuration:** establish the actual production HTTPS origin and configure it without committing secrets. Done when a read-only deployment configuration inspection confirms the exact origin binding.
4. **Cost gate:** verify account entitlement before any Worker deployment. Done only when the account is confirmed Free and no paid conversion/product is enabled.
5. **Ingress deployment:** deploy only after steps 2–4. Done when live Worker inventory identifies the dedicated ingress and its deployed version.
6. **Production WSS proof:** demonstrate HTTP 101, ticket authorization, bidirectional forwarding, real upstream event timestamps/IDs, reconnect/replay, and Android runtime receipt. Done only when each is independently evidenced.

Plan B trigger: if the HTTPS origin, Free entitlement, or Firebase production identity cannot be proven, do not deploy or enable the server. Keep WSS Production locked and preserve the zero-cost boundary.

## 9. Project stage ledger

| Project area | Status |
|---|---|
| Batch215 Android header forwarding source fix | GREEN — committed |
| Batch215 ticket-route regression assertions | GREEN — source added; run pending |
| WebSocket Server Master ON/OFF separation | GREEN — prior verified work; not repeated |
| Seconds timeframe OFF-by-default allowlist | GREEN — prior verified work; not repeated |
| Browser/native Origin policy source | GREEN — prior verified work; not repeated |
| Cloudflare dedicated ingress source | GREEN — source exists; not deployed |
| Exact-head tests for Batch215 | PENDING |
| Production origin binding | [PERLU VERIFIKASI] |
| Production Firebase ticket E2E | [PERLU VERIFIKASI] |
| Production WSS handshake and bidirectional stream | [PERLU VERIFIKASI] |
| Real production data provider | [PERLU VERIFIKASI] |
| Android runtime | [PERLU VERIFIKASI] |
| Workers Free entitlement | [PERLU VERIFIKASI] |
| WSS Production 100% | LOCKED |
| Stage 1 40/40 | NOT ESTABLISHED |
| Gate 10 / Stage 2 | LOCKED |
| Scanner Pair | DEFERRED until WSS Production 100% |
| Final APK | Stage 6 only |

## 10. Scope integrity

This batch changed three source/test files and added this record. It did not deploy a Worker, set `PRODUCTION_ORIGIN_URL`, alter DNS, change billing or usage model, create Durable Objects, activate a data provider, deploy to Vercel, or produce a final APK. The concrete GREEN milestone is the correction of the Android marker forwarding mismatch in source and the addition of exact-route regression coverage. Production readiness remains locked until live origin, identity, stream, recovery, cost, and Android evidence exists.
