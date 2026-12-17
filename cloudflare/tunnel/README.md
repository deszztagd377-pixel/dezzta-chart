# Cloudflare Tunnel ingress for DEZZTA CHART

> **Owner constraint update — 30 November 2026:** this named-Tunnel runbook requires an active Cloudflare DNS zone, a named Tunnel and an owner-controlled Linux/Docker host. The owner currently has no domain and no connected backend host, so **do not execute this runbook yet**. Do not purchase a domain. See [the no-domain zero-cost hosting ADR](../../docs/ADR_2026-11-30_ZERO_COST_NO_DOMAIN_WEBSOCKET_HOSTING.md) for the preferred `workers.dev` feasibility path. Cloudflare Quick Tunnels are temporary development endpoints only; they are not a production substitute. The runbook below remains valid only if those prerequisites later become available.

This deployment path publishes the existing FastAPI HTTP and WebSocket routes through a remotely managed Cloudflare Tunnel. It does **not** move provider ingestion, Redis, or durable SQLite receipts into Workers or Durable Objects.

## Topology

```text
Browser / Android WebView
  HTTPS + WSS
      |
Cloudflare edge + named Tunnel
      |
cloudflared sidecar (outbound-only connector)
      |
Docker network: http://backend:8000
      |
FastAPI
  /health
  /ws/market-data
      |
Redis TLS/ACL + persistent SQLite volume
```

The backend container publishes no host port. The only public ingress is the hostname configured on the Cloudflare Tunnel. The tunnel token is mounted as a Docker secret from a local file; it is never committed or placed in the Compose command line.

## Prerequisites

1. An owner-controlled Linux host or VM that can run Docker Engine and the Compose plugin. This repository does not supply compute.
2. A Cloudflare account with a domain/zone already active in that account. The connected account inventory reviewed on 29 November 2026 had no DNS zones and no named Tunnels, so these resources must be supplied by the domain/account owner.
3. Outbound network access from the host to Cloudflare Tunnel on TCP/UDP port 7844. No inbound origin port is required.
4. A production backend environment file at `backend/.env`, based on `backend/.env.example`.
5. A remotely managed Tunnel token stored locally at `cloudflare/tunnel/secrets/tunnel-token`.
6. A production Redis endpoint using `rediss://`, a non-empty ACL username/password, and a durable persistence policy. The backend intentionally requires Redis in production.

## Owner-controlled Cloudflare setup

1. In Cloudflare Dashboard, open **Networking → Tunnels** and create a remotely managed tunnel named `dezzta-chart-api`.
2. Add a **Published application** route for a hostname such as `api.<your-owned-domain>`.
3. Set its service URL to **`http://backend:8000`**. This is the backend service name on the Compose network; do not use `localhost:8000` from the cloudflared sidecar.
4. Save the tunnel token directly into the host file described below. Do not paste it into GitHub, source code, a chat, or shell history.
5. Keep the Cloudflare origin certificate verification defaults enabled if you later change the service URL to HTTPS. The current internal Docker hop is HTTP on a private bridge network; external browser traffic remains HTTPS/WSS at Cloudflare.

Cloudflare Tunnel supports WebSockets. The backend route is `/ws/market-data`; the public client URL will be `wss://api.<your-owned-domain>/ws/market-data`.

## Origin Worker to FastAPI target

The production request path is:

```text
production-ingress Worker
  -- Service Binding PRODUCTION_ORIGIN -->
origin Worker
  -- fixed HTTPS backend target -->
named Cloudflare Tunnel hostname
  --> cloudflared sidecar
  --> FastAPI container
```

The ingress-to-origin Service Binding is declared in
`cloudflare/production-ingress/wrangler.jsonc`; its target service name must
match `cloudflare/origin/wrangler.jsonc`. The origin Worker does not infer a
backend hostname. Once the named Tunnel hostname is active, configure the
origin Worker's `FASTAPI_BACKEND_URL` setting using Wrangler's protected
secret prompt:

```sh
npx wrangler secret put FASTAPI_BACKEND_URL --config cloudflare/origin/wrangler.jsonc
```

Enter only the fixed origin, for example
`https://api.<your-owned-domain>` (no path, query, credentials, or custom
port). Do not put a Firebase token, Tunnel token, or Redis credential in this
setting. The origin Worker accepts only an HTTPS DNS hostname and rejects
local/private targets, redirects, and client-controlled upstream hosts. If
this setting is absent or invalid, the origin deliberately returns 503.

After the secret is configured and the Tunnel health check succeeds, an
authorized deployment operator may deploy the origin and then ingress:

```sh
npx wrangler deploy --config cloudflare/origin/wrangler.jsonc
npx wrangler deploy --config cloudflare/production-ingress/wrangler.jsonc
```

These commands are a runbook only; CI does not deploy either Worker. A
successful deployment is not production acceptance: verify the real
`/health`, `/ready`, authenticated ticket exchange, and two-way WSS session
through the public ingress. `/ready` remains 503 until the backend's live
publisher or gateway runtime is configured and healthy.

