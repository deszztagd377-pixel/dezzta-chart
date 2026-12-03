# Batch 174 — WebSocket production source audit and zero-cost boundary

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
Parent checkpoint: `fd9b8be21d5ad1b29c9eef03231d3c85cfd5d1ce`
PR #19 remains OPEN / DRAFT / UNMERGED.
No application code, account configuration, deployment, billing setting, provider credential, or payment method was changed in this audit.

## 1. Purpose and scope

This is a source-level audit of the five independent WebSocket workstreams. It deliberately separates:
- repository contract/test evidence;
- external production acceptance;
- unverified third-party SDK behavior;
- account-level billing evidence.

A passing repository workflow is not treated as proof of a public production service.

## 2. Five workstreams — current evidence

| Workstream | Repository evidence | Production acceptance | Status |
|---|---|---|---|
| A. Cloudflare ingress and WSS proxy | `cloudflare/production-ingress/worker.mjs` validates HTTPS origin, exact routes/methods/query allowlists, blocks credentials in query strings, strips non-allowlisted headers, preserves Authorization, and passes through the origin WebSocket handshake. Node tests cover these contracts. Wrangler manifest enables workers.dev and disables observability; it has no vars, secrets, routes, or Durable Object bindings. | No deployed public Worker or real origin handshake has been accepted. A configured origin is required; no deployment performed. | GREEN for isolated contract tests; AMBER for production |
| B. Backend identity, ticketing and stream protocol | Backend entrypoint wires Firebase identity, ticket stores, Redis shared guard, OHLCV pipeline, replay, cursor and acknowledgement components. CI exercises backend tests and isolated Redis TLS/ACL/AOF fixtures. | Owner Firebase identity/entitlement/revocation and public-origin end-to-end checks remain outstanding. | GREEN for repository tests; AMBER for owner environment |
| C. Ingestion, durability and recovery | Ingestion source has bounded queueing, overflow journaling, coverage tracking, persistence, gap reconciliation and bounded retry behavior. CI includes synthetic ACK/outbox/metrics benchmarks; benchmark assertions explicitly label data synthetic. | No production feed session or owner Redis persistence acceptance. Synthetic benchmarks are not market-data proof. | GREEN for isolated tests; AMBER for production |
| D. Provider adapter and real market data | Provider manager has lifecycle states, reconnect backoff and waits for a validated 1-second bar before reporting live. | `backend/app/databento_sources.py` explicitly marks the SDK wrapper UNVERIFIED and says it has never been run against the real SDK. The current tests use a fake SDK client. Production configuration also rejects Databento credentials and live/historical flags under ZERO MONEY. No permanent zero-cost, rights-compatible replacement source has been approved. | AMBER — not production-verified |
| E. Zero-cost, quota, billing and Android | Production configuration requires Firebase project identity and TLS Redis ACL credentials; paid-provider activation is blocked. Second-based timeframes default OFF with an empty allowlist. CI checks Android host preflight and immutable preview publisher logic. | Cloudflare account-wide billing reconciliation is not available through the current connector scope. No physical Android device lifecycle acceptance has been performed. Workers Free screenshot is pending from owner when upload limit permits. | GREEN for source guard tests; AMBER for account/device acceptance |

## 3. Specific findings that change the acceptance decision

### 3.1 Real WebSocket transport is not the same as a real market-data feed

The Worker proxy and backend WebSocket protocol are real implementations, not merely an echo-only design. However, a public production service needs an actual deployed origin and an approved source of data. The isolated echo/workerd tests only establish transport behavior.

### 3.2 The current provider SDK adapter is explicitly unverified

The module header in `backend/app/databento_sources.py` states that its calls have not been executed against the real SDK and that exact signatures/behavior remain unknown until verified. Its test injects a fake `databento.Live` object. This is valid unit-test coverage, but it cannot establish a live provider handshake.

