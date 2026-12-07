# WebSocket client-to-Cloudflare production gap matrix — 30 November 2026

## Revision basis

This review reads PR #18 head `0cc582edfb79de93f82dc5225102d809eb98870e` on branch `work/batch134-websocket-evidence-reconciliation`. It is a source review, not a runtime test. No deployment, account mutation, paid service, or production credential was used.

## Five independent engineering tracks

### A. Browser transport and protocol state machine

Reviewed:
- `src/services/ohlcvWebSocketClient.ts`
- `src/services/ohlcvStreamSupervisor.ts`
- `src/services/ohlcvWebSocketTicket.ts`
- `src/services/ohlcvStreamSupervisor.test.ts`

Source-level capabilities:
- WSS is selected from HTTPS in production builds; credentials are not embedded in URL.
- Firebase ID token is exchanged over HTTPS for a short-lived ticket.
- WebSocket handshake has a bounded timeout.
- Heartbeat sends literal text `ping` and enforces pong timeout.
- Ticket renewal requests a fresh Firebase token and requires an acknowledgement.
- Client validates snapshot/replay boundaries and sequence continuity.
- Optional ACK protocol is negotiated only when server advertises version 1; ACKs are batched and have a response timeout.
- Reconnect uses bounded exponential backoff with jitter and a fresh ID token/ticket.
- Terminal authentication/authorization/protocol close codes stop automatic retries.

Important qualification: source tests use controlled/fake WebSocket objects for deterministic lifecycle tests. They do not prove real Cloudflare-to-browser transport, mobile OS suspension, or Android WebView process recreation.

### B. Series ownership and UI lifecycle

Reviewed:
- `src/services/ohlcvSeriesSupervisorRegistry.ts`
- `src/services/ohlcvSeriesSupervisorRegistry.test.ts`
- `src/services/ohlcvStreamLifecycle.ts`
- `src/components/CandlestickChart.tsx`

Source-level capabilities:
- A canonical series can be shared by multiple chart-panel owners.
- Owner release is generation-checked and idempotent.
- Different canonical series have separate stores and supervisors.
- Page visibility, page lifecycle and network state participate in stream pause/resume.

Acceptance still requires actual browser tests and Android device tests for background/foreground, force-stop/relaunch, Wi-Fi/mobile handover, account switch, entitlement revocation, and simultaneous panels. Test harnesses alone do not cover Android OS behavior.

### C. Cloudflare Worker / Durable Object target

Reviewed:
- `cloudflare/proof/worker.mjs`
- `cloudflare/proof/worker.durable-object.runtime.mjs`
- `cloudflare/proof/worker.miniflare-test.mjs`
- `cloudflare/wrangler.jsonc`

The proof Worker explicitly identifies itself as synthetic-only and is not wired to FastAPI, Firebase, a market-data provider, or the app UI. Its fixture subject is fixed to `synthetic-proof-subject`; it is not a production identity verifier. Its Wrangler config has `workers_dev: false`, no route, and no production public hostname. Consequently it cannot currently serve the app's configured `/ws/market-data` contract in production.

The Worker proof is useful protocol evidence, not a deployable production endpoint. Do not switch the production client to this endpoint until an adapter implements the exact existing contract: HTTPS ticket exchange, Firebase revocation and entitlement checks, canonical series identity, renewal, snapshot, replay, update digest, durable ACK/receipt, close semantics, and provider event ingress.

### D. Backend security and persistence

Reviewed:
- `backend/app/main.py`
- `backend/app/websocket_tickets.py`
- `backend/app/identity.py`
- `backend/app/entitlements.py`
- `backend/app/ohlcv_redis_config.py`

The current FastAPI path has substantially more than a raw socket: identity verification, entitlement, one-time ticket, Redis shared guard/lease, durable OHLCV store/outbox, replay and ACK receipt integration.

Production acceptance still requires the owner Firebase project and real Redis host configuration. A local SQLite receipt store plus Redis lease does not by itself prove cross-host durability or disaster recovery. Do not weaken Firebase revocation checks or silently replace server-side entitlement decisions with client claims.

### E. Build, CI, Android and delivery

Reviewed `.github/workflows/android-apk.yml` and `package.json`.

