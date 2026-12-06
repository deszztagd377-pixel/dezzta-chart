# DEZZTA CHART — Batch 216 Cloudflare Ticket CORS Preflight Closure

Date: 2026-12-06 (WIB)  
Branch: `work/batch202-fastapi-redis-server-time-lease`  
Scope: close the browser preflight gap found during Batch215, add Node + local workerd regression coverage, and re-check cost/security boundaries.  
No production deployment, DNS mutation, Cloudflare account mutation, plan change, Vercel deployment, or provider activation was performed.

## 1. Root cause

The frontend ticket client in `src/services/ohlcvWebSocketTicket.ts` performs a cross-origin-capable `fetch()` using:
- `Authorization: Bearer <Firebase ID token>`;
- `Content-Type: application/json`;
- a JSON ticket request body.

For a cross-origin browser request, those headers cause a CORS preflight request using `OPTIONS`. The production-ingress Worker previously exposed only `POST` for `/v1/auth/websocket-ticket` and therefore returned 405 to that preflight before FastAPI's CORS middleware could evaluate the configured Origin.

The same issue applied to browser access to the owner server-control endpoint because it also uses Authorization and JSON POST.

## 2. Implemented correction

### Worker route allowlist

File: `cloudflare/production-ingress/worker.mjs`

- Added `OPTIONS` only to `/v1/auth/websocket-ticket`.
- Added `OPTIONS` only to `/v1/owner/websocket/server`.
- Did not expose OPTIONS on `/health` or `/ws/market-data`.
- Added only `access-control-request-method` and `access-control-request-headers` to the upstream request-header allowlist.
- Preserved the existing exact route, method, query-key, credential-in-query, Origin forwarding, and 16 KiB POST body protections.
- The Worker forwards preflight to FastAPI; it does not invent or maintain a second CORS Origin allowlist.

This keeps FastAPI's existing `CORSMiddleware` as the authority for exact allowed Origins, allowed methods, and allowed request headers.

### Regression coverage

File: `cloudflare/production-ingress/worker.node-test.mjs`

- Asserts ticket OPTIONS is accepted only on the exposed ticket route.
- Asserts `OPTIONS /health` remains rejected with 405.
- Asserts the Worker forwards Origin, requested method, and requested headers to the HTTPS origin and passes the CORS response through.

File: `cloudflare/production-ingress/worker.miniflare-test.mjs`

- Adds a local workerd service-binding test for the ticket preflight.
- The fixture checks the exact HTTPS origin URL and the three preflight headers.
- It returns a bounded synthetic CORS response to verify the Worker passes the response headers back to the browser.

The Miniflare test is a local runtime contract test. It is not a live production CORS request and does not prove that the production Origin is currently configured.

## 3. Related Android header finding — precise boundary

Batch215 added `x-dezzta-client` to the Worker upstream allowlist so a native Android caller that explicitly supplies the marker does not have it stripped.

Important source reconciliation:
- The current browser frontend ticket function sends Authorization and Content-Type but does not itself add `X-Dezzta-Client`.
- A browser/WebView request with an allowlisted Origin does not need the Android marker.
- A production request with no Origin needs the explicit Android marker, and the Firebase Bearer token remains mandatory.
- The frontend's native/no-Origin execution path has not been evidenced on a real Android device. Do not claim that Batch215 alone proves Android ticket E2E.
- If a future browser/WebView implementation sends `X-Dezzta-Client` while also sending Origin, FastAPI's CORS `allow_headers` list must be extended and tested before shipping. The current frontend does not send that header.

## 4. Verification ledger

| Item | Status | Evidence / boundary |
|---|---|---|
| Cross-origin preflight gap identified | GREEN | Frontend fetch contract compared with Worker route-method allowlist |
| Ticket OPTIONS route added | GREEN — source committed | Exact route only |
| Owner-control OPTIONS route added | GREEN — source committed | Exact route only |
| Unknown/general OPTIONS remains closed | GREEN — regression assertion added | `OPTIONS /health` remains 405 |
| CORS request headers forwarded | GREEN — source committed | Only requested method + requested headers added to upstream allowlist |
| Node preflight regression test | GREEN — test source committed | Test asserts method, URL, Origin, requested headers, and response CORS header |
| Local workerd preflight regression test | GREEN — test source committed | Service-bound fixture checks forwarding and response passthrough |
| Exact-head GitHub CI | PENDING at last check | Run `47633809085`, head `abfe0f32b76f7fe15a6c9382ea0f7806c5f29f74`; no jobs were visible yet |
| Real production browser preflight | [PERLU VERIFIKASI] | No live production request performed |
| Exact production client Origin | [PERLU VERIFIKASI] | No production environment value was read |
| Android no-Origin ticket path | [PERLU VERIFIKASI] | Requires actual Android runtime evidence |
| Production WSS 101 and bidirectional forwarding | [PERLU VERIFIKASI] | Not tested by this patch |
| Real provider event through production ingress | [PERLU VERIFIKASI] | Not tested by this patch |
| WSS Production 100% | LOCKED | This patch closes the CORS preflight source gap only |

