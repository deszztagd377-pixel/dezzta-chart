# Batch 195 — WebSocket CI Closure and Cloudflare Production-Origin Inventory

Date: 2026-12-05
Project target: 2026-12-24
Scope: Stage 1 WebSocket Production readiness only. No indicator implementation, no deployment, no billing mutation.

## 1. Exact CI evidence

- Workflow: DEZZTA CHART - Automated Tests
- Run ID: 47539513143
- Run URL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47539513143
- Tested source SHA: `dece38fb8686780bd65c00027cb04e634310854a`
- Result: `completed / success`
- Job: `Test and Build` — `completed / success`

All reported job steps completed successfully, including:
- Gitleaks scan of reachable Git refs and commit history
- Cloudflare ingress contract, isolated synthetic Worker, pinned local workerd and Tunnel Compose validation
- Durable Object hibernation/alarms/per-series isolation tests
- Frontend unit tests and build, plus bundle credential scans
- Android host preflight and immutable preview publisher tests
- FastAPI WebSocket POC
- Redis TLS CA/hostname enforcement fixture
- Backend test suite
- Synthetic SQLite outbox and metrics collector benchmarks
- Backend dependency audit, container image build, Redis-guard/persistent-volume smoke test
- Container image scan and secret/dependency enforcement

Artifacts produced by this run:
- `container-vulnerability-reports` (18,308 bytes; SHA-256 `0d397ac09a1ea9308756bed2eec0366d9b31dbe21db48538f539dc8ceb6a6491`)
- `synthetic-websocket-ack-benchmark`
- `synthetic-outbox-benchmark`
- `synthetic-metrics-collector-benchmark`
- `redacted-secret-scan-metadata`

Interpretation boundary: CI success proves the tested source and isolated test fixtures passed. It does not prove a public WSS hostname, a live Cloudflare Tunnel, a publicly reachable origin, a real external provider session, or production Android connectivity. Synthetic benchmark artifacts are not production performance measurements.

## 2. Server Master lifecycle race coverage

Commit `dece38fb8686780bd65c00027cb04e634310854a` adds:
`test_server_master_off_during_provider_start_is_applied_after_start_settles`

The test blocks provider startup, submits OFF while ON startup is still pending, releases startup, then asserts exactly one start, exactly one stop, and a disconnected final provider state. The exact commit received the successful CI run above.

Previously existing lifecycle tests in the same test module cover:
- Startup OFF does not briefly start the provider
- OFF retries an unconfirmed stop
- Remote OFF drains local client sockets before slow provider stop
- Process shutdown stops an active provider
- Shared control-store outage fails closed
- Local owner writes wake the provider lifecycle without waiting for the polling interval

The 10-second watchdog remains a cross-process reconciliation fallback. Its upper-bound nominal read load is 8,640 state reads/day/backend process; with N processes, 8,640 × N reads/day. This is not a measured production rate.

## 3. Read-only Cloudflare account inventory

Read-only Cloudflare API inspection was performed on 2026-12-05. No resource was created, edited, deleted, deployed, or upgraded.

Account inventory:
- Cloudflare account count visible to the connector: 1
- Zones: 0
- Cloudflare Tunnels (`cfd_tunnel`, excluding deleted): 0
- Worker scripts: 2
  - `dezzta-chart-runner-relay` — usage_model `standard`
  - `dezzta-chart-wss-lifetime-probe` — usage_model `standard`

Security observation:
- `dezzta-chart-runner-relay` currently reports `observability.redact_query_string = false`.
- This may expose query-string metadata in logs. The Worker currently has an allowlisted query parameter for a series identifier; the ingress code rejects credential-like query keys, but that does not make query-string logging desirable.
- No live Worker configuration was modified. A blind script-settings update could overwrite unrelated Worker settings. Remediation must first read the complete current script settings and deployment configuration, then make a minimal reviewed change and verify the resulting configuration.

Important interpretation:
- `usage_model: standard` is not proof of Workers Paid, nor proof of Workers Free. The API enum includes `standard`, `bundled`, and `unbound`; plan and account billing state are separate questions.
- Billing inspection was intentionally not performed, per project instruction.
- The inventory does not establish a free production origin.

## 4. Production readiness blockers

The current account inventory confirms there is no Cloudflare Tunnel and no Cloudflare Zone. Therefore there is no demonstrated public origin path for the existing Worker ingress proxy.

The production-ingress Worker source and local workerd tests exist, but source code is not a deployed endpoint. The current proxy requires a valid public HTTPS `PRODUCTION_ORIGIN_URL`; without a reachable origin, the Worker correctly fails closed.

