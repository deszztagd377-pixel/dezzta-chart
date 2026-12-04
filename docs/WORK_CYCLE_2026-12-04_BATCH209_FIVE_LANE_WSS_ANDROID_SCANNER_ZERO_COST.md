# Batch 209 — five-lane WSS, Android, scanner, and zero-cost revalidation

**Date:** 4 December 2026  
**Branch:** `work/batch144-fresh-trivy-container-gate`  
**PR:** [#19](https://github.com/deszztagd377-pixel/dezzta-chart/pull/19) — OPEN / DRAFT / UNMERGED  
**Pre-documentation source head:** `835ff2e0959970fa6a4ed7210b67afa2e771dfcc`  
**Exact-head CI:** [Run #47232854295](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47232854295) — terminal SUCCESS; 48/48 workflow steps successful  
**Deadline:** 24 December 2026 — 20 calendar days remain.

## 1. Executive result

Batch 209 performed a five-lane engineering review against the exact PR branch and the latest completed CI run. The review confirms that local WebSocket transport, backend authentication contracts, security defaults, Android packaging automation, and the Scanner Pair math foundation are materially implemented and tested.

It does **not** promote the WebSocket path to production-ready. There is still no verified public production origin, deployed Worker ingress, owner Firebase + production Redis end-to-end session, or authenticated real market-data provider session. The provider's live and historical switches remain disabled. No Stage 1 points are added merely because repository CI passed.

No deployment, billing change, paid resource, DNS/Tunnel change, secret change, merge, or final APK was performed.

## 2. Five parallel engineering lanes

### Lane A — Cloudflare ingress and WebSocket transport

Inspected:
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/production-ingress/wrangler.node-test.mjs`
- `cloudflare/production-ingress/wrangler.jsonc`

Verified implementation:
- Only `/health`, `/v1/auth/websocket-ticket`, and `/ws/market-data` are exposed, with explicit method allowlists.
- Origin configuration must be HTTPS, DNS-hostname based, pathless, and must not point to the Worker itself or obvious local/private host forms.
- Query keys are route-specific; credential-bearing query parameters and duplicate query parameters are rejected.
- Ticket issuance requires JSON and caps the streamed body at 16 KiB, even if the caller understates Content-Length.
- Untrusted forwarding headers are stripped; the browser Origin and required WebSocket handshake headers are preserved for backend validation.
- Redirects are rejected so the configured origin hostname is not exposed through a redirect response.
- Missing or invalid origin configuration fails closed.
- CI runs both Node contract tests and a pinned local workerd runtime test. The latter exercises an actual WebSocket handshake and bidirectional frame exchange against a synthetic origin fixture.

Boundary:
- `workers_dev: true` and `preview_urls: false` are configuration values, not evidence of a deployed Worker.
- The configured origin is not bound in the checked-in Wrangler file.
- No public production WSS handshake has been recorded.
- A local synthetic origin is not a real owner-controlled backend.

**Status:** 🟢 local ingress/transport contract; 🟠 public production WSS not accepted.

### Lane B — FastAPI authentication, authorization, and stream lifecycle

Inspected:
- `backend/app/config.py`
- `backend/app/main.py`
- `backend/app/websocket_tickets.py`
- `src/services/ohlcvStreamSupervisor.ts`
- `src/services/ohlcvWebSocketTicket.ts`
- `src/services/ohlcvSeriesSupervisorRegistry.ts`

Verified source contracts:
- Production settings require a Firebase project ID and Redis URL.
- Production Redis URLs must use `rediss://` and include non-empty ACL username and password.
- The production ticket endpoint requires an Origin and validates it against the exact configured origin allowlist.
- Tickets are short-lived and single-use; the series-scoped ticket identity is normalized and bound to the requested series.
- Instrument mapping, active instrument status, calendar identity, and per-account entitlement are checked before series data is exposed.
- Second-based timeframes require both an explicit enable flag and a non-empty allowlist. Defaults remain OFF/empty.
- The client requests fresh Firebase identity tokens for connection and renewal, bounds token acquisition, preserves the last validated chart snapshot during reconnect, and resets its resume cursor when a resnapshot is required.
- Authorization and shared-connection leases are periodically revalidated server-side; queue overflow requests a reconnect/resnapshot path.
- Policy/authentication close codes are terminal for the current selection rather than endlessly retrying unchanged credentials.

Boundary:
- CI's Redis TLS/ACL test uses an isolated fixture, not the owner's production Redis.
- Firebase verification is not proven against the owner's live project.
- A code path requiring Redis and Firebase is not the same as a deployed authenticated end-to-end session.

**Status:** 🟢 repository contracts/tests; 🟠 owner Firebase + production Redis E2E not accepted.

### Lane C — Zero-cost and billing guard

Rechecked:
- Cloudflare ingress Wrangler configuration has no declared Durable Objects, KV, R2, D1, Queues, or Hyperdrive binding.
- Work-branch Vercel deployment is disabled by repository CI policy.
- Cloudflare billing/subscription API scope was previously denied; no new billing write/read attempt was made in this batch.
- The value `usage_model: standard` is not proof that the account is on Workers Free or Workers Paid.
- No Worker deployment or Durable Object namespace was created in this batch.

Current official Cloudflare limits/pricing documentation:
- Workers Free: 100,000 requests/day, 10 ms CPU per invocation, and 128 MB memory. The quota is finite; over-quota operations can be rejected. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- Durable Objects Free supports SQLite-backed objects; documented free limits include 100,000 requests/day and 13,000 GB-s/day compute, with storage limits described on the same pricing/limits pages. [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- A WebSocket connection is counted as one initial upgrade request for the HTTP request metric; traffic bandwidth remains a separate consideration. Cloudflare may terminate existing WebSockets during runtime/network updates, so clients must reconnect and restore state. [Cloudflare WebSockets](https://developers.cloudflare.com/network/websockets/) · [Workers WebSocket runtime](https://developers.cloudflare.com/workers/runtime-apis/websockets/)

Cost decision:
- Do not switch to a legacy usage-model label to try to force a Free plan.
- Do not create a Paid plan, paid resource, DNS zone, Tunnel, or Worker deployment to test connectivity.
- Do not interpret a free quota as unlimited capacity or a lifetime guarantee.
- Account-wide billing state remains unverified because the read scope is unavailable. The only truthful claim is that this batch activated no paid resources and made no billing changes.

**Status:** 🟢 repository-level no-deployment guard; 🟠 account-wide zero-billing proof unavailable.

### Lane D — Android phone-only packaging and release path

Inspected `.github/workflows/android-apk.yml`.

Verified workflow design:
- Manual dispatch only; preview release publication defaults to OFF.
- CI builds the web app, generates a temporary Capacitor wrapper, and assembles a debug APK using a GitHub-hosted runner.
- Package identity `com.dezzta.chart`, APK signature, SHA-256, and exact-source provenance are checked.
- CI artifact retention is seven days.
- Preview publication is a separate explicit input and is not a final release.

Boundary:
- This workflow was inspected but not dispatched in Batch 209.
- No APK artifact was generated in this batch.
- No physical Android installation, WebView lifecycle, background/foreground reconnect, or device-network acceptance has been performed.
- The final APK remains reserved for Stage 6. The phone-only constraint means compilation can occur in CI, but device acceptance still requires the actual phone.

**Status:** 🟢 packaging workflow contract; 🟠 physical Android acceptance not accepted; 🔒 final APK reserved for Stage 6.

### Lane E — Scanner Pair foundation (partial, descriptive only)

Inspected:
- `src/services/scannerPairMath.ts`
- `src/services/scannerPairMath.test.ts`

The current math compares close-to-close returns and relative difference in percentage points. It normalizes canonical UUID case, rejects duplicate identities, invalid symbols/prices/timestamps, stale bars and time-skewed series, and sorts results deterministically. The existing test file contains eight focused test cases.

Strict scope boundary:
- This is not a live scanner, order-book reader, liquidity estimator, or price-direction predictor.
- A visible order-book snapshot, if later added, can only be reported as timestamped observed depth/volume/spread with source and freshness. It cannot establish that a price will rise or fall.
- No indicator implementation or predictive output was added.
- No Stage 1 completion credit is claimed for this foundation review.

**Status:** 🟢 descriptive math/test foundation; 🔒 full Scanner Pair feature deferred to its authorized stage.

## 3. Exact-head CI purpose audit

Run [#47232854295](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47232854295) is on head `835ff2e0959970fa6a4ed7210b67afa2e771dfcc`.

- Job: `Test and Build` — terminal SUCCESS.
- Workflow steps: 48 total; all 48 completed successfully.
- Purpose-level operations included Gitleaks history scan, work-branch deployment guard, Cloudflare ingress configuration guard, Worker contract tests, local workerd WebSocket test, synthetic Durable Object lifecycle tests, frontend tests/build/secret scan, Android preflight and release-publisher tests, FastAPI WebSocket POC, Redis TLS fixture, backend tests, metrics/outbox/ACK benchmarks, backend container build/smoke, Trivy report generation/enforcement, and dependency audit enforcement.
- Artifacts retained by this run:
  - `synthetic-outbox-benchmark` — artifact 15788205154
  - `container-vulnerability-reports` — artifact 15787985762
  - `synthetic-metrics-collector-benchmark` — artifact 15787860721
  - `synthetic-websocket-ack-benchmark` — artifact 15786134832

CI success means the configured repository checks completed. It does not imply public WSS, owner infrastructure, a real provider session, billing verification, or physical device acceptance.

## 4. Stage and gate accounting

| Area | Status | Evidence boundary |
|---|---|---|
| Exact-head CI | 🟢 | Run 47232854295, 48/48 steps |
| Cloudflare ingress contract | 🟢 | Route/security tests and local runtime fixture |
| FastAPI WSS/auth contracts | 🟢 | Repository tests and isolated fixtures |
| Redis TLS/ACL | 🟢 | CI fixture only |
| Android packaging automation | 🟢 | Workflow inspected; no dispatch/device run |
| Scanner Pair math foundation | 🟢 | Eight focused test cases; no live feed |
| Public production WSS | 🟠 | No deployed origin or public authenticated handshake |
| Live provider ingestion | 🟠 | Live/historical switches remain disabled |
| Owner Firebase + Redis E2E | 🟠 | No owner environment session |
| Account-wide zero-billing proof | 🟠 | Billing read scope unavailable |
| Physical Android acceptance | 🟠 | No phone installation/session acceptance |
| Stage 1 | 🟠 | 30/40 provisional; not independently rescored in this batch |
| Gate 10 | 🔒 | 0/10; not started |
| Stage 2–6 | 🔒 | Not authorized; Stage 2 requires Stage 1 40/40 and explicit owner permission |
| Final APK | 🔒 | Stage 6 only |

Outstanding Stage 1 criteria remain 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39. These require owner-controlled secrets/host permissions, Firebase and entitlement proof, Redis, backup/key recovery, persistent host storage, HTTPS/public WSS, monitoring/retention, and delivered incident drill evidence. They cannot be truthfully marked complete from local fixtures.

## 5. Next five-lane execution order

1. **WSS topology closure:** continue static compatibility work between the FastAPI protocol and Cloudflare ingress; keep origin unset and fail-closed until a legitimate owner-controlled HTTPS origin exists.
2. **Authentication and authorization:** expand contract tests around ticket identity, revocation, entitlement refresh, Origin mismatch, and lease expiry without using production credentials.
3. **Quota and billing containment:** preserve deployment guards; quantify connection/request/bandwidth budgets before any deployment; do not create paid resources.
4. **Android and recovery:** continue packaging/provenance and lifecycle test coverage in CI; do not dispatch a final APK or claim device acceptance.
5. **Scanner foundation:** keep deterministic descriptive math isolated from provider/indicator work; do not make predictive rise/fall claims.

Gate 10 remains locked until Stage 1 reaches 40/40. No Stage 2 work is authorized by this batch. No autonomous background process or ten-minute interval is running.
