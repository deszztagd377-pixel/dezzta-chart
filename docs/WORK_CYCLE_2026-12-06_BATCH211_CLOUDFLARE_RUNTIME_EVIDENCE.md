# DEZZTA CHART — Batch 211 Production Evidence & Cloudflare Runtime Inventory

Date: 2026-12-06 (WIB)
Branch: work/batch202-fastapi-redis-server-time-lease
Related PR: https://github.com/deszztagd377-pixel/dezzta-chart/pull/23
Scope: read-only Cloudflare inventory, Batch210 Origin integration review, exact-head CI evidence.
No Worker deployment, DNS change, Tunnel creation, Durable Object creation, plan change, billing change, or Vercel deployment was performed.

## 1. Origin status boundary

The project owner explicitly reported that the production origin is now successful on 2026-12-06. Record this as **OWNER-CONFIRMED GREEN**, not independently probed GREEN.

Independent proof still required before WebSocket Production can be closed:
- Resolve and verify the exact public HTTPS origin endpoint.
- Confirm TLS certificate and hostname.
- Verify the ticket route with a real verified Firebase principal.
- Verify public WSS HTTP 101 through the deployed Cloudflare ingress.
- Verify bidirectional market-data traffic, reconnect/replay, and ticket expiry/one-time consumption through the public route.

No public hostname was supplied in this work cycle, and no external WSS session was initiated. Do not infer those checks from the owner confirmation or CI.

## 2. Batch210 source review

Read back from the active branch:
- `backend/app/main.py` blob: `599dcc3cdfff9c34e8ff27353bc49f4b82e83d2b`
- `backend/app/websocket_origin_policy.py` blob: `776204a05bcbda5538d3e8584d1cde145dda18d7`
- `backend/tests/test_websocket_origin_policy.py` blob: `7c487836993882a04b2abda8f8ae41def1e15464`

Source behavior verified by readback:
- Browser Origin must exactly match configured allowlist.
- Foreign Origin is rejected even if the Android marker is present.
- Production requests without Origin require `X-Dezzta-Client: android`.
- The ticket endpoint retains `Depends(require_verified_principal)`; Firebase-verified identity is required before ticket issuance.
- The native marker is not authentication and must never be treated as a secret or proof of app integrity.
- The ticket store receives the request Origin, preserving Origin binding for the ticket exchange.
- The WebSocket route separately checks a supplied Origin against the configured allowlist.

Security boundary:
- A caller can forge the Android marker. Security therefore depends on Firebase verification, short-lived single-use ticket semantics, subject binding, series entitlement, and rate/capacity controls.
- Native Android source/runtime integration is not yet proven.
- The current CORS allow_headers list contains Content-Type and Authorization, not X-Dezzta-Client. Native HTTP clients are not governed by browser CORS, but a WebView/browser-based Android client would need a deliberate preflight design. Do not widen CORS without confirming the actual Android transport.

## 3. Exact-head automated evidence

Workflow run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47631406421
Test commit: `0fcd3787c26b1fdf3b16cddb53c2358ded31ec28`

Observed at the latest read:
- Completed successfully: Gitleaks pinned-tool verification and positive/negative allowlist controls.
- Completed successfully: frontend dependency audit, Cloudflare ingress contract tests, synthetic Worker proof, pinned local workerd tests, Durable Object isolation/hibernation/alarm tests, frontend unit tests/build and bundle secret scans, Android host preflight, immutable preview publisher checks.
- Completed successfully: isolated FastAPI WebSocket POC, Redis TLS CA/hostname enforcement, backend test suite, bounded SQLite outbox benchmark, metrics collector benchmark, backend dependency audit.
- Currently running: backend container image build.
- Not yet run: shared-Redis/persistent-volume container smoke test, container image scan, vulnerability report export/upload, final enforcement step.

The workflow is still **IN PROGRESS**. Do not call the complete run green until every required job step completes and the run conclusion is success. The completed backend tests are evidence for repository tests only; they do not prove public production WSS.

## 4. Cloudflare live account inventory — read-only

Read-only API inventory on 2026-12-06 returned two Worker scripts:
- `dezzta-chart-runner-relay`
- `dezzta-chart-wss-lifetime-probe`

Both returned:
- `usage_model: standard`
- workers.dev subdomain enabled
- preview URLs disabled
- Logpush disabled

For `dezzta-chart-runner-relay`:
- observability enabled
- log sampling/head sampling reported as 1
- invocation logs enabled
- log persistence disabled
- traces disabled
- Logpush disabled

