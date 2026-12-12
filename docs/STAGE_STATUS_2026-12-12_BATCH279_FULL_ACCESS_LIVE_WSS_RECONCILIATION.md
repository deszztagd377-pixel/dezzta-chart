# Stage 1 — Batch 279: Full-access live WSS reconciliation

Date: 12 December 2026 (UTC)
Branch: `work/cloudflare-native-backend`
Source HEAD audited: `d429b5baf4ab35a8c02821ad63f82f7a0bb42b15`
PR: [#66 — Cloudflare-native backend foundation](https://github.com/deszztagd377-pixel/dezzta-chart/pull/66) — OPEN, DRAFT, unmerged.

## 1. Scope and safety boundary

This was a read-only reconciliation of the latest GitHub branch, exact-head CI, deployed Cloudflare Worker settings, deployed bindings, secret inventory, and Worker architecture. No Worker setting, secret, D1 row, provider flag, Server Master control, deployment, billing setting, or branch source was changed during the audit.

ZERO COST remains mandatory. No paid resource, upgrade, provider activation, production data seeding, Vercel deployment, or Cloudflare deployment was performed by this audit. The account-wide billing balance and product entitlements were not independently verified. Cloudflare's Worker `usage_model=standard` field is not, by itself, proof of either a paid or a free account plan.

## 2. Exact source and CI evidence

Current branch HEAD: `d429b5baf4ab35a8c02821ad63f82f7a0bb42b15`.

Exact-head workflow results for that SHA:
- [Automated Tests — PR run 48940522556](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48940522556): completed SUCCESS.
- [Automated Tests — push run 48940519565](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48940519565): completed SUCCESS.
- [Android APK Build — run 48940519557](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48940519557): completed SUCCESS.

These are repository CI/build results only. They do not establish a public WebSocket HTTP 101 handshake, live-provider frames, Android physical-device lifecycle acceptance, or production quota headroom. The APK workflow result is not final Stage 6 release acceptance.

## 3. Live Cloudflare architecture

Live Cloudflare API architecture inspection at 12 December 2026 13:27 UTC confirmed:
- Public WSS Worker has an enabled `workers.dev` hostname and outgoing `PRODUCTION_ORIGIN` Service Binding to `dezzta-chart-wss-origin`.
- The origin Worker receives that binding and has outgoing `FASTAPI_BACKEND` Service Binding to `dezzta-chart-native-backend`.
- Native Backend has the D1 database and the `BiquoteQuoteHub` and `OhlcvHub` Durable Object namespaces.

Therefore the Service Binding chain is installed. This corrects older source/documentation statements that described the native target as not connected. The origin and native backend `workers.dev` hostnames are disabled; the public ingress hostname is enabled.

The binding configuration is not proof of observed traffic. An externally verified public WSS handshake (HTTP 101), authenticated session, real provider data and Android delivery remain unverified. The public WSS acceptance gate remains OPEN.

## 4. Native Backend live configuration

The deployed Native Backend currently has:
- D1 binding and both Durable Object namespaces.
- Firebase Project ID and Web API Key configuration.
- CORS allowlist for the application origin.
- `BIQUOTE_SOURCE_APPROVED=false`.
- `OHLCV_SOURCE_APPROVED=false`.
- `OHLCV_PROVIDER_TERMS_VERIFIED=false`.

The live binding inventory does not contain `WEBSOCKET_OWNER_UID`. The Cloudflare Worker secret-list endpoint returned an empty list for this Worker; no secret binding was present at audit time.

Source-level consequences:
- The `/ready` readiness route requires a non-empty `WEBSOCKET_OWNER_UID`; without it, readiness cannot be declared green.
- Owner-only Server Master control endpoints require the same owner UID. This is a missing identity configuration, not a missing Server Master toggle implementation.
- `/internal/ohlcv/ingest` rejects requests unless source approval and provider-terms verification are both true and `OHLCV_INGEST_SECRET` is configured with the required minimum length.
- The owner OHLCV Server Master route also refuses ON until the approval flags, ingest secret, and active real catalogue/entitlement are present.

No secret was generated or installed one-sided. An ingest credential must be provisioned only after the actual provider sender/producer path is identified and both sender and receiver can be configured consistently. Do not place credentials in Git or chat. Do not enable either provider approval flag to bypass this gate.

## 5. Stage and Gate status

- **Current stage:** Stage 1 — IN PROGRESS.
- **Stage 1 score:** 30/40 provisional, unchanged; no acceptance point awarded by this audit.
- **Gate 10:** 0/10, LOCKED.
- **Stages 2–6:** remain gated by the existing six-stage roadmap. No stage transition is authorized by CI success or Worker binding installation.
- **Server Master:** prior owner-reported toggle implementation is already successful. This audit did not repeat its test and does not mark it missing.
- **Scanner Pair:** no Scanner implementation or completion credit is included in this WSS reconciliation.

## 6. Remaining Stage 1 work — ordered next actions

1. Resolve the owner identity configuration through the authenticated Firebase account workflow. Do not guess the UID and do not request passwords, ID tokens, refresh tokens or private credentials in chat.
2. Identify and verify the real OHLCV producer/adapter and its zero-cost redistribution/persistence rights. Only then design a paired sender/receiver ingest-secret configuration.
3. Keep provider approvals and both relevant Server Master controls OFF until the preceding gates and the real catalogue/mapping/entitlement checks pass.
4. Verify the public WSS route externally, including TLS and a real HTTP 101 upgrade. A local fixture, Worker binding diagram or CI test is not a substitute.
5. Complete Firebase disabled-user/revocation and entitlement E2E, then Android foreground/background/network-change lifecycle acceptance on the phone-only target.
6. Run measured multi-client/multi-replica soak tests and record actual Cloudflare quota usage/headroom before any production activation.
7. Reconcile each outstanding Stage 1 acceptance criterion against its matrix using direct evidence. Gate 10 may be considered only after Stage 1 reaches its required acceptance state and the user explicitly authorizes validation.

## 7. Next checkpoint

**Next work remains in Stage 1:** owner-identity and provider-ingest path audit, followed by public WSS handshake and client lifecycle acceptance. Stage 2 is not the next active stage until Stage 1 acceptance and Gate 10 prerequisites are satisfied.

No paid resource, secret, provider approval, data seed, Server Master state, deployment, or billing configuration was changed by Batch 279.


## 8. Stage-boundary correction after live audit — 12 December 2026, 13:31 UTC

A subsequent live configuration check found the public ingress `workers.dev` subdomain enabled even though the committed public WSS manifest and its test explicitly require the public hostname to remain private until the Stage 6 release route is configured.

Corrective action performed:
- Set the public ingress Worker subdomain to `enabled=false` and `previews_enabled=false` through the Cloudflare subdomain settings API.
- Re-read the subdomain setting; Cloudflare returned both values as `false`.
- Re-ran the live Worker architecture inspection; the public `workers.dev` hostname is now disabled.
- The Public WSS → Origin Service Binding remains installed. The Worker deployment and internal binding were not deleted or redeployed.

This is a reversible access-boundary correction, not a WSS production acceptance result. Public HTTP 101 is intentionally not available at this stage; it must be tested only after the Stage 6 public-release route is explicitly configured.

## 9. Additional live D1 state — read-only, 12 December 2026

- BIQUOTE Server Master: OFF (enabled = 0).
- OHLCV Server Master: OFF (enabled = 0).
- Canonical instrument catalogue: 0 rows.
- OHLCV provider mappings: 0 rows.
- Instrument entitlements: 0 rows.

The Server Master controls being OFF is the current safe state; it does not mean the already-implemented ON/OFF toggle is missing. Empty catalogue/mapping/entitlement tables are independent blockers to real OHLCV activation.

No provider, secret, D1 row, Server Master state, paid resource, or Worker deployment was activated or created. The public hostname was disabled to restore the existing Stage 6 release boundary.
