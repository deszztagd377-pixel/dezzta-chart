# Batch 190 — exact-head multi-lane WSS, billing and zero-cost revalidation

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN / DRAFT / UNMERGED  
Reviewed PR head before this document: `a1aebb40de9e8b03b198921f678c4d67e2ef39e7`  
Target deadline: 24 December 2026 (21 calendar days remained on 3 December).

## Executive result

Five independent work lanes were rechecked using read-only GitHub and Cloudflare operations plus current official Cloudflare documentation. This batch makes no runtime/source change, no Cloudflare write, no billing/payment change, no secret change, no deployment, no PR merge, no gate transition, and no APK release.

- Exact reviewed repository head CI run #3078 / run ID `47057093644`: terminal SUCCESS. The inspected `Test and Build` job completed all 42 substantive steps and all post-job/cleanup steps successfully.
- Cloudflare account inventory currently lists exactly two deployed Workers: `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`. The production ingress Worker is absent.
- Account Observability usage-limit endpoint reports plan `free`, status `normal`, and a daily ingestion limit of 500,000,000 bytes.
- Account Log Explorer dataset list, Logpush jobs list, Observability destinations list, and Observability issues list each return an empty array.
- Runner Relay settings still show Observability and invocation logs enabled, 100% head sampling, query-string redaction disabled, and log persistence disabled. This is a privacy/data-minimization concern; the account's Free Observability plan stops new ingestion at its allowance rather than permitting overage. No setting was changed.
- Workers settings for both existing Workers still report `usage_model: standard`. This remains inconsistent with the owner's previously supplied dashboard screenshots showing Workers Free Active. It is not, by itself, proof of a charge or invoice. Billing Read is still unavailable to the connected Cloudflare session, so the discrepancy remains unresolved.
- Production ingress source is present and its proxy contract is covered by isolated tests, but the production ingress Worker is not deployed and no production origin is configured. Public edge-to-origin WSS has not been observed.
- Stage 1 remains 30/40 provisional; Gate 10 remains 0/10 and locked; Stages 2–6 remain locked. No score increase is claimed.

## Lane A — GitHub exact-head and CI purpose validation

The current PR #19 head was fetched directly from GitHub:

- Head: `a1aebb40de9e8b03b198921f678c4d67e2ef39e7`
- Base: `8ed2ad904e9f09530cb885ab2951e9722acd84e9`
- PR state: OPEN, DRAFT, UNMERGED; mergeable at inspection time.
- Workflow run #3078 / ID `47057093644`: COMPLETED / SUCCESS.
- The `Test and Build` job has 42 substantive steps; every inspected step and cleanup step completed successfully.

Purpose-level CI evidence includes:
- repository history secret scan;
- zero-deployment policy for work branches;
- Cloudflare ingress configuration policy;
- ingress route/headers/redirect/origin contract tests;
- pinned local workerd and synthetic Durable Object tests;
- frontend unit tests/build and client-bundle secret scans;
- backend FastAPI/WebSocket tests;
- Redis TLS CA/hostname fixture;
- bounded synthetic benchmark reports;
- backend container build/smoke test;
- fresh Trivy report generation and HIGH/CRITICAL report enforcement;
- frontend dependency audit.

CI success is limited to the checks actually executed. It does not prove a live public WSS handshake, a real provider market-data feed, a production origin, owner Firebase/Redis acceptance, physical Android lifecycle, account-wide billing status, or production load capacity.

## Lane B — Cloudflare account inventory and Observability cost boundary

Read-only Cloudflare recheck returned:

1. Worker scripts:
   - `dezzta-chart-runner-relay`
   - `dezzta-chart-wss-lifetime-probe`
   - No `dezzta-chart-production-ingress` script is deployed.

2. Runner Relay settings:
   - `usage_model: standard`
   - Observability enabled.
   - Workers Logs enabled.
   - Invocation logs enabled.
   - Head sampling rate: `1.0` (100%).
   - Query-string redaction: disabled.
   - Log persistence: disabled.
   - Traces disabled.
   - Logpush disabled.