## Host preparation

From the repository root:

```sh
cp backend/.env.example backend/.env
mkdir -p cloudflare/tunnel/secrets
chmod 700 cloudflare/tunnel/secrets
```

Edit `backend/.env` on the host. At minimum, production requires:

- `FIREBASE_PROJECT_ID`: the exact Firebase project ID used by the app.
- `REDIS_URL`: `rediss://<acl-user>:<password>@<redis-host>:<port>/<db>`. Do not use plaintext `redis://` in production.
- `CORS_ALLOWED_ORIGINS`: exact HTTPS frontend origin(s), comma-separated, without paths or trailing slashes.
- `MARKET_DATA_WS_TOKEN`: preserve the configured secret-handling policy; do not commit a real value.

Firebase Admin also needs owner-managed Application Default Credentials on the host, or a protected service-account credential file mounted into the backend container. Do not commit service-account JSON.

Create the tunnel token file using a protected editor or secret manager. Then enforce restrictive permissions:

```sh
chmod 600 cloudflare/tunnel/secrets/tunnel-token
```

Do not put the token in a command argument. The Compose service uses Cloudflared's supported `--token-file` option.

## Configuration and launch

Validate the Compose model before starting containers:

```sh
docker compose -f cloudflare/tunnel/compose.yaml config --quiet
```

Build and start the backend and tunnel connector:

```sh
docker compose -f cloudflare/tunnel/compose.yaml up -d --build
```

Inspect service state without printing secret values:

```sh
docker compose -f cloudflare/tunnel/compose.yaml ps
docker compose -f cloudflare/tunnel/compose.yaml logs --tail=100 backend cloudflared
```

Verify the public health endpoint:

```sh
curl --fail --silent --show-error https://api.<your-owned-domain>/health
```

Expected response body:

```json
{"status":"ok","service":"dezzta-chart-backend"}
```

A successful health response proves HTTP ingress only. WebSocket acceptance must be tested from the real app using its normal Firebase-authenticated, short-lived WebSocket ticket and an entitled chart series. Do not test with a fabricated ticket or by disabling authorization.

## Frontend endpoint configuration

The frontend already reads `VITE_MARKET_DATA_API_BASE_URL` from the repository-root `.env` file. Set it to the public HTTPS API origin, for example:

```dotenv
VITE_MARKET_DATA_API_BASE_URL=https://api.<your-owned-domain>
```

Set backend `CORS_ALLOWED_ORIGINS` to the exact HTTPS origin serving the frontend. The WebSocket client derives `wss://` from this HTTPS base URL and connects to `/ws/market-data`; do not hardcode a separate WebSocket hostname in source code.

Vite embeds this value at build time. Rebuild the frontend after changing it. The Android wrapper must package that same configured frontend build. This repository does not currently have a verified public API hostname, so keep the example placeholder until the owner-controlled Cloudflare zone and Tunnel route are active.

## Stage 1 safety defaults

The Compose file deliberately forces:

- `DATABENTO_API_KEY=""`
- `DATABENTO_LIVE_ENABLED=false`
- `DATABENTO_HISTORICAL_ENABLED=false`
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false`

This prevents accidental paid provider usage and prevents enabling durable ACK before the owner-host Redis/SQLite and end-to-end acceptance evidence exists. Do not override these values during Stage 1 without the explicit acceptance procedure.

The named Docker volume `backend-data` persists the instrument registry and SQLite-backed state across container recreation. It is not a backup. Before production acceptance, configure encrypted off-host backups and perform a restore drill.

## Rollback

To stop only this stack:

```sh
docker compose -f cloudflare/tunnel/compose.yaml down
```

This leaves the named data volume intact. Do not add `--volumes` unless a separately reviewed data-retention procedure explicitly authorizes deleting the database volume. To revert the application container, rebuild from the previously accepted source commit; keep the tunnel hostname and token unchanged.

## Updates

The Cloudflared image is pinned to a version tag. Dependabot checks the Docker image weekly and opens an update PR; CI validates the Compose model before the version is accepted. The running service uses `--no-autoupdate` so a daemon does not replace itself mid-session without a reviewed image update. This is controlled automatic update management, not blind production auto-deployment.

## Acceptance evidence still required

- Cloudflare tunnel shows a healthy active connector.
- The published hostname resolves through the owner-controlled zone.
- `/health` returns the expected response through Cloudflare.
- Authenticated WSS handshake succeeds at `/ws/market-data`.
- Origin policy, Firebase signature/issuer/audience/expiry/revocation and series entitlement are verified.
- Redis TLS/ACL and certificate validation are verified from the production backend container.
- SQLite backup and restore are proven on the owner host.
- Browser and Android WebView reconnect, process restart, network handover, replay, and ACK lease takeover tests pass.
- Production-host ACK latency, throughput, retention, and quota headroom are measured before enabling durable ACK.

A green Compose validation or a healthy Tunnel connector alone does not satisfy these acceptance criteria.
