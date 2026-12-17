# Stage 1 — Batch 281: owner-secret and exact-head WSS reconciliation

Date: 13 December 2026
Branch: `work/cloudflare-native-backend`
Source HEAD inspected before this record: `f674b621c07fe8cc3071a03102f1d2412667d947`
PR #66: OPEN, DRAFT, unmerged.

## Scope

Read-only reconciliation of the current repository head, exact-head GitHub Actions results, live Cloudflare Native Backend script settings, and the deployed-path Worker source. No Worker source, production setting, secret value, D1 row, provider approval, Server Master state, hostname, deployment, or billing setting was changed.

## Exact-head CI

For `f674b621c07fe8cc3071a03102f1d2412667d947`:
- Automated Tests run 49052231643 — completed SUCCESS.
- Android APK Build (zero-cost CI) run 49052231622 — completed SUCCESS.

These are repository CI/build results. They do not prove a live public HTTP 101, authenticated APK delivery, real provider frames, phone lifecycle acceptance, or production quota headroom.

## Live Cloudflare Native Backend configuration

A fresh Cloudflare API read of Worker `dezzta-chart-native-backend` returned:
- Secret binding `WEBSOCKET_OWNER_UID`, type `secret_text` — PRESENT.
- D1 binding `DB` — PRESENT.
- Durable Object bindings `OhlcvHub` and `BiquoteQuoteHub` — PRESENT.
- `BIQUOTE_SOURCE_APPROVED=false`.
- `OHLCV_SOURCE_APPROVED=false`.
- `OHLCV_PROVIDER_TERMS_VERIFIED=false`.
- Native Backend workers.dev subdomain: `enabled=false`, `previews_enabled=false`.
- Worker `usage_model=standard`; this field does not prove account-wide free-plan entitlement or billing protection.

This updates the older Batch 279/280 observation that the owner secret was absent. The current secret binding is present. Its secret value was not read or exposed.

## Deployed-path readiness interpretation

The live Service Binding chain terminates at the Cloudflare Native Backend Worker. Its `GET /ready` implementation checks:
- D1 binding and required schema;
- both Durable Object bindings;
- Firebase verifier configuration;
- non-empty owner UID secret binding;
- configured CORS origin.

If these checks pass, that Worker returns `status=ready`. The response separately reports whether OHLCV Server Master is enabled and whether provider approval/terms flags are true. Those provider flags and the Server Master state are not conditions for the infrastructure `/ready` response.

Important distinction: `backend/app/main.py` contains a separate FastAPI `/ready` handler that requires a running source publisher/provider or gateway replica. That is not the deployed Native Backend Worker implementation reached by the current Cloudflare Service Binding chain. It must not be used to describe the live Worker readiness result.

The source inspection establishes the deployed Worker readiness contract, but no live `/ready` request was sent because the Native Backend workers.dev hostname is disabled and the public route remains withheld. Therefore live runtime readiness is still unobserved.

## Public activation boundary

The public hostname remains disabled as required by the Stage 6 controlled-release boundary. No public TLS/HTTP 101 test was attempted because enabling the hostname early would cross that boundary. Service Binding configuration and local protocol tests remain configuration/fixture evidence, not a public handshake observation.

## Stage and Gate

- Stage 1 remains IN PROGRESS.
- Gate 10 remains LOCKED.
- Stages 2–6 remain gated.
- Server Master ON/OFF implementation is not reclassified as missing; controls remain OFF.
- WSS is not 100% production-accepted.

## Remaining ordered acceptance work

1. Verify owner authentication and revocation end-to-end using the app's authenticated Firebase workflow, without exchanging private credentials in chat.
2. Identify a permitted data producer and establish provider terms/redistribution rights before any source approval or ingest configuration. No provider flag may be enabled as a workaround.
3. At the authorized Stage 6 window, perform public TLS and HTTP 101 acceptance without weakening the current release boundary.
4. Complete authenticated client delivery, reconnect, disconnect, and Android foreground/background/network-change tests on the target phone.
5. Complete multi-client/multi-replica soak testing and record measured Cloudflare usage/headroom.
6. Reconcile the formal Stage 1 acceptance matrix and Gate 10 only against direct evidence.

No paid resource, provider activation, D1 seed, Server Master change, public hostname activation, deployment, or billing mutation was performed.
