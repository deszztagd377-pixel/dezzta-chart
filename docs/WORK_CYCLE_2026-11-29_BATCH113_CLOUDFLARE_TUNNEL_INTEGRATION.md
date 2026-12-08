# WORK CYCLE 2026-11-29 — BATCH 113
## Cloudflare Tunnel ingress integration and parallel validation

**Date:** 29 November 2026  
**Application branch:** `work/batch95-websocket-ack-protocol`  
**PR:** [#13](https://github.com/deszztagd377-pixel/dezzta-chart/pull/13) — OPEN, unmerged  
**Source/config/test HEAD:** `83d4fab35e86fd2e6bb652a65bd986d92ceb0550`  
**Documentation:** Batch113 report, matrix, and roadmap are committed after the source/config/test HEAD; they do not modify application source.  
**Deadline:** 24 December 2026 — 25 calendar days remain by date difference.  
**Cost policy:** ZERO COST. No production deployment, paid resource, billing change, Cloudflare resource creation, or secret value retrieval.

## 1. Six parallel workstreams completed in the repository

### A. Cloudflare Tunnel ingress runtime — 🟩 configuration committed / 🟨 live origin pending

Added `cloudflare/tunnel/compose.yaml`:
- Runs the existing FastAPI backend and a `cloudflared` sidecar on one private Compose network.
- Backend port 8000 is exposed only to the Compose network; no host port is published.
- Remote-managed Tunnel token is mounted from a local Docker secret file at `/run/secrets/tunnel_token`, not embedded in the command or repository.
- Backend waits for its HTTP health check before the Tunnel connector starts.
- SQLite instrument registry is persisted in a named Docker volume.
- Cloudflared image is pinned to `cloudflare/cloudflared:2026.11.2`.
- Read-only container filesystem, dropped Linux capabilities, no-new-privileges, and bounded tmpfs are configured for cloudflared.

The Cloudflare published application route must target `http://backend:8000` from the Compose network. The backend's existing endpoints are `/health` and `/ws/market-data`.

### B. Stage 1 runtime guardrails — 🟩 configuration enforced

The Compose service explicitly forces:
- `DATABENTO_API_KEY=""`
- `DATABENTO_LIVE_ENABLED=false`
- `DATABENTO_HISTORICAL_ENABLED=false`
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false`

Production settings still require an owner-provided TLS Redis URL with a non-empty ACL username/password and a Firebase project ID. The backend's existing `backend/.env.example` remains the source template. No provider access or paid market-data usage is enabled.

### C. Secret hygiene — 🟩 repository controls added

- Added `cloudflare/tunnel/secrets/` to `.gitignore`.
- Tunnel token must be stored in `cloudflare/tunnel/secrets/tunnel-token`.
- Compose mounts the token through Docker secrets using the documented `--token-file` option.
- CI uses only a synthetic placeholder file and removes it after configuration validation.
- No real Cloudflare token, Firebase credential, Redis password, or provider key was read or committed.

### D. Dependency maintenance — 🟩 weekly update PR policy configured

Added a Docker Dependabot entry for `/cloudflare/tunnel`, weekly on Monday, targeting `phase-2/market-data-foundation`. Updates arrive as PRs and are subject to CI review. The running daemon uses `--no-autoupdate`, preventing an unreviewed in-process replacement during an active session.

### E. CI validation — 🟩 4/4 latest source/config workflows terminal SUCCESS

Latest source/config/test HEAD: `83d4fab35e86fd2e6bb652a65bd986d92ceb0550`.

| Workflow | Run | Terminal result |
|---|---:|---|
| Automated Tests, including new Compose validation | [46220985391](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46220985391) | SUCCESS — all 42 workflow steps completed successfully |
| CodeQL Python + JS/TS | [46220985370](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46220985370) | SUCCESS — both analysis jobs |
| OCI ARM64 Image Readiness | [46220985380](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46220985380) | SUCCESS |
| Full Git History Secret Audit | [46220985385](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46220985385) | SUCCESS |

The new Automated Tests step created temporary non-secret fixture files, ran `docker compose -f cloudflare/tunnel/compose.yaml config --quiet`, and removed the files with a shell trap. The Compose validation, frontend tests/build, synthetic Worker and Durable Object tests, Redis TLS fixture, backend tests, SQLite benchmarks, backend image build/smoke test, image scan, vulnerability report export/upload, and final cleanup all completed successfully. No deployment was performed. All four workflows are terminal; no active workflow remains for this source/config/test HEAD.

### F. Frontend routing and deployment governance — 🟩 wiring documented / 🟨 hostname pending

The frontend already consumes `VITE_MARKET_DATA_API_BASE_URL` from the repository-root `.env`. The Cloudflare runbook now documents setting this to the owner-controlled HTTPS API origin; the frontend derives WSS and uses `/ws/market-data`.

Cloudflare read-only account inventory:
- One existing Worker: `dezzta-chart-runner-relay` (runner relay, not the chart API).
- Zero DNS zones.
- Zero named Cloudflare Tunnels.
- No production market-data Tunnel hostname or origin host was found.
- No Cloudflare resource was created.

Therefore, the integration is prepared in the repository but is **not a live public WSS deployment**. A domain/zone already active in the owner Cloudflare account and an owner-controlled Linux/Docker host are prerequisites. The existing account cannot publish a stable Tunnel hostname until those prerequisites exist.

## 2. Compose validation and operating instructions

Runbook: [cloudflare/tunnel/README.md](../cloudflare/tunnel/README.md)

It documents:
- Cloudflare dashboard setup for a remotely managed Tunnel.
- Published application route to `http://backend:8000`.
- Host preparation and protected token file.
- Production backend environment requirements.
- Frontend `VITE_MARKET_DATA_API_BASE_URL` configuration.
- Compose validation, startup, HTTP health check, WSS path, rollback, and acceptance evidence.
- The distinction between a healthy Tunnel connector and accepted production WebSocket behavior.

Official Cloudflare references:
- [Cloudflare Tunnel overview](https://developers.cloudflare.com/tunnel/)
- [Tunnel setup](https://developers.cloudflare.com/tunnel/get-started/)
- [Tunnel run parameters and token-file](https://developers.cloudflare.com/tunnel/reference/run-parameters/)
- [Tunnel WebSocket support](https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/)
- [Tunnel configuration and outbound firewall](https://developers.cloudflare.com/tunnel/configuration/)

## 3. Acceptance boundary remains unchanged

- Stage 1: 30/40 provisional (75%).
- Gate 10: 0/10 formally validated.
- Stage 2: not authorized.
- Indicator feature implementation remains prohibited during Stage 1.
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false`.
- No APK final release claimed.
- PR #13 remains OPEN, unmerged, and `mergeable=false`; compare state remains `diverged`, with base 16 commits ahead.
- ZERO COST preserved; no Vercel deployment or paid service used.
- The cancelled 10-minute recurring automation remains disabled.

## 4. Production WebSocket evidence still required

1. Owner-controlled domain/zone and active Tunnel connector on a real host.
2. Public `/health` and authenticated `wss://<host>/ws/market-data` checks.
3. Firebase signed-ticket verification, expiry, revocation, and instrument entitlement E2E.
4. Production Redis TLS/ACL and certificate validation; SQLite backup/restore on the host.
5. Browser and Android WebView reconnect, process restart, network handover, replay, lease takeover, and slow-consumer E2E.
6. Production-host throughput, p95/p99 latency, retention, and quota headroom.

A passing Compose model proves configuration syntax only. It does not prove the public Tunnel, origin host, Firebase identity, Redis persistence, or Android device path.

## 5. Decision

The repository now has a concrete, pinned, zero-cost Cloudflare Tunnel ingress stack and weekly image-update PR policy. The next proof must be executed on an owner-controlled host and domain. No account resource or deployment was created because the connected Cloudflare account currently has neither a DNS zone nor a Tunnel, and no backend host is available in the connected environment.
