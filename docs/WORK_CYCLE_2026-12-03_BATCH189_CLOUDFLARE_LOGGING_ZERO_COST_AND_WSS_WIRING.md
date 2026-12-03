# Batch 189 — Cloudflare logging cost exposure and real WSS wiring review

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
Parent source head: `465caf29a90d68eb1ac5d74ad0fd195275b74020`  
PR #19: OPEN / DRAFT / UNMERGED  
Deadline: 24 December 2026 (21 calendar days remain on 3 December).

## 1. Scope and safety boundary

Six independent read-only workstreams were checked: (A) Cloudflare account/Worker inventory and billing, (B) Observability/log ingestion cost exposure, (C) ingress-to-client WebSocket contract, (D) backend ticket/authentication and stream protocol, (E) provider and Android hosting feasibility, (F) CI and stage governance.

No Cloudflare, DNS, Worker, usage model, billing, payment method, secret, Vercel, Firebase, Redis, deployment, source-code runtime, Stage gate, or APK setting was changed. This document is the only intended repository change in this batch.

## 2. Fresh Cloudflare API evidence

Direct GET requests returned:

- Worker scripts inventory: exactly `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`; no `dezzta-chart-production-ingress` script is deployed.
- Account settings: `default_usage_model=standard`, `green_compute=false`.
- Both deployed Worker usage-model endpoints: `usage_model=standard`.
- Runner Relay Worker settings: `usage_model=standard`; Observability enabled; logs enabled; invocation logs enabled; log head sampling rate = 1.0 (100%); `redact_query_string=false`; log persistence=false; traces disabled.
- WSS lifetime probe Worker settings: `usage_model=standard`; no Observability block and no bindings.
- Billing profile, billing history, billable usage info and spend policies: HTTP 403. This connection lacks Billing Read authorization; no invoice/subscription conclusion can be made from these API responses.

The previously supplied dashboard screenshots reportedly showed Workers Free Active, no payment method and no invoices at capture time. That is useful capture-time evidence but conflicts with the API's Standard usage-model metadata. The usage-model metadata is not itself an invoice and is not proof of a charge. Account-wide zero-cost certification remains OPEN until the dashboard/API discrepancy and billing records can be reconciled. No usage-model change was attempted.

## 3. Observability cost and privacy review

Cloudflare's official Observability pricing documentation states that from 1 December 2026, Workers Logs and traces use account-level Observability ingestion/storage allowances. The Free Observability plan includes 0.5 GB ingestion per day and seven-day retention; additional ingestion is not available on that plan. Paid plans have included allowances and consumption-based rates beyond those allowances. The account's current billing plan could not be independently established because Billing Read is unavailable.

The deployed Runner Relay's current setting samples 100% of invocations and does not redact query strings. This is a configuration fact, not proof that secrets are currently being logged. It is nevertheless a data-minimization and cost-headroom concern. The WSS ingress source itself rejects credential-like query keys; however, the deployed Runner Relay is a separate Worker and must be reviewed independently before any logging change is considered.

No Worker settings were changed in this audit. Do not turn logging off blindly if it is needed for an operational control; instead, review the deployed Worker source and ensure secrets are never placed in URLs or logs, then select the minimum useful sampling level under the confirmed account plan.

Official references:
- https://developers.cloudflare.com/observability/pricing/
- https://developers.cloudflare.com/observability/logs/datasets/
- https://developers.cloudflare.com/workers/observability/logs/workers-logs/

## 4. Real WebSocket transport wiring review

Source-level cross-check confirms the same paths across the client, Cloudflare ingress and FastAPI backend:

1. Client constructs `wss://<configured-host>/ws/market-data?seriesKey=...` from the HTTPS API base URL.
2. Cloudflare ingress explicitly permits `GET /ws/market-data`, requires `Upgrade: websocket`, permits only the `seriesKey` query parameter, and rejects credential-like query keys.
3. The ingress forwards the WebSocket upgrade to the configured HTTPS origin and preserves the browser Origin and Authorization headers through its upstream allowlist.
4. FastAPI exposes the matching `/ws/market-data` WebSocket route, validates exact allowed Origin when supplied, accepts the connection, then requires the first JSON frame to carry the short-lived authentication ticket and canonical series identity.
5. Client code sends the auth frame after socket open and subscribes only after the authenticated status frame.

This is a real RFC 6455 WebSocket transport implementation in source, not merely a fake WebSocket library. The repository also contains isolated Node/workerd/Miniflare tests. However, no production ingress Worker is deployed, no production origin is configured in the ingress manifest, and no public edge-to-origin handshake has been observed. Therefore the real transport is implemented at source level but not yet production-connected.

The separate `cloudflare/proof/worker.mjs` is explicitly synthetic-only and uses deterministic synthetic bars plus Durable Objects. It is not the production market-data path and must never be described as a real feed.

## 5. Provider, origin and one-phone feasibility