### 3.3 The ZERO MONEY production guard intentionally blocks the existing paid-provider adapter

`backend/app/config.py` rejects production configuration when Databento key material or live/historical activation is present. This is consistent with the project's permanent-zero-cost requirement. It also means the existing Databento adapter cannot be used to claim production live data. Do not bypass this guard or add a trial/temporary plan to obtain a green label.

### 3.4 Cloudflare ingress is not yet a deployed public endpoint

The production ingress Worker source has a strict route and header allowlist. The Wrangler manifest test confirms `workers_dev: true`, `preview_urls: false`, `observability.enabled: false`, and no embedded vars/secrets/DO bindings. This is a deployable configuration contract, not proof of a deployed Worker. No deployment is authorized by this audit.

### 3.5 CI has explicit fail-closed security enforcement

The workflow runs the Trivy scan with HIGH/CRITICAL findings configured to fail the job, then requires a fresh JSON report and rejects missing, malformed, mismatched, or vulnerable reports. Frontend npm audit is initially allowed to finish so other diagnostics can run, but its outcome is enforced by a final required step. Therefore the initial `continue-on-error` does not suppress the final gate.

## 4. CI evidence rechecked

Workflow file: `.github/workflows/ci.yml`.
Run: [47005979498](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47005979498).
Job inspection: `Test and Build`, terminal `completed / success`; all 46 listed steps completed successfully. This run is tied to code SHA `e971800bbc63e8ba8aca6b4df209a1b15d135f05`, not the later docs-only SHA `fd9b8be21d5ad1b29c9eef03231d3c85cfd5d1ce`.

No new application test was run in this documentation-only audit. The existing CI run was inspected, not rerun. The documentation commit is not being represented as code-test evidence.

## 5. Billing and deployment guardrails

- No Cloudflare Worker deployment or production route activation was performed.
- No Vercel deployment was performed.
- No provider account, free trial, paid plan, payment method, or subscription was activated.
- No usage model, spending limit, account billing, DNS, Tunnel, Firebase, Redis, or secret configuration was modified.
- Repository code review cannot certify the owner's live Cloudflare billing account. That requires account-level read access or the owner's supplied billing evidence; it must not be inferred from CI.
- A usage cap or spending alert must not be described as a guaranteed hard invoice ceiling unless the provider's official contract explicitly guarantees it.

## 6. Stage and deadline

- Review date: 3 December 2026.
- Target date: 24 December 2026.
- Time remaining: 21 calendar days.
- Stage 1: remains 30/40 provisional; this audit awards no points.
- Gate 10: 0/10 and locked.
- Stages 2–6: locked until Stage 1 reaches 40/40 and owner authorization is given.
- Final APK: Stage 6 only.
- Indicator development remains deferred.
- Scanner Pair remains deferred; this audit does not implement it.

## 7. Next acceptance sequence

1. Identify a data source that is permanently zero-cost for the intended use and has documented display/redistribution rights. Do not infer this from a free trial or an SDK being open-source.
2. Implement a provider-neutral adapter only after the source's terms, protocol and instrument compatibility are established. Keep the production paid-provider guard intact.
3. Run the real SDK handshake and validate the first normalized bar in an isolated, non-billing-risk environment before any production activation.
4. Validate the deployed Worker route against an approved HTTPS origin only after account Free status, usage limits and billing exposure have been reconciled.
5. Execute Firebase entitlement/revocation, Redis durability/replay and Android network/lifecycle end-to-end acceptance.
6. Only then close the WebSocket checklist, review Gate 10, and request authorization to enter Stage 2.

**Disposition:** repository transport, ingress and security contracts have substantial passing CI evidence. Production WebSocket remains unaccepted because the current provider wrapper is unverified, the production zero-money guard blocks that paid adapter, no approved permanent-zero-cost data source is connected, and public WSS/owner-environment/physical Android acceptance is outstanding. No status has been promoted on the strength of CI alone.