3. WSS lifetime probe settings:
   - `usage_model: standard`
   - No Observability configuration object.
   - No bindings listed in the returned settings summary.

4. Account Observability usage limit:
   - plan: `free`
   - status: `normal`
   - daily limit: `500,000,000 bytes`
   - returned `sample_rate: 1`

5. Additional read-only inventories:
   - Log Explorer datasets: empty.
   - Logpush jobs: empty.
   - Observability destinations: empty.
   - Observability issues: empty.

### Interpretation and guardrails

Cloudflare's official Observability pricing documentation states that from 1 December 2026 the Free plan includes 0.5 GB ingestion per day and seven-day retention. Additional ingestion is not available on Free; once the daily allowance is reached, Cloudflare stops ingesting new data until the allowance resets. Paid accounts have separate included allowances and overage rates. Legacy Log Explorer is separately priced at $1/GB ingested.

The empty Log Explorer, Logpush and destination inventories are useful evidence that those separate ingestion/export paths are not configured in the current account inventory. They do not establish that all possible billable products are absent.

Runner Relay's 100% log sampling and disabled query-string redaction should be reviewed for data minimization. Under the observed Free Observability plan, hitting the shared daily ingestion allowance stops new ingestion rather than creating an Observability overage. However, the settings are not changed in this batch because changing a deployed Cloudflare Worker setting requires separate explicit approval. The ingress manifest already disables Observability for the not-yet-deployed production ingress Worker.

Official references:
- https://developers.cloudflare.com/observability/pricing/
- https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/

## Lane C — Billing and Workers plan discrepancy

The following evidence remains available:

- The owner-provided dashboard screenshots reportedly showed Workers Free — Active, no payment method, Billable Usage “No data”, Spend Limits “No activity yet”, and no invoices at screenshot capture time.
- Direct Workers settings reads continue to return `usage_model: standard` for both deployed Workers.
- Account settings previously returned `default_usage_model: standard`.
- The connected ChatGPT Cloudflare session does not have Billing Read; Billing Profile, Billing History and Subscriptions reads through that connection return HTTP 403.
- The owner's separate local API-token test returned HTTP 200 for Billing History and Subscriptions with empty results, but Billing Profile returned HTTP 404 / error 1324. Unpaid Invoice and Bad Debt routes returned HTTP 404 / error 10404.
- The Cloudflare OpenAPI connector's GET usage-model calls returned HTTP 415 because the connector request lacked the required application/json content type. This is a connector-call limitation; the settings endpoint still exposes the usage-model field.

Interpretation:
- The dashboard screenshot is point-in-time evidence, not a permanent guarantee.
- `standard` metadata is not itself a bill, invoice, or proof that a payment was charged. It remains a discrepancy because Cloudflare's current Workers pricing documentation describes Standard usage as a Workers Paid usage model.
- Empty Billing History and Subscriptions responses only mean those endpoints returned no records for that query; they are not a complete account-wide no-charge certificate.
- Error 1324 and 10404 do not prove that an unpaid balance exists or that no unpaid balance exists.
- Account-wide ZERO COST certification remains OPEN. Do not upgrade, add a payment method, alter usage models, or enable paid products as a speculative fix.

Official references:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/billing/manage/billable-usage/
- https://developers.cloudflare.com/api/resources/billing/

## Lane D — WebSocket source, origin and bounded quota design