- `backend/app/databento_sources.py` still explicitly marks the SDK wrappers UNVERIFIED against the real SDK/network.
- Production configuration rejects Databento credentials and live/historical activation under the ZERO MONEY policy.
- No compatible permanent zero-cost market-data source with the required instrument coverage and display/redistribution rights has been accepted.
- The named Cloudflare Tunnel runbook explicitly requires an owner-controlled Linux/Docker host and active DNS zone; the current project constraints do not provide those prerequisites.
- A temporary Quick Tunnel is not a production substitute. Android/Termux hosting remains a proof-of-concept only until the actual phone runtime, TLS/ACL dependencies, process lifecycle and recovery have been tested.
- No production origin URL, Worker deployment, Tunnel, external Redis, provider connection or Vercel deployment was created.

The single-phone constraint means we cannot independently start a persistent Termux backend on the owner's physical device through GitHub/Cloudflare APIs. It would be dishonest to claim that device-specific acceptance has already occurred.

## 6. Cloudflare Free quota model

Cloudflare's official Workers limits currently document 100,000 requests/day and 10 ms CPU per invocation for Workers Free. Cloudflare documents that a WebSocket connection counts as its initial upgrade request; subsequent messages on that established connection do not each count as separate HTTP requests. Egress bandwidth and runtime restarts still matter, and connections can be terminated during runtime updates.

This supports a bounded architecture with:
- one stream per active canonical series, shared across chart panels;
- second-based timeframes OFF by default and only enabled by explicit server allowlist;
- client pause/release when chart inactive, hidden or offline;
- bounded reconnect with fresh ticket and snapshot/watermark recovery;
- strict backpressure and stale-data handling.

It does not prove unlimited concurrency, unlimited bandwidth, always-on hosting, or account-wide zero cost.

Official references:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/network/websockets/
- https://developers.cloudflare.com/workers/platform/pricing/

## 7. CI and stage governance

- Exact parent source head: `465caf29a90d68eb1ac5d74ad0fd195275b74020`.
- CI run #3077 / ID `47055438505`: terminal SUCCESS, 42 substantive steps plus cleanup. It validates the CI-tested repository paths, not public WSS, live market data, account billing or physical Android.
- PR #19 remains OPEN / DRAFT / UNMERGED.
- Stage 1 remains 30/40 provisional; this audit awards no additional points.
- Gate 10 remains 0/10 and locked.
- Stages 2–6 remain locked pending Stage 1 40/40 and explicit owner authorization.
- Indicators and Scanner Pair remain deferred.
- Final APK remains Stage 6 only.
- No Vercel deployment or Cloudflare deployment was performed.

## 8. Status disposition

| Area | Status | Evidence |
|---|---|---|
| Client ↔ ingress ↔ backend route contract | GREEN — source review | Exact paths, query and auth-frame flow cross-checked |
| Ingress security contract tests | GREEN — isolated test scope | Node/workerd CI tests; not public production |
| Backend ticket/auth and stream implementation | GREEN — repository test scope | FastAPI route and client protocol source inspected |
| Cloudflare account inventory | GREEN — read-only scope | Two deployed scripts, no production ingress script |
| Cloudflare billing/plan certification | RED — evidence unavailable/conflicting | Billing Read 403; dashboard/API usage-model discrepancy |
| Runner Relay Observability cost/privacy posture | AMBER — review required | 100% invocation sampling; query redaction false |
| Production origin and public WSS | RED — not connected | No configured origin, no deployed ingress Worker |
| Real provider data | RED — not accepted | No permitted permanent zero-cost source; SDK wrappers unverified |
| Android physical lifecycle | AMBER — not tested | Single-phone host POC not run on the device |
| Stage 1 | AMBER — 30/40 provisional | 10 owner-environment criteria remain open |
| Gate 10 | RED — locked | 0/10 |

## 9. Next safe engineering sequence

1. Keep production activation and all billing writes disabled.
2. Reconcile Cloudflare Workers Free dashboard evidence with the Standard usage-model API fields and inspect the Runner Relay's deployed logging behavior.
3. Complete the no-cost origin feasibility decision without creating a temporary paid dependency or purchasing a domain.
4. Keep the source-level ingress/client/backend contract ready for a future public E2E, but do not deploy until the origin and billing boundary are verified.
5. Keep the real-provider gate closed until a lawful, permanently no-cost source exists.
6. Re-run the actual Android host POC only when the phone-side Termux environment is available; never claim physical acceptance from CI.
7. Close Stage 1 criteria only with their exact evidence, then review Gate 10 and wait for explicit Stage 2 authorization.

**Final conclusion:** the real WebSocket transport is present in application source and its route/authentication contract aligns across client, Cloudflare ingress and FastAPI. Production WSS, live provider data, physical Android acceptance and whole-account zero-cost certification are still open. No runtime, billing, or deployment change was made.