CI is not acceptance by itself. The local source tests specifically prove that the Worker no longer blocks the preflight before FastAPI CORS middleware can evaluate it.

## 5. CORS and security design

The intended browser sequence is:
1. Browser sends OPTIONS to the ingress with Origin, requested method POST, and requested headers.
2. Worker checks the exact route/method/query contract and forwards only the allowed preflight headers to FastAPI.
3. FastAPI's CORS middleware checks the Origin against `CORS_ALLOWED_ORIGINS` and checks POST plus Authorization/Content-Type.
4. Browser sends the actual POST with the Firebase Bearer token.
5. FastAPI verifies Firebase identity, then applies the exact Origin/native-client policy and issues a short-lived ticket.
6. The client uses the ticket for the WSS handshake.

The preflight is not authentication. The actual POST must still pass Firebase identity verification. A CORS allow response does not issue a ticket or grant instrument access.

## 6. Cost and quota implications

Official Cloudflare references:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Workers WebSockets: https://developers.cloudflare.com/workers/runtime-apis/websockets/

The Worker route correction adds no paid binding and no Durable Object, KV, D1, R2, or Queue usage. It does add a preflight invocation when a browser makes a cross-origin request and the browser does not reuse a cached preflight result.

First-order daily invocation accounting:

`R_day = U_upgrade + T_ticket + P_preflight + O_owner + H_health`

Where:
- `U_upgrade` = WebSocket upgrade requests;
- `T_ticket` = ticket POST requests;
- `P_preflight` = browser OPTIONS requests;
- `O_owner` = owner-control requests;
- `H_health` = health/API requests.

Reconnect storms can increase upgrade and ticket requests together. Browser preflight caching may reduce `P_preflight`, but no cache hit rate is assumed.

Cloudflare documents Workers Free limits of 100,000 requests/day and 10 ms CPU per invocation. This is a shared account limit, not a reserved DEZZTA CHART quota. The previously observed `standard` usage model still does not establish Free-tier entitlement. This batch does not change that account state.

## 7. Red-team / premortem

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| Browser ticket POST never runs | OPTIONS blocked at ingress | Browser reports CORS preflight 405 | Browser cannot obtain ticket | Keep exact OPTIONS route and test | Use no production ingress until preflight passes |
| CORS wildcard weakens origin boundary | Quick fix uses `*` | Unexpected origins receive allow response | Cross-origin exposure | FastAPI exact Origin allowlist remains authoritative | Reject unknown Origin |
| Preflight passes but ticket is unauthenticated | Mistaking CORS for authentication | OPTIONS succeeds while POST has no valid Bearer | Unauthorized ticket issuance | Verify Firebase on actual POST | Reject POST with 401 |
| Android marker becomes browser auth | Marker treated as identity | Header alone grants ticket | Identity bypass | Firebase verification remains mandatory | Reject request |
| Quota grows through reconnect/preflight loops | Retry storm and no client backoff | Rising OPTIONS + ticket + upgrade counts | Daily Free quota consumed early | Bounded reconnect jitter and subscription caps | Server Master OFF until quota reset |

## 8. Options compared

| Option | Pros | Cons | Risk (1–25) | Difficulty | Decision |
|---|---|---|---:|---|---|
| A. Forward only the two explicit OPTIONS routes to FastAPI | One authoritative CORS policy; minimal duplicated configuration | Adds a preflight Worker invocation | 5 | Low | SELECTED |
| B. Implement a separate Worker CORS Origin allowlist | Worker can answer preflight locally | Duplicates policy and can drift from FastAPI configuration | 13 | Medium | Reject |
| C. Allow OPTIONS on every route and use wildcard CORS | Simple to implement | Broadens attack surface and weakens Origin restrictions | 25 | Low | Reject |

Selected strategy is A. It preserves one Origin authority and keeps the Worker route surface narrow.

## 9. Ordered definition of done