Reviewed source:
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/production-ingress/wrangler.jsonc`
- `backend/app/config.py`
- `backend/tests/test_config.py`

Source-level ingress controls:
- Only `GET /health`, `POST /v1/auth/websocket-ticket`, and `GET /ws/market-data` are exposed.
- Methods and query parameters are explicitly allowlisted.
- Credential-like query keys, duplicate query keys, oversized URLs and invalid values are rejected.
- Production origin must be a public-looking HTTPS DNS origin with no credentials, path, query, fragment, unsupported port or local/private address.
- Ingress loops are rejected.
- The WebSocket route requires an Upgrade request.
- Only an explicit upstream header allowlist is forwarded; untrusted forwarding headers are stripped.
- Browser Origin and Authorization are preserved for backend validation.
- Upstream redirects are rejected to avoid disclosing the origin Location.
- Missing origin returns a bounded 503; upstream exceptions return a bounded 502.

Manifest facts:
- `workers_dev: true`
- `preview_urls: false`
- `observability.enabled: false`
- No production origin, routes, secrets, or bindings are configured in the manifest.

Second-based timeframe controls:
- Backend default is disabled and the allowlist is empty.
- Both the explicit enable flag and a non-empty supported allowlist are required.
- Supported values are `1s`, `5s`, `15s`, `30s`, and `45s`.
- Tests cover default OFF, explicit allowlisting, unsupported values and inconsistent configuration.
- This is a backend guard. The UI preference alone does not activate a live provider.

Cloudflare's current Workers documentation states:
- Workers Free: 100,000 requests/day and 10 ms CPU per invocation.
- A WebSocket connection counts as its initial Upgrade request; messages over the established connection do not each count as new Worker requests.
- Runtime updates can drain existing WebSocket connections for up to 20 minutes; crashes/resource pressure can interrupt earlier, so reconnect and fresh snapshot recovery are mandatory.

This supports a bounded, one-stream-per-active-series design, not unlimited always-on usage. It does not remove the need for an origin, public E2E, connection lifecycle acceptance, or a real market-data source.

## Lane E — Provider, one-phone and stage readiness

- No permanent, lawful, zero-cost live market-data feed has been accepted for the required instruments and display/redistribution rights.
- Databento credentials and live/historical activation remain rejected by production ZERO MONEY policy.
- The existing lifetime probe is synthetic and is not a live market-data feed.
- No public production origin URL is configured.
- No production ingress Worker is deployed.
- No public Cloudflare-to-origin WebSocket handshake has been observed.
- The single Android phone constraint means physical Termux process lifecycle, TLS, network reachability, persistence and recovery cannot be certified by GitHub CI or Cloudflare API calls.
- No Vercel deployment, external hosting, tunnel, provider connection, paid subscription, or production activation was attempted.

### Stage and scope governance

- Stage 1: 30/40 provisional.
- Open Stage 1 criteria: 8, 20, 25, 30, 31, 34, 35, 36, 38, 39.
- Gate 10: 0/10, locked.
- Stages 2–6: locked pending Stage 1 40/40 and explicit owner authorization.
- Indicators and Scanner Pair: deferred.
- Final APK: Stage 6 only.
- PR #19: OPEN / DRAFT / UNMERGED.

## Next engineering sequence

1. Keep all billing writes, paid activation, production deployment and secret changes disabled.
2. Reconcile the Workers Free dashboard evidence with the two Workers' `standard` usage-model metadata using an authoritative Cloudflare account-level billing/plan record. Do not infer a charge from metadata alone.
3. Review Runner Relay log payload behavior and query-string handling before changing its 100% sampling/redaction settings. No secrets may be placed in URLs or logs.
4. Complete the no-cost origin feasibility decision. A source-only ingress cannot become a public production WSS endpoint without a reachable HTTPS origin.
5. Identify a permanent zero-cost provider with explicit instrument coverage and redistribution rights before enabling live data.
6. Complete physical Android/Termux lifecycle acceptance on the actual phone; CI cannot substitute for this.
7. Close each remaining Stage 1 criterion only against its own acceptance evidence; then review Gate 10. No Stage 2 transition is implied by this batch.

**Final conclusion:** repository CI is green for its tested scope, and the account's Observability Free allowance plus empty Log Explorer/Logpush/destination inventories reduce the identified logging-cost exposure. The account-wide Workers billing discrepancy, production origin, public WSS handshake, real provider feed, and physical Android acceptance remain unresolved. No source runtime, Cloudflare resource, billing, payment, deployment, secret, stage gate, or APK was changed.