No resource or setting was changed by this audit.

### Billing interpretation — important

The live API's `usage_model: standard` is a **billing-review warning**, not proof that the account is on the Free plan. Cloudflare's current Workers pricing documentation says Standard is the Workers Paid usage model and lists a minimum $5/month account charge for Workers Paid. The same documentation lists Workers Free at 100,000 requests/day and 10 ms CPU per invocation. Therefore the script's `standard` field must not be represented as proof of zero cost.

Official references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/

The owner previously instructed that the separate billing investigation be postponed. Accordingly, this batch did not inspect billing profile, invoices, payment method, subscription, or spend-policy state, and did not change the plan. **Zero-cost account status is NOT VERIFIED by this inventory.** Keep this explicit until the owner authorizes the billing review.

## 5. Quota and architecture implications

Cloudflare documents that a WebSocket connection's initial Upgrade counts as a Worker request; messages routed through a Worker do not count as additional Worker requests. Durable Objects have separate request/duration/storage accounting; incoming DO WebSocket messages use a 20:1 request-counting ratio for billing, and hibernation matters for duration.

For a conservative architecture:
- Keep the Worker on the connection-establishment/proxy path only.
- Do not add one Durable Object RPC/request per market-data update.
- Preserve the existing server master switch independently from the seconds-timeframe allowlist.
- Keep second-based timeframes opt-in and quota-bounded.
- Treat any Durable Object or persistence expansion as a new quota calculation, not as free by assumption.

Official references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/workers/best-practices/

## 6. Status ledger

| Work item | Status | Evidence / closure condition |
|---|---|---|
| Batch210 Origin policy source | GREEN | Active branch readback |
| Six Origin policy truth-table cases | GREEN | Local six-case execution documented in Batch210 |
| Firebase identity dependency retained | GREEN (source-level) | Endpoint dependency readback; live Firebase production check remains separate |
| Owner's production-origin confirmation | GREEN (owner-confirmed only) | Owner statement on 2026-12-06; no independent public probe |
| Exact-head backend test suite | GREEN | Workflow step 31 success |
| Backend dependency audit | GREEN | Workflow step 36 success |
| Container image build | IN PROGRESS | Workflow step 37 |
| Redis + persistent-volume container smoke | NOT STARTED | Workflow step 38 |
| Container vulnerability scan/report | NOT STARTED | Workflow steps 39–41 |
| Full exact-head CI run | IN PROGRESS | Workflow conclusion pending |
| Cloudflare Workers inventory | GREEN (read-only inventory) | Two scripts and settings returned |
| Cloudflare account Free-vs-Paid entitlement | [PERLU VERIFIKASI] | Billing investigation intentionally deferred |
| Native Android Origin marker integration | [PERLU VERIFIKASI] | Inspect actual Android transport and run runtime test |
| Public WSS 101 + bidirectional data | [PERLU VERIFIKASI] | External production session through Cloudflare |
| Real market-data provider production stream | [PERLU VERIFIKASI] | Provider entitlement/session + live payload evidence |
| WebSocket Production closure | LOCKED | Requires all production proofs above |
| Gate 10 validation | LOCKED | Only after WebSocket Production is 100% evidenced |
| Stage 2–6 / final APK | LOCKED | Respect project stage gate; APK only at Stage 6 |

## 7. Next execution order

1. Allow run 47631406421 to finish; inspect the container build, persistent-volume/Redis smoke, image scan, report upload, and final enforcement step individually.
2. If the container smoke exposes a source/configuration issue, patch the underlying cause and rerun only the affected required checks plus exact-head CI.
3. Probe the owner-confirmed public origin and Cloudflare WSS route once the endpoint is available from project configuration; record HTTP/TLS/WSS evidence separately.
4. Confirm the Android client transport before deciding whether the native marker is required or whether the client naturally sends an allowlisted Origin.
5. Verify the live market-data provider path and real bidirectional stream before closing WebSocket Production.
6. Only then run Gate 10 validation. Do not start Stage 2 or Scanner Pair implementation before explicit Gate 10 authorization.

## 8. Completion rule

A CI success badge is not production proof. WebSocket Production is GREEN only when the exact source, exact-head CI, container runtime, public TLS/WSS handshake, authenticated ticket exchange, real market-data flow, reconnect/replay behavior, and production provider evidence all agree. No final APK is produced in this batch.
