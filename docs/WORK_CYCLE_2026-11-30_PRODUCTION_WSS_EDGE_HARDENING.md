# Work cycle — 30 November 2026: production WSS edge boundary hardening

## Scope

Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/production-wss-edge-proxy`  
Source/test commit validated by CI: `9aca993f9d46188423f6047a48e6c90ae058fef1`  
GitHub Actions run: [#46410253553](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46410253553)  
Result: **45/45 workflow steps completed successfully**.

This work is limited to neutral transport and chart-data infrastructure. No indicator implementation, predictive pair scanner, order-book/liquidity signal, provider activation, or production data ingestion was added.

## Work completed

### 1. Cloudflare production WSS edge test hardening

Updated `cloudflare/production/worker.node.mjs` with six additional boundary tests. The suite now reports **16/16 passed** in the exact-head CI run.

Newly covered cases:

1. CORS `OPTIONS` preflight is forwarded only on the ticket route, preserving Origin and preflight headers while stripping cookies.
2. Malformed and oversized declared `Content-Length` values are rejected before origin contact.
3. The 16 KiB ticket-body boundary is tested exactly: the limit is accepted and one byte above is rejected.
4. WebSocket upgrade requires GET and `Upgrade: websocket`; invalid method/header combinations are rejected before origin contact.
5. An upstream status 101 without a WebSocket object is not treated as a successful upgrade.
6. Upstream WebSocket transport exceptions are mapped to a sanitized 502 response.

Existing tests continue to cover dormant ingress, route allowlisting, HTTPS-only bare backend origin, cookie stripping, Firebase Authorization and Origin forwarding, no-store response behavior, redirect rejection, origin diagnostic sanitization, and successful 101 pass-through.

### 2. Existing implementation reviewed

Reviewed:

- `cloudflare/production/worker.mjs`
- `cloudflare/production/worker.node.mjs`
- `cloudflare/production/wrangler.jsonc`
- `docs/PRODUCTION_WSS_EDGE_DESIGN.md`

The Worker is a real pass-through implementation for:

- `POST /v1/auth/websocket-ticket` and CORS `OPTIONS`
- `GET /ws/market-data` with a WebSocket upgrade

FastAPI remains the authority for Firebase identity, entitlement, single-use tickets, canonical series identity, Redis, replay, and ACK. The edge Worker must not become a second authentication or data authority.

### 3. CI and integration checks

Exact-head run #46410253553 on `9aca993f9d46188423f6047a48e6c90ae058fef1` completed **45/45 steps successfully**. Relevant successful steps include:

- Dormant production WSS edge proxy tests
- Isolated synthetic Cloudflare Worker proof
- Production Cloudflare Tunnel Compose validation
- Pinned local workerd runtime tests
- Durable Object hibernation, alarms, and per-series isolation
- Frontend tests and build
- FastAPI WebSocket POC contract tests
- Redis TLS CA/hostname fixture
- Backend test suite
- Backend container build and persistent-volume/Redis smoke test
- Dependency and container image audits

CI success is repository/fixture evidence only. It does not prove the owner’s live Firebase project, Redis host, public ingress, market-data provider, Android lifecycle, or production runtime.

## Live infrastructure inventory

A read-only Cloudflare API check on 30 November 2026 found:

- One Worker script: `dezzta-chart-runner-relay`
- Zero DNS zones
- Zero named Cloudflare Tunnels

The existing runner relay is not the application WSS ingress. No application WSS Worker was deployed, no public hostname was created, and no Cloudflare resource was changed.

The production WSS Worker configuration remains deliberately dormant:

- `workers_dev: false`
- `preview_urls: false`
- `PRODUCTION_INGRESS_ENABLED: false`
- no configured `BACKEND_ORIGIN`
- no public route

No Vercel deployment was initiated. The previous Vercel POC deployment remains an isolated synthetic harness and is not production WSS evidence.

## Zero-cost and capacity constraints

Cloudflare's published Workers Free limits currently include 100,000 requests/day, 10 ms CPU time per invocation, and 128 MB memory. WebSockets are supported on Cloudflare plans, and a Worker can pass through an origin's successful 101 response. These published limits do not certify that the complete application topology is zero-cost: the origin host, Redis, data provider, backup destination, domain, and operational monitoring must each be costed and validated separately.

Official references:

- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Cloudflare Workers Response API — WebSocket pass-through](https://developers.cloudflare.com/workers/runtime-apis/response/)
- [Cloudflare WebSockets availability](https://developers.cloudflare.com/network/websockets/)
- [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

No paid resource or overage was enabled.

## Acceptance status — unchanged

- Stage 1: **30/40 provisional (75%)**. This test hardening does not award an owner-side acceptance point.
- Outstanding Stage 1 criteria: **8, 20, 25, 30, 31, 34, 35, 36, 38, 39**.
- Gate 10: **0/10; closed**. Do not validate Gate 10 until Stage 1 reaches 40/40 and the owner explicitly authorizes it.
- Stage 2–6: not authorized.
- Production WebSocket: **not accepted**.
- Final APK: not built or signed.

## Remaining production WSS evidence

The following must be proven on the owner-controlled target environment before production acceptance:

1. A supported HTTPS FastAPI origin with persistent storage and owner-controlled recovery.
2. Real Firebase sign-in, revocation, entitlement, ticket issuance, expiry, and one-time consumption E2E.
3. Redis TLS/ACL, persistence, outage fail-closed behavior, and restart recovery on the target host.
4. Public Cloudflare ingress with a controlled hostname/Tunnel or other approved origin path.
5. Browser and physical Android lifecycle tests against that public endpoint, including reconnect and network handover.
6. Backup/restore, monitoring, retention, quota headroom, alert delivery, and incident recovery evidence.

The existing edge code is intentionally not activated while these prerequisites are absent. A synthetic 101 test is not a public WSS acceptance test.

## Delivery planning

As of 30 November 2026, the 24 December target is 24 calendar days away. Completing all six stages and a release APK by that date cannot be responsibly guaranteed from the current owner-side prerequisites. The next critical path is to establish a supported zero-cost backend/origin topology, then complete the owner-controlled acceptance evidence. Stage 1 remains the only authorized stage.

## Change record

- `17a94165183d248a1d01de310632e269101e7f20`: initial test expansion draft; CI caught a test-source syntax typo.
- `9aca993f9d46188423f6047a48e6c90ae058fef1`: corrected test source; exact-head CI run #46410253553 completed 45/45 successfully.
- This document is documentation-only and does not change application runtime behavior.


## Post-documentation exact-head verification — 30 November 2026

The documentation commit created from this dossier was also checked independently:

- Documentation commit: `00cd2dfb18f02569f7a939902af3212a769b7f5d`.
- GitHub Actions run [#46411006489](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46411006489): terminal **SUCCESS**, **45/45 workflow steps successful**, exact `head_sha` match to the documentation commit.
- Production WSS handler test output: **16 tests, 16 passed, 0 failed**.
- Backend test suite: **1,522 passed, 1 skipped, 6 warnings**. The skipped test in the general backend suite is the Redis TLS integration case because that broad test invocation does not receive the dedicated fixture variables. The workflow separately ran that same TLS/hostname/ACL integration file against its ephemeral Redis TLS fixture and reported **1 passed in 0.07s**. The workflow then confirmed Redis AOF data, TLS-only listener and ACL survived a container restart.
- Backend dependency audit: `pip-audit` reported **No known vulnerabilities found** for `backend/requirements-dev.txt`.
- Trivy image scan: the inspected backend Alpine 3.24.4 base and listed Python package targets reported **0 HIGH/CRITICAL vulnerabilities** in the scan table. This is a point-in-time scan, not a guarantee about future dependency updates.
- Backend container smoke test: health, persistent Redis ACL/AOF, fail-closed Redis outage, reconnection, non-root runtime, mounted-volume ownership, SQLite integrity/restart persistence and HTTP rate-limit checks completed successfully.

### Test-purpose interpretation

| Test / workflow step | What it proves | What it does not prove |
|---|---|---|
| Production WSS Node suite (16/16) | Worker handler decisions with mocked upstream requests/responses | Real Cloudflare edge routing or a reachable production origin |
| Redis TLS integration fixture (1 passed) | CA/hostname validation, ACL and shared-guard behavior against temporary CI Redis | Owner-host Redis configuration, credentials or recovery |
| Redis restart check | AOF data and ACL survive a CI container restart | Off-host backup, disaster recovery or owner-host persistence |
| Backend suite (1,522 passed) | Backend contracts and unit/integration behavior in CI | Firebase owner-project sign-in/revocation or real market-data feed |
| Container smoke test | Container startup, loopback health, persistent volume and Redis outage/recovery behavior in CI | A continuously running owner-controlled host |
| Dependency/image audits | Findings against dependency and image databases at scan time | Absence of all vulnerabilities or runtime threats |
| Vercel POC browser tests | Synthetic protocol contract and bounded probe behavior in test harness | 270-second deployed runtime; prior Android observation ended at about 62 seconds with close 1006 |

The test suite results above are stronger than a workflow badge alone, but none creates the missing public production endpoint. Cloudflare ingress remains disabled by design; no Cloudflare resource or Vercel deployment was created.


## Exact-head verification update — 30 November 2026, run #46412345830

The latest branch head at this check is `a4b3bc8189f21c4587e6d71b7c8c40a7e531b5fa`. GitHub Actions run [#46412345830](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46412345830) completed with terminal **SUCCESS** on that exact SHA; the single Test and Build job and all workflow/post-job steps completed successfully.

### Test-purpose evidence from the run log

- Production WSS Worker handler: **16 tests passed, 0 failed**. These exercise the JavaScript handler with controlled/mock upstream responses; they do not establish public Cloudflare ingress or a reachable production origin.
- FastAPI isolated WebSocket POC: **10 tests passed** in 0.24 seconds. Coverage includes the protected test page/security headers, synthetic-only health contract, ping/pong and session identity, invalid JSON/binary/oversized frames, rate limiting, idle timeout, and explicit 300-second Fluid configuration. This is a contract suite, not proof that the currently deployed Vercel revision sustained 270 seconds.
- Dedicated Redis TLS fixture: **1 test passed** in 0.07 seconds; the workflow then confirmed AOF data, TLS-only listener and ACL survived a container restart.
- General backend suite: **1,522 passed, 1 skipped, 6 warnings** in 59.59 seconds. The skipped test is the Redis TLS integration test in the general invocation because that invocation lacks the dedicated fixture variables; the dedicated fixture step ran that test separately and passed.
- Backend container smoke test passed health, Redis ACL/AOF authentication and restart persistence, API fail-closed behavior during Redis outage, backend reconnection, non-root UID/GID, persistent-volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection.
- Frontend dependency audit: **0 vulnerabilities reported**. Backend `pip-audit`: **No known vulnerabilities found** for `backend/requirements-dev.txt`.
- Trivy scanned the built backend image, including Alpine 3.24.4 and Python package metadata; the report table showed **0 vulnerabilities** for the displayed targets at scan time. This is a point-in-time HIGH/CRITICAL scan, not a guarantee of future safety.
- Synthetic outbox, ACK and metrics benchmarks completed and uploaded as CI artifacts. Their generated datasets are explicitly labelled synthetic; they are not market-data-provider performance or production SLO evidence.

### Live account and deployment boundary rechecked

- Cloudflare account read-only inventory: **1 Worker**, `dezzta-chart-runner-relay`; **0 named Tunnels**; **0 DNS zones**. The existing Worker is the GitHub runner relay, not the application WSS ingress.
- Production WSS Worker configuration remains dormant: `workers_dev=false`, `preview_urls=false`, `PRODUCTION_INGRESS_ENABLED=false`, no `BACKEND_ORIGIN`, and no public route. No Cloudflare resource was created or changed.
- The Vercel POC deployment record remains **READY** at `dpl_GWwx2RfiJzi2d3K4Non7zNEKQMXy`, but it serves commit `9066dccd4e23df53b5f59a9315fde30449d03290`, not the current branch head. It is an isolated synthetic-only proof. Prior Android observation ended at approximately 62.3 seconds with close code 1006; the 270-second probe is **not accepted**. No Vercel deployment was initiated during this work cycle.

### Acceptance remains unchanged

- Stage 1: **30/40 provisional**. CI and documentation do not award owner-side acceptance points.
- Outstanding owner-controlled criteria: **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**.
- Gate 10: **0/10, closed**. Stages 2–6 remain unauthorized.
- Production WebSocket: **not accepted**; no public endpoint or real provider connection is proven.
- Final APK: **not built or signed**.
- No indicator development or predictive pair/liquidity scanner work was performed.
- No paid resource, deployment, domain, DNS zone or Tunnel was provisioned.

This update records evidence only; it does not change runtime behavior or acceptance scoring.