1. **Exact-head tests:** Node and local workerd tests pass on the same source/test SHA. Done only when both are terminal and the changed assertions are included.
2. **FastAPI CORS parity:** production CORS configuration contains the exact intended HTTPS client Origin and allows POST with Authorization/Content-Type. Done only with a verified deployment configuration and route-level preflight response.
3. **Browser ticket E2E:** real browser sends OPTIONS then authenticated POST through the deployed Worker. Done only when OPTIONS succeeds, POST is authenticated, and a valid short-lived ticket is returned.
4. **Android runtime:** test the actual Android execution mode. Done only when its Origin behavior is known and either the exact allowlisted Origin or explicit native marker path works while Firebase verification remains mandatory.
5. **Cost gate:** verify Free entitlement before deployment. Done only when no paid product, paid plan, trial conversion, or usage-model upgrade is enabled.
6. **Production WSS:** prove 101, bidirectional forwarding, actual upstream event provenance, reconnect/replay, and Android receipt. Done only with independent evidence for every item.

Plan B trigger: if the real client Origin, FastAPI CORS configuration, Free entitlement, or Android execution mode cannot be verified, do not deploy. Keep WebSocket Server Master OFF and WSS Production locked.

## 10. Stage ledger

| Project area | Status |
|---|---|
| WebSocket Server Master ON/OFF | GREEN — prior verified work; not repeated |
| Seconds timeframe OFF-by-default allowlist | GREEN — prior verified work; not repeated |
| Batch215 Android header forwarding | GREEN — source committed |
| Batch216 ticket/owner OPTIONS route allowlist | GREEN — source committed |
| Batch216 Node/workerd preflight regression coverage | GREEN — test source committed; exact-head CI pending |
| Browser/native Origin policy | GREEN — prior verified source work |
| Dedicated Cloudflare ingress source | GREEN — source exists; not deployed |
| Production origin configuration | [PERLU VERIFIKASI] |
| Production CORS/browser ticket E2E | [PERLU VERIFIKASI] |
| Android native/no-Origin E2E | [PERLU VERIFIKASI] |
| Public WSS 101 and bidirectional stream | [PERLU VERIFIKASI] |
| Real provider data stream | [PERLU VERIFIKASI] |
| Workers Free entitlement | [PERLU VERIFIKASI] |
| WSS Production 100% | LOCKED |
| Stage 1 40/40 | NOT ESTABLISHED |
| Gate 10 / Stage 2 | LOCKED |
| Scanner Pair | DEFERRED until WSS Production 100% |
| Final APK | Stage 6 only |

## 11. Scope integrity

This batch changed the Cloudflare ingress route allowlist and the corresponding Node/Miniflare tests, and added this record. It did not deploy a Worker, set production origin variables, change DNS, alter billing/usage model, enable Workers Paid, create Durable Objects, activate a provider, deploy to Vercel, or create the final APK.


## 12. Exact-head CI terminal evidence — 2026-12-06

The exact code/test head for Batch216 is `abfe0f32b76f7fe15a6c9382ea0f7806c5f29f74`.

- GitHub Actions run [47633809085](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47633809085): **SUCCESS**, job terminal, **48/48 steps SUCCESS**.
- Step 13, **Test Cloudflare production WebSocket ingress proxy contract**: SUCCESS. This includes the dedicated Node assertions for the Android ticket marker forwarding and ticket CORS preflight forwarding.
- Step 17, **Test synthetic Worker in pinned local workerd runtime**: SUCCESS. This includes the local workerd service-bound preflight forwarding assertion.
- Frontend unit tests: **36 test files passed**; frontend build and bundle secret scan passed.
- Backend suite: **1,611 passed, 1 skipped, 6 warnings** in 66.53 seconds.
- Dedicated isolated Redis TLS fixture at step 29: **1 passed in 0.08 seconds**. The one skipped test in the broad backend suite is the duplicate TLS fixture test when its dedicated fixture environment variables are absent; the dedicated TLS step itself passed.
- Backend container build, container smoke test, and Trivy image scan all completed SUCCESS. The smoke test exercised Redis ACL authentication, AOF data across restart, backend reconnection, persistent volume ownership, SQLite integrity/restart persistence, API fail-closed outage response, and HTTP rate-limit rejection.
- The full workflow also completed the repository secret-history scan and frontend/backend dependency audits successfully.

**Acceptance boundary:** this is terminal source/CI evidence for the Worker contract, local workerd proxy behavior, application tests, and container smoke. It is not a production deployment. It does not prove the configured public FastAPI origin, live Cloudflare ingress deployment, public WSS HTTP 101, real market-data provider events, production Firebase ticket issuance, Android runtime receipt, or reconnect/replay on a real device. WSS Production therefore remains LOCKED, and no Stage 1 or Gate 10 score is increased by this CI result alone.
