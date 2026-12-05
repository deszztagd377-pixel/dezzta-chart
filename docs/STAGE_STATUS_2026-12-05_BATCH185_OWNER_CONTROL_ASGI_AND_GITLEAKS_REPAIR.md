# Batch 185 — WebSocket Owner Control, ASGI Responsiveness, and Security Scanner Repair

Date: 5 December 2026  
Branch: `work/batch182-websocket-server-master-switch`  
PR: #20 (open; not merged)  
Exact source HEAD at document creation: `d8546bf9790cdea09f065bc4d715183bdf9ab72e`

## Scope and boundary

This batch continues the WebSocket Server Master ON/OFF candidate implementation on PR #20. It does not change the authoritative Stage 1 branch, does not merge PR #20, and does not alter Stage 1 acceptance percentages. The Server Master switch remains distinct from Live Connection and Second Timeframe controls.

No deployment, Cloudflare resource creation, Workers Paid activation, Vercel deployment, billing-plan mutation, provider credential insertion, or APK release was performed.

## Work lanes and concrete outcomes

### 1. Source and architecture audit

- Confirmed that the Server Master state is persisted through the existing Redis shared guard in production and is initialized with create-if-absent semantics.
- Confirmed the owner-facing routes are separate from internal operator-token routes:
  - `GET /v1/owner/websocket/server`
  - `POST /v1/owner/websocket/server`
- Confirmed owner identity is bound to the server-configured Firebase UID; a client-supplied UID is not trusted.
- Confirmed the server master state gates ticket issuance, WebSocket handshake acceptance, local socket draining, and source-role ProviderManager lifecycle.
- Confirmed second-based timeframes remain independently controlled by their own disabled-by-default allowlist.

### 2. ASGI responsiveness and authentication hardening

Source audit found that the Firebase owner verifier called Firebase Admin synchronously inside an async request handler. Revocation checks may perform network I/O, so this could block the ASGI event loop.

Implemented:
- Commit `2db4df45a3491cf84a043183f70f89c5fa077c5f`: strip and validate the Bearer token; run Firebase verification with `asyncio.to_thread`.
- Commit `98ed8bf52722e823efab65adaa34a81fb7011a6e`: add a regression test proving the verifier executes without an active event loop in its worker thread.

### 3. Provider shutdown assertion repair

The preceding exact-head CI run `47516366849` reported 1,584 backend tests passed, 1 skipped, and 7 warnings, with one provider lifecycle assertion failing because the test observed the stop-call counter before the provider state had transitioned to `disconnected`.

The test was corrected to wait for both conditions together:
- exactly one stop call;
- provider state equals `disconnected`.

This is a test synchronization correction. It does not weaken provider shutdown behavior or mark the provider stopped before confirmation.

### 4. Secret-scanner configuration repair

The same run showed that Gitleaks did not reach secret scanning: the TOML parser rejected a malformed multiline exact-line allowlist entry. This was a scanner-configuration syntax problem, not evidence of a detected credential.

Implemented:
- Commit `d8546bf9790cdea09f065bc4d715183bdf9ab72e`: replace the malformed entry with one syntactically closed, exact-line allowlist constrained by historical commit and documentation path.
- No detector rule is globally disabled and no broad path exemption is added.

The exact-head CI run for this commit is pending at document creation. Gitleaks parsing and scanning are not marked green until that run completes.

### 5. Cost, quota, and operational review

The production watchdog interval is 10 seconds:
- 86,400 seconds/day ÷ 10 = 8,640 shared-state reads per backend process per day.
- For N backend processes, the nominal poll count is 8,640 × N reads/day, excluding ticket, handshake, and other Redis operations.

The master switch does not stop the ASGI process, Cloudflare Worker, Redis service, publisher/replica processes, or hosting baseline. It also does not prove that every upstream billable resource has stopped. The source provider lifecycle is gated by the master switch, but the separate offline provider-demand coordinator is still not wired to the live provider adapter.

No production quota headroom measurement or account-wide billing proof was available in this batch. Do not treat these calculations as a zero-cost certification.

## Red-team findings and mitigations

| Finding | Impact | Mitigation / current state |
|---|---|---|
| Firebase owner verification on ASGI event loop | Slow identity checks could delay unrelated requests | Moved verification to worker thread; regression test added; exact-head CI pending |
| Shutdown test checked call count before final state | False-negative test outcome due to scheduling | Wait for call count and disconnected state together; exact-head CI pending |
| Malformed Gitleaks TOML | Secret scan could not start | Exact-line allowlist syntax repaired; exact-head CI pending |
| Provider-demand coordinator remains offline-only | Live upstream is not subscriber-demand-driven | Explicitly retained as an open production integration boundary; no false completion claim |
| Polling consumes Redis quota | Usage scales linearly with backend process count | Fixed 10-second cadence and formula documented; production measurement still required |
| Public production WSS/provider feed not proven | No evidence of real deployed end-to-end market data | Remains outside accepted evidence; no deployment performed |
| Billing read unavailable in prior checkpoint | Account-wide zero-cost cannot be proven | No plan changes or resource creation; maintain fail-closed deployment policy |

## Options considered

1. **Keep 10-second shared-state polling** — lowest implementation complexity; bounded at 8,640 reads/process/day; preserves periodic recovery if a notification is missed.
2. **Replace polling with Pub/Sub only** — lower steady-state read volume but loses authoritative recovery after dropped notifications; rejected as sole control mechanism.
3. **Pub/Sub notification plus bounded reconciliation poll** — potentially reduces latency and idle reads, but adds lifecycle and operational complexity; defer until real Redis quota measurements justify it.

Selected current approach: retain bounded polling until production measurements exist. Pub/Sub may later be added as an optimization, never as the sole source of truth.

## Exact acceptance requirements still open

- Exact-head CI for `d8546bf9790cdea09f065bc4d715183bdf9ab72e` reaches terminal success, including backend tests, Gitleaks, dependency audit, and all other workflow jobs.
- Inspect the purpose and evidence of each relevant CI job; aggregate green alone is insufficient.
- Production Firebase owner identity must be verified against the actual configured owner project.
- Production Redis shared state must be tested across independently running backend instances.
- Public WSS origin, TLS, real provider ingress, real market-data records, and reconnect/soak evidence must be established.
- Android owner-control integration and lifecycle behavior must be validated on the eventual APK.
- Redis usage and free-tier quota headroom must be measured before any production activation.
- Account-wide zero-cost remains unverified; no deployment is authorized by this document.

## Status decision

- Source implementation: **implemented on PR #20 candidate branch**.
- ASGI owner-auth responsiveness fix: **implemented; CI pending**.
- Provider lifecycle test synchronization: **implemented; CI pending**.
- Gitleaks configuration repair: **implemented; CI pending**.
- Live production WSS and provider acceptance: **not accepted**.
- Zero-cost account certification: **not verified**.
- Stage 1: **no percentage change**.
- Gate 10: **locked; no validation started**.
- Stages 2–6 and Scanner Pair: **not started**.

This document records a candidate-branch work batch, not a claim that WebSocket Production is 100% complete.
