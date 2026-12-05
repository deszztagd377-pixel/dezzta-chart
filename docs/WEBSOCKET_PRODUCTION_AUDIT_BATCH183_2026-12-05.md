# WebSocket Production Audit — Batch 183 (2026-12-05)

## Scope and evidence boundary

Audited branch: `work/batch182-websocket-server-master-switch`.
Repository: `deszztagd377-pixel/dezzta-chart`.

This is a source-level audit. No deployment, provider connection, live WSS handshake, Android installation, CI run, or billing-account API inspection was performed in this batch. Therefore this document does not certify production readiness.

## Source findings

| Area | Evidence | Assessment |
|---|---|---|
| Server master switch | `backend/app/websocket_server_control.py`, `backend/app/shared_guard.py`, `backend/app/main.py` | Implemented at source level |
| Production shared control | Production app creation requires shared control methods; Redis state uses atomic revision increment and fail-closed reads | Implemented; runtime Redis proof pending |
| Owner authorization | `/v1/owner/websocket/server` verifies Firebase principal and compares subject with configured owner UID | Implemented; deployed identity configuration pending |
| New connection gate | `/ws/market-data` reads shared server state before accepting | Implemented |
| Ticket issuance gate | `/v1/auth/websocket-ticket` checks shared server state and Origin | Implemented |
| Local socket shutdown | Owner OFF endpoint closes sockets registered in the current process | Implemented |
| Cross-instance socket shutdown | Control loop polls shared state every 10 seconds and closes local sockets when OFF | Implemented with bounded propagation delay; multi-instance runtime proof pending |
| Provider lifecycle | Source-role lifecycle starts/stops ProviderManager under an asyncio lock based on shared switch | Implemented at source level; production provider start/stop proof pending |
| Demand lease coordinator | `backend/app/provider_demand.py` explicitly uses an offline adapter in `main.py`; it is not wired to a live provider | Not production-integrated; do not count as live upstream ref-counting |
| Second timeframe control | Separate server-side timeframe allowlist is checked during ticket issuance | Separate from server master switch; live quota proof pending |
| WSS origin and handshake | Source validates configured Origin and ticket authentication; no deployed endpoint handshake evidence supplied | Runtime acceptance pending |

## Critical distinctions

1. **WebSocket Server ON/OFF** controls gateway admission, existing socket shutdown, and source-provider lifecycle.
2. **Second-timeframe ON/OFF** controls whether second-based series may be issued. It must remain independently configurable and default-deny in production.
3. The process-local offline demand coordinator is test infrastructure only. It is not proof of a live upstream subscription manager.
4. A successful unit test or CI job cannot prove a public WSS origin, valid TLS certificate, production credentials, live provider feed, or Android lifecycle behavior.

## Remaining acceptance work

| ID | Required proof | Definition of done |
|---|---|---|
| WS-P01 | Redis integration across two independent clients/processes | OFF/ON state and monotonic revision are observed consistently; test namespace is isolated and cleaned |
| WS-P02 | Multi-instance OFF propagation | A socket connected to instance B closes after instance A sets OFF; measured latency is within the documented 10-second poll bound plus scheduling tolerance |
| WS-P03 | Provider shutdown | OFF stops the source provider; status confirms stopped; an unconfirmed stop never reports success |
| WS-P04 | Provider restart | ON starts exactly one source session after a confirmed stop; concurrent ON requests do not create duplicate sessions |
| WS-P05 | Provider demand integration | Live provider adapter is connected to acquire/release lifecycle, or this mechanism is explicitly removed from the production readiness claim |
| WS-P06 | WSS production origin | TLS, allowed Origin, ticket auth, handshake, bidirectional frame exchange, heartbeat, disconnect and reconnect are verified against the intended deployed endpoint |
| WS-P07 | Quota isolation | Second timeframes remain denied by default; server OFF prevents new tickets and closes existing sockets; no high-frequency polling is introduced |
| WS-P08 | Android lifecycle | Background, foreground, network change, process recreation and explicit user stop are exercised on the target APK |
| WS-P09 | Billing guard | All enabled Cloudflare products, Redis provider, hosting, CI and build services have documented free-tier limits and no paid upgrade/auto-renew path enabled |
| WS-P10 | Exact-head CI and source tests | All required jobs run against the exact candidate commit; job purpose and artifacts are inspected, not inferred from a green summary |

## Red-team risks and controls

| Risk | Early signal | Required control |
|---|---|---|
| Redis unavailable while OFF state cannot be read | Control-store read exception | Fail closed for new sockets/tickets and close existing sockets on the next control-loop pass |
| Cross-instance OFF delay | Remote socket remains open temporarily | Keep the 10-second bound explicit; verify it with a two-process integration test |
| Provider stop unconfirmed | Provider status reports `source_stop_unconfirmed` | Do not claim OFF/production completion; retain degraded state and retry stop before restart |
| Duplicate upstream starts | More than one provider session for one source role | Lifecycle lock plus provider-level idempotency and exact session-count test |
| Second-timeframe quota burn | Unexpected second-series ticket or provider subscription | Default-deny server allowlist; independent switch; verify no subscription is started when disabled |

## Cost boundary

No paid plan, deployment, billing mutation, or external provider activation is authorized by this audit. Free-tier labels and absence of a payment method are not sufficient evidence that every connected service is permanently free. Production cost certification requires a product-by-product inventory and current account usage/billing evidence.

## Status decision

- Server master switch source implementation: **GREEN — source inspected**.
- Redis shared-state behavior: **YELLOW — source and unit-test coverage exist; real multi-process Redis acceptance remains**.
- Cross-instance shutdown: **YELLOW — 10-second polling implementation exists; runtime proof remains**.
- Live provider-demand integration: **YELLOW — offline-only coordinator exists; production integration is absent**.
- Production WSS origin and Android acceptance: **YELLOW — evidence not supplied**.
- WebSocket Production overall: **NOT COMPLETE**.
- Gate 10: **NOT STARTED / NOT VALIDATED**.

No percentage is assigned: a weighted percentage would conceal mandatory acceptance gates that have not yet passed.