The Android workflow is manual-dispatch, builds a frontend-only debug APK with Node 22 / Java 21 / Android API 35, verifies package identity/signature/checksum, and records source provenance. It does not package or operate the FastAPI/Redis market-data service. APK creation and installation are not proven by the workflow file itself.

At reviewed head `0cc582edfb79de93f82dc5225102d809eb98870e`:
- GitHub combined status exposes two Vercel status entries labelled success.
- The commit-specific GitHub Actions workflow lookup returned no runs.
- Historical run #46351807715 belongs to SHA `7a040ff90eb43f0f9bb6f4512d963bcb50eb5cac`, not this head.
- No APK artifact for this head was established in this review.

## Production acceptance matrix

| Requirement | Source evidence | Required live proof |
|---|---|---|
| Firebase ID-token revocation | Backend verifier source | Owner Firebase project: valid, expired, revoked token tests |
| Entitlement enforcement | Backend entitlement path | Owner account/instrument allow/deny and revocation E2E |
| One-time ticket | Backend ticket store; Worker synthetic ticket | Replay, expiry, wrong-series and concurrent-consume E2E on production store |
| TLS / WSS | Client enforces HTTPS in production | Public trusted HTTPS/WSS endpoint and certificate/handshake test |
| Canonical snapshot + live | Backend and synthetic Worker code | Real provider -> durable store -> WSS -> browser end-to-end |
| Replay and ACK | Backend/client/Worker protocol source | Disconnect at each ACK boundary, replay and receipt reconciliation |
| Lease fencing | Redis and Worker DO source | Concurrent owner, stale fence, expiry, restart and takeover tests |
| Android lifecycle | Client source and unit tests | Physical device background/foreground, force-stop, network handover |
| Recovery | SQLite/Redis source | Host restart, persistent-volume check, backup restore and integrity proof |
| Operations | Existing metrics/incident source | Alerts, retention, runbook and timed incident drill |

## Architecture decision for the next implementation slice

Do not deploy the synthetic proof Worker as the production service. There are two viable paths to evaluate:

1. **Keep FastAPI as the production contract owner and use Cloudflare as edge/WSS front door only if the selected Cloudflare product can proxy the required WebSocket semantics without changing auth, persistence, or lifecycle.** This avoids duplicating the existing business rules but still requires a supported origin and owner-controlled backend hosting.
2. **Port the WSS ingress to a native JavaScript Worker + SQLite-backed Durable Object, with an explicit adapter to the existing ticket/identity/entitlement contract and durable provider event ingress.** This is a larger implementation and requires proving Firebase revocation semantics, not merely validating JWT signatures locally.

Neither path is production-ready on the evidence available in this review. Choose only after a reproducible target-runtime test and cost/quota model. With no owner domain and a strict zero-cost rule, `workers.dev` is suitable for prototype/staging but should not be labelled business-critical production.

## Zero-cost guardrails

- Do not enable paid Cloudflare overages.
- Do not use a paid Redis tier, paid market-data source, paid domain, or paid monitoring.
- Keep consumer ACK disabled until the real store and client receipt path are proven.
- Treat free-tier quota ceilings as hard stop conditions; implement graceful backpressure and alerting before load testing.
- Avoid speculative Vercel deployments. The two current status labels are not evidence that a successful deployment exists.

## Work remaining before WebSocket production acceptance

1. Run the pinned frontend, backend, Cloudflare Miniflare and Cloudflare Durable Object suites on the exact candidate SHA.
2. Add or verify a contract test suite shared across FastAPI and Worker adapter for ticket/auth/renewal/snapshot/replay/update/ACK/close semantics.
3. Select and prove one target deployment topology without paid resources.
4. Run owner Firebase + Redis E2E, including revocation and entitlement changes.
5. Run public WSS browser and physical Android lifecycle E2E.
6. Prove persistent storage, restart, backup/restore and monitoring.
7. Only then request WebSocket production acceptance and proceed to Gate 10.

## Status

- Source-level WebSocket implementation: **reviewed**.
- Synthetic Cloudflare protocol proof: **reviewed; not production-integrated**.
- Exact current-head CI: **not observed**.
- Public production WSS: **not established**.
- Firebase/Redis owner E2E: **not established**.
- Android APK artifact and physical-device acceptance: **not established**.
- Stage 1: **30/40 provisional**; Gate 10: **0/10 closed**.

No claim of production readiness is made by this document.
