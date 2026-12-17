# Batch 160 — WebSocket security hardening and exact-head acceptance evidence

**Date:** 2 December 2026  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** [#18 — OPEN, unmerged](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18)  
**Code HEAD tested:** `334f3f8dfe6a2404e5f025c84af5d4b3fa2cf0cb`  
**Deadline:** 24 December 2026 — 22 calendar days remained at this checkpoint.

## Executive result

Two separate Stage 1 hardening changes were completed on the active PR branch:

1. Align frontend/backend ticket identity validation with RFC 9562 UUID versions 1–8, with an explicit UUIDv7 regression test.
2. Normalize credential-like query parameter names before rejecting them at Cloudflare ingress, covering common camelCase and separator variants.

The exact code HEAD `334f3f8dfe6a2404e5f025c84af5d4b3fa2cf0cb` completed the repository's Automated Tests workflow successfully. This is strong repository/fixture evidence, **not** proof of a deployed production WSS endpoint or a real provider-to-Android stream.

- Workflow: [Automated Tests #46878013286](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46878013286)
- Exact tested source HEAD: `334f3f8dfe6a2404e5f025c84af5d4b3fa2cf0cb`
- Terminal result: **SUCCESS**
- Job steps: **45/45 completed successfully**

## 1. Code changes

### 1.1 Canonical UUID ticket identity

Changed:
- `backend/app/ohlcv_ticket_identity.py`
- `backend/tests/test_ohlcv_ticket_identity.py`
- `src/services/ohlcvWebSocketTicket.ts`
- `src/services/ohlcvWebSocketTicket.test.ts`

The ticket validation regex now accepts canonical RFC-variant UUID versions 1–8 rather than stopping at versions 1–5. Added a UUIDv7 acceptance test in both backend and frontend, while retaining rejection tests for malformed UUIDs and unsupported version/variant bits.

Reference: [IETF RFC 9562 — Universally Unique IDentifiers (UUIDs)](https://www.rfc-editor.org/rfc/rfc9562.html).

Implementation sequence:
- `e9d135bb814d2a5b18b25559340d78bb460655a8` — UUID version-range and regression-test change.
- `4ad38b5c5a3c94424c55fc3dc79c8af46c8cb19b` — corrected a missing opening brace in the added frontend test callback.
- [Run #46877159139](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46877159139) — exact-head SUCCESS, 45/45 steps.

The first validation attempt, run #46876879990, stopped at frontend test-file transformation because the new test callback lacked its opening brace. The test was corrected in the follow-up commit above; it was not counted as a successful run.

### 1.2 Cloudflare ingress credential-query hardening

Changed:
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/production-ingress/worker.miniflare-test.mjs`

Query keys are normalized to lowercase alphanumeric characters before checking against the credential-key denylist. Tests cover variants including `accessToken`, `access-token`, `idToken`, `firebaseIdToken`, `firebaseToken`, `websocketTicket`, `bearerToken`, `jwt`, and `client_secret`.

Commit: `334f3f8dfe6a2404e5f025c84af5d4b3fa2cf0cb`.

The ingress still requires the existing route/method allowlist, WebSocket Upgrade validation, HTTPS upstream validation, and forwarding-header filtering. This hardening does not make the Worker a production endpoint; the Worker has not been deployed.

## 2. Exact-head CI evidence

Run [#46878013286](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46878013286) tested the exact code HEAD `334f3f8dfe6a2404e5f025c84af5d4b3fa2cf0cb`.

| Check | Result | Scope boundary |
|---|---|---|
| Automated Tests job | **45/45 steps SUCCESS** | Repository CI only |
| Frontend unit tests | **35 files, 354 tests passed** | Does not prove physical Android behavior |
| Frontend source secret scan | **90 files checked; passed** | Does not prove deployed environment configuration |
| Frontend production build | Passed | Build artifact, not final signed release APK |
| Backend test suite | **1,537 passed, 1 skipped, 6 warnings** in 65.49 s | The skipped aggregate Redis TLS test is separately exercised by the dedicated TLS fixture step |
| Dedicated Redis TLS fixture | Passed | Ephemeral CI Redis, not owner-host Redis |
| Cloudflare ingress contract tests | Passed | Local contract fixtures, not public WSS |
| Pinned local workerd Worker tests | Passed | Local runtime fixture |
| Durable Object hibernation/alarm/isolation tests | Passed | CI runtime fixture, not a deployed namespace |
| FastAPI WebSocket POC | Passed | Isolated POC, not the owner production backend |
| Backend container smoke test | Passed | CI container and ephemeral Redis/volume |
| Backend image scan | Step passed with configured HIGH/CRITICAL gate | No blanket “zero vulnerabilities” claim; report must be reviewed independently |

The backend suite's single skipped test is `tests/test_shared_guard_tls_integration.py`, because the aggregate suite did not have the isolated TLS fixture variables. The earlier dedicated fixture step created the test CA/ACL environment and passed the TLS integration test separately. Therefore the skip is not evidence that the TLS fixture was omitted from the workflow.

The synthetic ACK benchmark in this run exercised 1,000 samples and reported p95 **9.93 ms** and p99 **35.10 ms**. These are measurements from the CI fixture only; they are not production latency or a provider SLO.

## 3. Five independent engineering tracks reviewed

### A. Client transport and lifecycle — 🟢 source/CI checks; 🟢🟡 device acceptance pending

The client source includes HTTPS ticket exchange, WSS selection for production builds, bounded handshake, heartbeat/pong timeout, ticket renewal, bounded reconnect/backoff, sequence validation and resnapshot handling. Unit tests do not prove Android OS suspension, process recreation, mobile-network handover or real public-edge interoperability.

### B. Cloudflare ingress — 🟢 source/fixture checks; 🟢🟡 public deployment pending

Route/method allowlisting, Upgrade checks, credential-query rejection, HTTPS upstream validation and header filtering are tested locally. No public owner-controlled WSS hostname, production route or certificate has been accepted. No deployment was performed.

### C. Identity, ticket and Origin — 🟢 source/CI checks; 🟢🟡 owner Firebase/Android E2E pending

Firebase identity is required for ticket issuance; tickets are short-lived, single-use and bound to the series and supplied Origin. A supplied non-allowlisted Origin is rejected. The backend currently permits a missing Origin header to preserve possible native-client compatibility. The Android WebView handshake must be measured before changing this policy.

### D. Redis, replay and ACK — 🟢 ephemeral CI evidence; 🟢🟡 owner-host evidence pending

The CI fixture verifies TLS/CA/hostname checks, ACL authentication, AOF persistence across container restart and backend smoke behavior. The owner-host Redis persistence, backup/restore, cross-host fencing and production ACK receipt path remain unproven. `WEBSOCKET_CONSUMER_ACK_ENABLED` remains disabled by default.

### E. Provider, Android and cost — 🟢 policy controls; 🟢🟡 production evidence pending

The ZERO MONEY policy keeps paid-provider activation disabled. No real external market-data provider is connected to the production WSS path. Physical Android E2E has not been accepted. No Vercel or Cloudflare deployment, paid service, domain purchase, plan upgrade, resource creation or billing-setting change was made.

## 4. Cloudflare architecture and ZERO COST boundary

### Python Workers / FastAPI WebSocket capability

The official Cloudflare Workers Python SDK contains an ASGI WebSocket adapter: [`workers/asgi.py`](https://github.com/cloudflare/workers-py/blob/main/packages/runtime-sdk/src/workers/asgi.py). Its `entrypoint` dispatches requests with `Upgrade: websocket` to the ASGI WebSocket handler. Cloudflare's own FastAPI test exercises a 101 response and an echo frame: [`test_websocket.py`](https://github.com/cloudflare/workers-py/blob/main/packages/runtime-sdk/tests/web-frameworks-test/fastapi-tests/src/test_websocket.py).

This confirms an upstream runtime capability worth testing as a no-domain architecture candidate. It does **not** prove that the complete DEZZTA backend dependency set (Firebase revocation, Redis, SQLite persistence, entitlements and provider manager) can be ported unchanged, and it is not production acceptance.

### Published Free quotas are bounded

Cloudflare's current official documentation lists:
- Workers Free: 100,000 requests/day, 10 ms CPU time per invocation, 128 MB memory and 50 subrequests per request.
- SQLite-backed Durable Objects on Free: 5 GB total account storage, 5 million row reads/day and 100,000 row writes/day.
- Durable Objects are not unlimited; requests, storage and active compute have separate limits.

Official references:
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)

The Free plan therefore needs hard quota guards, backpressure, reconnect limits and bounded retention. “Free” does not mean unlimited capacity or permanent availability of the same quotas.

### Account billing reconciliation remains open

The previously supplied Dashboard screenshot was recorded in Batch 159 as showing Workers **Free — $0** as the selected plan at capture time. The earlier read-only API inspection returned `usage_model: standard`, which conflicts with the visible plan selector and must be reconciled. Account-wide subscriptions, add-ons and invoices were not established by that screenshot. No setting was changed.

- Workers plan selector: 🟢 visually confirmed Free at screenshot time.
- Account-wide $0 / no add-ons / no invoice: 🟢🟡 not verified.
- API usage-model mismatch: 🟢🟡 unresolved.
- No paid resources or deployments were created.

## 5. Second-timeframe quota control

The persisted second-timeframe permission remains **default OFF**. The verified live-second-timeframe allowlist is empty, so second-based intervals are not selectable/active. This is currently a fail-closed UI permission guard, **not yet a production provider-side quota switch**: there is no live seconds subscription to turn on or off until a real provider path and allowlist are accepted.

## 6. Stage and Gate ledger

- Stage 1: **30/40 (75%) provisional**, unchanged. The code/CI changes in this batch do not close owner-environment acceptance criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 or 39.
- Gate 10: **0/10 formally closed**, locked.
- Stages 2–6 remain gated until Stage 1 reaches 40/40 and the owner explicitly authorizes Gate 10 validation and the next stage.
- WebSocket production acceptance: **not 100%**.
- Final APK release remains Stage 6 only.

## 7. Remaining production acceptance work

1. Reconcile the Cloudflare Free plan selector with account/Worker usage-model and billing records using read-only checks.
2. Prove a public owner-controlled HTTPS/WSS path and Worker-to-backend contract without paid resources.
3. Run owner Firebase tests for valid, expired, revoked identity, entitlement changes, ticket expiry/replay and Origin binding.
4. Prove Redis TLS/ACL, persistence, restart, restore, fencing and ACK against the actual owner-controlled store.
5. Select a genuinely free market-data source with documented quota and redistribution permission; otherwise keep live feed disabled and never substitute synthetic candles.
6. Run physical Android E2E for WebView Origin, foreground/background, process recreation and network handover.
7. Run quota/soak and operational recovery tests, then re-score Stage 1 only from accepted evidence.

## 8. Explicit non-actions

No PR merge, no change to `main`, no Vercel deployment, no Cloudflare deployment, no plan upgrade, no paid provider, no domain purchase, no 10-minute interval automation, no indicator development, no Scanner Pair implementation and no final APK release.

