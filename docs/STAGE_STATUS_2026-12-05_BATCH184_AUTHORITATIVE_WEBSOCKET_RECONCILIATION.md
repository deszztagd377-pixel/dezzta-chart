# Batch 184 — Authoritative WebSocket Server-Control Reconciliation
Date: 5 December 2026
Authoritative project branch: `work/batch134-websocket-evidence-reconciliation`
Prior checkpoint: Batch 163, 2 December 2026
Target: 24 December 2026 (19 calendar days after 5 December; date difference)

## Why this reconciliation exists

A later source review was performed on `work/batch182-websocket-server-master-switch`. That branch contains a WebSocket Server ON/OFF implementation, but the authoritative Stage 1 branch recorded by `PROJECT_STATUS.md` is `work/batch134-websocket-evidence-reconciliation`. The Batch 182 branch is not the authoritative project branch and its implementation must not be reported as integrated into Stage 1 until its changes are reconciled through the project's PR governance and exact-head CI.

## Exact authoritative-branch findings

Inspected on `work/batch134-websocket-evidence-reconciliation`:
- `backend/app/main.py` — no `websocket_server_control` store, no `/v1/owner/websocket/server` endpoints, and no `WEBSOCKET_SERVER_CONTROL_POLL_SECONDS` control loop are present.
- `backend/app/shared_guard.py` — Redis shared guards and WebSocket connection leases exist, but the server master-switch hash/script and state API from Batch 182 are not present on this branch.
- `backend/app/provider_demand.py` — the coordinator explicitly documents offline-only use; `main.py` instantiates `InMemoryOfflineProviderAdapter`. It is not a live ProviderManager adapter.
- `backend/app/config.py` — second-timeframe policy is separate, defaults fail-closed, and requires explicit allowlisting.
- `PROJECT_STATUS.md` — authoritative Batch 163 checkpoint: active branch Batch 134, source HEAD `308851ef04d186818e6ecc9f6f51e0d737f8958c`, Stage 1 30/40 provisional, Gate 10 0/10 locked, Stage 2–6 gated. The same checkpoint says Cloudflare usage model is `standard` for the account and both deployed Workers, Billing Read is unavailable, and account-wide ZERO COST is not verified.

## Status correction

| Work item | Authoritative Batch 134 branch | Status |
|---|---|---|
| Existing WebSocket admission/authentication/connection leases | Present in source | GREEN — source inspected; runtime proof is separate |
| Second-timeframe backend guard | Present; default OFF and allowlist empty | GREEN — source/CI evidence recorded in Batch 163 |
| Independent WebSocket Server ON/OFF | Not integrated on authoritative branch | YELLOW — implementation exists only on a non-authoritative feature branch |
| Redis persistence for server master switch | Not integrated on authoritative branch | YELLOW |
| Cross-instance OFF propagation and socket closure | Not integrated on authoritative branch | YELLOW |
| ProviderManager lifecycle controlled by server switch | Not integrated on authoritative branch | YELLOW |
| Live provider demand ref-counting | Offline-only coordinator; no live adapter | YELLOW |
| Public production WSS + real provider feed | Not accepted in Batch 163 | YELLOW |
| Owner Firebase/Redis E2E and Android lifecycle | Owner-side proof outstanding | YELLOW |
| Zero-cost account-wide certification | Standard usage-model conflict and Billing Read 403 | YELLOW — treat as potentially billable; do not deploy or mutate plans |

## Required integration sequence

1. Reconcile the Batch 182 server-control change against the authoritative Batch 134 source without overwriting the second-timeframe guard or the existing WebSocket ticket/lease security paths.
2. Keep server master switch and second-timeframe allowlist as separate controls with independent state, tests and defaults. Production defaults must remain fail-closed.
3. Integrate Redis server-control state, owner-only Firebase endpoints, new-connection/ticket denial while OFF, local socket closure and cross-instance reconciliation.
4. Prove provider shutdown/restart under concurrent ON/OFF commands. A failed or unconfirmed stop must never be reported as stopped.
5. Keep `ProviderDemandCoordinator` labelled offline-only until a real provider adapter is deliberately implemented and verified. Do not use synthetic fixtures as live market data.
6. Run targeted backend tests, Redis integration tests, full exact-head CI and inspect each job's purpose/results. Do not infer live WSS or Android acceptance from CI.
7. Verify the public origin, TLS, Origin allowlist, Firebase ticket exchange, bidirectional frames, heartbeat, reconnect and Android lifecycle only when a real owner-controlled endpoint/runtime exists.
8. Preserve zero-cost restrictions: no Workers Paid, no paid service, no Vercel deployment, no new Cloudflare resource, no billing mutation. The Batch 163 `standard` usage-model conflict blocks a claim of account-wide $0; do not deploy until cost state is independently resolved.

## Red-team acceptance conditions

- Concurrent ON/OFF requests: revision must increase monotonically; final state must be authoritative and observable by all instances.
- Redis outage: new tickets and sockets must fail closed; existing sockets must be closed when shared state becomes unavailable.
- OFF propagation: test with two independent app processes and measure remote socket closure against the documented polling bound.
- Provider stop: inject delayed and unconfirmed stop outcomes; verify no duplicate provider starts and no false stopped state.
- Second intervals: verify 1s/5s/15s/30s/45s remain denied unless both the explicit enable flag and allowlist permit the exact interval.
- Malformed owner payloads, invalid Firebase token, non-owner identity, absent Origin, disallowed Origin, expired/replayed ticket and Redis state corruption must be covered.
- Cost: no test may create billable cloud resources or call a paid provider.

## Gate and stage governance

- Stage 1 remains 30/40 provisional based on Batch 163; this document awards no acceptance points.
- Gate 10 remains 0/10 and locked.
- Stages 2–6 remain gated. No indicator development, Scanner Pair implementation, or final APK release is authorized by this reconciliation.
- No percentage is assigned to WebSocket Production until all mandatory acceptance conditions above have evidence.

## CI and execution evidence

This is a source/documentation reconciliation only. No CI run, deployment, public WSS handshake, provider connection, Android installation, billing API read, or Cloudflare account mutation was performed in this batch. The next source-changing commit must be tested on its exact SHA before its status can be promoted.
