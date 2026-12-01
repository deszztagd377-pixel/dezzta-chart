# Batch 130 — WebSocket production-readiness cross-audit (1 December 2026)

## Scope and safety
Read-only audit of the current working branch `work/batch95-websocket-ack-protocol`, its Stage 1 matrix, FastAPI/WebSocket source, frontend stream supervisor/client, provider configuration, Cloudflare Tunnel Compose/runbook, and the connected Cloudflare account inventory. No application source, secrets, runtime flags, deployment, Cloudflare resources, PR merge, rebase, force-push, or `main` changes were made in this audit.

## Five independent workstreams

### 1. Ticket, series identity, and Origin security — SOURCE VERIFIED
- Ticket issuance canonicalizes the requested OHLCV series and canonical instrument, checks instrument access, and stores a SHA-256 series digest.
- The same Origin and series digest are checked during ticket consumption; subscription recomputes the series digest and rejects a mismatch.
- Renewal issues a new ticket against the original series identity and rechecks instrument access.
- Regression test: `test_websocket_ticket_is_bound_to_exact_second_timeframe_series`; a ticket issued for `1s` cannot subscribe to `5s` and is closed with policy code 4403.
- The ticket endpoint rejects Origins outside the configured allowlist. In-memory and Redis-backed ticket stores bind the exact Origin; cross-Origin replay and renewal cases are covered in tests.

### 2. Second-timeframe contracts — SOURCE VERIFIED
- Frontend OHLCV types and backend `FIXED_INTERVAL_SECONDS` include `1s`, `5s`, `15s`, `30s`, and `45s`.
- The direct ticket-binding regression exercises `1s` versus `5s`.
- This proves source-level interval and series-isolation support. It does not prove that a real upstream provider currently supplies every interval.

### 3. Client lifecycle and durable stream handling — SOURCE PRESENT; DEVICE E2E PENDING
- The WebSocket client and stream supervisor include ticket renewal, heartbeat handling, sequence/digest validation, replay cursor handling, resnapshot recovery, reconnect backoff, close classification, and cleanup.
- The supervisor waits for the authoritative close event before opening a replacement socket to avoid overlapping connections.
- Browser and Android WebView tests for background/foreground transitions, process death, network handover, and reconnect takeover have not been completed on an owner device. Repository tests are not device acceptance.

### 4. Cloudflare ingress and transport — REPOSITORY TOPOLOGY VERIFIED; PUBLIC ROUTE NOT ESTABLISHED
- `cloudflare/tunnel/compose.yaml` defines a FastAPI backend plus outbound-only `cloudflared` sidecar, health-gated startup, no published backend host port, token-file secret mount, persistent backend volume, and safe provider/ACK defaults.
- The runbook requires an owner-controlled host, owned Cloudflare zone, named Tunnel, route hostname, tunnel token, production Firebase credentials, and Redis TLS/ACL endpoint.
- The connected Cloudflare account's last read-only inventory showed zero DNS zones and zero named Tunnels. No public API hostname or public WSS endpoint is established.
- Existing Worker/DO proof is synthetic-only. It is not the production backend and does not carry real market-data messages.

### 5. Production market-data provider policy — EXPLICIT ZERO-COST LIMIT
- `backend/app/config.py` explicitly rejects Databento credentials and live/historical provider flags when `APP_ENV=production`, with the stated ZERO MONEY policy.
- The Tunnel Compose file also forces Databento key empty and provider flags false.
- Therefore this branch does not currently have a production-enabled real market-data provider path. The WebSocket transport code and provider-neutral ingestion pipeline exist, but a production real-feed acceptance cannot be claimed until a zero-cost, legally usable provider/source and its supported instruments/timeframes are selected and integrated in the authorized market-data stage.
- No synthetic candles or fabricated market-data feed should be used to fill this gap.

## CI interpretation
Previously recorded exact-head CI successes validate the specific commits and jobs listed in their respective batch records. This audit did not run a new application-code test suite and does not claim a new CI pass. The latest documentation-only reconciliation is not application-code validation. A workflow run is counted only after its own steps and terminal result are inspected, not merely because a commit has a green badge.

## Current project gates
- Stage 1: 30/40 provisional (75%); unchanged by this audit.
- WebSocket source-level security and protocol wiring: implemented and covered by repository tests as described above.
- WebSocket production acceptance: not 100%; public WSS, real provider feed, owner Firebase/Redis/SQLite configuration and recovery, and device lifecycle evidence remain outstanding.
- Gate 10: 0/10 formally validated; closed.
- Stage 2: not authorized. No indicator or Scanner Pair implementation is included.
- Stage 6: production feed activation, APK packaging, signing, and final device acceptance remain gated until their stage.
- PR #13 remains open and unmerged. No branch integration operation was performed.
- ZERO COST maintained: no paid provider, domain, Vercel deployment, production deployment, or Cloudflare resource creation.
- 23 calendar days remain from 1 December to 24 December 2026.

## Decision
Do not call WebSocket production-ready or 100% based on repository CI or a synthetic Cloudflare probe. The source-level protocol work is substantially present; the remaining production boundary is real provider selection/integration, public Cloudflare ingress to an owner-controlled backend, owner-side secrets and persistence, and device-level acceptance. Keep durable ACK and real provider activation disabled until their authorized release gate.