A real production WSS acceptance test still requires all of:
1. An authorized, zero-cost, continuously reachable origin host.
2. A Cloudflare Tunnel or another explicitly approved secure origin path.
3. A configured production ingress Worker and hostname.
4. Public DNS/TLS resolution and externally reachable WSS handshake.
5. Authenticated ticket issuance and successful ticket consumption.
6. Real provider connection and valid provider payloads.
7. Reconnect, upstream close, origin outage, Redis outage, and shutdown/recovery tests.

No claim of production WSS completion is made.

## 5. Zero-cost and no-deployment guardrails

This batch did not:
- Enable Workers Paid or any paid Cloudflare product.
- Create a Tunnel, Zone, Worker route, or Durable Object namespace.
- Deploy to Cloudflare or Vercel.
- Activate Databento or any other paid market-data service.
- Inspect or change billing.
- Build or release the final APK.

Any future architecture must be rejected if its permanent operating path depends on a trial that converts to paid, an auto-upgrade, a paid quota overage, or a required paid provider. A free tier is not described as permanently free unless the provider's current official terms support that claim.

## 6. Next execution sequence

1. Review the full current configuration of `dezzta-chart-runner-relay`; prepare a minimal query-redaction hardening change only if it can be applied without overwriting unrelated settings.
2. Resolve the origin-hosting architecture under the strict no-budget/phone-only constraint. Do not create resources while the zero-cost and continuity conditions are unproven.
3. Audit provider start/stop timeout semantics, ownership, cross-process switch propagation, and Redis failure recovery.
4. Establish an actual public origin and WSS path only after the hosting option passes the cost and operational gates.
5. Execute external WSS and real-provider E2E acceptance tests.
6. Only after all WebSocket Production criteria are met, run Gate 10 validation. Stage 2 remains locked until Stage 1 is 100% and Gate 10 passes.

## 7. Status

- CI run 47539513143: GREEN — all jobs and steps completed successfully on the exact tested SHA.
- Server Master startup/OFF race test: GREEN — included in that exact successful CI run.
- Local Cloudflare Worker protocol proof: GREEN — synthetic/local test scope only.
- Cloudflare production origin/Tunnel: YELLOW — inventory shows no Zone and no Tunnel.
- Public WSS production: YELLOW — not demonstrated.
- Real external market-data provider: YELLOW — not connected or approved.
- Zero-cost production hosting continuity: YELLOW — no qualifying origin has been established.
- Gate 10: LOCKED.
- Stage 2–6: NOT AUTHORIZED.
- Scanner Pair: HELD until WSS is 100%, as instructed.
- Final APK: RESERVED FOR STAGE 6.

This document records verified evidence and explicit gaps; it does not convert an unavailable production dependency into a green status.


## 8. Additional read-only Worker settings verification

A second read-only inspection of both existing Worker script settings and subdomain settings found:
- `dezzta-chart-runner-relay`: `observability.enabled=true`, `head_sampling_rate=1`, `redact_query_string=false`; subdomain enabled; preview URLs disabled.
- `dezzta-chart-wss-lifetime-probe`: observability settings absent/null; subdomain enabled; preview URLs disabled.
- Recent deployment metadata exists for both scripts, but deployment metadata does not establish a configured production route or a live WSS service.
- No configuration mutation was performed.

Risk interpretation:
- Subdomain enabled means the scripts have a workers.dev subdomain setting enabled; it does not prove that the scripts expose the required production WSS routes or have a working origin.
- Query-string redaction remains a concrete hardening item for the runner relay. Since the current script settings are not the entire deployment configuration, changing them through a partial settings API without preserving all other configuration would be unsafe. The next change must be narrow and read-back verified.


## 9. Query-string observability hardening — read-back verified

A narrowly scoped Cloudflare Worker script-settings update was applied to the existing `dezzta-chart-runner-relay` Worker. This changed configuration only; it did not upload code, create a Worker, change a route, or deploy a new Worker version.

- Before: `observability.redact_query_string=false`.
- After: `observability.redact_query_string=true`.
- Read-back verification: successful GET of the Worker settings returned `redact_query_string=true`.
- Preserved and read-back verified: observability enabled; head sampling rate 1; logs enabled with sampling rate 1, persistence false, invocation logs true; traces disabled with persistence true and sampling rate 1; logpush false; empty tags and tail-consumer lists; compatibility date unchanged; existing secret bindings remained present (names/types only were inspected).
- No secret values were read or returned.
- No billing endpoint was called. No paid plan was enabled. No deployment or Vercel action was performed.

Purpose: prevent request query strings from being included in Worker observability logs/traces. This reduces accidental metadata exposure; it does not replace the ingress query allowlist, credential rejection, or application-level secret redaction.

Official API reference: https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/settings/methods/edit/ — PATCH Worker Script Settings; `redact_query_string` controls removal of query strings from request URLs in logs and traces.

Status: GREEN for the configuration change and read-back verification. Public WSS/origin/provider acceptance remains unproven and unchanged.
